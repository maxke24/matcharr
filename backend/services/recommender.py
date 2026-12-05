import asyncio
import json
import math
import random
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend import database as cfg
from backend.models import MediaCache, Setting, Swipe, TasteWeight
from backend.services import jellyseerr, tmdb

POSITIVE = ("like", "superlike")
# action -> (genre delta, top-5 keyword delta)
SWIPE_DELTAS = {"superlike": (2.5, 1.5), "like": (1.0, 0.75), "dislike": (-1.2, -1.0), "skip": (0.0, 0.0), "maybe": (0.0, 0.0)}
# "Skip for now": the title leaves your deck without affecting your taste, and comes back after this long
MAYBE_RETURN = timedelta(days=3)
SEED_DELTAS = {"like": (3.0, 2.0), "dislike": (-3.0, -2.0)}
LOW_WATER = 20
STATUS_MAX_AGE = timedelta(hours=6)
DETAIL_MAX_AGE = timedelta(days=14)


def partner_of(user_id: int) -> int:
    return 2 if user_id == 1 else 1


# ---------- settings ----------

DEFAULT_SETTINGS = {
    "auto_request_enabled": cfg.AUTO_REQUEST_ENABLED,
    "tv_request_mode": cfg.TV_REQUEST_MODE if cfg.TV_REQUEST_MODE in ("all", "first_season") else "all",
    "hide_partner_dislikes": True,
    "include_library_items": False,
    # Deck filters (shared, so both partners swipe the same pool). 0 / [] = no filter.
    "min_year": 0,
    "min_rating": 0.0,
    "languages": [],       # ISO-639-1 original languages
    "countries": [],       # ISO-3166-1 origin countries
    "exclude_genres": [],  # genre names
}


async def get_settings(db: AsyncSession) -> dict:
    out = dict(DEFAULT_SETTINGS)
    for s in (await db.scalars(select(Setting))).all():
        if s.key in out:
            try:
                out[s.key] = json.loads(s.value)
            except ValueError:  # legacy plain-string value, e.g. tv_request_mode=all
                out[s.key] = s.value
    return out


async def save_settings(db: AsyncSession, values: dict) -> dict:
    for k, v in values.items():
        if v is None or k not in DEFAULT_SETTINGS:
            continue
        await db.merge(Setting(key=k, value=json.dumps(v)))
    await db.commit()
    return await get_settings(db)


# ---------- media cache ----------

def _year(d: dict) -> str | None:
    return d.get("release_date") or d.get("first_air_date") or None


async def upsert_basic(db: AsyncSession, items: list[dict], media_type: str | None = None) -> list[MediaCache]:
    """Insert list-endpoint results (search/discover/recommendations) without overwriting detailed rows."""
    rows = []
    for it in items:
        mt = it.get("media_type") or media_type
        if mt not in ("movie", "tv") or not it.get("id"):
            continue
        row = await db.get(MediaCache, (it["id"], mt))
        if row is None:
            gmap = await tmdb.genre_map(mt)
            row = MediaCache(
                tmdb_id=it["id"], media_type=mt,
                title=it.get("title") or it.get("name") or "Untitled",
                overview=it.get("overview"), poster_path=it.get("poster_path"),
                backdrop_path=it.get("backdrop_path"), release_date=_year(it),
                vote_average=it.get("vote_average"), vote_count=it.get("vote_count"),
                genres_json=json.dumps([{"id": g, "name": gmap.get(g, str(g))} for g in it.get("genre_ids", [])]),
                jellyseerr_status=0, updated_at=datetime.utcnow(),
            )
            db.add(row)
        if row.original_language is None:
            row.original_language = it.get("original_language")
        if row.origin_country_json is None and it.get("origin_country"):
            row.origin_country_json = json.dumps(it["origin_country"])
        rows.append(row)
    await db.flush()
    return rows


