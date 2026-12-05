# Software Design Specification: CoupleMatcharr
**Self-Hosted Couple Watchlist & Jellyseerr Auto-Requester**

---

## 1. Project Overview
**CoupleMatcharr** is a lightweight, self-hosted **Progressive Web App (PWA)** designed for two partners to independently swipe (**Like**, **Dislike**, **Super-Like**, or **Skip**) on movies and TV shows on their Android phones. The system maintains individual taste profiles, synthesizes a combined recommendation feed tailored to both users' preferences, detects mutual likes (**Matches**), and automatically submits matched titles to a self-hosted **Jellyseerr** instance for download via Sonarr/Radarr.

### Core Goals
1. **Android PWA First:** Installable via Chrome (*"Add to Home Screen"*) with full-screen standalone display, touch-gesture swipe cards, dark mode UI, and responsive mobile layout.
2. **Two-Profile Architecture:** Frictionless profile selection/switching between Partner A and Partner B without heavy authentication overhead (local profile switcher with optional PIN).
3. **Adaptive Joint Recommendation Engine:** Learns from both partners' Likes, Dislikes, and initial seed preferences to rank candidate media from TMDB.
4. **Library-Aware Deck:** Filters out or clearly badges titles already available or requested in Jellyseerr/Jellyfin so users do not waste swipes on media they already own.
5. **Automated Jellyseerr Integration:** Automatically triggers a media request via the Jellyseerr API the moment both users swipe "Like" or "Super-Like" on the same title.

---

## 2. Recommended Tech Stack
* **Backend:** Python 3.11+ with **FastAPI**, **SQLAlchemy** (async with `aiosqlite`), and **HTTPX** (async HTTP client for TMDB & Jellyseerr APIs).
* **Database:** **SQLite** (persisted via Docker volume at `/app/data/matcharr.db`).
* **Frontend:** **React + Vite + TypeScript + Tailwind CSS** (compiled into static assets and served directly by FastAPI, eliminating CORS issues and keeping deployment to a single container).
* **PWA Assets:** Valid `manifest.json`, service worker (`sw.js`), and app icons so Android Chrome treats it as an installable native app.
* **Deployment:** **Docker** & **Docker Compose**, configured to join an existing external Docker network alongside Jellyseerr.

---

## 3. System Architecture & Data Flow

```text
[Android PWA (Partner A & B)]
        │
        ▼ (REST JSON over HTTP/HTTPS)
[FastAPI Backend + Static Frontend]
   ├──► [SQLite DB] (Profiles, Swipes, Taste Weights, Matches, Media Cache)
   ├──► [TMDB API v3] (Discovery, Recommendations, Similar, Keywords, Genres)
   └──► [Jellyseerr API v1] (Check Library Status & POST /api/v1/request on Match)
```

---

## 4. Database Schema (SQLite)

### Table: `users`
* `id`: `INTEGER PRIMARY KEY` (`1` or `2`)
* `name`: `TEXT NOT NULL` (Configurable via `.env` or initial setup screen, e.g., `USER_1_NAME`, `USER_2_NAME`)
* `avatar_color`: `TEXT NOT NULL`
* `created_at`: `DATETIME DEFAULT CURRENT_TIMESTAMP`

### Table: `media_cache`
Caches TMDB metadata locally to minimize API calls and keep swiping instantaneous.
* `tmdb_id`: `INTEGER NOT NULL`
* `media_type`: `TEXT NOT NULL` (`"movie"` or `"tv"`)
* `title`: `TEXT NOT NULL`
* `overview`: `TEXT`
* `poster_path`: `TEXT`
* `backdrop_path`: `TEXT`
* `release_date`: `TEXT`
* `vote_average`: `REAL`
* `vote_count`: `INTEGER`
* `genres_json`: `TEXT` (JSON array of `{id, name}`)
* `keywords_json`: `TEXT` (JSON array of `{id, name}`)
* `number_of_seasons`: `INTEGER` (nullable, for TV)
* `jellyseerr_status`: `INTEGER DEFAULT 0` (`1=Unknown/Available to Request`, `2=Pending`, `3=Processing`, `4=Partially Available`, `5=Available`)
* `updated_at`: `DATETIME`
* **PRIMARY KEY:** `(tmdb_id, media_type)`

