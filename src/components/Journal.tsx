"use client";
import { useEffect, useState } from "react";
import { fmtDate, isOverdue, KINDS, type Kind, PRIORITIES, shortName, STATUSES } from "@/lib/shared";
import { Empty, Loading, Status, useApp, useData } from "./ui";

export type Row = { id: number; kind: Kind; status: string; regNumber: string | null; regDate: string | null; title: string; correspondent: string; externalNumber: string; priority: string; dueDate: string | null; controlled: boolean; createdAt: string; author: string };

const QUEUES: Record<string, string> = {
  sign: "На подпись", approve: "На согласование", ack: "На ознакомление", drafts: "Мои проекты", register: "Ожидают регистрации", control: "Документы на контроле",
};

export function Journal({ kind, queue, search }: { kind?: Kind; queue?: string; search?: string }) {
  const { user, departments } = useApp();
  const [f, setF] = useState({ q: search ?? "", status: "", dept: "", from: "", to: "" });
  const [query, setQuery] = useState(f);
  const [page, setPage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(f);
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [f]);
  const params = new URLSearchParams(Object.entries({ kind: kind ?? "", queue: queue ?? "", ...query }).filter(([, v]) => v)).toString();
  const { data, error } = useData<{ rows: Row[]; total: number; pageSize: number }>(`/api/documents?${params}&page=${page}`, 20000);
  const canCreate = kind && user.role !== "admin" && (kind !== "incoming" || ["clerk", "chairman"].includes(user.role));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{kind ? KINDS[kind].many : queue ? QUEUES[queue] : "Поиск документов"}</h1>
        <div className="flex gap-2">
          <a className="btn-ghost" href={`/api/documents?${params}&format=csv`} download>⬇ Выгрузить CSV</a>
          {canCreate && <a className="btn" href={`#/new/${kind}`}>＋ {kind === "incoming" ? "Зарегистрировать" : "Создать"}</a>}
        </div>
      </div>
      <div className="card grid gap-2 !p-3 sm:grid-cols-2 lg:grid-cols-6">
        <input className="input lg:col-span-2" placeholder="Номер, тема, корреспондент, текст…" value={f.q} onChange={set("q")} aria-label="Поиск" />
        <select className="input" value={f.status} onChange={set("status")} aria-label="Статус">
          <option value="">Все статусы</option>
          {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select className="input" value={f.dept} onChange={set("dept")} aria-label="Отдел">
          <option value="">Все отделы</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <input type="date" className="input" value={f.from} onChange={set("from")} aria-label="Дата с" title="Дата с" />
        <input type="date" className="input" value={f.to} onChange={set("to")} aria-label="Дата по" title="Дата по" />
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <div className="card overflow-x-auto !p-2">
          <table className="table min-w-[760px]">
            <thead><tr><th>Номер / дата</th><th>Краткое содержание</th><th>Корреспондент</th><th>Автор</th><th>Срок</th><th>Статус</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="cursor-pointer" onClick={() => (location.hash = `#/doc/${r.id}`)}>
                  <td className="whitespace-nowrap">
                    <a href={`#/doc/${r.id}`} className="font-semibold" style={{ color: KINDS[r.kind].color }}>{r.regNumber ?? "б/н"}</a>
                    <div className="text-xs text-slate-500">{fmtDate(r.regDate ?? r.createdAt)}</div>
                  </td>
                  <td>
                    {r.controlled && <span title="На контроле">🚩 </span>}
                    {r.title}
                    {r.priority !== "normal" && <span className="badge ml-2 border-rose-400/40 text-rose-300">{PRIORITIES[r.priority]}</span>}
                    {!kind && <div className="text-xs text-slate-500">{KINDS[r.kind].one}</div>}
                  </td>
                  <td className="text-slate-400">{r.correspondent || "—"}{r.externalNumber && <div className="text-xs text-slate-600">№ {r.externalNumber}</div>}</td>
                  <td className="whitespace-nowrap text-slate-400">{shortName(r.author)}</td>
                  <td className={`whitespace-nowrap ${isOverdue(r.dueDate, r.status) ? "text-rose-300" : "text-slate-400"}`}>{r.dueDate ? fmtDate(r.dueDate) : "—"}</td>
                  <td><Status value={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.rows.length && <Empty text="Документы не найдены" />}
          <div className="flex items-center justify-between px-3 py-2 text-sm text-slate-500">
            <span>Всего: {data.total}</span>
            <div className="flex items-center gap-2">
              <button className="btn-ghost" disabled={!page} onClick={() => setPage(page - 1)}>←</button>
              {page + 1} / {Math.max(1, Math.ceil(data.total / data.pageSize))}
              <button className="btn-ghost" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>→</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
