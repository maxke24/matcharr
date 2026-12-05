import logging

import httpx

from backend import database as cfg

log = logging.getLogger("matcharr.tmdb")

BASE = "https://api.themoviedb.org/3"
IMG = "https://image.tmdb.org/t/p"

_client: httpx.AsyncClient | None = None
_genres: dict[str, dict[int, str]] = {}


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        headers = {"Accept": "application/json"}
        params = {}
        if cfg.TMDB_READ_ACCESS_TOKEN:
            headers["Authorization"] = f"Bearer {cfg.TMDB_READ_ACCESS_TOKEN}"
        else:
            params["api_key"] = cfg.TMDB_API_KEY
        _client = httpx.AsyncClient(base_url=BASE, headers=headers, params=params, timeout=10.0)
    return _client


async def close():
    if _client is not None:
        await _client.aclose()


def configured() -> bool:
    return bool(cfg.TMDB_API_KEY or cfg.TMDB_READ_ACCESS_TOKEN)


def poster_url(path: str | None) -> str | None:
    return f"{IMG}/w500{path}" if path else None


def backdrop_url(path: str | None) -> str | None:
    return f"{IMG}/w780{path}" if path else None


async def _get(path: str, **params) -> dict | None:
    if not configured():
        return None
    try:
        r = await client().get(path, params=params)
        r.raise_for_status()
        return r.json()
    except (httpx.HTTPError, ValueError) as e:
        log.warning("TMDB %s failed: %s", path, e)
        return None


async def ping() -> bool:
    return await _get("/configuration") is not None


async def genre_map(media_type: str) -> dict[int, str]:
    if media_type not in _genres:
        data = await _get(f"/genre/{media_type}/list")
        if data is None:
            return {}
        _genres[media_type] = {g["id"]: g["name"] for g in data.get("genres", [])}
    return _genres[media_type]


_config: dict[str, list] = {}


async def config_list(kind: str) -> list[dict]:
    """TMDB /configuration/languages|countries, cached for the process lifetime."""
    if kind not in _config:
        data = await _get(f"/configuration/{kind}")
        if data is None:
            return []
        _config[kind] = data
    return _config[kind]


async def search_multi(query: str) -> list[dict]:
    data = await _get("/search/multi", query=query, include_adult="false")
    return [r for r in (data or {}).get("results", []) if r.get("media_type") in ("movie", "tv")]


async def details(media_type: str, tmdb_id: int) -> dict | None:
    return await _get(f"/{media_type}/{tmdb_id}", append_to_response="keywords,videos,credits", include_video_language="en,null")


async def full_details(media_type: str, tmdb_id: int) -> dict | None:
    """Everything the details sheet shows: credits, age ratings, external ids, all videos."""
    ratings = "release_dates" if media_type == "movie" else "content_ratings"
    return await _get(f"/{media_type}/{tmdb_id}", append_to_response=f"credits,videos,{ratings},external_ids",
                      include_video_language="en,null")


def profile_url(path: str | None) -> str | None:
    return f"{IMG}/w185{path}" if path else None


async def recommendations(media_type: str, tmdb_id: int, page: int = 1) -> list[dict]:
    data = await _get(f"/{media_type}/{tmdb_id}/recommendations", page=page)
    return (data or {}).get("results", [])


async def similar(media_type: str, tmdb_id: int, page: int = 1) -> list[dict]:
    data = await _get(f"/{media_type}/{tmdb_id}/similar", page=page)
    return (data or {}).get("results", [])


async def discover(media_type: str, **params) -> list[dict]:
    data = await _get(f"/discover/{media_type}", **params)
    return (data or {}).get("results", [])


def keywords_of(d: dict) -> list[dict]:
    kw = d.get("keywords") or {}
    return [{"id": k["id"], "name": k["name"]} for k in kw.get("keywords", kw.get("results", []))]


