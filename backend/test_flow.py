"""End-to-end self-check with TMDB/Jellyseerr stubbed. Run: python -m backend.test_flow"""
import os
import tempfile
from datetime import timedelta

os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{tempfile.mkdtemp()}/t.db"
os.environ["JELLYSEERR_URL"], os.environ["JELLYSEERR_API_KEY"] = "http://js", "k"
os.environ.update(JELLYFIN_URL="http://jf", USER_1_NAME="Alex", USER_2_NAME="Sam", SECRET_KEY="test")

from fastapi.testclient import TestClient  # noqa: E402

from backend.main import app  # noqa: E402
from backend.services import jellyfin, jellyseerr, tmdb  # noqa: E402


def item(i, mt="movie"):
    return {"id": i, "media_type": mt, "title": f"T{i}", "genre_ids": [28 if i % 2 else 18], "vote_average": 7.0,
            "original_language": "ko" if i % 10 == 3 else "en", "release_date": f"{1980 + i % 40}-05-01"}


async def details(mt, i):
    return {**item(i, mt), "genres": [{"id": 28 if i % 2 else 18, "name": "Action" if i % 2 else "Drama"}],
            "keywords": {"keywords": [{"id": 1, "name": "heist"}]},
            "videos": {"results": [{"site": "YouTube", "type": "Trailer", "key": "abc"}]}}


async def full_details(mt, i):
    return {**await details(mt, i), "runtime": 154, "tagline": "Tag", "title": f"T{i}", "original_title": f"T{i}",
            "production_countries": [{"iso_3166_1": "BE", "name": "Belgium"}],
            "spoken_languages": [{"iso_639_1": "en", "english_name": "English"}],
            "production_companies": [{"name": "Studio"}], "external_ids": {"imdb_id": "tt1"},
            "release_dates": {"results": [{"iso_3166_1": "US", "release_dates": [{"certification": "R"}]},
                                          {"iso_3166_1": "BE", "release_dates": [{"certification": ""}, {"certification": "16"}]}]},
            "credits": {"cast": [{"name": "Ann", "character": "Hero", "profile_path": "/a.jpg"}],
                        "crew": [{"name": "Dee", "job": "Director"}, {"name": "Wri", "job": "Writer"}]},
            "videos": {"results": [
                {"site": "YouTube", "type": "Clip", "key": "clip", "official": True, "iso_639_1": "en", "published_at": "2024"},
                {"site": "YouTube", "type": "Trailer", "key": "fan", "official": False, "iso_639_1": "en", "published_at": "2023"},
                {"site": "YouTube", "type": "Trailer", "key": "old", "official": True, "iso_639_1": "en", "published_at": "2001"},
                {"site": "YouTube", "type": "Trailer", "key": "new", "official": True, "iso_639_1": "en", "published_at": "2002"},
                {"site": "Vimeo", "type": "Trailer", "key": "vim"}]}}


discover_calls = []


async def lst(mt, *a, **k):
    return [item(i, mt) for i in range(100, 140)]


async def disc(mt, **k):
    discover_calls.append(k)
    return await lst(mt)


async def genre_map(mt):
    return {28: "Action", 18: "Drama"}

requests = []


async def status(mt, i):
    return 5 if i == 101 else 1


async def request(mt, i, mode):
    requests.append((mt, i, mode))
    return 77, None

tmdb.configured = lambda: True
tmdb.full_details = full_details
tmdb.details, tmdb.recommendations, tmdb.similar, tmdb.discover = details, lst, lst, disc
tmdb.genre_map = genre_map


async def ping():
    return True
tmdb.ping = jellyseerr.ping = ping
tmdb.search_multi = lambda q: lst("movie")
jellyseerr.media_status, jellyseerr.request = status, request


async def jf_auth(user, pw):
    return {"alex": "Alex", "sam": "sam", "guest": "Guest"}.get(user) if pw == "pw" else None
jellyfin.authenticate = jf_auth

from backend.services import notify
pushes = []          # (user_id, payload) actually handed to the push service
push_status = {}     # endpoint -> HTTP status the fake push service answers with


def fake_send(sub, payload):
    pushes.append((sub.user_id, payload))
    return push_status.get(sub.endpoint)
notify._send = fake_send

