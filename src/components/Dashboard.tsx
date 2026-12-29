"use client";
import { useState } from "react";
import { ASSIGNMENT_STATUSES, fmtDate, fmtDateTime, isOverdue, KINDS, type Kind, ROLES, STATUSES, todayISO } from "@/lib/shared";
import { AreaChart, Donut, Gauge, HBars } from "./charts";
import { Bars3D } from "./three";
import { Card, Empty, Loading, useApp, useData } from "./ui";

export type Discipline = { tasks: number; onTime: number; late: number; open: number; rate: number | null };
export type Stats = {
  kpi: Discipline & { total: number; incoming: number; outgoing: number; inWork: number; overdue: number; controlled: number };
  queue: { sign: number; approve: number; tasks: number; check: number; ack: number; register: number };
  months: ({ label: string } & Record<Kind, number>)[];
  byStatus: Record<string, number>;
  byKind: Record<string, number>;
  byDepartment: (Discipline & { id: number; name: string; short: string; docs: number })[];
  executors: (Discipline & { name: string })[];
  correspondents: [string, number][];
  deadlines: { id: number; documentId: number; text: string; dueDate: string; status: string; who: string; title: string }[];
  activity: { id: number; documentId: number; action: string; createdAt: string; user: string; title: string }[];
};

const series = (Object.keys(KINDS) as Kind[]).map((k) => ({ key: k, name: KINDS[k].many, color: KINDS[k].color }));
const statusItems = (s: Record<string, number>) => Object.entries(STATUSES).filter(([k]) => s[k]).map(([k, v]) => ({ label: v.label, value: s[k], color: v.color }));

function Kpi({ label, value, color, href, hint }: { label: string; value: number | string; color: string; href: string; hint?: string }) {
  return (
    <a href={href} className="card relative overflow-hidden transition hover:-translate-y-0.5 hover:border-white/25">
      <i className="absolute inset-x-0 top-0 h-0.5" style={{ background: color }} />
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-3xl font-bold" style={{ color }}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </a>
  );
}

