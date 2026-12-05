export type MediaType = "movie" | "tv";
// maybe = "skip for now": leaves the deck without affecting taste, comes back after a few days
export type Action = "like" | "superlike" | "dislike" | "skip" | "maybe";

export interface Card {
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  overview?: string | null;
  poster_url?: string | null;
  backdrop_url?: string | null;
  year?: string | null;
  vote_average?: number | null;
  genres?: string[];
  number_of_seasons?: number | null;
  trailer_key?: string | null;
  jellyseerr_status?: number;
}

export interface User {
  id: number;
  name: string;
  avatar_color: string;
  swipe_count: number;
  match_count: number;
  onboarded: boolean;
}

export interface MatchItem {
  id: number;
  matched_at: string | null;
  jellyseerr_requested: boolean;
  jellyseerr_status_text: string | null;
  display_status: string;
  can_retry: boolean;
  media: Card;
}

export interface Settings {
  auto_request_enabled: boolean;
  tv_request_mode: "all" | "first_season";
  hide_partner_dislikes: boolean;
  include_library_items: boolean;
  min_year: number;
  min_rating: number;
  languages: string[];
  countries: string[];
  exclude_genres: string[];
}

export interface FilterOptions {
  languages: { code: string; name: string }[];
  countries: { code: string; name: string }[];
  genres: string[];
}

export const activeFilters = (s: Settings) =>
  [s.min_year, s.min_rating, s.languages.length, s.countries.length, s.exclude_genres.length].filter(Boolean).length;

export interface Stats {
  top_genres: { id: number; name: string; weight: number }[];
  top_keywords: { id: number; name: string; weight: number }[];
  seeds: { tmdb_id: number; media_type: MediaType; title: string }[];
  counts: Record<Action, number>;
  recent: (Card & { action: Action; created_at: string | null })[];
}

export interface TitleInfo {
  tagline: string | null;
  status: string | null;
  original_title: string | null;
  original_language: string | null;
  languages: string[];
  countries: string[];
  release_date: string | null;
  last_air_date: string | null;
  runtime: number | null;
  number_of_seasons: number | null;
  number_of_episodes: number | null;
  people: string[];
  people_role: string;
  companies: string[];
  rating: { value: string; country: string } | null;
  cast: { name: string; character: string | null; profile_url: string | null }[];
  imdb_url: string | null;
  tmdb_url: string;
  trailers: string[];
}

export interface Health {
  database: boolean;
  tmdb: boolean;
  tmdb_configured: boolean;
  jellyseerr: boolean;
  jellyseerr_configured: boolean;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (res.status === 401 && !path.startsWith("/api/auth/login")) window.dispatchEvent(new Event("matcharr:logout"));
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).detail ?? msg;
    } catch {
      /* not json */
    }
    throw new Error(msg);
  }
  return res.json();
}

const post = <T,>(path: string, body?: unknown) =>
  req<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  me: () => req<User>("/api/auth/me"),
  login: (username: string, password: string) => post<User>("/api/auth/login", { username, password }),
  logout: () => post("/api/auth/logout"),
  deck: (userId: number, mediaType: string, limit = 15) =>
    req<Card[]>(`/api/deck?user_id=${userId}&media_type=${mediaType}&limit=${limit}`),
  swipe: (user_id: number, c: Card, action: Action) =>
    post<{ matched: boolean; match_details?: MatchItem }>("/api/swipe", {
      user_id,
      tmdb_id: c.tmdb_id,
      media_type: c.media_type,
      action,
    }),
  undo: (userId: number) => post<{ undone: Action; card: Card | null }>(`/api/swipe/undo?user_id=${userId}`),
  matches: () => req<MatchItem[]>("/api/matches"),
  pushKey: () => req<{ public_key: string }>("/api/push/key"),
  pushSubscribe: (sub: PushSubscriptionJSON) => post<{ ok: boolean }>("/api/push/subscribe", sub),
  pushUnsubscribe: (endpoint: string) => post<{ ok: boolean }>("/api/push/unsubscribe", { endpoint }),
  pushTest: () => post<{ sent: number }>("/api/push/test"),
  unseenMatches: () => req<MatchItem[]>("/api/matches/unseen"),
  markSeen: (id: number) => post<{ ok: boolean }>(`/api/matches/${id}/seen`),
  retry: (id: number) => post<MatchItem>(`/api/matches/${id}/retry-request`),
  search: (q: string) => req<Card[]>(`/api/search?q=${encodeURIComponent(q)}`),
  onboard: (userId: number, likes: Card[], dislikes: Card[] = []) =>
    post(`/api/users/${userId}/onboard`, {
      likes: likes.map(({ tmdb_id, media_type }) => ({ tmdb_id, media_type })),
      dislikes: dislikes.map(({ tmdb_id, media_type }) => ({ tmdb_id, media_type })),
    }),
  stats: (userId: number) => req<Stats>(`/api/profile/${userId}/stats`),
  settings: () => req<Settings>("/api/settings"),
  saveSettings: (s: Partial<Settings>) => post<Settings>("/api/settings", s),
  health: () => req<Health>("/api/health"),
  users: () => req<User[]>("/api/users"),
  title: (mediaType: MediaType, tmdbId: number) => req<TitleInfo>(`/api/title/${mediaType}/${tmdbId}`),
  filterOptions: () => req<FilterOptions>("/api/filter-options"),
};