with TestClient(app) as c:
    def as_user(name):
        c.cookies.clear()
        r = c.post("/api/auth/login", json={"username": name, "password": "pw"})
        assert r.status_code == 200, r.text
        return r.json()

    assert c.get("/api/users").status_code == 401, "API must require login"
    assert c.get("/api/health").status_code == 200, "health stays public"
    assert c.post("/api/auth/login", json={"username": "alex", "password": "bad"}).status_code == 401
    assert c.post("/api/auth/login", json={"username": "guest", "password": "pw"}).status_code == 401, "unmapped Jellyfin user rejected"
    assert as_user("alex")["name"] == "Alex"
    assert c.get("/api/auth/me").json()["id"] == 1
    assert c.get("/api/deck", params={"user_id": 2}).status_code == 403, "can't act as partner"
    assert [u["id"] for u in c.get("/api/users").json()] == [1, 2]
    assert c.post("/api/users/1/onboard", json={"likes": [{"tmdb_id": 5, "media_type": "movie"}]}).json()["seeds_added"] == 1

    deck = c.get("/api/deck", params={"user_id": 1}).json()
    assert deck and all(d["tmdb_id"] != 5 for d in deck), "seed must not reappear"
    assert all(d["tmdb_id"] != 101 for d in deck), "available items filtered"
    assert deck[0]["trailer_key"] == "abc"

    t = deck[0]["tmdb_id"]
    assert c.post("/api/swipe", json={"user_id": 1, "tmdb_id": t, "media_type": "movie", "action": "like"}).json() == {"matched": False}
    # alex turns on notifications on two devices; one of them has since been uninstalled
    assert len(c.get("/api/push/key").json()["public_key"]) == 87, "raw P-256 point, base64url"
    assert notify.vapid().sign({"sub": notify.VAPID_SUBJECT, "aud": "https://fcm.googleapis.com"})["Authorization"].startswith("vapid t=")
    for ep in ("https://push.example/a", "https://push.example/gone"):
        assert c.post("/api/push/subscribe", json={"endpoint": ep, "keys": {"p256dh": "k", "auth": "a"}}).json() == {"ok": True}
    assert c.post("/api/push/subscribe", json={"endpoint": "http://insecure", "keys": {"p256dh": "k", "auth": "a"}}).status_code == 422
    push_status["https://push.example/gone"] = 410
    as_user("sam")
    deck2 = c.get("/api/deck", params={"user_id": 2}).json()
    assert any(d["tmdb_id"] == t for d in deck2), "partner-liked item should be in deck"
    r = c.post("/api/swipe", json={"user_id": 2, "tmdb_id": t, "media_type": "movie", "action": "superlike"}).json()
    assert r["matched"] and r["match_details"]["jellyseerr_request_id"] == 77, r
    assert requests == [("movie", t, "all")]

    ms = c.get("/api/matches").json()
    assert len(ms) == 1 and ms[0]["display_status"] == "Requested"
    assert c.get("/api/matches/unseen").json() == [], "the one who completed the match saw it already"
    import time as _t
    for _ in range(50):  # the push is fire-and-forget
        if len(pushes) >= 2: break
        _t.sleep(0.05)
    assert [p[0] for p in pushes] == [1, 1] and pushes[0][1]["body"].lower().startswith("sam said yes"), pushes
    from backend.database import SessionLocal
    from backend.models import PushSubscription
    from sqlalchemy import select
    import asyncio as _a
    async def _eps():
        async with SessionLocal() as db:
            return [s.endpoint for s in (await db.scalars(select(PushSubscription))).all()]
    for _ in range(50):
        if _a.run(_eps()) == ["https://push.example/a"]: break
        _t.sleep(0.05)
    assert _a.run(_eps()) == ["https://push.example/a"], "410 Gone subscription is dropped"
    assert c.post("/api/push/test").status_code == 502, "sam has no devices"

    as_user("alex")
    unseen = c.get("/api/matches/unseen").json()
    assert [m["media"]["tmdb_id"] for m in unseen] == [t], "partner gets the match on next visit"
    assert c.post(f"/api/matches/{unseen[0]['id']}/seen").json() == {"ok": True}
    assert c.get("/api/matches/unseen").json() == []
    assert c.post("/api/push/test").json() == {"sent": 1}
    assert c.post("/api/push/unsubscribe", json={"endpoint": "https://push.example/a"}).json() == {"ok": True}
    as_user("sam")
    assert c.get("/api/matches/unseen").json() == [], "marking seen for one partner keeps the other's state"
    as_user("alex")
    w_before = c.get("/api/profile/1/stats").json()["top_genres"]
    c.post("/api/swipe", json={"user_id": 1, "tmdb_id": 120, "media_type": "movie", "action": "superlike"})
    assert c.post("/api/swipe/undo", params={"user_id": 1}).json()["undone"] == "superlike"
    assert c.get("/api/profile/1/stats").json()["top_genres"] == w_before, "undo must roll back weights"

    # "skip for now": hidden from the deck, no taste change, back once MAYBE_RETURN has passed
    from backend.services import recommender as rec
    m_id = next(d["tmdb_id"] for d in c.get("/api/deck", params={"user_id": 1, "limit": 50, "media_type": "movie"}).json())
    assert c.post("/api/swipe", json={"user_id": 1, "tmdb_id": m_id, "media_type": "movie", "action": "maybe"}).json() == {"matched": False}
    assert c.get("/api/profile/1/stats").json()["top_genres"] == w_before, "maybe must not change taste"
    ids = lambda: {(d["tmdb_id"], d["media_type"]) for d in c.get("/api/deck", params={"user_id": 1, "limit": 50, "media_type": "movie"}).json()}
    assert (m_id, "movie") not in ids(), "maybe hides the title for now"
    rec.MAYBE_RETURN = timedelta(seconds=-60)  # as if the wait is over
    assert (m_id, "movie") in ids(), "maybe title comes back"
    rec.MAYBE_RETURN = timedelta(days=3)

    c.post("/api/settings", json={"auto_request_enabled": False, "tv_request_mode": "first_season"})
    s = c.get("/api/settings").json()
    assert s["auto_request_enabled"] is False and s["tv_request_mode"] == "first_season"

    for u, name in ((1, "alex"), (2, "sam")):
        as_user(name)
        assert c.post("/api/swipe", json={"user_id": u, "tmdb_id": 130, "media_type": "movie", "action": "like"}).status_code == 200
    m = [x for x in c.get("/api/matches").json() if x["media"]["tmdb_id"] == 130][0]
    assert m["can_retry"] and m["display_status"] == "Auto-request paused"
    assert c.post(f"/api/matches/{m['id']}/retry-request").json()["display_status"] == "Requested"
    as_user("alex")
    # Deck filters: stored with types intact, applied locally and passed to TMDB discover
    f = {"min_year": 2005, "min_rating": 6.0, "languages": ["en"], "exclude_genres": ["Drama"]}
    s = c.post("/api/settings", json=f).json()
    assert {k: s[k] for k in f} == f and s["tv_request_mode"] == "first_season", s
    deck = c.get("/api/deck", params={"user_id": 1, "limit": 50}).json()
    assert isinstance(deck, list) and deck, deck
    for d in deck:
        assert int(d["year"]) >= 2005 and "Drama" not in d["genres"] and d["tmdb_id"] % 10 != 3, d
    discover_calls.clear()
    c.post("/api/settings", json={"min_year": 2030})  # nothing local passes -> forces replenish
    c.get("/api/deck", params={"user_id": 1})
    assert any(k.get("first_air_date.gte") == "2030-01-01" for k in discover_calls), "tv uses first_air_date"
    p = next(k for k in discover_calls if "primary_release_date.gte" in k)
    assert p["primary_release_date.gte"] == "2030-01-01" and p["with_original_language"] == "en" and p["vote_average.gte"] == 6.0, p
    assert "18" in p.get("without_genres", ""), p
    # details sheet: facts, cast, rating by country preference, trailers ranked official > newest, fan/clip last
    info = c.get("/api/title/movie/120").json()
    assert info["countries"] == ["Belgium"] and info["people"] == ["Dee"] and info["runtime"] == 154, info
    assert info["rating"] == {"value": "16", "country": "BE"} and info["cast"][0]["character"] == "Hero", info
    assert info["trailers"] == ["new", "old", "fan", "clip"], info["trailers"]
    assert info["imdb_url"] == "https://www.imdb.com/title/tt1/" and info["original_title"] is None, info
    assert c.get("/api/title/person/1").status_code == 404
    assert c.get("/api/health").json()["database"] is True
    c.post("/api/auth/logout")
    assert c.get("/api/auth/me").status_code == 401
    print("OK")
