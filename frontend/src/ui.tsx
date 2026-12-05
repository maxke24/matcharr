import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { Card, User } from "./api";

/* ---------- Icons (inline SVG, lucide-style) ---------- */
const PATHS = {
  heart: <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  star: <path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />,
  eye: (<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>),
  undo: (<><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-15-6.7L3 13" /></>),
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  sparkles: (<><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.8 1.7L21.5 18l-1.7.8L19 20.5l-.8-1.7L16.5 18l1.7-.8z" /></>),
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  play: <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" />,
  search: (<><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>),
  refresh: (<><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></>),
  logout: (<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>),
  film: (<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 3v18M17 3v18M3 8h4M3 12h18M3 16h4M17 8h4M17 16h4" /></>),
  info: (<><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>),
  check: <path d="M20 6 9 17l-5-5" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  bell: (<><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>),
};
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "w-5 h-5", filled, style }: { name: IconName; className?: string; filled?: boolean; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} fill={filled ? "currentColor" : "none"} stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}

/* ---------- People ---------- */
// Partners use the same person slots as "Who watched what": user 1 = slot 1, user 2 = slot 2.
export const slot = (id: number) => `--p${((id - 1) % 6) + 1}`;
export const personVar = (id: number) => ({ "--c": `var(${slot(id)})` }) as React.CSSProperties;

/* ---------- Brand ---------- */
// Wordmark plus two strokes, one per partner (sibling of whowatched's six-stroke mark).
export function Logo({ className = "text-2xl" }: { className?: string }) {
  return (
    <div className={`inline-flex flex-col gap-[0.25em] font-display font-extrabold leading-[0.9] ${className}`}>
      <span>Matcharr</span>
      <span className="flex gap-[3px]" aria-hidden>
        <i className="block w-[0.6em] h-[0.16em] rounded-[1px] bg-p1" />
        <i className="block w-[0.6em] h-[0.16em] rounded-[1px] bg-p2" />
      </span>
    </div>
  );
}

export function Avatar({ u, className = "w-9 h-9 text-sm" }: { u: Pick<User, "id" | "name">; className?: string }) {
  return (
    <span className={`${className} shrink-0 rounded-full grid place-items-center font-bold text-white`} style={{ background: `rgb(var(${slot(u.id)}))` }}>
      {u.name[0]?.toUpperCase()}
    </span>
  );
}

/* ---------- Controls ---------- */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex p-[3px] gap-0.5 rounded-ctl bg-surface border border-ink/20">
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)}
          aria-pressed={value === k} className={`px-3.5 py-1.5 rounded-[4px] text-sm font-medium transition-colors ${value === k ? "bg-high text-ink" : "text-ink-2 hover:text-ink"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Poster({ card, className = "" }: { card: Pick<Card, "poster_url" | "title">; className?: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative"} overflow-hidden bg-raised ${className}`}>
      {card.poster_url ? (
        <img src={card.poster_url} alt={card.title} loading="lazy" draggable={false} onLoad={() => setLoaded(true)}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${loaded ? "opacity-100" : "opacity-0"}`} />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-ink-3"><Icon name="film" className="w-1/3 h-1/3" /></div>
      )}
      {card.poster_url && !loaded && <div className="absolute inset-0 shimmer" />}
    </div>
  );
}

export function Badge({ status, className = "" }: { status: string; className?: string }) {
  const color: Record<string, string> = {
    Available: "bg-night/80 text-[#7ee081]",
    "Partially Available": "bg-night/80 text-[#7ee081]",
    Processing: "bg-night/80 text-[#fbb315]",
    Requested: "bg-night/80 text-paper",
    "Request failed": "bg-night/80 text-[#ff8a8a]",
  };
  // status chips sit on posters, so they keep a fixed dark ground in both themes
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold backdrop-blur ${color[status] ?? "bg-night/80 text-paper"} ${className}`}>
      {status}
    </span>
  );
}

