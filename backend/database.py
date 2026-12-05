import os
import secrets
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


def env_bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


USER_1_NAME = os.getenv("USER_1_NAME", "Partner A")
USER_2_NAME = os.getenv("USER_2_NAME", "Partner B")
# Jellyfin account allowed to log in as each profile (case-insensitive); defaults to the display name
USER_1_JELLYFIN_USER = os.getenv("USER_1_JELLYFIN_USER") or USER_1_NAME
USER_2_JELLYFIN_USER = os.getenv("USER_2_JELLYFIN_USER") or USER_2_NAME
JELLYFIN_URL = os.getenv("JELLYFIN_URL", "").rstrip("/")
SESSION_DAYS = int(os.getenv("SESSION_DAYS", "90"))
TMDB_API_KEY = os.getenv("TMDB_API_KEY", "")
TMDB_READ_ACCESS_TOKEN = os.getenv("TMDB_READ_ACCESS_TOKEN", "")
JELLYSEERR_URL = os.getenv("JELLYSEERR_URL", "").rstrip("/")
JELLYSEERR_API_KEY = os.getenv("JELLYSEERR_API_KEY", "")
AUTO_REQUEST_ENABLED = env_bool("AUTO_REQUEST_ENABLED", True)
TV_REQUEST_MODE = os.getenv("TV_REQUEST_MODE", "all")

_default_db = Path(__file__).resolve().parent.parent / "data" / "matcharr.db"
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite+aiosqlite:///{_default_db}")

if DATABASE_URL.startswith("sqlite"):
    Path(DATABASE_URL.split(":///", 1)[1]).parent.mkdir(parents=True, exist_ok=True)

def _secret_key() -> str:
    """SECRET_KEY env, else a random key persisted next to the DB (so sessions survive restarts)."""
    if os.getenv("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    data_dir = Path(DATABASE_URL.split(":///", 1)[1]).parent if DATABASE_URL.startswith("sqlite") else Path(".")
    f = data_dir / "secret_key"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
        f.chmod(0o600)
    return f.read_text().strip()


SECRET_KEY = _secret_key()

engine = create_async_engine(DATABASE_URL)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db():
    async with SessionLocal() as session:
        yield session


__all__ = ["AsyncSession", "SessionLocal", "engine", "get_db"]
