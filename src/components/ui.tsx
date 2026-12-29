"use client";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { ASSIGNMENT_STATUSES, type Role, shortName, STATUSES } from "@/lib/shared";

export type Person = { id: number; login: string; fullName: string; position: string; role: Role; departmentId: number | null; email: string; phone: string; certThumbprint: string; active: boolean };
export type Dept = { id: number; name: string; short: string; code: string; deputyId: number | null };
export type Session = { user: Person; users: Person[]; departments: Dept[]; correspondents: string[]; allowDemoSign: boolean; demo: boolean };

export async function api<T = Record<string, unknown>>(url: string, method = "GET", body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(url, {
    method,
    headers: { "x-sed": "1", ...(body && !form ? { "content-type": "application/json" } : {}) },
    body: form ? body : body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith("/api/auth")) window.dispatchEvent(new Event("sed:logout"));
    throw new Error(data.error || `Ошибка ${res.status}`);
  }
  return data as T;
}

type Ctx = Session & {
  toast: (text: string, error?: boolean) => void;
  reload: () => Promise<void>;
  person: (id: number | null | undefined) => string;
};
export const AppContext = createContext<Ctx>(null!);
export const useApp = () => useContext(AppContext);
export const personName = (users: Person[], id: number | null | undefined) => {
  const u = users.find((x) => x.id === id);
  return u ? shortName(u.fullName) : "—";
};

/** Загрузка данных с сервера с возможностью обновления и периодического опроса. */
export function useData<T>(url: string, every = 0) {
  const [state, setState] = useState<{ url: string; data?: T; error: string }>({ url, error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const run = () =>
      api<T>(url).then(
        (data) => alive && setState({ url, data, error: "" }),
        (e: Error) => alive && setState((s) => ({ url, data: s.url === url ? s.data : undefined, error: e.message })),
      );
    run();
    const timer = every ? setInterval(run, every) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [url, every, tick]);
  const current = state.url === url;
  return { data: current ? state.data : undefined, error: current ? state.error : "", refresh: useCallback(() => setTick((t) => t + 1), []) };
}

export function Status({ value, map = STATUSES }: { value: string; map?: typeof STATUSES }) {
  const s = map[value] ?? { label: value, color: "#94a3b8" };
  return (
    <span className="badge" style={{ color: s.color, borderColor: `${s.color}55`, background: `${s.color}14` }}>
      {s.label}
    </span>
  );
}
export const TaskStatus = ({ value }: { value: string }) => <Status value={value} map={ASSIGNMENT_STATUSES} />;

export function Card({ title, extra, children, className = "" }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || extra) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">{title}</h2>
          {extra}
        </header>
      )}
      {children}
    </section>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-xs text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-xl !bg-[#111a2e]" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button className="btn-ghost" onClick={onClose} aria-label="Закрыть">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PeoplePicker({ value, onChange, filter, ordered }: { value: number[]; onChange: (v: number[]) => void; filter?: (p: Person) => boolean; ordered?: boolean }) {
  const { users, user } = useApp();
  const [q, setQ] = useState("");
  const list = users.filter((u) => u.active && u.role !== "admin" && u.id !== user.id && (!filter || filter(u)) && `${u.fullName} ${u.position}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-2">
      <input className="input mb-2" placeholder="Поиск сотрудника…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-44 space-y-0.5 overflow-y-auto">
        {list.map((u) => {
          const i = value.indexOf(u.id);
          return (
            <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-white/5">
              <input type="checkbox" checked={i >= 0} onChange={() => onChange(i >= 0 ? value.filter((x) => x !== u.id) : [...value, u.id])} />
              <span className="flex-1">
                {shortName(u.fullName)} <span className="text-xs text-slate-500">— {u.position}</span>
              </span>
              {ordered && i >= 0 && <span className="badge border-cyan-400/40 text-cyan-300">{i + 1}</span>}
            </label>
          );
        })}
        {!list.length && <p className="px-2 py-1 text-sm text-slate-500">Никого не найдено</p>}
      </div>
    </div>
  );
}

export const Empty = ({ text }: { text: string }) => <p className="py-8 text-center text-sm text-slate-500">{text}</p>;
export const Loading = ({ error }: { error?: string }) =>
  error ? <p className="card text-rose-300">{error}</p> : <p className="animate-pulse py-10 text-center text-slate-500">Загрузка…</p>;
