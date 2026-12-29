"use client";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { fmtDateTime, KINDS, type Kind, ROLES, shortName } from "@/lib/shared";
import { Admin, Profile, Staff } from "./Admin";
import { Dashboard, Statistics } from "./Dashboard";
import { DocForm, EditDoc } from "./DocForm";
import { DocView } from "./DocView";
import { Journal } from "./Journal";
import { Control, Tasks } from "./Tasks";
import { LoginScene } from "./three";
import { api, AppContext, Loading, personName, type Session, useData } from "./ui";

const DEMO = [
  ["predsedatel", "Председатель"], ["zam1", "Заместитель"], ["nach1", "Начальник отдела"],
  ["sotr1", "Сотрудник"], ["kanc", "Делопроизводитель"], ["admin", "Администратор"],
];

function Login({ demo, onDone }: { demo: boolean; onDone: () => Promise<void> }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function enter(l: string, p: string) {
    setBusy(true);
    setError("");
    try {
      await api("/api/auth", "POST", { login: l, password: p });
      window.location.assign("#/dashboard");
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="relative grid min-h-screen place-items-center p-4">
      <LoginScene />
      <form className="card relative w-full max-w-md !bg-[#0d1528]/85 backdrop-blur-xl" onSubmit={(e: FormEvent) => (e.preventDefault(), enter(login, password))}>
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-2xl">🎓</div>
          <h1 className="text-xl font-bold">Электронный документооборот</h1>
          <p className="mt-1 text-sm text-slate-400">Комитет по образованию Администрации МО «Город Майкоп»</p>
        </div>
        <input className="input mb-3" placeholder="Логин" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} required />
        <input className="input mb-3" type="password" placeholder="Пароль" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="mb-3 text-sm text-rose-300" role="alert">{error}</p>}
        <button className="btn w-full" disabled={busy}>{busy ? "Вход…" : "Войти"}</button>
        {demo && (
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="mb-2 text-center text-xs text-slate-500">Демо-режим: вход в один клик (пароль demo123). Все лица вымышлены.</p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO.map(([l, name]) => <button key={l} type="button" className="btn-ghost" disabled={busy} onClick={() => enter(l, "demo123")}>{name}</button>)}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
type Notes = { items: { id: number; documentId: number | null; text: string; read: boolean; createdAt: string }[]; unread: number };

function Bell() {
  const { data, refresh } = useData<Notes>("/api/notifications", 10000);
  const [open, setOpen] = useState(false);
  const mark = (id?: number) => api("/api/notifications", "POST", { id }).then(refresh, () => {});
  return (
    <div className="relative">
      <button className="btn-ghost relative" onClick={() => setOpen(!open)} aria-label={`Уведомления: ${data?.unread ?? 0} непрочитанных`}>
        🔔
        {!!data?.unread && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-rose-500 px-1.5 text-[10px] font-bold">{data.unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 max-h-[70vh] w-80 overflow-y-auto !bg-[#111a2e] !p-2">
          <button className="w-full cursor-pointer p-1 text-right text-xs text-sky-300" onClick={() => mark()}>Прочитать все</button>
          {data?.items.map((n) => (
            <a key={n.id} href={n.documentId ? `#/doc/${n.documentId}` : "#/dashboard"} onClick={() => (mark(n.id), setOpen(false))} className={`block rounded-lg p-2 text-sm hover:bg-white/5 ${n.read ? "text-slate-500" : ""}`}>
              {n.text}
              <span className="block text-xs text-slate-600">{fmtDateTime(n.createdAt)}</span>
            </a>
          ))}
          {!data?.items.length && <p className="p-3 text-sm text-slate-500">Уведомлений нет</p>}
        </div>
      )}
    </div>
  );
}

function Page({ path, search }: { path: string[]; search: string }) {
  const [page, a] = path;
  if (page === "docs") return <Journal key={a} kind={a as Kind} />;
  if (page === "queue") return <Journal key={a} queue={a} />;
  if (page === "search") return <Journal key={search} search={search} />;
  if (page === "new" && a in KINDS) return <DocForm key={a} kind={a as Kind} />;
  if (page === "edit") return <EditDoc key={a} id={Number(a)} />;
  if (page === "doc") return <DocView key={a} id={Number(a)} />;
  if (page === "tasks") return <Tasks key={a} issued={a === "issued"} />;
  if (page === "control") return <Control />;
  if (page === "stats") return <Statistics />;
  if (page === "staff") return <Staff />;
  if (page === "profile") return <Profile />;
  if (page === "admin") return <Admin />;
  return <Dashboard />;
}

export default function App() {
  const [state, setState] = useState<(Partial<Session> & { demo: boolean }) | null>(null);
  const [fatal, setFatal] = useState("");
  const [hash, setHash] = useState("");
  const [menu, setMenu] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string; error: boolean }[]>([]);
  const [search, setSearch] = useState("");

  const reload = useCallback(async () => {
    try {
      setState(await api<Session>("/api/auth"));
      setFatal("");
    } catch (e) {
      setFatal((e as Error).message);
    }
  }, []);
  const toast = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    const onHash = () => {
      setHash(location.hash);
      setMenu(false);
      window.scrollTo(0, 0);
    };
    const onLogout = () => setState((s) => ({ demo: !!s?.demo }));
    onHash();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
    window.addEventListener("hashchange", onHash);
    window.addEventListener("sed:logout", onLogout);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("sed:logout", onLogout);
    };
  }, [reload]);

  if (!state) return <Loading error={fatal} />;
  if (!state.user) return <Login demo={state.demo} onDone={reload} />;
  const session = state as Session;
  const me = session.user;
  const path = hash.replace(/^#\//, "").split("/");
  const active = `#/${path.slice(0, 2).join("/")}`;

  const nav: ([string, string, string] | string)[] = [
    ["#/dashboard", "📊", "Дашборд"],
    "Документы",
    ["#/docs/incoming", "📥", "Входящие"],
    ["#/docs/outgoing", "📤", "Исходящие"],
    ["#/docs/internal", "📝", "Служебные записки"],
    ["#/docs/order", "📜", "Приказы"],
    "Моя работа",
    ["#/tasks", "📌", "Поручения"],
    ...(["chairman", "deputy"].includes(me.role) ? [["#/queue/sign", "✍️", "На подпись"] as [string, string, string]] : []),
    ["#/queue/approve", "🤝", "На согласование"],
    ["#/queue/ack", "👁️", "На ознакомление"],
    ["#/queue/drafts", "🗒️", "Мои проекты"],
    ...(["clerk", "chairman"].includes(me.role) ? [["#/queue/register", "🗂️", "На регистрацию"] as [string, string, string]] : []),
    "Управление",
    ["#/control", "⏱️", "Контроль сроков"],
    ["#/stats", "📈", "Статистика"],
    ["#/staff", "👥", "Структура"],
    ["#/profile", "👤", "Кабинет и ЭП"],
    ...(me.role === "admin" ? [["#/admin", "⚙️", "Администрирование"] as [string, string, string]] : []),
  ];

  return (
    <AppContext.Provider value={{ ...session, toast, reload, person: (id) => personName(session.users, id) }}>
      <div className="flex min-h-screen">
        <aside className={`${menu ? "fixed inset-y-0 left-0 z-40 block" : "hidden"} w-64 shrink-0 overflow-y-auto border-r border-white/10 bg-[#0a1122] p-3 lg:sticky lg:top-0 lg:block lg:h-screen`}>
          <div className="mb-4 flex items-center gap-3 px-2">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600">🎓</span>
            <div className="leading-tight">
              <b>СЭД Образование</b>
              <p className="text-xs text-slate-500">г. Майкоп</p>
            </div>
          </div>
          <nav>
            {nav.map((n) =>
              typeof n === "string" ? (
                <p key={n} className="mb-1 mt-4 px-3 text-[11px] uppercase tracking-widest text-slate-600">{n}</p>
              ) : (
                <a key={n[0]} href={n[0]} className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm ${active === n[0] || (n[0] === "#/dashboard" && !path[0]) ? "bg-sky-500/15 text-sky-200" : "text-slate-400 hover:bg-white/5"}`}>
                  <span aria-hidden>{n[1]}</span>
                  {n[2]}
                </a>
              ),
            )}
          </nav>
        </aside>
        {menu && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setMenu(false)} />}
        <div className="min-w-0 flex-1">
          <header className="topbar sticky top-0 z-30 flex items-center gap-3 border-b border-white/10 bg-[#080d1a]/85 px-4 py-3 backdrop-blur">
            <button className="btn-ghost lg:hidden" onClick={() => setMenu(true)} aria-label="Меню">☰</button>
            <form className="min-w-0 max-w-md flex-1" onSubmit={(e) => (e.preventDefault(), (location.hash = "#/search"))}>
              <input className="input" placeholder="🔍 Поиск по всем документам… (Enter)" value={search} onChange={(e) => setSearch(e.target.value)} />
            </form>
            <div className="flex-1" />
            <Bell />
            <a href="#/profile" className="hidden text-right leading-tight sm:block">
              <span className="block text-sm font-medium">{shortName(me.fullName)}</span>
              <span className="text-xs text-slate-500">{ROLES[me.role]}</span>
            </a>
            <button className="btn-ghost" onClick={() => api("/api/auth", "DELETE").finally(() => ((location.hash = ""), setState({ demo: session.demo })))}>Выход</button>
          </header>
          <main className="p-4 lg:p-6">
            <Page path={path} search={search} />
          </main>
        </div>
      </div>
      <div className="fixed bottom-4 right-4 z-[60] space-y-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`max-w-sm rounded-xl border px-4 py-3 text-sm shadow-xl ${t.error ? "border-rose-400/40 bg-rose-950" : "border-emerald-400/40 bg-emerald-950"}`}>{t.text}</div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
