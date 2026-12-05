import logging

import httpx

from backend import database as cfg

log = logging.getLogger("matcharr.jellyseerr")

UNKNOWN, PENDING, PROCESSING, PARTIAL, AVAILABLE = 1, 2, 3, 4, 5
STATUS_TEXT = {
    UNKNOWN: "Not Requested",
    PENDING: "Requested",
    PROCESSING: "Processing",
    PARTIAL: "Partially Available",
    AVAILABLE: "Available",
}

_client: httpx.AsyncClient | None = None


def configured() -> bool:
    return bool(cfg.JELLYSEERR_URL and cfg.JELLYSEERR_API_KEY)


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            base_url=f"{cfg.JELLYSEERR_URL}/api/v1",
            headers={"X-Api-Key": cfg.JELLYSEERR_API_KEY, "Accept": "application/json"},
            timeout=8.0,
        )
    return _client


async def close():
    if _client is not None:
        await _client.aclose()


async def ping() -> bool:
    if not configured():
        return False
    try:
        r = await client().get("/status")
        return r.status_code == 200
    except httpx.HTTPError as e:
        log.warning("Jellyseerr unreachable: %s", e)
        return False


async def media_status(media_type: str, tmdb_id: int) -> int | None:
    """Jellyseerr mediaInfo.status (1 when unknown to Jellyseerr); None if Jellyseerr is unreachable."""
    if not configured():
        return None
    try:
        r = await client().get(f"/{media_type}/{tmdb_id}")
        if r.status_code == 404:
            return UNKNOWN
        r.raise_for_status()
        info = r.json().get("mediaInfo") or {}
        return info.get("status") or UNKNOWN
    except (httpx.HTTPError, ValueError) as e:
        log.warning("Jellyseerr status %s/%s failed: %s", media_type, tmdb_id, e)
        return None


async def request(media_type: str, tmdb_id: int, tv_mode: str) -> tuple[int | None, str | None]:
    """POST /request. Returns (request_id, error)."""
    if not configured():
        return None, "Jellyseerr not configured"
    body: dict = {"mediaType": media_type, "mediaId": tmdb_id}
    if media_type == "tv":
        body["seasons"] = [1] if tv_mode == "first_season" else "all"
    try:
        r = await client().post("/request", json=body)
        if r.status_code >= 400:
            try:
                msg = r.json().get("message") or r.text
            except ValueError:
                msg = r.text
            return None, f"HTTP {r.status_code}: {msg[:200]}"
        return r.json().get("id"), None
    except (httpx.HTTPError, ValueError) as e:
        return None, str(e) or type(e).__name__
