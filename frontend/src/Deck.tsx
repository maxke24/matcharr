import { useCallback, useEffect, useRef, useState } from "react";
import { enablePush, pushState, PushState } from "./push";
import { Action, activeFilters, api, Card, MatchItem, TitleInfo, User } from "./api";
import { Badge, btnGhost, btnLike, btnPrimary, Empty, Icon, IconName, personVar, Poster, Segmented, Sheet, toast, TrailerModal, typeLabel } from "./ui";

const FILTERS = [["all", "All"], ["movie", "Movies"], ["tv", "Series"]] as const;
type Filter = (typeof FILTERS)[number][0];
const THRESHOLD = 100;
const LIBRARY_BADGE: Record<number, string> = { 2: "Requested", 3: "Processing", 4: "Partially Available", 5: "Available" };
const KEYS: Record<string, Action> = { ArrowLeft: "dislike", ArrowRight: "like", ArrowUp: "superlike", ArrowDown: "skip", s: "maybe", S: "maybe" };
let toldMaybe = false; // explain "skip for now" once per session
const key = (c: Card) => `${c.media_type}${c.tmdb_id}`;

type Fly = { x: number; y: number; away?: boolean };

export default function Deck({ userId, onMatch, onOpenMatches, onOpenFilters }: {
  userId: number; onMatch: () => void; onOpenMatches: () => void; onOpenFilters: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [match, setMatch] = useState<MatchItem | null>(null);
  const [trailer, setTrailer] = useState<Card | null>(null);
  const [details, setDetails] = useState<Card | null>(null);
  const [fly, setFly] = useState<Fly | null>(null);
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
    if (action === "maybe") {
      setFly({ x: 0, y: 0, away: true }); // sinks back instead of flying off: it will return
      if (!toldMaybe) { toldMaybe = true; toast(`Skipped “${top.title}” for now. It comes back in a few days.`); }
    } else {
      const dir = { like: [1, 0], dislike: [-1, 0], superlike: [0, -1], skip: [0, 1] }[action];
      setFly({ x: dir[0] * 700, y: dir[1] * 900 });
    }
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

  return (
    <div className="relative flex flex-col h-full overflow-hidden">
      <div className="flex justify-center items-center gap-2 pt-2 pb-3 md:pt-7">
        <Segmented value={filter} options={FILTERS} onChange={setFilter} />
        <button onClick={onOpenFilters} aria-label="Deck filters" title="Deck filters"
          className={`relative h-[38px] px-3 flex items-center gap-2 rounded-ctl border bg-surface text-sm font-medium transition-colors ${nFilters ? "border-ink/45 text-ink" : "border-ink/20 text-ink-2 hover:text-ink"}`}>
          <Icon name="sliders" className="w-4 h-4" />
          {nFilters > 0 ? <span className="tabular-nums">{nFilters} on</span> : <span className="sr-only">none active</span>}
        </button>
      </div>

      <div className="relative flex-1 min-h-0 w-full max-w-[440px] mx-auto px-4">
        <div className="relative h-full max-h-[700px]">
          {cards.length === 0 &&
            (loading ? (
              <div className="absolute inset-0 rounded-ctl shimmer flex items-end p-6">
                <span className="text-ink-2">Finding something you'll both like…</span>
              </div>
            ) : (
              <div className="absolute inset-0 rounded-card bg-surface">
                <Empty icon="film" title={error ? "Something went wrong" : "You're all caught up"}
                  body={error ?? (nFilters ? "Nothing left that fits your filters. Loosen them to see more." : "No more suggestions right now. Come back later, or add favourites under Taste.")}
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
                onSwipe={act} onDetails={() => setDetails(c)} onTrailer={() => setTrailer(c)} />
            );
          })}
        </div>
      </div>

      {/* centre trio = no / not sure yet / yes */}
      <div className="flex items-center justify-center gap-2 sm:gap-4 pt-4 pb-4">
        <RoundBtn label="Undo (Z)" icon="undo" onClick={undo} size="sm" tone="quiet" />
        <RoundBtn label="Nope (←)" icon="x" onClick={() => act("dislike")} size="lg" tone="plain" />
        <RoundBtn label="Skip for now: not sure yet, it comes back in a few days (S)" icon="clock" onClick={() => act("maybe")} size="md" tone="plain" />
        <RoundBtn label="Like (→)" icon="heart" onClick={() => act("like")} size="lg" tone="me" filled />
        <RoundBtn label="Super-like (↑)" icon="star" onClick={() => act("superlike")} size="sm" tone="outline" filled />
        <RoundBtn label="Seen it already (↓)" icon="eye" onClick={() => act("skip")} size="sm" tone="quiet" />
      </div>
      <div className="hidden md:flex justify-center gap-4 pb-5 text-xs text-ink-3">
        {[["←", "Nope"], ["S", "Skip for now"], ["→", "Like"], ["↑", "Super-like"], ["↓", "Seen it"], ["Z", "Undo"], ["Space", "Details"]].map(([k, l]) => (
          <span key={k}><kbd className="px-1.5 py-px rounded-[5px] border border-ink/20 bg-raised text-ink-3 font-sans font-semibold text-[11px]">{k}</kbd> {l}</span>
        ))}
      </div>

      {details && (
        <DetailsSheet card={details} onClose={() => setDetails(null)} onTrailer={() => setTrailer(details)}
          onAct={details === top ? act : undefined} />
      )}
      {match && <MatchModal match={match} onClose={() => setMatch(null)} onOpenMatches={() => { setMatch(null); onOpenMatches(); }} />}
      {trailer && <TrailerModal card={trailer} onClose={() => setTrailer(null)} />}
    </div>
  );
}