/* ---------- Overlays ---------- */
export function Sheet({ onClose, children, className = "" }: { onClose: () => void; children: React.ReactNode; className?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-night/60 backdrop-blur-[2px] animate-[fadein_.2s]" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal
        className={`relative w-full ${/max-w-/.test(className) ? "" : "sm:max-w-lg"} max-h-[92vh] overflow-y-auto rounded-t-card sm:rounded-card bg-surface shadow-lift animate-[sheet_.3s_cubic-bezier(.2,.9,.3,1)] pb-[env(safe-area-inset-bottom)] ${className}`}>
        <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 w-9 h-9 grid place-items-center rounded-full bg-night/60 text-paper backdrop-blur hover:bg-night/85">
          <Icon name="x" className="w-4 h-4" />
        </button>
        {children}
      </div>
    </div>
  );
}

/* ---------- Trailer player ---------- */
// YouTube IFrame API, so we hear about unplayable videos (removed, embedding off, or blocked by
// YouTube Restricted Mode, e.g. a DNS filter's Safe Search) and can move on to the next trailer.
type YTPlayer = { destroy: () => void; loadVideoById: (id: string) => void };
type YTNamespace = { Player: new (el: HTMLElement, o: object) => YTPlayer };
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }
let ytApi: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  ytApi ??= new Promise<YTNamespace>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT!); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { ytApi = null; reject(new Error("YouTube API blocked")); };
    document.head.append(s);
  });
  return ytApi;
}