VIDEO_TYPE_RANK = {"Trailer": 0, "Teaser": 1, "Clip": 2, "Featurette": 3}


def trailers_of(d: dict, limit: int = 6) -> list[str]:
    """YouTube keys, best first: trailers before teasers/clips, official first, English or original
    language first, newest first. Several, so the player can fall back when one is blocked."""
    orig = d.get("original_language")
    vids = [v for v in (d.get("videos") or {}).get("results", []) if v.get("site") == "YouTube" and v.get("key")]
    vids.sort(key=lambda v: v.get("published_at") or "", reverse=True)
    # an unofficial (often fan-made) trailer ranks after an official teaser but before clips
    vids.sort(key=lambda v: (VIDEO_TYPE_RANK.get(v.get("type"), 4) + (1.5 if v.get("official") is False else 0),
                             v.get("iso_639_1") not in ("en", orig, None)))
    return [v["key"] for v in vids[:limit]]


def trailer_of(d: dict) -> str | None:
    keys = trailers_of(d, 1)
    return keys[0] if keys else None


RATING_COUNTRIES = ("BE", "NL", "GB", "US")  # first one with a rating wins


def _rating(by_country: dict[str, list[str]]) -> dict | None:
    for cc in RATING_COUNTRIES:
        vals = [v for v in by_country.get(cc, []) if v]
        if vals:
            return {"value": vals[0], "country": cc}
    return None


def info_of(d: dict, media_type: str) -> dict:
    """Details-sheet facts from a full_details() response."""
    credits = d.get("credits") or {}
    cast = [{"name": c["name"], "character": c.get("character") or None, "profile_url": profile_url(c.get("profile_path"))}
            for c in credits.get("cast", [])[:12]]
    if media_type == "movie":
        people = [c["name"] for c in credits.get("crew", []) if c.get("job") == "Director"]
        runtime = d.get("runtime") or None
        rating = _rating({r["iso_3166_1"]: [x.get("certification") for x in r.get("release_dates", [])]
                          for r in (d.get("release_dates") or {}).get("results", [])})
        companies = [c["name"] for c in d.get("production_companies", [])][:3]
        title, original = d.get("title"), d.get("original_title")
    else:
        people = [c["name"] for c in d.get("created_by", [])]
        rt = d.get("episode_run_time") or []
        runtime = (rt[0] if rt else (d.get("last_episode_to_air") or {}).get("runtime")) or None
        rating = _rating({r["iso_3166_1"]: [r.get("rating")] for r in (d.get("content_ratings") or {}).get("results", [])})
        companies = [n["name"] for n in d.get("networks", [])][:3]
        title, original = d.get("name"), d.get("original_name")
    spoken = {l.get("iso_639_1"): l.get("english_name") or l.get("name") for l in d.get("spoken_languages", [])}
    imdb = (d.get("external_ids") or {}).get("imdb_id") or d.get("imdb_id")
    return {
        "tagline": d.get("tagline") or None,
        "status": d.get("status") or None,
        "original_title": original if original and original != title else None,
        "original_language": spoken.get(d.get("original_language")) or d.get("original_language"),
        "languages": [n for n in spoken.values() if n],
        "countries": [c["name"] for c in d.get("production_countries", [])] or d.get("origin_country", []),
        "release_date": d.get("release_date") or d.get("first_air_date") or None,
        "last_air_date": d.get("last_air_date") if media_type == "tv" else None,
        "runtime": runtime,
        "number_of_seasons": d.get("number_of_seasons"),
        "number_of_episodes": d.get("number_of_episodes"),
        "people": people,
        "people_role": "Directed by" if media_type == "movie" else "Created by",
        "companies": companies,
        "rating": rating,
        "cast": cast,
        "imdb_url": f"https://www.imdb.com/title/{imdb}/" if imdb else None,
        "tmdb_url": f"https://www.themoviedb.org/{media_type}/{d.get('id')}",
        "trailers": trailers_of(d),
    }
