import asyncio
import hashlib
import hmac
import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError

from backend import database as cfg
from backend.database import AsyncSession, SessionLocal, engine, get_db
from backend.models import Base, MediaCache, Match, PushSubscription, Swipe, TasteWeight, User
from backend.schemas import LoginIn, OnboardIn, PushSubIn, PushUnsubIn, SettingsIn, SwipeIn
from backend.services import jellyfin, jellyseerr, notify, recommender as rec, tmdb

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("matcharr")

STATIC_DIR = Path(os.getenv("STATIC_DIR", Path(__file__).resolve().parent.parent / "frontend" / "dist"))
# Colours = person slots 1 and 2 of the palette shared with "Who watched what" (the UI reads the slot, not this value)
USERS = {1: (cfg.USER_1_NAME, "#338ced", cfg.USER_1_JELLYFIN_USER), 2: (cfg.USER_2_NAME, "#e76624", cfg.USER_2_JELLYFIN_USER)}
COOKIE = "matcharr_session"
PUBLIC_API = {"/api/auth/login", "/api/auth/logout", "/api/health"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # create_all never adds columns to existing tables: add the ones introduced after first release
        have = set()
        if conn.dialect.name == "sqlite":
            have = {r[1] for r in (await conn.execute(text("PRAGMA table_info(media_cache)"))).all()}
        for col in ("original_language", "origin_country_json"):
            if conn.dialect.name == "sqlite" and col not in have:
                await conn.execute(text(f"ALTER TABLE media_cache ADD COLUMN {col} TEXT"))
        if conn.dialect.name == "sqlite":
            mcols = {r[1] for r in (await conn.execute(text("PRAGMA table_info(matches)"))).all()}
            if "seen_by" not in mcols:  # matches from before this column existed count as seen by both
                await conn.execute(text("ALTER TABLE matches ADD COLUMN seen_by TEXT"))
                await conn.execute(text("UPDATE matches SET seen_by = '1,2'"))
    async with SessionLocal() as db:
        for uid, (name, color, _) in USERS.items():
            u = await db.get(User, uid)
            if u is None:
                db.add(User(id=uid, name=name, avatar_color=color))
            else:
                u.name = name
                u.avatar_color = color
        await db.commit()
    yield
    await tmdb.close()
    await jellyseerr.close()


app = FastAPI(title="Matcharr", lifespan=lifespan)


# ---------- auth ----------

def sign_session(uid: int) -> str:
    payload = f"{uid}.{int(time.time()) + cfg.SESSION_DAYS * 86400}"
    sig = hmac.new(cfg.SECRET_KEY.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def read_session(token: str | None) -> int | None:
    try:
        uid, exp, sig = (token or "").split(".")
        good = hmac.new(cfg.SECRET_KEY.encode(), f"{uid}.{exp}".encode(), hashlib.sha256).hexdigest()
        if hmac.compare_digest(sig, good) and int(exp) > time.time() and int(uid) in USERS:
            return int(uid)
    except ValueError:
        pass
    return None


@app.middleware("http")
async def require_login(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.url.path not in PUBLIC_API:
        uid = read_session(request.cookies.get(COOKIE))
        if uid is None:
            return JSONResponse({"detail": "Not logged in"}, status_code=401)
        request.state.uid = uid
    return await call_next(request)


def check_user(request: Request, user_id: int):
    """Users may only act as themselves."""
    if user_id != request.state.uid:
        raise HTTPException(403, "Not your profile")


_failures: dict[str, list[float]] = {}


@app.post("/api/auth/login")
async def login(body: LoginIn, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    # ponytail: in-memory per-IP throttle, resets on restart; fine for a LAN/home app
    ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0].strip()
    recent = [t for t in _failures.get(ip, []) if t > time.time() - 900]
    if len(recent) >= 5:
        raise HTTPException(429, "Too many failed attempts, try again in 15 minutes")
    if not jellyfin.configured():
        raise HTTPException(503, "JELLYFIN_URL not configured")
    try:
        jf_name = await jellyfin.authenticate(body.username, body.password)
    except Exception as e:  # noqa: BLE001
        log.warning("Jellyfin auth error: %s", e)
        raise HTTPException(502, "Jellyfin unreachable")
    uid = next((i for i, (_, _, jf) in USERS.items() if jf_name and jf.lower() == jf_name.lower()), None)
    if uid is None:
        _failures[ip] = recent + [time.time()]
        raise HTTPException(401, "Wrong username/password" if jf_name is None else "This Jellyfin account has no access")
    _failures.pop(ip, None)
    secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(COOKIE, sign_session(uid), max_age=cfg.SESSION_DAYS * 86400,
                        httponly=True, samesite="lax", secure=secure)
    return await user_out(db, await db.get(User, uid))


@app.post("/api/auth/logout")
async def logout(response: Response):
    # ponytail: stateless cookie; to revoke every session at once, delete data/secret_key (or change SECRET_KEY)
    response.delete_cookie(COOKIE)
    return {"ok": True}


@app.get("/api/auth/me")
async def me(request: Request, db: AsyncSession = Depends(get_db)):
    return await user_out(db, await db.get(User, request.state.uid))


# ---------- health / users ----------

@app.get("/api/health")
async def health(db: AsyncSession = Depends(get_db)):
    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:  # noqa: BLE001
        db_ok = False
    tmdb_ok, js_ok = await asyncio.gather(tmdb.ping(), jellyseerr.ping())
    return {
        "status": "ok" if db_ok else "degraded",
        "database": db_ok,
        "tmdb": tmdb_ok, "tmdb_configured": tmdb.configured(),
        "jellyseerr": js_ok, "jellyseerr_configured": jellyseerr.configured(),
    }


async def user_out(db: AsyncSession, u: User) -> dict:
    match_count = await db.scalar(select(func.count(Match.id)))
    swipes = await db.scalar(select(func.count(Swipe.id)).where(Swipe.user_id == u.id))
    onboarded = await db.scalar(select(func.count()).select_from(TasteWeight).where(TasteWeight.user_id == u.id))
    return {"id": u.id, "name": u.name, "avatar_color": u.avatar_color,
            "swipe_count": swipes, "match_count": match_count, "onboarded": bool(onboarded or swipes)}


@app.get("/api/users")
async def users(db: AsyncSession = Depends(get_db)):
    return [await user_out(db, u) for u in (await db.scalars(select(User).order_by(User.id))).all()]


@app.get("/api/search")
async def search(q: str = Query(min_length=1), db: AsyncSession = Depends(get_db)):
    rows = await rec.upsert_basic(db, await tmdb.search_multi(q))
    await db.commit()
    return [rec.to_card(r) for r in rows[:20]]


@app.post("/api/users/{user_id}/onboard")
async def onboard(user_id: int, request: Request, body: OnboardIn, db: AsyncSession = Depends(get_db)):
    check_user(request, user_id)
    added = 0
    for kind, refs in (("like", body.likes), ("dislike", body.dislikes)):
        for ref in refs:
            media = await rec.get_media(db, ref.media_type, ref.tmdb_id)
            if media is None:
                continue
            await rec.add_seed(db, user_id, media, kind)
            # Mark seed as seen so it doesn't show up in the deck. Seeds don't count toward matches.
            existing = await db.scalar(select(Swipe).where(
                Swipe.user_id == user_id, Swipe.tmdb_id == ref.tmdb_id, Swipe.media_type == ref.media_type))
            if existing is None:
                db.add(Swipe(user_id=user_id, tmdb_id=ref.tmdb_id, media_type=ref.media_type, action="skip"))
            added += 1
    await db.commit()
    return {"ok": True, "seeds_added": added}


# ---------- deck / swipes ----------

@app.get("/api/deck")
async def deck(user_id: int, request: Request, media_type: str = Query("all", pattern="^(all|movie|tv)$"),
               limit: int = Query(15, ge=1, le=50), db: AsyncSession = Depends(get_db)):
    check_user(request, user_id)
    return await rec.build_deck(db, user_id, media_type, limit)


async def request_match(db: AsyncSession, match: Match, settings: dict, manual: bool = False) -> None:
    if not settings["auto_request_enabled"] and not manual:
        match.jellyseerr_status_text = "Auto-request paused"
        return
    status = await jellyseerr.media_status(match.media_type, match.tmdb_id)
    if status is None:
        match.jellyseerr_status_text = "Failed: Jellyseerr unreachable" if jellyseerr.configured() else "Failed: Jellyseerr not configured"
        return
    media = await db.get(MediaCache, (match.tmdb_id, match.media_type))
    if media:
        media.jellyseerr_status = status
    if status != jellyseerr.UNKNOWN:  # idempotency: never re-request something Jellyseerr already knows
        match.jellyseerr_requested = True
        match.jellyseerr_status_text = "Already Available" if status == jellyseerr.AVAILABLE else f"Already {jellyseerr.STATUS_TEXT[status]}"
        return
    req_id, err = await jellyseerr.request(match.media_type, match.tmdb_id, settings["tv_request_mode"])
    if err:
        match.jellyseerr_status_text = f"Failed: {err}"
        return
    match.jellyseerr_requested, match.jellyseerr_request_id = True, req_id
    match.jellyseerr_status_text = "Requested"
    if media:
        media.jellyseerr_status = jellyseerr.PENDING


def match_out(m: Match, media: MediaCache | None) -> dict:
    st = media.jellyseerr_status if media else 0
    if st >= jellyseerr.PENDING:
        display = jellyseerr.STATUS_TEXT[st]
    else:
        display = m.jellyseerr_status_text or ("Requested" if m.jellyseerr_requested else "Not Requested")
    return {
        "id": m.id, "matched_at": m.matched_at.isoformat() if m.matched_at else None,
        "jellyseerr_requested": m.jellyseerr_requested, "jellyseerr_request_id": m.jellyseerr_request_id,
        "jellyseerr_status_text": m.jellyseerr_status_text, "display_status": display,
        "can_retry": not m.jellyseerr_requested and st < jellyseerr.PENDING,
        "media": rec.to_card(media) if media else {"tmdb_id": m.tmdb_id, "media_type": m.media_type, "title": "Unknown"},
    }


@app.post("/api/swipe")
async def swipe(request: Request, body: SwipeIn, db: AsyncSession = Depends(get_db)):
    check_user(request, body.user_id)
    media = await rec.get_media(db, body.media_type, body.tmdb_id)
    if media is None:
        raise HTTPException(502, "Could not load title from TMDB")

    existing = await db.scalar(select(Swipe).where(
        Swipe.user_id == body.user_id, Swipe.tmdb_id == body.tmdb_id, Swipe.media_type == body.media_type))
    if existing:  # re-swipe: roll back old delta first
        await rec.apply_weights(db, body.user_id, media, rec.SWIPE_DELTAS[existing.action], sign=-1)
        await db.delete(existing)
        await db.flush()
    db.add(Swipe(user_id=body.user_id, tmdb_id=body.tmdb_id, media_type=body.media_type, action=body.action))
    await rec.apply_weights(db, body.user_id, media, rec.SWIPE_DELTAS[body.action])
    await db.commit()

    if body.action not in rec.POSITIVE:
        return {"matched": False}
    partner_swipe = await db.scalar(select(Swipe).where(
        Swipe.user_id == rec.partner_of(body.user_id), Swipe.tmdb_id == body.tmdb_id,
        Swipe.media_type == body.media_type, Swipe.action.in_(rec.POSITIVE)))
    if partner_swipe is None:
        return {"matched": False}

    match = await db.scalar(select(Match).where(Match.tmdb_id == body.tmdb_id, Match.media_type == body.media_type))
    if match is None:
        # whoever completes the match sees the popup now; the partner gets it on their next visit (+ ntfy if set up)
        match = Match(tmdb_id=body.tmdb_id, media_type=body.media_type, seen_by=str(body.user_id))
        db.add(match)
        try:
            await db.commit()
        except IntegrityError:  # partner matched at the same moment
            await db.rollback()
            match = await db.scalar(select(Match).where(Match.tmdb_id == body.tmdb_id, Match.media_type == body.media_type))
        else:
            await request_match(db, match, await rec.get_settings(db))
            await db.commit()
            notify.match_later(rec.partner_of(body.user_id), USERS[body.user_id][0], media.title,
                               tmdb.poster_url(media.poster_path), match.id)
    mark_seen(match, body.user_id)
    await db.commit()
    await db.refresh(match)
    return {"matched": True, "match_details": match_out(match, media)}


@app.post("/api/swipe/undo")
async def undo(user_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    check_user(request, user_id)
    last = await db.scalar(select(Swipe).where(Swipe.user_id == user_id).order_by(Swipe.id.desc()).limit(1))
    if last is None:
        raise HTTPException(404, "Nothing to undo")
    media = await rec.get_media(db, last.media_type, last.tmdb_id)
    if media:
        await rec.apply_weights(db, user_id, media, rec.SWIPE_DELTAS[last.action], sign=-1)
    await db.execute(delete(Match).where(Match.tmdb_id == last.tmdb_id, Match.media_type == last.media_type,
                                         Match.jellyseerr_requested.is_(False)))
    await db.delete(last)
    await db.commit()
    return {"undone": last.action, "card": rec.to_card(media) if media else None}


# ---------- matches ----------

@app.get("/api/matches")
async def matches(db: AsyncSession = Depends(get_db)):
    ms = (await db.scalars(select(Match).order_by(Match.matched_at.desc()))).all()
    medias = [await rec.get_media(db, m.media_type, m.tmdb_id) for m in ms]
    await rec.refresh_status(db, [x for x in medias if x], force=True)
    await db.commit()
    return [match_out(m, x) for m, x in zip(ms, medias)]


def seen_ids(m: Match) -> set[int]:
    return {int(x) for x in (m.seen_by or "").split(",") if x.strip().isdigit()}


def mark_seen(m: Match, user_id: int) -> None:
    m.seen_by = ",".join(str(i) for i in sorted(seen_ids(m) | {user_id}))


@app.get("/api/matches/unseen")
async def unseen_matches(request: Request, db: AsyncSession = Depends(get_db)):
    """Matches the signed-in partner hasn't had the popup for yet (their partner completed them), oldest first."""
    uid = request.state.uid
    ms = [m for m in (await db.scalars(select(Match).order_by(Match.matched_at))).all() if uid not in seen_ids(m)]
    return [match_out(m, await rec.get_media(db, m.media_type, m.tmdb_id)) for m in ms]


@app.post("/api/matches/{match_id}/seen")
async def match_seen(match_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    m = await db.get(Match, match_id)
    if m is None:
        raise HTTPException(404, "Match not found")
    mark_seen(m, request.state.uid)
    await db.commit()
    return {"ok": True}


@app.post("/api/matches/{match_id}/retry-request")
async def retry(match_id: int, db: AsyncSession = Depends(get_db)):
    m = await db.get(Match, match_id)
    if m is None:
        raise HTTPException(404, "Match not found")
    await request_match(db, m, await rec.get_settings(db), manual=True)
    await db.commit()
    return match_out(m, await db.get(MediaCache, (m.tmdb_id, m.media_type)))


# ---------- push notifications ----------

@app.get("/api/push/key")
async def push_key():
    return {"public_key": notify.public_key()}


@app.post("/api/push/subscribe")
async def push_subscribe(body: PushSubIn, request: Request, db: AsyncSession = Depends(get_db)):
    sub = await db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if sub is None:
        sub = PushSubscription(endpoint=body.endpoint)
        db.add(sub)
    sub.user_id, sub.p256dh, sub.auth = request.state.uid, body.keys.p256dh, body.keys.auth
    await db.commit()
    return {"ok": True}


@app.post("/api/push/unsubscribe")
async def push_unsubscribe(body: PushUnsubIn, request: Request, db: AsyncSession = Depends(get_db)):
    await db.execute(delete(PushSubscription).where(PushSubscription.endpoint == body.endpoint,
                                                    PushSubscription.user_id == request.state.uid))
    await db.commit()
    return {"ok": True}


@app.post("/api/push/test")
async def push_test(request: Request):
    sent = await notify.send(request.state.uid, {"title": "Matcharr", "body": "Notifications are on. You'll hear about new matches here.",
                                                 "url": "/#settings", "tag": "test"})
    if not sent:
        raise HTTPException(502, "Couldn't reach this device's push service")
    return {"sent": sent}


# ---------- profile / settings ----------

@app.get("/api/profile/{user_id}/stats")
async def stats(user_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    check_user(request, user_id)

    async def top(ftype: str, n: int):
        rows = await db.scalars(select(TasteWeight).where(
            TasteWeight.user_id == user_id, TasteWeight.feature_type == ftype, TasteWeight.weight > 0
        ).order_by(TasteWeight.weight.desc()).limit(n))
        return [{"id": w.feature_id, "name": w.feature_name, "weight": round(w.weight, 2)} for w in rows]

    counts = dict((await db.execute(
        select(Swipe.action, func.count()).where(Swipe.user_id == user_id).group_by(Swipe.action))).all())
    recent = (await db.execute(
        select(Swipe, MediaCache).join(MediaCache, (MediaCache.tmdb_id == Swipe.tmdb_id) & (MediaCache.media_type == Swipe.media_type), isouter=True)
        .where(Swipe.user_id == user_id).order_by(Swipe.id.desc()).limit(25))).all()
    seeds = await top("seed_title", 50)
    return {
        "top_genres": await top("genre", 8),
        "top_keywords": await top("keyword", 12),
        "seeds": [{"tmdb_id": s["id"], "media_type": s["name"].split(":", 1)[0], "title": s["name"].split(":", 1)[-1]} for s in seeds],
        "counts": {a: counts.get(a, 0) for a in ("like", "superlike", "dislike", "skip", "maybe")},
        "recent": [{"action": s.action, "created_at": s.created_at.isoformat() if s.created_at else None,
                    **(rec.to_card(m) if m else {"tmdb_id": s.tmdb_id, "media_type": s.media_type, "title": "Unknown"})}
                   for s, m in recent],
    }


@app.get("/api/settings")
async def get_settings(db: AsyncSession = Depends(get_db)):
    return await rec.get_settings(db)


@app.post("/api/settings")
async def post_settings(body: SettingsIn, db: AsyncSession = Depends(get_db)):
    return await rec.save_settings(db, body.model_dump())


# ---------- title details (details sheet) ----------

_title_cache: dict[tuple[str, int], tuple[float, dict]] = {}
TITLE_TTL = 6 * 3600


@app.get("/api/title/{media_type}/{tmdb_id}")
async def title_info(media_type: str, tmdb_id: int):
    """Cast, countries, ratings, ranked trailers... fetched live from TMDB, cached in memory."""
    if media_type not in ("movie", "tv"):
        raise HTTPException(404, "Unknown media type")
    hit = _title_cache.get((media_type, tmdb_id))
    if hit and hit[0] > time.time():
        return hit[1]
    d = await tmdb.full_details(media_type, tmdb_id)
    if d is None:
        raise HTTPException(502, "Could not load details from TMDB")
    info = tmdb.info_of(d, media_type)
    if len(_title_cache) > 500:  # ponytail: crude bound, plenty for two people's browsing
        _title_cache.clear()
    _title_cache[(media_type, tmdb_id)] = (time.time() + TITLE_TTL, info)
    return info


@app.get("/api/filter-options")
async def filter_options():
    langs, countries, gm, gt = await asyncio.gather(
        tmdb.config_list("languages"), tmdb.config_list("countries"), tmdb.genre_map("movie"), tmdb.genre_map("tv"))
    return {
        "languages": sorted(({"code": l["iso_639_1"], "name": l["english_name"]} for l in langs if l.get("iso_639_1") != "xx"),
                            key=lambda x: x["name"]),
        "countries": sorted(({"code": c["iso_3166_1"], "name": c["english_name"]} for c in countries), key=lambda x: x["name"]),
        "genres": sorted(set(gm.values()) | set(gt.values())),
    }


# ---------- SPA ----------

@app.get("/{path:path}", include_in_schema=False)
async def spa(path: str):
    if path.startswith("api/"):
        raise HTTPException(404)
    root = STATIC_DIR.resolve()
    f = (root / path).resolve()
    if path and f.is_file() and f.is_relative_to(root):
        headers = {"Cache-Control": "no-cache"} if path in ("sw.js", "manifest.json") else None
        return FileResponse(f, headers=headers)
    index = root / "index.html"
    if not index.is_file():
        raise HTTPException(404, "Frontend not built")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
