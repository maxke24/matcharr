"""Optional ntfy push when a match happens, so the partner hears about it with the app closed.

Configure NTFY_URL (e.g. https://ntfy.sh or your own server) plus a topic per partner
(NTFY_TOPIC_1 / NTFY_TOPIC_2). NTFY_TOKEN is sent as a bearer token if set; APP_URL makes
the notification open Matcharr when tapped. Nothing is sent when unconfigured.
"""
import asyncio
import base64
import logging
import os

import httpx

log = logging.getLogger("matcharr.notify")

NTFY_URL = os.getenv("NTFY_URL", "").rstrip("/")
NTFY_TOKEN = os.getenv("NTFY_TOKEN", "")
TOPICS = {1: os.getenv("NTFY_TOPIC_1", ""), 2: os.getenv("NTFY_TOPIC_2", "")}
APP_URL = os.getenv("APP_URL", "").rstrip("/")


_tasks: set[asyncio.Task] = set()


def _header(v: str) -> str:
    # ntfy reads header values as latin-1; RFC 2047 encoding keeps accented titles intact
    return v if v.isascii() else f"=?UTF-8?B?{base64.b64encode(v.encode()).decode()}?="


def match_later(*args) -> None:
    """Fire and forget: swiping never waits on the push."""
    t = asyncio.create_task(match(*args))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


def configured(user_id: int) -> bool:
    return bool(NTFY_URL and TOPICS.get(user_id))


async def match(to_user: int, partner_name: str, title: str, poster_url: str | None) -> None:
    if not configured(to_user):
        return
    headers = {"Title": "It's a match", "Tags": "popcorn"}
    if APP_URL:
        headers["Click"] = f"{APP_URL}/#matches"
    if poster_url:
        headers["Attach"] = poster_url
    if NTFY_TOKEN:
        headers["Authorization"] = f"Bearer {NTFY_TOKEN}"
    body = f"{partner_name} said yes to {title} too."
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.post(f"{NTFY_URL}/{TOPICS[to_user]}", content=body.encode(),
                             headers={k: _header(v) for k, v in headers.items()})
            r.raise_for_status()
    except Exception as e:  # a failed push must never break swiping
        log.warning("ntfy push failed: %s", e)
