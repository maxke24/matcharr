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
    return await _get(f"/{media_type}/{tmdb_id}", append_to_response="keywords,videos,credits")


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


def trailer_of(d: dict) -> str | None:
    vids = [v for v in (d.get("videos") or {}).get("results", []) if v.get("site") == "YouTube"]
    for kind in ("Trailer", "Teaser"):
        for v in vids:
            if v.get("type") == kind:
                return v["key"]
    return vids[0]["key"] if vids else None