### Table: `swipes`
* `id`: `INTEGER PRIMARY KEY AUTOINCREMENT`
* `user_id`: `INTEGER NOT NULL REFERENCES users(id)`
* `tmdb_id`: `INTEGER NOT NULL`
* `media_type`: `TEXT NOT NULL` (`"movie"` or `"tv"`)
* `action`: `TEXT NOT NULL` (`"like"`, `"superlike"`, `"dislike"`, `"skip"`)
* `created_at`: `DATETIME DEFAULT CURRENT_TIMESTAMP`
* **UNIQUE CONSTRAINT:** `(user_id, tmdb_id, media_type)`

### Table: `taste_weights`
Tracks dynamic preference weights per user.
* `user_id`: `INTEGER NOT NULL REFERENCES users(id)`
* `feature_type`: `TEXT NOT NULL` (`"genre"`, `"keyword"`, `"seed_title"`)
* `feature_id`: `INTEGER NOT NULL`
* `feature_name`: `TEXT NOT NULL`
* `weight`: `REAL DEFAULT 0.0`
* **PRIMARY KEY:** `(user_id, feature_type, feature_id)`

### Table: `matches`
* `id`: `INTEGER PRIMARY KEY AUTOINCREMENT`
* `tmdb_id`: `INTEGER NOT NULL`
* `media_type`: `TEXT NOT NULL`
* `matched_at`: `DATETIME DEFAULT CURRENT_TIMESTAMP`
* `jellyseerr_requested`: `BOOLEAN DEFAULT FALSE`
* `jellyseerr_request_id`: `INTEGER` (nullable)
* `jellyseerr_status_text`: `TEXT` (e.g., `"Requested"`, `"Already Available"`, `"Failed: <reason>"`)
* **UNIQUE CONSTRAINT:** `(tmdb_id, media_type)`

### Table: `settings`
Key-value store for runtime preferences configurable via the UI.
* `key`: `TEXT PRIMARY KEY`
* `value`: `TEXT NOT NULL`

---

## 5. Recommendation & Scoring Algorithm

### A. Cold-Start Onboarding (Seed Selection)
On first launch, each user selects 3–5 favorite shows/movies (via a quick TMDB search bar) plus optional dislikes.
* Each seed title grants `+3.0` weight to its associated TMDB **genres** and `+2.0` weight to its top **keywords**, and seeds candidate pools via TMDB's `/recommendations` and `/similar` endpoints.

### B. Candidate Pool Generation (Background / On-Demand Replenishment)
When a user's unswiped queue drops below 20 items, the backend fetches candidates from three sources:
1. **Partner Priority Queue (50% of deck):** Titles that the *other* partner has already swiped `"like"` or `"superlike"` on, which the current user has not yet seen. *(Crucial for fast matches without making it obvious which ones the partner already liked.)*
2. **TMDB Seeded Recommendations (30% of deck):** Calls `/movie/{id}/recommendations` and `/tv/{id}/recommendations` using both users' highest-rated/liked titles.
3. **Weighted TMDB Discover (20% of deck):** Calls `/discover/movie` and `/discover/tv` filtered by top-weighted genres (`with_genres`), excluding heavily disliked genres (`without_genres`), `vote_count.gte=150`, and `vote_average.gte=6.5`.

### C. Taste Weight Updates on Every Swipe
* **`superlike`**: `+2.5` to all genres, `+1.5` to top 5 keywords of the title.
* **`like`**: `+1.0` to all genres, `+0.75` to top 5 keywords.
* **`dislike`**: `-1.2` to all genres, `-1.0` to top 5 keywords.
* **`skip`** (already seen / neutral): `0.0` weight change; marks item as seen so it does not reappear.

### D. Joint Ranking Score
Candidates are scored for the active user using a combined affinity formula:

$$\text{Score}(\text{item}) = 0.6 \times \text{Affinity}(\text{CurrentUser}, \text{item}) + 0.4 \times \text{Affinity}(\text{Partner}, \text{item}) + \text{PartnerLikedBoost}$$

* **`Affinity(User, item)`:** Sum of the user's `taste_weights` matching the item's genres and keywords, normalized by feature count.
* **`PartnerLikedBoost`:** Add a randomized jittered boost (`+1.5` to `+3.0`) if the partner already liked the item so matches happen naturally without making every card a guaranteed match.
* **Filtering Rules:**
  * Exclude any `(tmdb_id, media_type)` already swiped by `CurrentUser`.
  * Exclude items where `Partner` swiped `"dislike"` (configurable toggle in settings: *"Hide items partner already rejected"*, default `true`).
  * Exclude items already `Available` (`status == 5`) or `Processing` (`status == 3`) in Jellyseerr (unless user toggles *"Include library items"*).