def _apply_details(row: MediaCache, d: dict):
    row.title = d.get("title") or d.get("name") or row.title
    row.overview = d.get("overview") or row.overview
    row.poster_path = d.get("poster_path") or row.poster_path
    row.backdrop_path = d.get("backdrop_path") or row.backdrop_path
    row.release_date = _year(d) or row.release_date
    row.vote_average = d.get("vote_average", row.vote_average)
    row.vote_count = d.get("vote_count", row.vote_count)
    row.genres_json = json.dumps([{"id": g["id"], "name": g["name"]} for g in d.get("genres", [])])
    row.keywords_json = json.dumps(tmdb.keywords_of(d))
    row.number_of_seasons = d.get("number_of_seasons")
    row.trailer_key = tmdb.trailer_of(d)
    row.original_language = d.get("original_language") or row.original_language
    countries = d.get("origin_country") or [c["iso_3166_1"] for c in d.get("production_countries", [])]
    if countries:
        row.origin_country_json = json.dumps(countries)
    row.updated_at = datetime.utcnow()


async def ensure_details(db: AsyncSession, rows: list[MediaCache]):
    stale = [r for r in rows if r.keywords_json is None or r.original_language is None or (r.updated_at and datetime.utcnow() - r.updated_at > DETAIL_MAX_AGE)]
    sem = asyncio.Semaphore(8)

    async def fetch(r):
        async with sem:
            return r, await tmdb.details(r.media_type, r.tmdb_id)

    for r, d in await asyncio.gather(*(fetch(r) for r in stale)):
        if d:
            _apply_details(r, d)
    await db.flush()


async def get_media(db: AsyncSession, media_type: str, tmdb_id: int) -> MediaCache | None:
    row = await db.get(MediaCache, (tmdb_id, media_type))
    if row is None:
        d = await tmdb.details(media_type, tmdb_id)
        if d is None:
            return None
        row = MediaCache(tmdb_id=tmdb_id, media_type=media_type, title="", jellyseerr_status=0)
        _apply_details(row, d)
        db.add(row)
        await db.flush()
    else:
        await ensure_details(db, [row])
    return row


async def refresh_status(db: AsyncSession, rows: list[MediaCache], force: bool = False):
    if not jellyseerr.configured():
        return
    now = datetime.utcnow()
    todo = [r for r in rows if force or r.status_checked_at is None or now - r.status_checked_at > STATUS_MAX_AGE]
    sem = asyncio.Semaphore(8)

    async def check(r):
        async with sem:
            return r, await jellyseerr.media_status(r.media_type, r.tmdb_id)

    for r, st in await asyncio.gather(*(check(r) for r in todo)):
        if st is not None:  # unreachable -> keep last known value
            r.jellyseerr_status, r.status_checked_at = st, now
    await db.flush()


def to_card(r: MediaCache) -> dict:
    return {
        "tmdb_id": r.tmdb_id, "media_type": r.media_type, "title": r.title, "overview": r.overview,
        "poster_url": tmdb.poster_url(r.poster_path), "backdrop_url": tmdb.backdrop_url(r.backdrop_path),
        "year": (r.release_date or "")[:4] or None, "vote_average": r.vote_average, "vote_count": r.vote_count,
        "genres": [g["name"] for g in json.loads(r.genres_json or "[]")][:3],
        "number_of_seasons": r.number_of_seasons, "trailer_key": r.trailer_key,
        "jellyseerr_status": r.jellyseerr_status,
    }


# ---------- filters ----------

def passes(r: MediaCache, s: dict) -> bool:
    """User filters. Unknown language/country passes (list results may lack it; details fill it in later)."""
    if s["min_year"]:
        year = (r.release_date or "")[:4]
        if not year.isdigit() or int(year) < s["min_year"]:
            return False
    if s["min_rating"] and (r.vote_average or 0) < s["min_rating"]:
        return False
    if s["languages"] and r.original_language and r.original_language not in s["languages"]:
        return False
    if s["countries"] and r.origin_country_json:
        if not set(json.loads(r.origin_country_json)) & set(s["countries"]):
            return False
    if s["exclude_genres"]:
        if {g["name"] for g in json.loads(r.genres_json or "[]")} & set(s["exclude_genres"]):
            return False
    return True


