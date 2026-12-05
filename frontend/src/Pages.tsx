import { useEffect, useState } from "react";
import { Action, activeFilters, api, Card, FilterOptions, Health, MatchItem, Settings, Stats, User } from "./api";
import { disablePush, enablePush, pushState, PushState } from "./push";
import { DetailsSheet } from "./Deck";
import { Avatar, Badge, btnGhost, btnPrimary, Empty, getThemePref, Icon, IconName, Poster, Segmented, setThemePref, ThemePref, toast, TrailerModal, typeLabel } from "./ui";

const sameCard = (a: Card, b: Card) => a.tmdb_id === b.tmdb_id && a.media_type === b.media_type;

function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div>
        <h1 className="font-display font-extrabold text-[40px] md:text-5xl leading-[.95]">{title}</h1>
        {sub && <p className="text-ink-2 mt-1.5">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

const page = "max-w-6xl mx-auto px-4 sm:px-6 py-4 md:py-10";

/* ================= Matches ================= */
const MFILTERS = [["all", "All"], ["movie", "Movies"], ["tv", "Series"]] as const;

export function Matches({ onDiscover }: { onDiscover: () => void }) {
  const [items, setItems] = useState<MatchItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof MFILTERS)[number][0]>("all");
  const [open, setOpen] = useState<MatchItem | null>(null);
  const [trailer, setTrailer] = useState<Card | null>(null);
  const [retrying, setRetrying] = useState<number | null>(null);

  const load = () => api.matches().then(setItems).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 30000); // keep Jellyseerr status live
    return () => clearInterval(t);
  }, []);

  const retry = async (m: MatchItem) => {
    setRetrying(m.id);
    try {
      const updated = await api.retry(m.id);
      setItems((xs) => xs?.map((x) => (x.id === m.id ? updated : x)) ?? null);
      setOpen((o) => (o?.id === m.id ? updated : o));
      toast(updated.can_retry ? "Request failed again" : "Requested on Jellyseerr");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setRetrying(null);
    }
  };

  if (!items)
    return error ? <Empty icon="info" title="Couldn't load matches" body={error} /> : (
      <div className={page}>
        <div className="h-9 w-40 rounded-lg shimmer mb-8" />
        <Grid>{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-[2/3] rounded-card shimmer" />)}</Grid>
      </div>
    );
  if (!items.length)
    return <Empty icon="heart" title="No matches yet" body="When you both like the same title, it shows up here — and gets requested automatically."
      action={<button onClick={onDiscover} className={btnPrimary}><Icon name="flame" className="w-4 h-4" /> Start swiping</button>} />;

  const shown = items.filter((m) => filter === "all" || m.media.media_type === filter);
  return (
    <div className={page}>
      <PageHeader title="Matches" sub={`${items.length} title${items.length > 1 ? "s" : ""} you both want to watch`}>
        <Segmented value={filter} options={MFILTERS} onChange={setFilter} />
      </PageHeader>
      <Grid>
        {shown.map((m, i) => (
          <button key={m.id} onClick={() => setOpen(m)} className="group text-left">
            <div className="relative rounded-poster overflow-hidden outline outline-2 outline-offset-[3px] outline-transparent transition-[outline-color] group-hover:outline-ink/25">
              <Poster card={m.media} className="aspect-[2/3]" />
              <div className="absolute top-2 left-2">
                <Badge status={m.can_retry ? "Request failed" : m.display_status} />
              </div>
            </div>
            <div className="mt-2 px-0.5">
              <div className="font-semibold leading-tight line-clamp-2 group-hover:underline underline-offset-[3px] decoration-ink-3">{m.media.title}</div>
              <div className="text-xs text-ink-3 mt-0.5">{typeLabel(m.media)}{m.media.year && ` · ${m.media.year}`}</div>
            </div>
          </button>
        ))}
      </Grid>
      {!shown.length && <p className="text-center text-ink-3 py-16">No {filter === "tv" ? "series" : "movies"} matched yet.</p>}

      {open && (
        <DetailsSheet card={open.media} onClose={() => setOpen(null)} onTrailer={() => setTrailer(open.media)}
          footer={
            <div className="w-full mt-2 p-4 rounded-card bg-raised text-sm flex items-center gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-2 font-semibold">
                  Status <Badge status={open.can_retry ? "Request failed" : open.display_status} />
                </div>
                {open.matched_at && <div className="text-ink-3 text-xs mt-1">Matched {new Date(open.matched_at + "Z").toLocaleDateString(undefined, { dateStyle: "medium" })}</div>}
                {open.can_retry && open.jellyseerr_status_text && <div className="text-bad text-xs mt-1">{open.jellyseerr_status_text}</div>}
              </div>
              {open.can_retry && (
                <button disabled={retrying === open.id} onClick={() => retry(open)} className={btnPrimary}>
                  <Icon name="refresh" className={`w-4 h-4 ${retrying === open.id ? "animate-spin" : ""}`} /> Retry
                </button>
              )}
            </div>
          } />
      )}
      {trailer && <TrailerModal card={trailer} onClose={() => setTrailer(null)} />}
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-6">{children}</div>;
}

/* ================= Taste ================= */
const ACTION_META: Record<Action, { icon: IconName; label: string; color: string }> = {
  like: { icon: "heart", label: "likes", color: "text-me" },
  superlike: { icon: "star", label: "super-likes", color: "text-me" },
  dislike: { icon: "x", label: "nopes", color: "text-ink" },
  maybe: { icon: "clock", label: "for later", color: "text-ink-2" },
  skip: { icon: "eye", label: "seen it", color: "text-ink-2" },
};

export function Taste({ userId, onboarding, onDone }: { userId: number; onboarding: boolean; onDone: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Card[] | null>(null);
  const [picked, setPicked] = useState<{ likes: Card[]; dislikes: Card[] }>({ likes: [], dislikes: [] });
  const [busy, setBusy] = useState(false);

  const loadStats = () => api.stats(userId).then(setStats).catch(() => {});
  useEffect(() => {
    loadStats();
  }, [userId]);

  useEffect(() => {
    if (q.trim().length < 2) return setResults(null);
    const t = setTimeout(() => api.search(q).then(setResults).catch(() => setResults([])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const toggle = (c: Card, kind: "likes" | "dislikes") =>
    setPicked((p) => {
      const other = kind === "likes" ? "dislikes" : "likes";
      const has = p[kind].some((x) => sameCard(x, c));
      return {
        ...p,
        [kind]: has ? p[kind].filter((x) => !sameCard(x, c)) : [...p[kind], c],
        [other]: p[other].filter((x) => !sameCard(x, c)),
      };
    });

  const save = async () => {
    setBusy(true);
    try {
      await api.onboard(userId, picked.likes, picked.dislikes);
      toast(`Saved ${n} pick${n > 1 ? "s" : ""} — your deck is updating`);
      setPicked({ likes: [], dislikes: [] });
      setQ("");
      await loadStats();
      onDone();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isIn = (c: Card, kind: "likes" | "dislikes") => picked[kind].some((x) => sameCard(x, c));
  const maxGenre = Math.max(1, ...(stats?.top_genres.map((g) => g.weight) ?? [1]));
  const n = picked.likes.length + picked.dislikes.length;

  return (
    <div className={`${page} pb-32`}>
      <PageHeader title={onboarding ? "Welcome! Let's tune your taste" : "Your taste"}
        sub={onboarding ? "Pick 3–5 titles you love (and any you can't stand). We'll build your deck around them." : "Add favorites to sharpen recommendations for both of you."} />

      <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
        <section className="space-y-6 min-w-0">
          <div className="relative">
            <Icon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-ink-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search movies & series…" autoFocus={onboarding}
              className="w-full pl-12 pr-10 py-3.5 rounded-card bg-surface border border-ink/20 outline-none placeholder:text-ink-3 focus:border-ink transition" />
            {q && <button onClick={() => setQ("")} aria-label="Clear" className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-ink-2 hover:bg-raised"><Icon name="x" className="w-4 h-4" /></button>}
          </div>

          {results && (
            results.length === 0 ? <p className="text-ink-3 text-center py-8">No results for “{q}”</p> : (
              <div className="grid grid-cols-3 sm:grid-cols-4 xl:grid-cols-5 gap-3">
                {results.map((c) => {
                  const liked = isIn(c, "likes"), disliked = isIn(c, "dislikes");
                  return (
                    <div key={`${c.media_type}${c.tmdb_id}`}>
                      <div className={`relative rounded-poster overflow-hidden outline outline-2 outline-offset-2 transition ${liked ? "outline-me" : disliked ? "outline-ink-3" : "outline-transparent"}`}>
                        <Poster card={c} className={`aspect-[2/3] transition ${disliked ? "grayscale opacity-60" : ""}`} />
                        <div className="absolute inset-x-0 bottom-0 p-1.5 flex justify-center gap-2 bg-gradient-to-t from-night/90 to-transparent pt-8">
                          <button onClick={() => toggle(c, "dislikes")} aria-label={`Dislike ${c.title}`} aria-pressed={disliked}
                            className={`w-9 h-9 grid place-items-center rounded-full transition active:scale-90 ${disliked ? "bg-paper text-night" : "bg-night/70 text-paper hover:bg-night"}`}>
                            <Icon name="x" className="w-4 h-4" />
                          </button>
                          <button onClick={() => toggle(c, "likes")} aria-label={`Like ${c.title}`} aria-pressed={liked}
                            className={`w-9 h-9 grid place-items-center rounded-full transition active:scale-90 ${liked ? "bg-me text-white" : "bg-night/70 text-paper hover:bg-night"}`}>
                            <Icon name="heart" filled={liked} className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="text-xs font-semibold mt-1.5 line-clamp-1">{c.title}</div>
                      <div className="text-[11px] text-ink-3">{typeLabel(c)}{c.year && ` · ${c.year}`}</div>
                    </div>
                  );
                })}
              </div>
            )
          )}

          {!results && stats && stats.recent.length > 0 && (
            <div>
              <h3 className="font-display font-bold text-[27px] leading-none mb-3">Recent swipes</h3>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-2">
                {stats.recent.map((s, i) => {
                  const m = ACTION_META[s.action];
                  return (
                    <div key={i} className="w-24 shrink-0">
                      <div className="relative rounded-poster overflow-hidden">
                        <Poster card={s} className="aspect-[2/3]" />
                        <span className={`absolute bottom-1.5 right-1.5 w-7 h-7 grid place-items-center rounded-full bg-night/80 ${s.action === "like" || s.action === "superlike" ? "text-me" : "text-paper"}`}>
                          <Icon name={m.icon} filled={s.action !== "skip" && s.action !== "dislike"} className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="text-xs mt-1 line-clamp-1 text-ink-2">{s.title}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {onboarding && !n && <button onClick={onDone} className="text-sm text-ink-2 hover:text-ink underline underline-offset-4">Skip for now</button>}
        </section>

        {stats && (
          <aside className="space-y-4">
            {/* figures row, as on the whowatched overview: no boxes, divided by rules */}
            <div className="grid grid-cols-3 gap-y-5 pb-2">
              {(Object.keys(ACTION_META) as Action[]).map((a) => (
                <div key={a} className="px-4 border-l border-ink/20 [&:nth-child(3n+1)]:pl-0 [&:nth-child(3n+1)]:border-l-0">
                  <div className="font-display font-extrabold text-[38px] leading-none tabular-nums">{stats.counts[a] ?? 0}</div>
                  <div className="flex items-center gap-1 text-[12.5px] text-ink-2 mt-1 whitespace-nowrap">
                    <Icon name={ACTION_META[a].icon} filled={a === "like" || a === "superlike"} className={`w-3.5 h-3.5 ${ACTION_META[a].color}`} />{ACTION_META[a].label}
                  </div>
                </div>
              ))}
            </div>

            <Panel title="Top genres">
              {stats.top_genres.length === 0 && <p className="text-sm text-ink-3">Swipe a bit to build your profile.</p>}
              <div className="space-y-2.5">
                {stats.top_genres.map((g) => (
                  <div key={g.id}>
                    <div className="flex justify-between text-sm mb-1"><span className="font-medium">{g.name}</span><span className="text-ink-3 tabular-nums">{g.weight}</span></div>
                    <div className="h-1.5 rounded-r-sm bg-ink/10 overflow-hidden">
                      <div className="h-full rounded-r-sm bg-me transition-all duration-700" style={{ width: `${(g.weight / maxGenre) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>

            {stats.top_keywords.length > 0 && (
              <Panel title="Favorite themes">
                <div className="flex flex-wrap gap-1.5">{stats.top_keywords.map((k) => <Chip key={k.id}>{k.name}</Chip>)}</div>
              </Panel>
            )}
            {stats.seeds.length > 0 && (
              <Panel title="Seed favorites">
                <div className="flex flex-wrap gap-1.5">{stats.seeds.map((s) => <Chip key={s.media_type + s.tmdb_id}><Icon name="heart" filled className="w-3 h-3 text-me" />{s.title}</Chip>)}</div>
              </Panel>
            )}
          </aside>
        )}
      </div>

      {/* Picked tray */}
      {n > 0 && (
        <div className="fixed z-40 left-1/2 -translate-x-1/2 md:ml-32 bottom-[calc(env(safe-area-inset-bottom)+5rem)] md:bottom-6 w-[calc(100%-2rem)] max-w-xl animate-[sheet_.3s_ease-out]">
          <div className="flex items-center gap-3 p-2 pl-3 rounded-card bg-high border border-ink/20 shadow-lift">
            <div className="flex -space-x-3 shrink-0">
              {[...picked.likes, ...picked.dislikes].slice(0, 5).map((c) => (
                <Poster key={c.media_type + c.tmdb_id} card={c} className="w-8 h-12 rounded-poster ring-2 ring-high" />
              ))}
            </div>
            <div className="flex-1 text-sm min-w-0">
              <b className="font-bold">{picked.likes.length}</b> liked, <b className="font-bold">{picked.dislikes.length}</b> disliked
            </div>
            <button disabled={busy} onClick={save} className={`${btnPrimary} shrink-0`}>
              {busy ? "Saving…" : <><Icon name="check" className="w-4 h-4" /> Save</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-surface p-5">
      <h3 className="font-display font-bold text-[24px] leading-none mb-4">{title}</h3>
      {children}
    </section>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-high text-ink-2 text-xs font-semibold">{children}</span>;
}

/* ================= Settings ================= */
export function SettingsPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [theme, setTheme] = useState<ThemePref>(getThemePref);

  useEffect(() => {
    api.settings().then(setS).catch((e) => toast(e.message));
    api.health().then(setHealth).catch(() => {});
  }, []);

  const update = async (patch: Partial<Settings>) => {
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
    try {
      setS(await api.saveSettings(patch));
    } catch (e) {
      toast(`Couldn't save: ${(e as Error).message}`);
      api.settings().then(setS).catch(() => {});
    }
  };

  return (
    <div className={`${page} max-w-2xl`}>
      <PageHeader title="Settings" sub="Shared between both of you" />

      <div className="flex items-center gap-4 p-4 rounded-card bg-surface mb-10">
        <Avatar u={user} className="w-14 h-14 text-xl" />
        <div className="flex-1 min-w-0">
          <div className="font-display font-extrabold text-3xl leading-none truncate">{user.name}</div>
          <div className="text-sm text-ink-2 mt-1">{user.swipe_count} swipes, {user.match_count} matches</div>
        </div>
        <button onClick={onLogout} className={`${btnGhost} text-sm`}><Icon name="logout" className="w-4 h-4" /> Log out</button>
      </div>

      {!s ? <div className="h-64 rounded-card shimmer" /> : (
        <>
          <Filters s={s} update={update} />
          <Group title="Requests">
            <Toggle label="Auto-request matches" desc="Send matches to Jellyseerr automatically" on={s.auto_request_enabled} set={(v) => update({ auto_request_enabled: v })} />
            <div className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1">
                <div className="font-semibold">Series requests</div>
                <div className="text-sm text-ink-2">How much of a matched series to request</div>
              </div>
              <Segmented value={s.tv_request_mode} options={[["all", "All seasons"], ["first_season", "Season 1"]] as const} onChange={(m) => update({ tv_request_mode: m })} />
            </div>
          </Group>

          <Group title="Deck">
            <Toggle label="Hide partner dislikes" desc="Skip titles your partner already rejected" on={s.hide_partner_dislikes} set={(v) => update({ hide_partner_dislikes: v })} />
            <Toggle label="Include library items" desc="Show titles already available or processing" on={s.include_library_items} set={(v) => update({ include_library_items: v })} />
          </Group>
        </>
      )}

      <PushSettings partner={user.id === 1 ? 2 : 1} />

      <Group title="Appearance">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <div className="font-semibold">Theme</div>
            <div className="text-sm text-ink-2">Only changes this device</div>
          </div>
          <Segmented value={theme} options={[["system", "System"], ["light", "Light"], ["dark", "Dark"]] as const} onChange={(t) => { setThemePref(t); setTheme(t); }} />
        </div>
      </Group>

      <Group title="Connections">
        <Status label="Database" ok={health?.database} />
        <Status label="TMDB" ok={health?.tmdb} note={health && !health.tmdb_configured ? "Not configured" : undefined} />
        <Status label="Jellyseerr" ok={health?.jellyseerr} note={health && !health.jellyseerr_configured ? "Not configured" : undefined} />
      </Group>
    </div>
  );
}

/* ---------- Deck filters ---------- */
const THIS_YEAR = new Date().getFullYear();
const NO_FILTERS = { min_year: 0, min_rating: 0, languages: [], countries: [], exclude_genres: [] };

function Filters({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  const [opts, setOpts] = useState<FilterOptions | null>(null);
  useEffect(() => {
    api.filterOptions().then(setOpts).catch(() => {});
  }, []);
  const n = activeFilters(s);
  const toggleGenre = (g: string) =>
    update({ exclude_genres: s.exclude_genres.includes(g) ? s.exclude_genres.filter((x) => x !== g) : [...s.exclude_genres, g] });

  return (
    <Group title="Deck filters" action={n > 0 && (
      <button onClick={() => update(NO_FILTERS)} className="text-sm text-ink-2 hover:text-ink underline underline-offset-4">Reset {n === 1 ? "filter" : `${n} filters`}</button>
    )}>
      <div className="px-4 pt-4 text-sm text-ink-2">Applies to both of you, so you keep swiping the same titles.</div>
      <Slider label="Released" min={1940} max={THIS_YEAR} step={1} value={s.min_year || 1940}
        format={(v) => (v <= 1940 ? "Any year" : `${v} or later`)} commit={(v) => update({ min_year: v <= 1940 ? 0 : v })} />
      <Slider label="Minimum rating" min={0} max={9} step={0.5} value={s.min_rating}
        format={(v) => (v ? `★ ${v.toFixed(1)}+` : "Any rating")} commit={(v) => update({ min_rating: v })} />
      <Picker label="Original language" hint="Any language" options={opts?.languages} value={s.languages} onChange={(languages) => update({ languages })} />
      <Picker label="Country of origin" hint="Any country" options={opts?.countries} value={s.countries} onChange={(countries) => update({ countries })} />
      <div className="p-4">
        <div className="font-semibold">Hide genres</div>
        <div className="text-sm text-ink-2 mb-3">Never show titles in these genres</div>
        <div className="flex flex-wrap gap-1.5">
          {(opts?.genres ?? []).map((g) => {
            const on = s.exclude_genres.includes(g);
            return (
              <button key={g} onClick={() => toggleGenre(g)} aria-pressed={on}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${on ? "bg-ink/10 border-ink/45 text-ink line-through" : "border-ink/20 text-ink-2 hover:bg-raised"}`}>
                {g}
              </button>
            );
          })}
          {!opts && <div className="h-8 w-full rounded-full shimmer" />}
        </div>
      </div>
    </Group>
  );
}

function Slider({ label, min, max, step, value, format, commit }: {
  label: string; min: number; max: number; step: number; value: number; format: (v: number) => string; commit: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const done = () => v !== value && commit(v);
  const pct = ((v - min) / (max - min)) * 100;
  return (
    <label className="block p-4">
      <div className="flex justify-between mb-3">
        <span className="font-semibold">{label}</span>
        <span className={`text-sm font-semibold tabular-nums ${v > min ? "text-ink" : "text-ink-2"}`}>{format(v)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={done} onKeyUp={done} onBlur={done}
        className="w-full h-1.5 rounded-full appearance-none cursor-pointer [accent-color:rgb(var(--ink))]"
        style={{ background: `linear-gradient(to right, rgb(var(--ink)) ${pct}%, rgb(var(--surface-3)) ${pct}%)` }} />
    </label>
  );
}

function Picker({ label, hint, options, value, onChange }: {
  label: string; hint: string; options?: { code: string; name: string }[]; value: string[]; onChange: (v: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const id = `pick-${label.replace(/\W/g, "")}`;
  const name = (code: string) => options?.find((o) => o.code === code)?.name ?? code.toUpperCase();
  const pick = (text: string) => {
    setQ(text);
    const hit = options?.find((o) => o.name.toLowerCase() === text.trim().toLowerCase());
    if (hit && !value.includes(hit.code)) {
      onChange([...value, hit.code]);
      setQ("");
    }
  };
  return (
    <div className="p-4">
      <div className="flex justify-between items-baseline">
        <span className="font-semibold">{label}</span>
        {!value.length && <span className="text-sm text-ink-2">{hint}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-3">
        {value.map((c) => (
          <span key={c} className="inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-ink/10 border border-ink/30 text-ink text-xs font-semibold">
            {name(c)}
            <button onClick={() => onChange(value.filter((x) => x !== c))} aria-label={`Remove ${name(c)}`} className="p-0.5 rounded-full hover:bg-raised">
              <Icon name="x" className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input list={id} value={q} onChange={(e) => pick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pick(q)}
          placeholder={options ? "Type to add…" : "Loading…"} disabled={!options}
          className="flex-1 min-w-[8rem] px-3 py-1.5 rounded-ctl bg-surface border border-ink/20 text-sm outline-none focus:border-ink placeholder:text-ink-3" />
        <datalist id={id}>{options?.filter((o) => !value.includes(o.code)).map((o) => <option key={o.code} value={o.name} />)}</datalist>
      </div>
    </div>
  );
}

const PUSH_DESC: Record<PushState, string> = {
  on: "This device gets a notification when your partner completes a match",
  off: "Get a notification on this device when your partner completes a match",
  denied: "Notifications are blocked for this site. Allow them in your browser's site settings, then come back",
  install: "On iPhone and iPad, add Matcharr to your Home Screen first (Share, then Add to Home Screen) and open it from there",
  unsupported: "This browser can't show notifications for websites",
};

function PushSettings({ partner }: { partner: number }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [partnerName, setPartnerName] = useState("your partner");
  useEffect(() => {
    pushState().then(setState).catch(() => setState("unsupported"));
    api.users().then((us) => setPartnerName(us.find((u) => u.id === partner)?.name ?? "your partner")).catch(() => {});
  }, [partner]);
  if (!state) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      setState(state === "on" ? await disablePush() : await enablePush());
    } catch (e) {
      toast(`Couldn't turn on notifications: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const test = () => api.pushTest().then(() => toast("Test notification sent")).catch((e) => toast((e as Error).message));
  const usable = state === "on" || state === "off";
  return (
    <Group title="Notifications" action={state === "on" ? <button onClick={test} className="text-sm text-ink-2 underline underline-offset-4 hover:text-ink">Send a test</button> : undefined}>
      {usable ? (
        <Toggle label="Match notifications" desc={PUSH_DESC[state].replace("your partner", partnerName)} on={state === "on"} set={() => !busy && toggle()} />
      ) : (
        <div className="p-4">
          <div className="font-semibold">Match notifications</div>
          <div className="text-sm text-ink-2">{PUSH_DESC[state]}</div>
        </div>
      )}
    </Group>
  );
}

function Group({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <div className="flex items-center justify-between mb-3 px-0.5">
        <h2 className="font-display font-bold text-[24px] leading-none">{title}</h2>
        {action}
      </div>
      <div className="rounded-card bg-surface divide-y divide-ink/10 overflow-hidden">{children}</div>
    </section>
  );
}

function Toggle({ label, desc, on, set }: { label: string; desc: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button onClick={() => set(!on)} role="switch" aria-checked={on} className="w-full p-4 flex items-center gap-4 text-left hover:bg-raised transition">
      <div className="flex-1">
        <div className="font-semibold">{label}</div>
        <div className="text-sm text-ink-2">{desc}</div>
      </div>
      <span className={`w-12 h-7 shrink-0 rounded-full relative transition-colors ${on ? "bg-ink" : "bg-high"}`}>
        <span className={`absolute top-1 w-5 h-5 rounded-full transition-all ${on ? "left-6 bg-den" : "left-1 bg-ink-2"}`} />
      </span>
    </button>
  );
}

function Status({ label, ok, note }: { label: string; ok?: boolean; note?: string }) {
  return (
    <div className="p-4 flex items-center gap-3">
      <span className="relative flex w-2.5 h-2.5">
        <span className={`relative w-2.5 h-2.5 rounded-full ${ok === undefined ? "bg-ink-3" : ok ? "bg-good" : "bg-bad"}`} />
      </span>
      <span className="flex-1 font-semibold">{label}</span>
      <span className={`text-sm ${ok ? "text-good" : ok === undefined ? "text-ink-3" : "text-bad"}`}>
        {ok === undefined ? "Checking…" : note ?? (ok ? "Connected" : "Unreachable")}
      </span>
    </div>
  );
}
