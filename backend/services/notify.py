"""Web Push: tell the partner about a match even when Matcharr isn't open.

Needs the app to be served over HTTPS (browsers only allow push there). VAPID keys are
generated on first start and kept next to the database (data/vapid_private.pem), like the
session secret; set VAPID_PRIVATE_KEY_FILE to use your own.
"""
import asyncio
import base64
import json
import logging
import os
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid02
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select

from backend import database as cfg
from backend.database import SessionLocal
from backend.models import PushSubscription

log = logging.getLogger("matcharr.push")

# "sub" claim push services may use to contact the operator: a mailto: address or a bare https://host
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:matcharr@users.noreply.github.com")


def _key_file() -> Path:
    if os.getenv("VAPID_PRIVATE_KEY_FILE"):
        return Path(os.environ["VAPID_PRIVATE_KEY_FILE"])
    data = Path(cfg.DATABASE_URL.split(":///", 1)[1]).parent if cfg.DATABASE_URL.startswith("sqlite") else Path(".")
    return data / "vapid_private.pem"


def _load_vapid() -> Vapid02:
    f = _key_file()
    if not f.exists():
        v = Vapid02()
        v.generate_keys()
        v.save_key(str(f))
        f.chmod(0o600)
    return Vapid02.from_file(str(f))


_vapid: Vapid02 | None = None


def vapid() -> Vapid02:
    global _vapid
    if _vapid is None:
        _vapid = _load_vapid()
    return _vapid


def public_key() -> str:
    """applicationServerKey for PushManager.subscribe: the raw P-256 point, base64url."""
    raw = vapid().public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _send(sub: PushSubscription, payload: dict) -> int | None:
    """Blocking send; returns an HTTP status when the push service rejected the subscription."""
    try:
        webpush({"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
                data=json.dumps(payload), vapid_private_key=vapid(),
                vapid_claims={"sub": VAPID_SUBJECT}, ttl=24 * 3600, timeout=10)
    except WebPushException as e:
        status = e.response.status_code if e.response is not None else None
        log.warning("push to user %s failed (%s): %s", sub.user_id, status, e)
        return status
    except Exception as e:
        log.warning("push to user %s failed: %s", sub.user_id, e)
    return None


async def send(user_id: int, payload: dict) -> int:
    """Push to every device the user turned notifications on for. Returns how many were delivered."""
    async with SessionLocal() as db:
        subs = (await db.scalars(select(PushSubscription).where(PushSubscription.user_id == user_id))).all()
        sent, gone = 0, []
        for s in subs:
            status = await asyncio.to_thread(_send, s, payload)
            if status in (404, 410):  # unsubscribed or expired: forget it
                gone.append(s.id)
            elif status is None:
                sent += 1
        if gone:
            await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
            await db.commit()
        return sent


_tasks: set[asyncio.Task] = set()


def match_later(to_user: int, partner_name: str, title: str, poster_url: str | None, match_id: int) -> None:
    """Fire and forget: swiping never waits on push services."""
    payload = {"title": "It's a match", "body": f"{partner_name} said yes to {title} too.",
               "url": "/#matches", "tag": f"match-{match_id}", "image": poster_url}
    t = asyncio.create_task(send(to_user, payload))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