async def discover_params(media_type: str, s: dict, top: list[int], bad: list[int]) -> dict:
    gmap = await tmdb.genre_map(media_type)
    excluded = {gid for gid, name in gmap.items() if name in s["exclude_genres"]}
    p = {"vote_count.gte": 150, "vote_average.gte": s["min_rating"] or 6.5,
         "sort_by": "popularity.desc", "include_adult": "false"}
    top = [g for g in top if g in gmap and g not in excluded]
    if top:
        p["with_genres"] = "|".join(map(str, top))
    without = excluded | {g for g in bad if g in gmap}
    if without:
        p["without_genres"] = ",".join(map(str, sorted(without)))
    if s["languages"]:
        p["with_original_language"] = "|".join(s["languages"])
    if s["countries"]:
        p["with_origin_country"] = "|".join(s["countries"])
    if s["min_year"]:
        p["primary_release_date.gte" if media_type == "movie" else "first_air_date.gte"] = f"{s['min_year']}-01-01"
    return p


async def _discover(media_type: str, params: dict) -> list[dict]:
    # Narrow filters can leave few pages: fall back to page 1 when a random page is past the end.
    page = random.randint(1, 5)
    return await tmdb.discover(media_type, page=page, **params) or (
        await tmdb.discover(media_type, page=1, **params) if page > 1 else [])


# ---------- taste weights ----------

def features(r: MediaCache) -> tuple[list[dict], list[dict]]:
    return json.loads(r.genres_json or "[]"), json.loads(r.keywords_json or "[]")[:5]


async def _bump(db: AsyncSession, user_id: int, ftype: str, fid: int, name: str, delta: float):
    w = await db.get(TasteWeight, (user_id, ftype, fid))
    if w is None:
        db.add(TasteWeight(user_id=user_id, feature_type=ftype, feature_id=fid, feature_name=name, weight=delta))
    else:
        w.weight += delta


async def apply_weights(db: AsyncSession, user_id: int, r: MediaCache, deltas: tuple[float, float], sign: int = 1):
    g_delta, k_delta = deltas
    if not g_delta and not k_delta:
        return
    genres, keywords = features(r)
    for g in genres:
        await _bump(db, user_id, "genre", g["id"], g["name"], sign * g_delta)
    for k in keywords:
        await _bump(db, user_id, "keyword", k["id"], k["name"], sign * k_delta)
    await db.flush()


async def add_seed(db: AsyncSession, user_id: int, r: MediaCache, kind: str):
    await apply_weights(db, user_id, r, SEED_DELTAS[kind])
    if kind == "like":
        # feature_name carries media_type so the seed can drive /recommendations later
        await _bump(db, user_id, "seed_title", r.tmdb_id, f"{r.media_type}:{r.title}", 3.0)


async def weights_of(db: AsyncSession, user_id: int) -> dict[tuple[str, int], float]:
    rows = await db.scalars(select(TasteWeight).where(TasteWeight.user_id == user_id))
    return {(w.feature_type, w.feature_id): w.weight for w in rows}


def affinity(weights: dict, r: MediaCache) -> float:
    genres, keywords = features(r)
    feats = [("genre", g["id"]) for g in genres] + [("keyword", k["id"]) for k in keywords]
    if not feats:
        return 0.0
    return sum(weights.get(f, 0.0) for f in feats) / math.sqrt(len(feats))


# ---------- candidate pool ----------

async def replenish(db: AsyncSession, user_ids: tuple[int, int], media_type: str, settings: dict):
    """Fetch new candidates: ~30% seeded recommendations, ~20% weighted discover (partner queue comes from swipes)."""
    types = ["movie", "tv"] if media_type == "all" else [media_type]

    # Seeds: recent likes/superlikes of both users + onboarding seed titles
    liked = (await db.execute(
        select(Swipe.tmdb_id, Swipe.media_type).where(Swipe.user_id.in_(user_ids), Swipe.action.in_(POSITIVE))
        .order_by(Swipe.action.desc(), Swipe.created_at.desc()).limit(30)
    )).all()
    seeds = {(t, m) for t, m in liked}
    for w in (await db.scalars(select(TasteWeight).where(TasteWeight.feature_type == "seed_title"))).all():
        seeds.add((w.feature_id, w.feature_name.split(":", 1)[0]))
    seeds = [s for s in seeds if s[1] in types]
    picks = random.sample(seeds, min(3, len(seeds)))

    combined: dict[int, float] = {}
    for uid in user_ids:
        for (ftype, fid), wt in (await weights_of(db, uid)).items():
            if ftype == "genre":
                combined[fid] = combined.get(fid, 0.0) + wt
    top = [g for g, wt in sorted(combined.items(), key=lambda x: -x[1]) if wt > 0][:3]
    bad = [g for g, wt in combined.items() if wt <= -3.0]

    jobs = []
    for tid, mt in picks:
        jobs.append(tmdb.recommendations(mt, tid))
        jobs.append(tmdb.similar(mt, tid))
    for mt in types:
        jobs.append(_discover(mt, await discover_params(mt, settings, top, bad)))

    results = await asyncio.gather(*jobs)
    labels = [mt for _, mt in picks for _ in (0, 1)] + types
    for items, mt in zip(results, labels):
        await upsert_basic(db, items, mt)
    await db.commit()


