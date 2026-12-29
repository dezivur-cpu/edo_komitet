"use client";
import { useState } from "react";
import { fmtDate, isOverdue, KINDS, type Kind, todayISO } from "@/lib/shared";
import type { Stats } from "./Dashboard";
import { type Task, TaskActions } from "./DocView";
import { Journal } from "./Journal";
import { Card, Empty, Loading, TaskStatus, useApp, useData } from "./ui";

type Full = Task & { title: string; regNumber: string | null; kind: Kind };

export function Tasks({ issued }: { issued?: boolean }) {
  const { person } = useApp();
  const { data, error, refresh } = useData<{ rows: Full[] }>(`/api/assignments?scope=${issued ? "issued" : "mine"}`, 20000);
  const [all, setAll] = useState(false);
  const rows = data?.rows.filter((r) => all || r.status !== "accepted") ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Поручения</h1>
        <div className="flex items-center gap-2">
          <a className={issued ? "btn-ghost" : "btn"} href="#/tasks">Мне</a>
          <a className={issued ? "btn" : "btn-ghost"} href="#/tasks/issued">От меня</a>
          <label className="ml-2 flex items-center gap-1.5 text-sm text-slate-400"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> с исполненными</label>
        </div>
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((r) => (
            <div key={r.id} className={`card ${isOverdue(r.dueDate, r.status) ? "!border-rose-400/40" : ""}`}>
              <div className="flex justify-between gap-2">
                <a href={`#/doc/${r.documentId}`} className="text-sm" style={{ color: KINDS[r.kind].color }}>{r.regNumber ?? "б/н"} · {r.title}</a>
                <TaskStatus value={r.status} />
              </div>
              <p className="mt-2">{r.text}</p>
              <p className="mt-1 text-xs text-slate-500">
                {issued ? `Исполнитель: ${person(r.assigneeId)}` : `Поручил: ${person(r.authorId)}`} ·{" "}
                <span className={isOverdue(r.dueDate, r.status) ? "text-rose-300" : ""}>срок {fmtDate(r.dueDate)}</span>
              </p>
              {r.report && <p className="mt-2 rounded-lg bg-white/5 p-2 text-xs">Отчёт: {r.report}</p>}
              <div className="mt-3"><TaskActions task={r} onDone={refresh} /></div>
            </div>
          ))}
          {!rows.length && <Card className="lg:col-span-2"><Empty text="Поручений нет" /></Card>}
        </div>
      )}
    </div>
  );
}

export function Control() {
  const { data } = useData<Stats>("/api/dashboard", 30000);
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [day, setDay] = useState("");
  const [y, m] = month.split("-").map(Number);
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const shift = (d: number) => {
    setMonth(new Date(Date.UTC(y, m - 1 + d, 1)).toISOString().slice(0, 7));
    setDay("");
  };
  const list = data?.deadlines.filter((d) => (day ? d.dueDate === day : true)) ?? [];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Контроль исполнения</h1>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title={new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" })}
          extra={<div className="flex gap-1"><button className="btn-ghost" onClick={() => shift(-1)} aria-label="Предыдущий месяц">←</button><button className="btn-ghost" onClick={() => shift(1)} aria-label="Следующий месяц">→</button></div>}
        >
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => <b key={d} className="py-1 text-slate-500">{d}</b>)}
            {Array.from({ length: offset }, (_, i) => <span key={`e${i}`} />)}
            {Array.from({ length }, (_, i) => {
              const iso = `${month}-${String(i + 1).padStart(2, "0")}`;
              const n = data?.deadlines.filter((d) => d.dueDate === iso).length ?? 0;
              return (
                <button key={iso} onClick={() => setDay(day === iso ? "" : iso)} className={`h-14 cursor-pointer rounded-lg border ${day === iso ? "border-sky-400" : iso === todayISO() ? "border-amber-400/60" : "border-white/5"} hover:bg-white/5`}>
                  <span>{i + 1}</span>
                  {n > 0 && <span className={`mx-auto mt-1 block w-fit rounded-full px-1.5 ${iso < todayISO() ? "bg-rose-500/30 text-rose-200" : "bg-sky-500/30 text-sky-200"}`}>{n}</span>}
                </button>
              );
            })}
          </div>
        </Card>
        <Card title={day ? `Сроки на ${fmtDate(day)}` : "Все открытые поручения по срокам"} extra={day && <button className="btn-ghost" onClick={() => setDay("")}>Показать все</button>}>
          {!data && <Loading />}
          <div className="max-h-96 overflow-y-auto">
            {list.map((d) => (
              <a key={d.id} href={`#/doc/${d.documentId}`} className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-white/5 p-2.5 text-sm hover:bg-white/5">
                <span className="min-w-0"><span className="block truncate">{d.title}</span><span className="text-xs text-slate-500">{d.who}: {d.text}</span></span>
                <span className={`shrink-0 text-xs ${isOverdue(d.dueDate, d.status) ? "text-rose-300" : "text-slate-400"}`}>{fmtDate(d.dueDate)}</span>
              </a>
            ))}
            {data && !list.length && <Empty text="Нет поручений" />}
          </div>
        </Card>
      </div>
      <Journal queue="control" />
    </div>
  );
}
