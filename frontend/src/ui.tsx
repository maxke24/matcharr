import { useEffect, useState } from "react";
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

/* ---------- Brand ---------- */
export function Logo({ className = "text-xl" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2 font-black tracking-tight ${className}`}>
      <span className="grid place-items-center w-[1.6em] h-[1.6em] rounded-[0.5em] bg-gradient-to-br from-rose-500 to-fuchsia-600 shadow-lg shadow-rose-500/30">
        <Icon name="heart" filled className="w-[0.9em] h-[0.9em] text-white" />
      </span>
      <span>Match<span className="text-gradient">arr</span></span>
    </div>
  );
}

export function Avatar({ u, className = "w-9 h-9 text-sm" }: { u: User; className?: string }) {
  return (
    <span className={`${className} shrink-0 rounded-full grid place-items-center font-bold text-white ring-2 ring-white/10`} style={{ background: u.avatar_color }}>
      {u.name[0]?.toUpperCase()}
    </span>
  );
}

/* ---------- Controls ---------- */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex p-1 rounded-full glass">
      {options.map(([k, label]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`px-4 py-1.5 rounded-full text-sm font-semibold transition ${value === k ? "bg-white text-zinc-900 shadow" : "text-zinc-400 hover:text-white"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Poster({ card, className = "" }: { card: Pick<Card, "poster_url" | "title">; className?: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative"} overflow-hidden bg-zinc-800 ${className}`}>
      {card.poster_url ? (
        <img src={card.poster_url} alt={card.title} loading="lazy" draggable={false} onLoad={() => setLoaded(true)}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${loaded ? "opacity-100" : "opacity-0"}`} />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-zinc-600"><Icon name="film" className="w-1/3 h-1/3" /></div>
      )}
      {card.poster_url && !loaded && <div className="absolute inset-0 shimmer" />}
    </div>
  );
}

export function Badge({ status, className = "" }: { status: string; className?: string }) {
  const color: Record<string, string> = {
    Available: "bg-emerald-500/90 text-white",
    "Partially Available": "bg-teal-500/90 text-white",
    Processing: "bg-amber-400/90 text-zinc-900",
    Requested: "bg-indigo-500/90 text-white",
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold backdrop-blur ${color[status] ?? "bg-zinc-700/90 text-zinc-100"} ${className}`}>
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm animate-[fadein_.2s]" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal
        className={`relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-zinc-900 border border-white/10 shadow-2xl animate-[sheet_.3s_cubic-bezier(.2,.9,.3,1)] pb-[env(safe-area-inset-bottom)] ${className}`}>
        <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 w-9 h-9 grid place-items-center rounded-full bg-black/50 backdrop-blur hover:bg-black/70">
          <Icon name="x" className="w-4 h-4" />
        </button>
        {children}
      </div>
    </div>
  );
}

export function TrailerModal({ youtubeKey, onClose }: { youtubeKey: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-4 animate-[fadein_.2s]" onClick={onClose}>
      <div className="w-full aspect-video max-w-4xl">
        <iframe className="w-full h-full rounded-2xl shadow-2xl" src={`https://www.youtube-nocookie.com/embed/${youtubeKey}?autoplay=1`}
          title="Trailer" allow="autoplay; encrypted-media; fullscreen" allowFullScreen />
      </div>
      <button className="mt-6 px-5 py-2.5 rounded-full glass font-semibold flex items-center gap-2"><Icon name="x" className="w-4 h-4" /> Close</button>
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
        <div key={t.id} className="px-4 py-2.5 rounded-2xl bg-zinc-800/95 border border-white/10 shadow-xl backdrop-blur text-sm animate-[toast_.3s_ease-out] max-w-sm">
          {t.msg}
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="h-full min-h-[50vh] flex flex-col items-center justify-center text-center p-8">
      <div className="w-16 h-16 rounded-2xl glass grid place-items-center mb-4 text-rose-400"><Icon name={icon} className="w-8 h-8" /></div>
      <h3 className="text-lg font-bold">{title}</h3>
      {body && <p className="text-sm text-zinc-400 mt-1 max-w-xs">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export const btnPrimary =
  "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full font-semibold text-white bg-gradient-to-r from-rose-500 to-fuchsia-600 shadow-lg shadow-rose-500/25 hover:brightness-110 active:scale-[.97] transition disabled:opacity-50 disabled:pointer-events-none";
export const btnGhost = "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full font-semibold glass hover:bg-white/10 active:scale-[.97] transition";
export const typeLabel = (c: Pick<Card, "media_type">) => (c.media_type === "tv" ? "Series" : "Movie");
