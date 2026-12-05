import { useEffect, useState } from "react";
import { api, MatchItem, User } from "./api";
import Deck, { MatchModal } from "./Deck";
import { syncPush } from "./push";
import { Matches, SettingsPage, Taste } from "./Pages";
import { applyTheme, Avatar, btnPrimary, Icon, IconName, Logo, slot, Toaster } from "./ui";

type Tab = "deck" | "matches" | "taste" | "settings";
const TABS: [Tab, IconName, string][] = [
  ["deck", "flame", "Discover"],
  ["matches", "heart", "Matches"],
  ["taste", "sparkles", "Taste"],
  ["settings", "sliders", "Settings"],
];
const readHash = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.some(([k]) => k === h) ? h : "deck";
};

export default function App() {
  // undefined = still checking session, null = logged out
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [tab, setTabState] = useState<Tab>(readHash);
  const setTab = (t: Tab) => (location.hash = t);

  const refreshUser = () => api.me().then(setUser).catch(() => setUser(null));
  useEffect(() => {
    applyTheme();
    const mq = matchMedia("(prefers-color-scheme: light)");
    const onScheme = () => applyTheme();
    mq.addEventListener("change", onScheme);
    refreshUser();
    const onLogout = () => setUser(null);
    const onHash = () => setTabState(readHash());
    window.addEventListener("matcharr:logout", onLogout);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("matcharr:logout", onLogout);
      window.removeEventListener("hashchange", onHash);
      mq.removeEventListener("change", onScheme);
    };
  }, []);
  // --me / --partner: the signed-in partner's colour slot and the other one's
  useEffect(() => {
    if (!user) return;
    syncPush();
    const root = document.documentElement.style;
    root.setProperty("--me", `var(${slot(user.id)})`);
    root.setProperty("--partner", `var(${slot(user.id === 1 ? 2 : 1)})`);
  }, [user]);

  // matches your partner completed while you were away: same popup, shown once each
  const [unseen, setUnseen] = useState<MatchItem[]>([]);
  useEffect(() => {
    if (!user?.onboarded) return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      api.unseenMatches().then((ms) => {
        if (ms.length) {
          setUnseen((cur) => [...cur, ...ms.filter((m) => !cur.some((c) => c.id === m.id))]);
          refreshUser();
        }
      }).catch(() => {});
    };
    check();
    const iv = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", check); };
  }, [user?.id, user?.onboarded]);
  const dismissUnseen = (openMatches = false) => {
    const [first, ...rest] = unseen;
    if (first) api.markSeen(first.id).catch(() => {});
    if (openMatches) rest.forEach((m) => api.markSeen(m.id).catch(() => {}));
    setUnseen(openMatches ? [] : rest);
    if (openMatches) setTab("matches");
  };

  if (user === undefined)
    return (
      <div className="h-full grid place-items-center">
        <Logo className="text-4xl" />
      </div>
    );
  if (user === null)
    return (
      <>
        <Login onLogin={(u) => { setUser(u); setTab(u.onboarded ? "deck" : "taste"); }} />
        <Toaster />
      </>
    );

  const logout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
  };
  const onboarding = !user.onboarded;

  return (
    <div className="h-full flex">
      {/* Desktop sidebar: same structure as "Who watched what" */}
      <aside className="hidden md:flex w-[244px] shrink-0 flex-col gap-1 bg-surface border-r border-ink/10 px-3.5 py-[18px]">
        <a href="#deck" className="px-2.5 pt-0.5 pb-6 no-underline"><Logo className="text-[25px]" /></a>
        <nav className="flex flex-col gap-0.5">
          {TABS.map(([k, icon, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
              className={`w-full flex items-center gap-[11px] px-2.5 py-2 rounded-ctl font-medium transition-colors ${tab === k ? "bg-ink/[.09] text-ink" : "text-ink-2 hover:text-ink hover:bg-raised"}`}>
              <Icon name={icon} className="w-[18px] h-[18px]" />
              <span className="flex-1 text-left">{label}</span>
              {k === "matches" && user.match_count > 0 && (
                <span className="text-xs tabular-nums text-ink-2">{user.match_count}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-3 px-2.5 py-2">
          <Avatar u={user} className="w-8 h-8 text-sm" />
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{user.name}</div>
            <div className="text-xs text-ink-3">{user.swipe_count} swipes</div>
          </div>
          <button onClick={logout} title="Log out" aria-label="Log out" className="w-8 h-8 grid place-items-center rounded-ctl border border-ink/10 text-ink-2 hover:text-ink hover:border-ink/20">
            <Icon name="logout" className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile header */}
        <header className="md:hidden flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+0.6rem)] pb-2">
          <Logo className="text-[22px]" />
          <button onClick={() => setTab("settings")} aria-label="Account"><Avatar u={user} className="w-8 h-8 text-sm" /></button>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto">
          {tab === "deck" && <Deck key={user.id} userId={user.id} onMatch={refreshUser} onOpenMatches={() => setTab("matches")} onOpenFilters={() => setTab("settings")} />}
          {tab === "matches" && <Matches onDiscover={() => setTab("deck")} />}
          {tab === "taste" && (
            <Taste userId={user.id} onboarding={onboarding}
              onDone={async () => { await refreshUser(); if (onboarding) setTab("deck"); }} />
          )}
          {tab === "settings" && <SettingsPage user={user} onLogout={logout} />}
        </main>

        {/* Mobile tab bar: same as "Who watched what" */}
        <nav className="md:hidden flex px-1.5 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.4rem)] border-t border-ink/10 bg-surface/90 backdrop-blur-[14px]">
          {TABS.map(([k, icon, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
              className={`relative flex-1 py-1.5 flex flex-col items-center gap-0.5 text-[10.5px] font-medium ${tab === k ? "text-ink" : "text-ink-3"}`}>
              <Icon name={icon} className="w-[22px] h-[22px]" />
              {label}
              {k === "matches" && user.match_count > 0 && (
                <span className="absolute top-0 left-1/2 ml-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-ink text-den text-[10px] font-bold grid place-items-center tabular-nums">
                  {user.match_count}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>
      {unseen[0] && <MatchModal key={unseen[0].id} match={unseen[0]} more={unseen.length - 1} onClose={() => dismissUnseen()} onOpenMatches={() => dismissUnseen(true)} />}
      <Toaster />
    </div>
  );
}

function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onLogin(await api.login(username, password));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input = "w-full px-3.5 py-3 rounded-ctl bg-surface border border-ink/20 outline-none placeholder:text-ink-3 focus:border-ink transition-colors";
  return (
    <div className="min-h-full flex flex-col px-6 sm:px-12 pt-[calc(env(safe-area-inset-top)+2rem)] pb-10">
      <Logo className="text-[25px]" />
      <div className="flex-1 grid lg:grid-cols-[1fr_360px] gap-10 lg:gap-20 items-end lg:items-center max-w-6xl w-full mx-auto py-10">
        <h1 className="font-display font-light text-[clamp(52px,8vw,112px)] leading-[.95] max-w-[12ch] [text-wrap:balance]">
          <b className="font-extrabold">Swipe</b> on your own. <b className="font-extrabold">Watch</b> what you both said yes to.
        </h1>
        <form onSubmit={submit} className="space-y-3 w-full max-w-sm">
          <label htmlFor="login-user" className="block font-display font-bold text-2xl leading-none mb-1">Sign in with Jellyfin</label>
          <input id="login-user" autoFocus autoComplete="username" autoCapitalize="none" placeholder="Username" value={username}
            onChange={(e) => setUsername(e.target.value)} className={input} />
          <input type="password" aria-label="Password" autoComplete="current-password" placeholder="Password" value={password}
            onChange={(e) => setPassword(e.target.value)} className={input} />
          {error && <div role="alert" className="text-sm text-bad border border-bad/40 bg-bad/10 rounded-ctl px-3 py-2">{error}</div>}
          <button disabled={busy || !username} className={`${btnPrimary} w-full py-3 mt-1`}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="text-sm text-ink-3 pt-1">Use the same account you watch with.</p>
        </form>
      </div>
    </div>
  );
}
