# Matcharr

Tinder for your watchlist. A self-hosted web app (installable PWA) for two partners to swipe on movies & TV shows. When you both like the same title it's a **Match** — and it's requested on **Jellyseerr** automatically (→ Sonarr/Radarr).

- Swipe right = Like, left = Nope, up = Super-Like, down = Seen, ↺ = Undo (arrow keys / `Z` on desktop)
- When your partner completes a match while you're away, you get a notification (turn it on in Settings, or from the match screen) and the match screen greets you next time you open the app. Notifications need Matcharr served over HTTPS; on iPhone/iPad add it to the Home Screen first
- Not sure yet? **Skip for now** (clock button / `S`) takes a title out of your deck without affecting your taste profile; it comes back after 3 days
- Joint recommendation engine (TMDB) learns from both partners' swipes and seed favorites
- Deck filters: release year, minimum rating, original language, country of origin, hidden genres
- Library-aware: titles already Available/Processing in Jellyseerr are hidden (toggle in Settings)
- Sign in with your existing **Jellyfin** accounts
- Works on phone and desktop; single Docker container (FastAPI + SQLite + React), `amd64` and `arm64`

**Requirements:** Jellyfin (for login), Jellyseerr (for requests) and a free TMDB API key.

## Quick start

```bash
mkdir matcharr && cd matcharr
curl -O https://raw.githubusercontent.com/maxke24/matcharr/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/maxke24/matcharr/main/.env.example
nano .env                 # fill in your URLs, usernames and keys (see below)
docker compose up -d
```

Open `http://<server-ip>:8085` and sign in with one of the two Jellyfin accounts from `.env`.

**Update:** `docker compose pull && docker compose up -d`. Your data lives in `./data` (SQLite).

**Build from source** instead of pulling the image: clone this repo, `cp .env.example .env`, then
`docker compose up -d --build`.

## 1. Get a free TMDB API key

