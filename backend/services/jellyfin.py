import logging

import httpx

from backend import database as cfg

log = logging.getLogger("matcharr.jellyfin")

AUTH_HEADER = 'MediaBrowser Client="Matcharr", Device="Web", DeviceId="matcharr", Version="1.0"'


def configured() -> bool:
    return bool(cfg.JELLYFIN_URL)


async def authenticate(username: str, password: str) -> str | None:
    """Check credentials against Jellyfin. Returns the canonical Jellyfin username, or None if rejected.
    Raises httpx.HTTPError if Jellyfin is unreachable."""
    async with httpx.AsyncClient(base_url=cfg.JELLYFIN_URL, timeout=10.0) as c:
        r = await c.post("/Users/AuthenticateByName", json={"Username": username, "Pw": password},
                         headers={"Authorization": AUTH_HEADER})
        if r.status_code in (401, 403):
            return None
        r.raise_for_status()
        data = r.json()
        # We only needed the credential check: end the Jellyfin session so it doesn't pile up under Devices.
        try:
            await c.post("/Sessions/Logout", headers={"Authorization": f'{AUTH_HEADER}, Token="{data["AccessToken"]}"'})
        except httpx.HTTPError as e:
            log.info("Jellyfin logout failed (harmless): %s", e)
        return data["User"]["Name"]