---

## 6. External API Integrations

### 1. TMDB API v3
* **Auth:** Bearer token (`TMDB_READ_ACCESS_TOKEN`) or query parameter `api_key` (`TMDB_API_KEY`).
* **Endpoints Used:**
  * `GET /search/multi` — Onboarding seed search & manual lookup
  * `GET /{media_type}/{id}?append_to_response=keywords,videos,credits` — Fetch full metadata, trailer YouTube key, cast, and keywords
  * `GET /{media_type}/{id}/recommendations` — Seeded recommendations
  * `GET /discover/{media_type}` — Genre-weighted discovery
* **Images:** Construct poster URLs via `https://image.tmdb.org/t/p/w500{poster_path}` and backdrops via `https://image.tmdb.org/t/p/w780{backdrop_path}`.

### 2. Jellyseerr API v1
* **Base URL:** `JELLYSEERR_URL` (e.g., `http://jellyseerr:5055`)
* **Auth Header:** `X-Api-Key: <JELLYSEERR_API_KEY>`
* **Check Media Status:**
  * `GET /api/v1/movie/{tmdbId}` or `GET /api/v1/tv/{tmdbId}`
  * Inspect `mediaInfo.status`:
    * `1` = Unknown (not in library / not requested)
    * `2` = Pending
    * `3` = Processing
    * `4` = Partially Available
    * `5` = Available
* **Auto-Request on Match:**
  * Triggered automatically when both `User 1` and `User 2` have `action IN ('like', 'superlike')` for the same `(tmdb_id, media_type)` and `AUTO_REQUEST_ENABLED=true`.
  * **Endpoint:** `POST /api/v1/request`
  * **Payload (Movie):**
    ```json
    {
      "mediaType": "movie",
      "mediaId": 12345
    }
    ```
  * **Payload (TV Show):**
    ```json
    {
      "mediaType": "tv",
      "mediaId": 67890,
      "seasons": "all"
    }
    ```
    *(Note: Support configurable `TV_REQUEST_MODE="all" | "first_season"` in settings so users can choose whether to request all seasons or Season 1 first.)*
  * **Idempotency:** Before calling `POST /api/v1/request`, verify `mediaInfo.status` is `1` (or `null`) so duplicate requests are never sent.

---

## 7. Backend API Endpoints (FastAPI)

* `GET /api/health` — Returns health status of SQLite DB, TMDB connection, and Jellyseerr connection.
* `GET /api/users` — Lists the two user profiles along with swipe counts and match counts.
* `POST /api/users/{user_id}/onboard` — Accepts seed `tmdb_id`s and updates initial `taste_weights`.
* `GET /api/deck?user_id={id}&media_type={all|movie|tv}&limit=15` — Returns ranked, library-checked swipe cards.
* `POST /api/swipe` — Body: `{user_id, tmdb_id, media_type, action}`.
  * Records swipe, updates `taste_weights`, checks if partner also liked.
  * If matched: creates `matches` record, triggers Jellyseerr `POST /api/v1/request`, and returns `{matched: true, match_details: {...}}` so the UI immediately triggers a celebration modal.
* `POST /api/swipe/undo?user_id={id}` — Reverts the user's most recent swipe and rolls back its weight delta.
* `GET /api/matches` — Lists all mutual matches with poster, overview, matched timestamp, and live Jellyseerr request/availability status.
* `POST /api/matches/{match_id}/retry-request` — Manually re-triggers Jellyseerr request if it initially failed or auto-request was paused.
* `GET /api/profile/{user_id}/stats` — Returns top liked genres, top keywords, and recent swipe history.
* `GET /api/settings` & `POST /api/settings` — Runtime toggles (`auto_request_enabled`, `tv_request_mode`: `"all"` vs `"first_season"`, `hide_partner_dislikes`, `include_library_items`).

---

## 8. Frontend UX & PWA Requirements

1. **Profile Gate / Quick Switcher:**
   * Clean landing screen with two large tap targets (*"Who's swiping?"* — Partner A / Partner B) saved to `localStorage` with a top-bar switcher for quick handoffs.