1. Create an account at <https://www.themoviedb.org/signup>.
2. Go to **Settings → API** (<https://www.themoviedb.org/settings/api>) and request a **Developer** key (free, personal use).
3. Copy the **API Key (v3 auth)** into `TMDB_API_KEY`.
   Or use the **API Read Access Token** in `TMDB_READ_ACCESS_TOKEN` instead (it takes precedence).

## 2. Find the Jellyseerr API key

In Jellyseerr: **Settings → General → API Key**. Copy it into `JELLYSEERR_API_KEY`.

Requests made with the API key are created as the Jellyseerr admin user, so they are auto-approved
(if your setup requires approval, they appear under *Requests* as normal).

## 3. Point it at Jellyfin and Jellyseerr

Simplest: use addresses the Matcharr container can reach, e.g. `JELLYFIN_URL=http://192.168.1.10:8096` and
`JELLYSEERR_URL=http://192.168.1.10:5055`.

Prefer container names (`http://jellyseerr:5055`)? Both containers must share a Docker network. Uncomment the
`networks` lines in `docker-compose.yml` and set the name to Jellyseerr's network:

```bash
docker network ls                                  # find the network Jellyseerr is on
docker inspect jellyseerr -f '{{json .NetworkSettings.Networks}}'
```

- If Jellyseerr is already on a network, use that network's name instead of `media_network`.
- Otherwise create one and attach Jellyseerr to it:

  ```bash
  docker network create media_network
  docker network connect media_network jellyseerr
  ```

Check **Settings → Connections** in the app (or `GET /api/health`) to confirm TMDB and Jellyseerr are connected.

## 4. Install on Android (PWA)

1. Open `http://<server>:8085` in **Chrome** on your phone.
2. Tap **⋮ → Add to Home screen** (or **Install app**).
3. Launch it from the home screen — it runs full-screen like a native app.

> Chrome only offers the full *install* experience (and service worker) on **HTTPS** or `localhost`.
> Over plain LAN HTTP, "Add to Home screen" still creates a shortcut, but for the standalone app put it
> behind your reverse proxy with TLS (Nginx Proxy Manager, Caddy, Traefik, Tailscale serve, …).

## Login

Everything except the app shell and `/api/health` requires a login. Partners sign in with their **Jellyfin**
username and password (checked against `JELLYFIN_URL`; passwords are never stored). Only the two Jellyfin accounts
set in `USER_1_JELLYFIN_USER` / `USER_2_JELLYFIN_USER` get in; anyone else is rejected even with valid Jellyfin
credentials. 5 failed attempts from one IP lock login for 15 minutes. Sessions are an HttpOnly cookie
(marked `Secure` automatically when served over HTTPS / `X-Forwarded-Proto: https`).

## Configuration

| Variable | Default | Description |
|---|---|---|
| `USER_1_NAME` / `USER_2_NAME` | `Partner A` / `Partner B` | Profile names (updated on every start) |
| `JELLYFIN_URL` | — | Jellyfin server used for login (required) |
| `USER_1_JELLYFIN_USER` / `USER_2_JELLYFIN_USER` | display names | The only Jellyfin accounts allowed to sign in, mapped to profile 1 / 2 (case-insensitive) |
| `SESSION_DAYS` | `90` | How long a login stays valid |
| `SECRET_KEY` | auto | Signs session cookies; auto-generated in `data/secret_key` if unset. Change/delete it to log everyone out |
| `TMDB_API_KEY` / `TMDB_READ_ACCESS_TOKEN` | — | TMDB credentials (one required) |
| `JELLYSEERR_URL` / `JELLYSEERR_API_KEY` | — | Jellyseerr connection |
| `AUTO_REQUEST_ENABLED` | `true` | Initial value of the *Auto-request* toggle |
| `TV_REQUEST_MODE` | `all` | Initial value: `all` seasons or `first_season` |
| `DATABASE_URL` | `sqlite+aiosqlite:////app/data/matcharr.db` | SQLite location (persisted in `./data`) |
| `VAPID_SUBJECT` | `mailto:matcharr@users.noreply.github.com` | Contact sent to push services with match notifications (`mailto:` or bare `https://host`) |
| `VAPID_PRIVATE_KEY_FILE` | `data/vapid_private.pem` | Web Push signing key; generated on first start. Replacing it means everyone turns notifications on again |

Runtime settings live in the **Settings** tab and are stored in the database (env values are only defaults):
Auto-request, TV request mode, Hide partner dislikes, Include library items, and the **deck filters**
(released after year, minimum TMDB rating, original languages, origin countries, hidden genres).
Filters are shared by both partners so you keep swiping the same pool and can still match.

## How recommendations work

- **Onboarding:** each partner picks 3–5 favorites (and optional dislikes) in the **Taste** tab. Seeds add +3.0 to
  their genres and +2.0 to their top keywords, and drive TMDB `/recommendations` + `/similar`.
- **Swipes** update weights: Super-Like +2.5/+1.5, Like +1.0/+0.75, Dislike −1.2/−1.0 (genres/top-5 keywords), Skip 0.
- **Deck score** = `0.6·Affinity(you) + 0.4·Affinity(partner) + jittered boost (1.5–3.0) if partner liked it`.
  Partner-liked titles fill at most half the deck. When fewer than 20 unseen candidates remain, new ones are pulled
  from seeded TMDB recommendations and genre-weighted `/discover` (`vote_count ≥ 150`, `vote_average ≥ 6.5`
  or your minimum rating). Deck filters are passed to `/discover` and applied to every candidate.
- **Matches** are requested once: Jellyseerr's `mediaInfo.status` is checked first, so nothing already
  requested/available is re-requested. Failed or paused requests show a **Retry Request** button.

## Development

```bash
# backend (from repo root)
python -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
set -a; . ./.env; set +a; export DATABASE_URL=sqlite+aiosqlite:///./data/matcharr.db
.venv/bin/uvicorn backend.main:app --reload

# frontend (proxies /api to :8000)
cd frontend && npm install && npm run dev

# backend self-check (TMDB/Jellyseerr stubbed)
.venv/bin/python -m backend.test_flow
```

API docs: `http://localhost:8000/docs`.

## License

[MIT](LICENSE)