async def _candidates(db: AsyncSession, user_id: int, media_type: str, settings: dict) -> list[MediaCache]:
    partner = partner_of(user_id)
    # every swipe hides the title, except a "skip for now" (maybe) once MAYBE_RETURN has passed
    seen = select(Swipe.tmdb_id, Swipe.media_type).where(
        Swipe.user_id == user_id,
        (Swipe.action != "maybe") | (Swipe.created_at > datetime.utcnow() - MAYBE_RETURN))
    seen_keys = {(t, m) for t, m in (await db.execute(seen)).all()}
    if settings["hide_partner_dislikes"]:
        pd = select(Swipe.tmdb_id, Swipe.media_type).where(Swipe.user_id == partner, Swipe.action == "dislike")
        seen_keys |= {(t, m) for t, m in (await db.execute(pd)).all()}
    q = select(MediaCache)
    if media_type != "all":
        q = q.where(MediaCache.media_type == media_type)
    if not settings["include_library_items"]:
        q = q.where(MediaCache.jellyseerr_status.notin_([jellyseerr.PROCESSING, jellyseerr.AVAILABLE]))
    # ponytail: loads the whole cache table each deck call; fine for a few thousand rows, push filters into SQL if it grows
    return [r for r in (await db.scalars(q)).all() if (r.tmdb_id, r.media_type) not in seen_keys and passes(r, settings)]


async def build_deck(db: AsyncSession, user_id: int, media_type: str = "all", limit: int = 15) -> list[dict]:
    settings = await get_settings(db)
    partner = partner_of(user_id)

    cands = await _candidates(db, user_id, media_type, settings)
    if len(cands) < LOW_WATER:
        await replenish(db, (user_id, partner), media_type, settings)
        cands = await _candidates(db, user_id, media_type, settings)

    partner_liked = {(t, m) for t, m in (await db.execute(
        select(Swipe.tmdb_id, Swipe.media_type).where(Swipe.user_id == partner, Swipe.action.in_(POSITIVE))
    )).all()}
    mine, theirs = await weights_of(db, user_id), await weights_of(db, partner)

    def score(r: MediaCache) -> float:
        s = 0.6 * affinity(mine, r) + 0.4 * affinity(theirs, r)
        if (r.tmdb_id, r.media_type) in partner_liked:
            s += random.uniform(1.5, 3.0)
        return s + (r.vote_average or 0) * 0.02 + random.uniform(0, 0.3)

    ranked = sorted(cands, key=score, reverse=True)
    # Partner-liked items get at most half the deck
    cap, picked, overflow = math.ceil(limit / 2), [], []
    for r in ranked:
        if (r.tmdb_id, r.media_type) in partner_liked:
            if cap == 0:
                overflow.append(r)
                continue
            cap -= 1
        picked.append(r)
    pool = (picked + overflow)[: limit * 2]

    await ensure_details(db, pool)
    await refresh_status(db, pool)
    await db.commit()

    pool = [r for r in pool if passes(r, settings)]  # re-check: details may have filled language/country
    if not settings["include_library_items"]:
        pool = [r for r in pool if r.jellyseerr_status not in (jellyseerr.PROCESSING, jellyseerr.AVAILABLE)]
    return [to_card(r) for r in pool[:limit]]