2. **Swipe Deck View (Main Screen):**
   * Full-height card stack with smooth touch drag gestures:
     * **Swipe Right:** Like
     * **Swipe Left:** Dislike
     * **Swipe Up:** Super-Like
     * **Bottom Action Buttons:** Dislike (`X`), Undo (`↺`), Skip/Seen (`👁`), Super-Like (`★`), Like (`♥`).
   * Card displays: High-res poster, Title, Release Year, Media Type badge (`TV` / `MOVIE`), Season count (for TV), TMDB Rating, Top 3 Genres, expandable synopsis, and a **"Watch Trailer"** button (opens embedded YouTube player modal via TMDB `videos` endpoint).
   * Filter pill bar at top: `All` | `TV Shows` | `Movies`.
3. **Match Celebration Overlay:**
   * When `POST /api/swipe` returns `matched: true`, display an animated celebration modal: *"It's a Match! Requested on Jellyseerr"* showing the poster and live request status badge.
4. **Matches Tab:**
   * Responsive grid/list of matched movies and shows displaying real-time Jellyseerr status badges (`Requested`, `Processing`, `Available`, or `Retry Request`).
5. **Taste Profile & Onboarding Tab:**
   * Search bar to add favorite shows/movies anytime to boost recommendations, visual progress bars showing top liked genres, and a recent swipes history list.
6. **Settings Tab:**
   * Toggle switches for Auto-Request, TV Request Mode (`All Seasons` vs `Season 1 Only`), Hide Partner Dislikes, and Jellyseerr/TMDB connection status indicators.
7. **PWA Configuration:**
   * `manifest.json` with `"display": "standalone"`, `"orientation": "portrait"`, theme color `#0f172a` (Slate 900).
   * Proper `<meta name="mobile-web-app-capable" content="yes">`, `<meta name="apple-mobile-web-app-capable" content="yes">`, and `<meta name="theme-color">` tags.

---

## 9. Deployment & Configuration

### Environment Variables (`.env.example`)
```env
USER_1_NAME=Alex
USER_2_NAME=Sam
TMDB_API_KEY=your_tmdb_v3_api_key_here
JELLYSEERR_URL=http://jellyseerr:5055
JELLYSEERR_API_KEY=your_jellyseerr_api_key_here
AUTO_REQUEST_ENABLED=true
TV_REQUEST_MODE=all
DATABASE_URL=sqlite+aiosqlite:////app/data/matcharr.db
```

### `docker-compose.yml`
```yaml
services:
  couple-matcharr:
    build: .
    container_name: couple-matcharr
    restart: unless-stopped
    ports:
      - "8085:8000"
    env_file:
      - .env
    volumes:
      - ./data:/app/data
    networks:
      - default
      - media_network # External network shared with Jellyseerr

networks:
  media_network:
    external: true
```

---

## 10. Implementation Instructions for the AI Agent
1. Generate the complete project directory structure:
   * `backend/` (`main.py`, `database.py`, `models.py`, `schemas.py`, `services/tmdb.py`, `services/jellyseerr.py`, `services/recommender.py`, `requirements.txt`)
   * `frontend/` (`package.json`, `vite.config.ts`, `tailwind.config.js`, `index.html`, `public/manifest.json`, `public/sw.js`, `src/...`)
   * `Dockerfile`
   * `docker-compose.yml`
   * `.env.example`
   * `README.md`
2. Use a **multi-stage `Dockerfile`**:
   * **Stage 1 (`node:20-alpine`):** Builds the React/Vite/Tailwind frontend into `dist/`.
   * **Stage 2 (`python:3.11-slim`):** Installs Python dependencies, copies `backend/` and the compiled frontend `dist/`, and runs `uvicorn backend.main:app --host 0.0.0.0 --port 8000` serving both `/api/*` and the SPA static files.
3. Ensure all TMDB and Jellyseerr HTTP calls include proper error handling, timeouts, and graceful fallbacks if Jellyseerr is temporarily unreachable.
4. Include a clear `README.md` covering:
   * Obtaining a free TMDB API key
   * Finding the Jellyseerr API key
   * Connecting to the existing Jellyseerr Docker network
   * Installing the PWA on Android Chrome via *"Add to Home Screen"*