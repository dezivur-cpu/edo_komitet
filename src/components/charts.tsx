"use client";
import { useState } from "react";

type Series = { key: string; name: string; color: string };

export function AreaChart({ data, series }: { data: Record<string, string | number>[]; series: Series[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = 240, L = 30, B = 24;
  const max = Math.max(4, ...data.flatMap((d) => series.map((s) => Number(d[s.key]))));
  const x = (i: number) => L + (i * (W - L - 10)) / (data.length - 1);
  const y = (v: number) => H - B - (v / max) * (H - B - 12);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Динамика документооборота по месяцам" onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - 10} y1={y(max * f)} y2={y(max * f)} stroke="#ffffff10" />
            <text x={L - 6} y={y(max * f) + 4} fontSize="10" fill="#64748b" textAnchor="end">{Math.round(max * f)}</text>
          </g>
        ))}
        {series.map((s) => {
          const line = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(Number(d[s.key]))}`).join("");
          return (
            <g key={s.key}>
              <defs>
                <linearGradient id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={s.color} stopOpacity="0.3" />
                  <stop offset="1" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={`${line}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#g-${s.key})`} />
              <path d={line} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" />
              {hover !== null && <circle cx={x(hover)} cy={y(Number(data[hover][s.key]))} r="4" fill={s.color} />}
            </g>
          );
        })}
        {data.map((d, i) => (
          <g key={i} onMouseEnter={() => setHover(i)}>
            <rect x={x(i) - 25} y="0" width="50" height={H} fill="transparent" />
            <text x={x(i)} y={H - 6} fontSize="10" fill={hover === i ? "#e2e8f0" : "#64748b"} textAnchor="middle">{d.label}</text>
          </g>
        ))}
      </svg>
      <div className="flex min-h-5 flex-wrap justify-center gap-4 text-xs text-slate-400">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.name}
            {hover !== null && <b className="text-slate-200">{data[hover][s.key]}</b>}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Donut({ items, caption }: { items: { label: string; value: number; color: string }[]; caption: string }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  const lengths = items.map((i) => (total ? (i.value / total) * 100 : 0));
  return (
    <div className="flex flex-wrap items-center justify-center gap-5">
      <svg viewBox="0 0 42 42" className="h-40 w-40" role="img" aria-label={caption}>
        <circle cx="21" cy="21" r="15.915" fill="none" stroke="#ffffff0d" strokeWidth="5" />
        {items.map((it, i) => (
          <circle key={it.label} cx="21" cy="21" r="15.915" fill="none" stroke={it.color} strokeWidth="5" strokeDasharray={`${lengths[i]} ${100 - lengths[i]}`} strokeDashoffset={25 - lengths.slice(0, i).reduce((a, b) => a + b, 0)}>
            <title>{`${it.label}: ${it.value}`}</title>
          </circle>
        ))}
        <text x="21" y="21.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#f1f5f9">{total}</text>
        <text x="21" y="26.5" textAnchor="middle" fontSize="3" fill="#64748b">{caption}</text>
      </svg>
      <ul className="min-w-40 space-y-1 text-xs">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-2">
            <i className="h-2.5 w-2.5 rounded-full" style={{ background: i.color }} />
            <span className="flex-1 text-slate-400">{i.label}</span>
            <b>{i.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Gauge({ value }: { value: number | null }) {
  const v = value ?? 0;
  const color = v >= 85 ? "#4ade80" : v >= 65 ? "#fbbf24" : "#f87171";
  return (
    <svg viewBox="0 0 200 120" className="mx-auto w-56" role="img" aria-label="Исполнительская дисциплина">
      <path d="M20 105 A80 80 0 0 1 180 105" fill="none" stroke="#ffffff10" strokeWidth="16" strokeLinecap="round" />
      <path d="M20 105 A80 80 0 0 1 180 105" fill="none" stroke={color} strokeWidth="16" strokeLinecap="round" pathLength="100" strokeDasharray={`${v} 200`} opacity={v ? 1 : 0} />
      <text x="100" y="92" textAnchor="middle" fontSize="32" fontWeight="700" fill="#f1f5f9">{value === null ? "—" : `${v}%`}</text>
      <text x="100" y="112" textAnchor="middle" fontSize="10" fill="#64748b">исполнено в срок</text>
    </svg>
  );
}

export function HBars({ items }: { items: { label: string; value: number; color?: string }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex justify-between gap-3 text-xs">
            <span className="truncate text-slate-400" title={i.label}>{i.label}</span>
            <b>{i.value}</b>
          </div>
          <div className="h-2 rounded-full bg-white/5">
            <div className="h-2 rounded-full transition-all duration-700" style={{ width: `${(i.value / max) * 100}%`, background: i.color ?? "linear-gradient(90deg,#38bdf8,#818cf8)" }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