export function TrailerModal({ card, onClose }: { card: Card; onClose: () => void }) {
  const [keys, setKeys] = useState<string[]>(card.trailer_key ? [card.trailer_key] : []);
  const [i, setI] = useState(0);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [apiDown, setApiDown] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const iRef = useRef(i);
  iRef.current = i;

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  // ranked alternatives from the details endpoint; keep the one already playing first
  useEffect(() => {
    api.title(card.media_type, card.tmdb_id)
      .then((info) => setKeys((cur) => [...cur, ...info.trailers.filter((t) => !cur.includes(t))]))
      .catch(() => {});
  }, [card.media_type, card.tmdb_id]);

  const key = keys[i];
  const allFailed = keys.length > 0 && keys.every((k) => failed.has(k));

  useEffect(() => {
    if (!key || player.current || !host.current) return;
    let gone = false;
    loadYouTubeApi().then((YT) => {
      if (gone || !host.current) return;
      player.current = new YT.Player(host.current, {
        host: "https://www.youtube-nocookie.com", videoId: key, width: "100%", height: "100%",
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: {
          onError: () => {
            const bad = keysRef.current[iRef.current];
            setFailed((f) => new Set(f).add(bad));
            const next = keysRef.current.findIndex((k, j) => j > iRef.current && k !== bad);
            if (next >= 0) setI(next);
          },
        },
      });
    }).catch(() => setApiDown(true));
    return () => { gone = true; };
  }, [key]);
  useEffect(() => { if (player.current && key) player.current.loadVideoById(key); }, [key]);
  useEffect(() => () => player.current?.destroy(), []);

  const watchUrl = key ? `https://www.youtube.com/watch?v=${key}` : null;
  return (
    <div className="fixed inset-0 z-[60] bg-night/95 text-paper flex flex-col items-center justify-center p-4 animate-[fadein_.2s]" onClick={onClose}>
      <div className="w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <h2 className="font-display font-bold text-2xl leading-none truncate">{card.title}</h2>
          {keys.length > 1 && !allFailed && <span className="text-sm text-paper/60 tabular-nums shrink-0">Trailer {i + 1} of {keys.length}</span>}
        </div>
        <div className="relative w-full aspect-video rounded-card overflow-hidden bg-black shadow-lift">
          {!key && <p className="absolute inset-0 grid place-items-center text-paper/70 p-6 text-center">No trailer found for this title.</p>}
          {key && apiDown && (
            <iframe className="absolute inset-0 w-full h-full" src={`https://www.youtube-nocookie.com/embed/${key}?autoplay=1&playsinline=1&rel=0`}
              title="Trailer" allow="autoplay; encrypted-media; fullscreen" allowFullScreen />
          )}
          {key && !apiDown && <div className="absolute inset-0 [&>iframe]:w-full [&>iframe]:h-full"><div ref={host} /></div>}
          {allFailed && (
            <div className="absolute inset-0 grid place-items-center bg-night p-6 text-center">
              <div className="max-w-md">
                <p className="font-display font-bold text-3xl leading-none">YouTube won't play {keys.length > 1 ? "any of these trailers" : "this trailer"} here</p>
                <p className="text-paper/70 mt-3">The video may be age-restricted. Networks with YouTube Restricted Mode on (for example through a DNS filter's Safe Search) block those.</p>
              </div>
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {keys.length > 1 && !allFailed && (
            <button onClick={() => setI((i + 1) % keys.length)} className="px-4 py-2 rounded-ctl border border-paper/25 font-semibold hover:border-paper/50">
              Try another trailer
            </button>
          )}
          {watchUrl && <a href={watchUrl} target="_blank" rel="noopener" className="px-4 py-2 rounded-ctl border border-paper/25 font-semibold hover:border-paper/50">Open on YouTube ↗</a>}
          <button onClick={onClose} className="ml-auto px-4 py-2 rounded-ctl font-semibold flex items-center gap-2 text-paper/80 hover:text-paper"><Icon name="x" className="w-4 h-4" /> Close</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Toasts ---------- */
export const toast = (msg: string) => window.dispatchEvent(new CustomEvent("matcharr:toast", { detail: msg }));

export function Toaster() {
  const [items, setItems] = useState<{ id: number; msg: string }[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const id = Date.now() + Math.random();
      setItems((xs) => [...xs, { id, msg: (e as CustomEvent<string>).detail }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 3500);
    };
    window.addEventListener("matcharr:toast", on);
    return () => window.removeEventListener("matcharr:toast", on);
  }, []);
  return (
    <div className="fixed top-[calc(env(safe-area-inset-top)+0.75rem)] inset-x-0 z-[70] flex flex-col items-center gap-2 pointer-events-none px-4" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="px-4 py-2.5 rounded-card bg-high border border-ink/20 shadow-lift text-sm animate-[toast_.3s_ease-out] max-w-sm">
          {t.msg}
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="h-full min-h-[50vh] flex flex-col items-center justify-center text-center p-8">
      <Icon name={icon} className="w-9 h-9 mb-3 text-ink-3" />
      <h3 className="font-display font-bold text-3xl leading-none">{title}</h3>
      {body && <p className="text-ink-2 mt-2 max-w-xs">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export const btnPrimary =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-ctl font-semibold bg-ink text-den border border-ink hover:bg-ink/90 active:scale-[.98] transition disabled:bg-transparent disabled:text-ink-3 disabled:border-ink/20 disabled:pointer-events-none";
export const btnGhost =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-ctl font-semibold border border-ink/20 bg-surface hover:border-ink/45 active:scale-[.98] transition";
export const typeLabel = (c: Pick<Card, "media_type">) => (c.media_type === "tv" ? "Series" : "Movie");

/* ---------- Theme (same light/dark pair as "Who watched what") ---------- */
export type ThemePref = "system" | "light" | "dark";
const THEME_KEY = "matcharr-theme";
export const getThemePref = (): ThemePref => (localStorage.getItem(THEME_KEY) as ThemePref) || "system";
export function applyTheme(pref: ThemePref = getThemePref()) {
  const t = pref === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : pref;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "light" ? "#e3e8ee" : "#142030");
}
export function setThemePref(pref: ThemePref) {
  if (pref === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, pref);
  applyTheme(pref);
}
export const btnLike =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-ctl font-semibold bg-me text-white border border-me hover:brightness-110 active:scale-[.98] transition";
