import { useEffect, useState } from "react";
import { api, User } from "./api";
import Deck from "./Deck";
import { Matches, SettingsPage, Taste } from "./Pages";
import { Avatar, btnPrimary, Icon, IconName, Logo, Toaster } from "./ui";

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
    refreshUser();
    const onLogout = () => setUser(null);
    const onHash = () => setTabState(readHash());
    window.addEventListener("matcharr:logout", onLogout);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("matcharr:logout", onLogout);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  if (user === undefined)
    return (
      <div className="h-full grid place-items-center">
        <Logo className="text-3xl animate-pulse" />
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
    <div className="h-full flex text-zinc-100">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-white/5 bg-zinc-950/60 p-5">
        <Logo className="text-2xl px-2" />
        <nav className="mt-10 space-y-1">
          {TABS.map(([k, icon, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold transition ${tab === k ? "bg-white/10 text-white" : "text-zinc-400 hover:text-white hover:bg-white/5"}`}>
              <Icon name={icon} filled={tab === k && icon === "heart"} className={`w-5 h-5 ${tab === k ? "text-rose-400" : ""}`} />
              <span className="flex-1 text-left">{label}</span>
              {k === "matches" && user.match_count > 0 && (
                <span className="px-2 rounded-full bg-rose-500 text-white text-xs font-bold">{user.match_count}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-3 p-3 rounded-2xl glass">
          <Avatar u={user} />
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{user.name}</div>
            <div className="text-xs text-zinc-400">{user.swipe_count} swipes · {user.match_count} matches</div>
          </div>
          <button onClick={logout} title="Log out" aria-label="Log out" className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10">
            <Icon name="logout" className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile header */}
        <header className="md:hidden flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2">
          <Logo />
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

        {/* Mobile tab bar */}
        <nav className="md:hidden flex px-2 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.4rem)] border-t border-white/5 bg-zinc-950/80 backdrop-blur-xl">
          {TABS.map(([k, icon, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
              className={`relative flex-1 py-1 flex flex-col items-center gap-0.5 text-[11px] font-semibold transition ${tab === k ? "text-white" : "text-zinc-500"}`}>
              <span className={`grid place-items-center w-12 h-7 rounded-full transition ${tab === k ? "bg-rose-500/15 text-rose-400" : ""}`}>
                <Icon name={icon} filled={tab === k && icon === "heart"} className="w-5 h-5" />
              </span>
              {label}
              {k === "matches" && user.match_count > 0 && (
                <span className="absolute top-0 left-1/2 ml-2 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold grid place-items-center">
                  {user.match_count}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>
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

  const input = "w-full px-4 py-3.5 rounded-2xl bg-white/5 border border-white/10 outline-none placeholder:text-zinc-500 focus:border-rose-400 focus:bg-white/10 transition";
  return (
    <div className="relative h-full overflow-hidden flex items-center justify-center p-6">
      <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-rose-600/30 blur-3xl animate-[float_14s_ease-in-out_infinite]" />
      <div className="absolute -bottom-40 -right-24 w-[28rem] h-[28rem] rounded-full bg-fuchsia-700/25 blur-3xl animate-[float_18s_ease-in-out_infinite_reverse]" />
      <div className="relative w-full max-w-sm animate-[rise_.5s_ease-out]">
        <div className="flex flex-col items-center text-center mb-8">
          <Logo className="text-4xl" />
          <p className="text-zinc-400 mt-3">Swipe together. Watch what you <span className="text-white font-semibold">both</span> love.</p>
        </div>
        <form onSubmit={submit} className="p-6 rounded-3xl glass shadow-2xl space-y-3">
          <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider">Jellyfin account</label>
          <input autoFocus autoComplete="username" autoCapitalize="none" placeholder="Username" value={username}
            onChange={(e) => setUsername(e.target.value)} className={input} />
          <input type="password" autoComplete="current-password" placeholder="Password" value={password}
            onChange={(e) => setPassword(e.target.value)} className={input} />
          {error && <div role="alert" className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{error}</div>}
          <button disabled={busy || !username} className={`${btnPrimary} w-full py-3.5 mt-2`}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
