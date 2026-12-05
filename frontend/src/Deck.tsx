import { useCallback, useEffect, useRef, useState } from "react";
import { Action, activeFilters, api, Card, MatchItem } from "./api";
import { Badge, btnGhost, btnPrimary, Empty, Icon, IconName, Poster, Segmented, Sheet, toast, TrailerModal, typeLabel } from "./ui";

const FILTERS = [["all", "All"], ["movie", "Movies"], ["tv", "Series"]] as const;
type Filter = (typeof FILTERS)[number][0];
const THRESHOLD = 100;
const LIBRARY_BADGE: Record<number, string> = { 2: "Requested", 3: "Processing", 4: "Partially Available", 5: "Available" };
const KEYS: Record<string, Action> = { ArrowLeft: "dislike", ArrowRight: "like", ArrowUp: "superlike", ArrowDown: "skip" };
const key = (c: Card) => `${c.media_type}${c.tmdb_id}`;

export default function Deck({ userId, onMatch, onOpenMatches, onOpenFilters }: {
  userId: number; onMatch: () => void; onOpenMatches: () => void; onOpenFilters: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [match, setMatch] = useState<MatchItem | null>(null);
  const [trailer, setTrailer] = useState<string | null>(null);
  const [details, setDetails] = useState<Card | null>(null);
  const [fly, setFly] = useState<{ x: number; y: number } | null>(null);
  const fetching = useRef(false);
  const [nFilters, setNFilters] = useState(0);
  useEffect(() => {
    api.settings().then((s) => setNFilters(activeFilters(s))).catch(() => {});
  }, []);

  const load = useCallback(
    async (reset = false) => {
      if (fetching.current) return;
      fetching.current = true;
      setLoading(true);
      try {
        const next = await api.deck(userId, filter);
        setCards((prev) => {
          const base = reset ? [] : prev;
          const seen = new Set(base.map(key));
          return [...base, ...next.filter((c) => !seen.has(key(c)))];
        });
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        fetching.current = false;
        setLoading(false);
      }
    },
    [userId, filter]
  );

  useEffect(() => {
    setCards([]);
    fetching.current = false;
    load(true);
  }, [load]);

  useEffect(() => {
    if (cards.length > 0 && cards.length < 5) load();
  }, [cards.length, load]);

  const act = async (action: Action) => {
    const top = cards[0];
    if (!top || fly) return;
    navigator.vibrate?.(action === "superlike" ? [10, 40, 10] : 8);
    const dir = { like: [1, 0], dislike: [-1, 0], superlike: [0, -1], skip: [0, 1] }[action];
    setFly({ x: dir[0] * 700, y: dir[1] * 900 });
    setDetails(null);
    setTimeout(() => {
      setCards((c) => c.slice(1));
      setFly(null);
    }, 280);
    try {
      const r = await api.swipe(userId, top, action);
      if (r.matched && r.match_details) {
        navigator.vibrate?.([20, 60, 20, 60, 40]);
        setMatch(r.match_details);
        onMatch();
      }
    } catch (e) {
      toast(`Couldn't save swipe: ${(e as Error).message}`);
    }
  };

  const undo = async () => {
    try {
      const r = await api.undo(userId);
      if (r.card) {
        setCards((c) => [r.card!, ...c.filter((x) => key(x) !== key(r.card!))]);
        toast(`Brought back “${r.card.title}”`);
      }
    } catch (e) {
      toast((e as Error).message);
    }
  };

  // Keyboard shortcuts (desktop)
  const actRef = useRef(act);
  actRef.current = act;
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const topRef = useRef<Card | undefined>();
  topRef.current = cards[0];
  const blocked = !!(match || trailer || details);
  useEffect(() => {
    if (blocked) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea") || e.metaKey || e.ctrlKey) return;
      if (KEYS[e.key]) { e.preventDefault(); actRef.current(KEYS[e.key]); }
      else if (e.key === "z" || e.key === "Backspace") undoRef.current();
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (topRef.current) setDetails(topRef.current); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [blocked]);

  const top = cards[0];
  const ambient = top?.backdrop_url ?? top?.poster_url;

  return (
    <div className="relative flex flex-col h-full overflow-hidden">
      {/* Ambient backdrop of the current card */}
      {ambient && (
        <div key={ambient} className="absolute inset-0 -z-10 animate-[fadein_.8s]">
          <img src={ambient} alt="" className="w-full h-full object-cover scale-125 blur-3xl opacity-30" />
          <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 via-zinc-950/70 to-zinc-950" />
        </div>
      )}

      <div className="flex justify-center items-center gap-2 pt-2 pb-3 md:pt-6">
        <Segmented value={filter} options={FILTERS} onChange={setFilter} />
        <button onClick={onOpenFilters} aria-label="Deck filters" title="Deck filters"
          className={`relative w-11 h-11 grid place-items-center rounded-full glass hover:bg-white/10 transition ${nFilters ? "text-rose-300" : "text-zinc-400"}`}>
          <Icon name="sliders" className="w-5 h-5" />
          {nFilters > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 grid place-items-center rounded-full bg-rose-500 text-white text-[10px] font-bold">{nFilters}</span>}
        </button>
      </div>

      <div className="relative flex-1 min-h-0 w-full max-w-[440px] mx-auto px-4">
        <div className="relative h-full max-h-[700px]">
          {cards.length === 0 &&
            (loading ? (
              <div className="absolute inset-0 rounded-3xl shimmer flex items-end p-6">
                <span className="text-zinc-300 font-medium">Finding something you'll both love…</span>
              </div>
            ) : (
              <div className="absolute inset-0 rounded-3xl glass">
                <Empty icon="film" title={error ? "Something went wrong" : "You're all caught up"}
                  body={error ?? (nFilters ? "Nothing left that fits your filters. Try loosening them." : "No more recommendations right now. Check back later or tune your taste profile.")}
                  action={<div className="flex gap-2 justify-center">
                    <button onClick={() => load(true)} className={btnGhost}><Icon name="refresh" className="w-4 h-4" /> Refresh</button>
                    {nFilters > 0 && <button onClick={onOpenFilters} className={btnPrimary}><Icon name="sliders" className="w-4 h-4" /> Filters</button>}
                  </div>} />
              </div>
            ))}
          {cards.slice(0, 3).reverse().map((c, i, arr) => {
            const isTop = i === arr.length - 1;
            return (
              <SwipeCard key={key(c)} card={c} isTop={isTop} depth={arr.length - 1 - i} fly={isTop ? fly : null}
                onSwipe={act} onDetails={() => setDetails(c)} onTrailer={() => setTrailer(c.trailer_key!)} />
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-center gap-3 sm:gap-4 pt-4 pb-4">
        <RoundBtn label="Undo (Z)" icon="undo" onClick={undo} size="sm" color="text-amber-400" />
        <RoundBtn label="Nope (←)" icon="x" onClick={() => act("dislike")} size="lg" color="text-rose-500" glow="hover:shadow-rose-500/40" />
        <RoundBtn label="Super-like (↑)" icon="star" onClick={() => act("superlike")} size="md" color="text-sky-400" glow="hover:shadow-sky-400/40" filled />
        <RoundBtn label="Like (→)" icon="heart" onClick={() => act("like")} size="lg" color="text-emerald-400" glow="hover:shadow-emerald-400/40" filled />
        <RoundBtn label="Seen / Skip (↓)" icon="eye" onClick={() => act("skip")} size="sm" color="text-zinc-300" />
      </div>
      <div className="hidden md:flex justify-center gap-4 pb-5 text-xs text-zinc-500">
        {[["←", "Nope"], ["→", "Like"], ["↑", "Super"], ["↓", "Seen"], ["Z", "Undo"], ["Space", "Details"]].map(([k, l]) => (
          <span key={k}><kbd className="px-1.5 py-0.5 rounded-md bg-white/10 text-zinc-300 font-sans">{k}</kbd> {l}</span>
        ))}
      </div>

      {details && (
        <DetailsSheet card={details} onClose={() => setDetails(null)} onTrailer={() => setTrailer(details.trailer_key!)}
          onAct={details === top ? act : undefined} />
      )}
      {match && <MatchModal match={match} onClose={() => setMatch(null)} onOpenMatches={() => { setMatch(null); onOpenMatches(); }} />}
      {trailer && <TrailerModal youtubeKey={trailer} onClose={() => setTrailer(null)} />}
    </div>
  );
}

function RoundBtn(props: { label: string; icon: IconName; onClick: () => void; size: "sm" | "md" | "lg"; color: string; glow?: string; filled?: boolean }) {
  const size = { sm: "w-11 h-11", md: "w-14 h-14", lg: "w-16 h-16" }[props.size];
  const icon = { sm: "w-5 h-5", md: "w-6 h-6", lg: "w-7 h-7" }[props.size];
  return (
    <button aria-label={props.label} title={props.label} onClick={props.onClick}
      className={`${size} ${props.color} ${props.glow ?? ""} rounded-full glass shadow-lg grid place-items-center transition hover:-translate-y-0.5 hover:bg-white/10 hover:shadow-xl active:scale-90`}>
      <Icon name={props.icon} filled={props.filled} className={icon} />
    </button>
  );
}

function SwipeCard(props: {
  card: Card; isTop: boolean; depth: number; fly: { x: number; y: number } | null;
  onSwipe: (a: Action) => void; onDetails: () => void; onTrailer: () => void;
}) {
  const { card: c, isTop, depth, fly } = props;
  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const start = useRef<{ x: number; y: number } | null>(null);

  const onDown = (e: React.PointerEvent) => {
    if (!isTop || (e.target as HTMLElement).closest("button")) return;
    start.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ x: 0, y: 0, active: true });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y, active: true });
  };
  const onUp = () => {
    if (!start.current) return;
    start.current = null;
    const { x, y } = drag;
    setDrag({ x: 0, y: 0, active: false });
    const vertical = Math.abs(y) > Math.abs(x);
    if (vertical && y < -THRESHOLD * 1.2) props.onSwipe("superlike");
    else if (vertical && y > THRESHOLD * 1.2) props.onSwipe("skip");
    else if (x > THRESHOLD) props.onSwipe("like");
    else if (x < -THRESHOLD) props.onSwipe("dislike");
    else if (Math.abs(x) < 6 && Math.abs(y) < 6) props.onDetails();
  };

  const x = fly?.x ?? drag.x;
  const y = fly?.y ?? drag.y;
  const vertical = Math.abs(y) > Math.abs(x);
  const style: React.CSSProperties = isTop
    ? { transform: `translate(${x}px, ${y}px) rotate(${x / 16}deg)`, transition: drag.active ? "none" : "transform .3s cubic-bezier(.2,.8,.3,1)" }
    : { transform: `scale(${1 - depth * 0.05}) translateY(${depth * 14}px)`, transition: "transform .3s", filter: `brightness(${1 - depth * 0.25})` };
  const library = c.jellyseerr_status ? LIBRARY_BADGE[c.jellyseerr_status] : undefined;

  return (
    <div className={`absolute inset-0 rounded-3xl overflow-hidden bg-zinc-900 shadow-2xl shadow-black/60 ring-1 ring-white/10 select-none touch-none ${isTop ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={style} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <Poster card={c} className="absolute inset-0" />

      {isTop && (
        <>
          <Stamp show={x > 20 && !vertical} amount={x} className="left-6 top-10 -rotate-12 border-emerald-400 text-emerald-400">LIKE</Stamp>
          <Stamp show={x < -20 && !vertical} amount={-x} className="right-6 top-10 rotate-12 border-rose-500 text-rose-500">NOPE</Stamp>
          <Stamp show={y < -20 && vertical} amount={-y} className="left-1/2 -translate-x-1/2 top-1/3 border-sky-400 text-sky-400">SUPER</Stamp>
          <Stamp show={y > 20 && vertical} amount={y} className="left-1/2 -translate-x-1/2 top-1/4 border-zinc-300 text-zinc-300">SEEN</Stamp>
        </>
      )}

      <div className="absolute top-4 left-4 right-4 flex gap-2">
        <span className="px-2.5 py-1 rounded-full bg-black/50 backdrop-blur text-[11px] font-bold tracking-wider uppercase">{typeLabel(c)}</span>
        {library && <Badge status={library} className="px-2.5 py-1" />}
        <button onClick={props.onDetails} aria-label="Details" className="ml-auto w-8 h-8 grid place-items-center rounded-full bg-black/50 backdrop-blur hover:bg-black/70">
          <Icon name="info" className="w-4 h-4" />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 p-5 pt-32 bg-gradient-to-t from-black via-black/75 to-transparent">
        <h2 className="text-3xl font-black leading-[1.05] tracking-tight drop-shadow">{c.title}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-sm text-zinc-300 font-medium">
          {c.vote_average ? <span className="flex items-center gap-1 text-amber-400"><Icon name="star" filled className="w-3.5 h-3.5" />{c.vote_average.toFixed(1)}</span> : null}
          {c.year && <span>{c.year}</span>}
          {c.number_of_seasons ? <span>{c.number_of_seasons} season{c.number_of_seasons > 1 ? "s" : ""}</span> : null}
        </div>
        {!!c.genres?.length && (
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {c.genres.slice(0, 3).map((g) => <span key={g} className="px-2.5 py-0.5 rounded-full bg-white/15 backdrop-blur text-xs font-medium">{g}</span>)}
          </div>
        )}
        {c.overview && <p className="mt-3 text-sm text-zinc-300 line-clamp-2 leading-relaxed">{c.overview}</p>}
        {c.trailer_key && (
          <button onClick={props.onTrailer} className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-zinc-900 text-sm font-bold hover:bg-zinc-200 transition">
            <Icon name="play" className="w-4 h-4" /> Trailer
          </button>
        )}
      </div>
    </div>
  );
}

function Stamp(props: { show: boolean; amount: number; className: string; children: string }) {
  if (!props.show) return null;
  const t = Math.min(1, props.amount / THRESHOLD);
  return (
    <div className={`absolute z-10 border-[5px] rounded-xl px-4 py-1 text-4xl font-black tracking-widest bg-black/20 backdrop-blur-sm ${props.className}`}
      style={{ opacity: t, scale: String(0.8 + t * 0.2) }}>
      {props.children}
    </div>
  );
}

export function DetailsSheet({ card: c, onClose, onTrailer, onAct, footer }: {
  card: Card; onClose: () => void; onTrailer: () => void; onAct?: (a: Action) => void; footer?: React.ReactNode;
}) {
  const library = c.jellyseerr_status ? LIBRARY_BADGE[c.jellyseerr_status] : undefined;
  return (
    <Sheet onClose={onClose}>
      <div className="relative h-56 sm:h-64">
        {c.backdrop_url ? <img src={c.backdrop_url} alt="" className="w-full h-full object-cover" /> : <Poster card={c} className="w-full h-full" />}
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/30 to-transparent" />
      </div>
      <div className="px-6 pb-6 -mt-16 relative">
        <div className="flex gap-4 items-end">
          <Poster card={c} className="w-24 aspect-[2/3] rounded-xl shadow-2xl ring-1 ring-white/10 shrink-0" />
          <div className="min-w-0 pb-1">
            <div className="text-xs font-bold uppercase tracking-wider text-rose-400">{typeLabel(c)}</div>
            <h2 className="text-2xl font-black leading-tight">{c.title}</h2>
            <div className="flex flex-wrap items-center gap-x-3 text-sm text-zinc-400 mt-1">
              {c.vote_average ? <span className="flex items-center gap-1 text-amber-400"><Icon name="star" filled className="w-3.5 h-3.5" />{c.vote_average.toFixed(1)}</span> : null}
              {c.year && <span>{c.year}</span>}
              {c.number_of_seasons ? <span>{c.number_of_seasons} season{c.number_of_seasons > 1 ? "s" : ""}</span> : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-4">
          {library && <Badge status={library} />}
          {c.genres?.map((g) => <span key={g} className="px-2.5 py-0.5 rounded-full bg-white/10 text-xs font-medium">{g}</span>)}
        </div>
        {c.overview && <p className="mt-4 text-zinc-300 leading-relaxed">{c.overview}</p>}
        <div className="flex flex-wrap gap-2 mt-6">
          {c.trailer_key && <button onClick={onTrailer} className={btnGhost}><Icon name="play" className="w-4 h-4" /> Watch trailer</button>}
          {onAct && (
            <>
              <button onClick={() => onAct("dislike")} className={`${btnGhost} text-rose-400`}><Icon name="x" className="w-4 h-4" /> Nope</button>
              <button onClick={() => onAct("like")} className={btnPrimary}><Icon name="heart" filled className="w-4 h-4" /> Like</button>
            </>
          )}
          {footer}
        </div>
      </div>
    </Sheet>
  );
}

function MatchModal({ match, onClose, onOpenMatches }: { match: MatchItem; onClose: () => void; onOpenMatches: () => void }) {
  const ok = match.jellyseerr_requested;
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center overflow-hidden bg-zinc-950/90 backdrop-blur-xl animate-[fadein_.3s]" onClick={onClose}>
      {match.media.backdrop_url && <img src={match.media.backdrop_url} alt="" className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 -z-10" />}
      {/* heart burst */}
      <div className="absolute top-1/3 left-1/2 pointer-events-none">
        {Array.from({ length: 14 }, (_, i) => {
          const a = (i / 14) * Math.PI * 2;
          const r = 140 + (i % 3) * 50;
          return (
            <Icon key={i} name="heart" filled
              className={`absolute w-5 h-5 ${["text-rose-500", "text-fuchsia-500", "text-pink-400"][i % 3]} animate-[burst_1.2s_ease-out_forwards]`}
              style={{ "--dx": `${Math.cos(a) * r}px`, "--dy": `${Math.sin(a) * r}px`, animationDelay: `${(i % 4) * 60}ms` } as React.CSSProperties} />
          );
        })}
      </div>
      <div className="text-sm font-bold uppercase tracking-[.3em] text-rose-300 animate-[rise_.4s_ease-out]">You both said yes</div>
      <h2 className="text-5xl sm:text-6xl font-black text-gradient mt-2 animate-[pop_.5s_ease-out]">It's a Match!</h2>
      <Poster card={match.media} className="w-44 sm:w-52 aspect-[2/3] rounded-2xl shadow-2xl shadow-rose-500/30 ring-1 ring-white/20 mt-8 animate-[pop_.6s_.1s_ease-out_both]" />
      <div className="mt-4 text-xl font-bold">{match.media.title}</div>
      <div className="mt-2 flex items-center gap-2 text-sm text-zinc-400">
        <Badge status={match.display_status} />
        {ok ? "Sent to Jellyseerr" : "Saved to your matches"}
      </div>
      <div className="mt-8 flex flex-col sm:flex-row gap-3 w-full max-w-xs sm:max-w-none sm:w-auto" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className={btnPrimary}>Keep swiping</button>
        <button onClick={onOpenMatches} className={btnGhost}>View matches</button>
      </div>
    </div>
  );
}