// Your colour marks your yes: the like button, super-like and LIKE stamp use --me.
function RoundBtn(props: { label: string; icon: IconName; onClick: () => void; size: "sm" | "md" | "lg"; tone: "quiet" | "plain" | "outline" | "me"; filled?: boolean }) {
  const size = { sm: "w-11 h-11", md: "w-14 h-14", lg: "w-16 h-16" }[props.size];
  const icon = { sm: "w-5 h-5", md: "w-6 h-6", lg: "w-7 h-7" }[props.size];
  const tone = {
    quiet: "bg-surface border border-ink/10 text-ink-2 hover:text-ink hover:border-ink/25",
    plain: "bg-surface border border-ink/20 text-ink hover:border-ink/45",
    outline: "bg-surface border-2 border-me text-me hover:bg-me/10",
    me: "bg-me text-white hover:brightness-110",
  }[props.tone];
  return (
    <button aria-label={props.label} title={props.label} onClick={props.onClick}
      className={`${size} ${tone} rounded-full grid place-items-center transition active:scale-90`}>
      <Icon name={props.icon} filled={props.filled} className={icon} />
    </button>
  );
}

function SwipeCard(props: {
  card: Card; isTop: boolean; depth: number; fly: Fly | null;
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
  const style: React.CSSProperties = isTop && fly?.away
    ? { transform: "translateY(24px) scale(.9)", opacity: 0, transition: "transform .28s ease-in, opacity .28s ease-in" }
    : isTop
    ? { transform: `translate(${x}px, ${y}px) rotate(${x / 16}deg)`, transition: drag.active ? "none" : "transform .3s cubic-bezier(.2,.8,.3,1)" }
    : { transform: `scale(${1 - depth * 0.05}) translateY(${depth * 14}px)`, transition: "transform .3s", filter: `brightness(${1 - depth * 0.25})` };
  const library = c.jellyseerr_status ? LIBRARY_BADGE[c.jellyseerr_status] : undefined;

  return (
    <div className={`absolute inset-0 rounded-ctl overflow-hidden bg-raised text-paper shadow-lift select-none touch-none ${isTop ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={style} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <Poster card={c} className="absolute inset-0" />

      {isTop && (
        <>
          <Stamp show={x > 20 && !vertical} amount={x} className="left-6 top-10 -rotate-12 border-me text-me">LIKE</Stamp>
          <Stamp show={x < -20 && !vertical} amount={-x} className="right-6 top-10 rotate-12 border-paper text-paper">NOPE</Stamp>
          <Stamp show={y < -20 && vertical} amount={-y} className="left-1/2 -translate-x-1/2 top-1/3 border-me text-me">SUPER</Stamp>
          <Stamp show={y > 20 && vertical} amount={y} className="left-1/2 -translate-x-1/2 top-1/4 border-paper/70 text-paper/80">SEEN</Stamp>
        </>
      )}

      <div className="absolute top-4 left-4 right-4 flex gap-2">
        <span className="px-2.5 py-0.5 rounded-full bg-night/75 backdrop-blur text-[11.5px] font-semibold">{typeLabel(c)}</span>
        {library && <Badge status={library} className="px-2.5" />}
        <button onClick={props.onDetails} aria-label="Details" className="ml-auto w-8 h-8 grid place-items-center rounded-full bg-night/75 backdrop-blur hover:bg-night">
          <Icon name="info" className="w-4 h-4" />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 p-5 pt-32 bg-gradient-to-t from-night via-night/80 to-transparent">
        <h2 className={`font-display font-extrabold leading-[.92] [text-wrap:balance] ${c.title.length > 32 ? "text-[32px]" : c.title.length > 18 ? "text-[38px]" : "text-[44px]"}`}>{c.title}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-sm text-paper/80">
          {c.vote_average ? <span className="flex items-center gap-1 text-[#fbb315] font-semibold"><Icon name="star" filled className="w-3.5 h-3.5" />{c.vote_average.toFixed(1)}</span> : null}
          {c.year && <span>{c.year}</span>}
          {c.number_of_seasons ? <span>{c.number_of_seasons} season{c.number_of_seasons > 1 ? "s" : ""}</span> : null}
        </div>
        {!!c.genres?.length && (
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {c.genres.slice(0, 3).map((g) => <span key={g} className="px-2.5 py-0.5 rounded-full bg-paper/15 text-xs font-medium">{g}</span>)}
          </div>
        )}
        {c.overview && <p className="mt-3 text-sm text-paper/80 line-clamp-2 leading-relaxed">{c.overview}</p>}
        {c.trailer_key && (
          <button onClick={props.onTrailer} className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-ctl bg-paper text-night text-sm font-semibold hover:bg-paper/90 transition">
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
    <div className={`absolute z-10 border-[4px] rounded-ctl px-3 pt-1 pb-0.5 font-display font-extrabold text-5xl leading-none tracking-wide bg-night/75 ${props.className}`}
      style={{ opacity: t, scale: String(0.8 + t * 0.2) }}>
      {props.children}
    </div>
  );
}

const fmtRuntime = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);
const fmtDay = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function factsOf(c: Card, t: TitleInfo): [string, string][] {
  const tv = c.media_type === "tv";
  const rows: [string, string | null | undefined][] = [
    [tv ? "First aired" : "Released", t.release_date && fmtDay(t.release_date)],
    [tv ? "Episodes" : "Runtime", tv
      ? [t.number_of_seasons && plural(t.number_of_seasons, "season"), t.number_of_episodes && plural(t.number_of_episodes, "episode"), t.runtime && `about ${fmtRuntime(t.runtime)} each`].filter(Boolean).join(", ")
      : t.runtime ? fmtRuntime(t.runtime) : null],
    ["Status", tv ? t.status : null],
    [t.countries.length > 1 ? "Countries" : "Country", t.countries.join(", ")],
    ["Original language", t.original_language],
    ["Original title", t.original_title],
    [t.people_role, t.people.join(", ")],
    [tv ? "Network" : "Studio", t.companies.join(", ")],
    ["Age rating", t.rating && `${t.rating.value} (${t.rating.country})`],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

export function DetailsSheet({ card: c, onClose, onTrailer, onAct, footer }: {
  card: Card; onClose: () => void; onTrailer: () => void; onAct?: (a: Action) => void; footer?: React.ReactNode;
}) {
  const library = c.jellyseerr_status ? LIBRARY_BADGE[c.jellyseerr_status] : undefined;
  const [info, setInfo] = useState<TitleInfo | null>(null);
  const [infoError, setInfoError] = useState(false);
  useEffect(() => {
    setInfo(null);
    setInfoError(false);
    api.title(c.media_type, c.tmdb_id).then(setInfo).catch(() => setInfoError(true));
  }, [c.media_type, c.tmdb_id]);
  const hasTrailer = !!c.trailer_key || !!info?.trailers.length;
  const facts = info ? factsOf(c, info) : [];

  return (
    <Sheet onClose={onClose} className="sm:max-w-2xl">
      <div className="relative h-56 sm:h-72">
        {c.backdrop_url ? <img src={c.backdrop_url} alt="" className="w-full h-full object-cover" /> : <Poster card={c} className="w-full h-full" />}
        <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/30 to-transparent" />
      </div>
      <div className="px-6 pb-7 -mt-16 relative">
        <div className="flex gap-4 items-end">
          <Poster card={c} className="w-24 aspect-[2/3] rounded-poster shadow-lift shrink-0" />
          <div className="min-w-0 pb-1">
            <h2 className="font-display font-extrabold text-4xl leading-[.95] mb-1.5">{c.title}</h2>
            <div className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
              <span>{typeLabel(c)}</span>
              {c.vote_average ? <span className="flex items-center gap-1 text-warn font-semibold"><Icon name="star" filled className="w-3.5 h-3.5" />{c.vote_average.toFixed(1)}</span> : null}
              {c.year && <span>{c.year}</span>}
              {info?.runtime && c.media_type === "movie" ? <span>{fmtRuntime(info.runtime)}</span> : null}
              {info?.rating && <span className="px-1.5 border border-ink/30 rounded-[4px] text-xs font-semibold" title={`Age rating (${info.rating.country})`}>{info.rating.value}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-4">
          {library && <Badge status={library} />}
          {c.genres?.map((g) => <span key={g} className="px-2.5 py-0.5 rounded-full bg-high text-ink-2 text-xs font-semibold">{g}</span>)}
        </div>
        {info?.tagline && <p className="mt-4 italic text-ink">{info.tagline}</p>}
        {c.overview && <p className={`${info?.tagline ? "mt-2" : "mt-4"} text-ink-2 leading-relaxed`}>{c.overview}</p>}
        <div className="flex flex-wrap gap-2 mt-6">
          {hasTrailer && <button onClick={onTrailer} className={btnGhost}><Icon name="play" className="w-4 h-4" /> Watch trailer</button>}
          {onAct && (
            <>
              <button onClick={() => onAct("dislike")} className={btnGhost}><Icon name="x" className="w-4 h-4" /> Nope</button>
              <button onClick={() => onAct("maybe")} className={btnGhost}><Icon name="clock" className="w-4 h-4" /> Skip for now</button>
              <button onClick={() => onAct("like")} className={btnLike}><Icon name="heart" filled className="w-4 h-4" /> Like</button>
            </>
          )}
          {footer}
        </div>

        {!info && !infoError && <div className="mt-8 h-40 rounded-card shimmer" />}
        {infoError && <p className="mt-8 text-sm text-ink-3">More details couldn't be loaded from TMDB right now.</p>}
        {facts.length > 0 && (
          <section className="mt-8">
            <h3 className="font-display font-bold text-[24px] leading-none mb-3">About</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-ink-3">{k}</dt><dd className="font-medium">{v}</dd></div>
              ))}
            </dl>
          </section>
        )}
        {!!info?.cast.length && (
          <section className="mt-8">
            <h3 className="font-display font-bold text-[24px] leading-none mb-3">Cast</h3>
            <ul className="flex gap-3 overflow-x-auto no-scrollbar -mx-6 px-6 pb-1">
              {info.cast.map((p) => (
                <li key={p.name + p.character} className="w-[84px] shrink-0">
                  <div className="aspect-[2/3] rounded-poster overflow-hidden bg-raised grid place-items-center">
                    {p.profile_url
                      ? <img src={p.profile_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                      : <span className="font-display font-bold text-2xl text-ink-3">{p.name[0]}</span>}
                  </div>
                  <div className="text-xs font-semibold mt-1.5 leading-tight line-clamp-2">{p.name}</div>
                  {p.character && <div className="text-[11px] text-ink-3 leading-tight line-clamp-2 mt-0.5">{p.character}</div>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {info && (
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {info.imdb_url && <a href={info.imdb_url} target="_blank" rel="noopener" className="text-ink-2 underline underline-offset-4 hover:text-ink">IMDb</a>}
            <a href={info.tmdb_url} target="_blank" rel="noopener" className="text-ink-2 underline underline-offset-4 hover:text-ink">TMDB</a>
          </div>
        )}
      </div>
    </Sheet>
  );
}

// The one orchestrated moment: both partners' strokes slide in and meet, then the sentence.
/** Offered on the match screen, the moment notifications are obviously useful. Hidden once decided. */
function PushNudge() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => { pushState().then(setState).catch(() => {}); }, []);
  if (state !== "off" || Notification.permission !== "default") return null;
  const on = () => enablePush().then((s) => { setState(s); if (s === "on") toast("You'll get a notification for new matches"); })
    .catch((e) => toast(`Couldn't turn on notifications: ${(e as Error).message}`));
  return (
    <button onClick={on} className={`${btnGhost} border-transparent`}><Icon name="bell" className="w-4 h-4" /> Notify me about new matches</button>
  );
}

export function MatchModal({ match, onClose, onOpenMatches, more = 0 }: { match: MatchItem; onClose: () => void; onOpenMatches: () => void; more?: number }) {
  const ok = match.jellyseerr_requested;
  const [users, setUsers] = useState<User[] | null>(null);
  useEffect(() => {
    api.users().then(setUsers).catch(() => setUsers([]));
  }, []);
  const [a, b] = users ?? [];
  const name = (u?: User) => (u ? <b className="font-extrabold who" style={personVar(u.id)}>{u.name}</b> : <b className="font-extrabold">You</b>);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-den animate-[fadein_.25s]" onClick={onClose} role="dialog" aria-modal aria-label="It's a match">
      <div className="min-h-full max-w-5xl mx-auto px-6 sm:px-12 py-12 flex flex-col justify-center">
        <div className="flex h-2.5 mb-10 overflow-hidden" aria-hidden>
          <i className="block w-1/2 bg-p1 animate-[meet-l_.7s_cubic-bezier(.2,.8,.2,1)_both]" />
          <i className="block w-1/2 bg-p2 animate-[meet-r_.7s_cubic-bezier(.2,.8,.2,1)_both]" />
        </div>
        <div className="grid sm:grid-cols-[1fr_auto] gap-8 sm:gap-12 items-end">
          <div className="animate-[rise_.5s_.45s_ease-out_both]">
            <p className="font-display font-extrabold text-2xl leading-none text-ink-2">It's a match</p>
            {/* long titles step the headline down so it stays a few lines tall (same rule as whowatched) */}
            <h2 className={`font-display font-light leading-none mt-3 [text-wrap:balance] ${match.media.title.length > 30 ? "text-[clamp(34px,4.6vw,60px)]" : match.media.title.length > 16 ? "text-[clamp(40px,5.8vw,76px)]" : "text-[clamp(44px,7vw,92px)]"}`}>
              {users === null ? <b className="font-extrabold">You both</b> : b ? <>{name(a)} and {name(b)} both</> : <b className="font-extrabold">You both</b>} said yes to <b className="font-extrabold">{match.media.title}</b>.
            </h2>
            <div className="mt-5 flex flex-wrap items-center gap-2 text-ink-2">
              <Badge status={match.can_retry ? "Request failed" : match.display_status} />
              {ok ? "Requested on Jellyseerr." : match.can_retry ? "The request didn't go through. Retry it from Matches." : "Saved to your matches."}
            </div>
            <div className="mt-8 flex flex-wrap gap-3" onClick={(e) => e.stopPropagation()}>
              <button onClick={onClose} className={btnPrimary}>{more > 0 ? `Next match (${more} more)` : "Keep swiping"}</button>
              <button onClick={onOpenMatches} className={btnGhost}>See all matches</button>
              <PushNudge />
            </div>
          </div>
          <Poster card={match.media} className="hidden sm:block w-48 aspect-[2/3] rounded-poster shadow-lift animate-[rise_.5s_.35s_ease-out_both]" />
        </div>
      </div>
    </div>
  );
}