export function Dashboard() {
  const { user } = useApp();
  const { data, error } = useData<Stats>("/api/dashboard?days=365", 30000);
  if (!data) return <Loading error={error} />;
  const { kpi, queue } = data;
  const todo = [
    { n: queue.sign, text: "на подпись", href: "#/queue/sign", icon: "✍️" },
    { n: queue.approve, text: "на согласование", href: "#/queue/approve", icon: "🤝" },
    { n: queue.tasks, text: "моих поручений", href: "#/tasks", icon: "📌" },
    { n: queue.check, text: "отчётов на проверку", href: "#/tasks/issued", icon: "🔎" },
    { n: queue.ack, text: "на ознакомление", href: "#/queue/ack", icon: "👁️" },
    { n: queue.register, text: "ждут регистрации", href: "#/queue/register", icon: "🗂️" },
  ].filter((t) => t.n);

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3 !bg-gradient-to-r from-sky-500/15 to-indigo-500/10">
        <div>
          <h1 className="text-2xl font-bold">Здравствуйте, {user.fullName.split(" ").slice(1).join(" ") || user.fullName}!</h1>
          <p className="text-sm text-slate-400">{ROLES[user.role]} · {fmtDate(new Date())}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {todo.map((t) => (
            <a key={t.href} href={t.href} className="btn-ghost">{t.icon} <b className="text-sky-300">{t.n}</b> {t.text}</a>
          ))}
          {!todo.length && <span className="text-sm text-emerald-300">✓ Все задачи выполнены</span>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <Kpi label="Документов за год" value={kpi.total} color="#e2e8f0" href="#/stats" />
        <Kpi label="Входящих" value={kpi.incoming} color="#38bdf8" href="#/docs/incoming" />
        <Kpi label="Исходящих" value={kpi.outgoing} color="#a78bfa" href="#/docs/outgoing" />
        <Kpi label="В работе" value={kpi.inWork} color="#fbbf24" href="#/control" hint="согласование, подпись, исполнение" />
        <Kpi label="Просрочено" value={kpi.overdue} color="#f87171" href="#/control" hint="поручений" />
        <Kpi label="На контроле" value={kpi.controlled} color="#2dd4bf" href="#/control" />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title="Динамика документооборота" className="xl:col-span-2"><AreaChart data={data.months} series={series} /></Card>
        <Card title="Исполнительская дисциплина">
          <Gauge value={kpi.rate} />
          <div className="mt-4 grid grid-cols-3 text-center text-xs text-slate-500">
            <div><b className="block text-lg text-emerald-300">{kpi.onTime}</b>в срок</div>
            <div><b className="block text-lg text-rose-300">{kpi.late}</b>с нарушением</div>
            <div><b className="block text-lg text-sky-300">{kpi.open}</b>в работе</div>
          </div>
        </Card>
        <Card title="Нагрузка по отделам · 3D" className="xl:col-span-2">
          <Bars3D
            data={data.byDepartment.filter((d) => d.docs || d.tasks).map((d) => ({ name: d.short, values: [d.docs, d.tasks] }))}
            series={[{ name: "Документы", color: "#38bdf8" }, { name: "Поручения", color: "#a78bfa" }]}
          />
        </Card>
        <Card title="Статусы документов"><Donut items={statusItems(data.byStatus)} caption="документов" /></Card>
        <Card title="Ближайшие сроки" extra={<a className="text-xs text-sky-300" href="#/control">Все →</a>}>
          {data.deadlines.slice(0, 6).map((d) => (
            <a key={d.id} href={`#/doc/${d.documentId}`} className="mb-2 block rounded-xl border border-white/5 p-2.5 text-sm hover:bg-white/5">
              <p className="truncate">{d.title}</p>
              <p className={`text-xs ${isOverdue(d.dueDate, d.status) ? "text-rose-300" : d.dueDate === todayISO() ? "text-amber-300" : "text-slate-500"}`}>
                {fmtDate(d.dueDate)} · {d.who} · {ASSIGNMENT_STATUSES[d.status].label}
              </p>
            </a>
          ))}
          {!data.deadlines.length && <Empty text="Открытых поручений нет" />}
        </Card>
        <Card title="Лента событий" className="xl:col-span-2">
          <ul className="space-y-2.5">
            {data.activity.map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <i className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sky-400" />
                <a href={`#/doc/${a.documentId}`} className="min-w-0 hover:text-sky-300">
                  <p className="truncate"><b>{a.action}</b> — {a.title}</p>
                  <p className="text-xs text-slate-500">{a.user} · {fmtDateTime(a.createdAt)}</p>
                </a>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export function Statistics() {
  const [days, setDays] = useState(365);
  const { data, error } = useData<Stats>(`/api/dashboard?days=${days}`);
  const [metric, setMetric] = useState<"docs" | "discipline">("discipline");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Статистика и аналитика</h1>
        <div className="no-print flex flex-wrap gap-2">
          {([[30, "Месяц"], [90, "Квартал"], [365, "Год"], [3650, "Всё время"]] as const).map(([d, l]) => (
            <button key={d} className={days === d ? "btn" : "btn-ghost"} onClick={() => setDays(d)}>{l}</button>
          ))}
          <button className="btn-ghost" onClick={() => window.print()}>🖨 Печать</button>
        </div>
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <Card title="Виды документов">
            <Donut caption="за период" items={series.map((s) => ({ label: s.name, color: s.color, value: data.byKind[s.key] ?? 0 }))} />
          </Card>
          <Card title="Статусы"><Donut caption="за период" items={statusItems(data.byStatus)} /></Card>
          <Card
            title="Отделы · 3D"
            className="xl:col-span-2"
            extra={
              <select className="input !w-auto" value={metric} onChange={(e) => setMetric(e.target.value as "docs")} aria-label="Показатель">
                <option value="discipline">Исполнение поручений</option>
                <option value="docs">Количество документов</option>
              </select>
            }
          >
            <Bars3D
              data={data.byDepartment.filter((d) => d.docs || d.tasks).map((d) => ({ name: d.short, values: metric === "docs" ? [d.docs] : [d.onTime, d.late, d.open] }))}
              series={metric === "docs" ? [{ name: "Документы", color: "#38bdf8" }] : [{ name: "В срок", color: "#4ade80" }, { name: "С нарушением", color: "#f87171" }, { name: "В работе", color: "#818cf8" }]}
            />
          </Card>
          <Card title="Дисциплина по отделам" className="xl:col-span-2">
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Отдел</th><th>Документов</th><th>Поручений</th><th>В срок</th><th>С нарушением</th><th>В работе</th><th>% в срок</th></tr></thead>
                <tbody>
                  {data.byDepartment.map((d) => (
                    <tr key={d.id}>
                      <td>{d.name}</td><td>{d.docs}</td><td>{d.tasks}</td>
                      <td className="text-emerald-300">{d.onTime}</td><td className="text-rose-300">{d.late}</td><td>{d.open}</td>
                      <td className="font-bold">{d.rate === null ? "—" : `${d.rate}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Загрузка исполнителей (поручения)">
            <HBars items={data.executors.map((e) => ({ label: `${e.name}${e.rate === null ? "" : ` · ${e.rate}% в срок`}`, value: e.tasks }))} />
          </Card>
          <Card title="Основные корреспонденты">
            <HBars items={data.correspondents.map(([label, value]) => ({ label, value, color: "linear-gradient(90deg,#34d399,#22d3ee)" }))} />
          </Card>
          <Card title="Динамика за 12 месяцев" className="xl:col-span-2"><AreaChart data={data.months} series={series} /></Card>
        </div>
      )}
    </div>
  );
}
