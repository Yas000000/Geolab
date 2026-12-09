"use client";

import { useState } from "react";
import { useChartWidth } from "@/lib/use-chart-width";
import { EmptyState } from "@/components/empty-state";
import { ChartBar } from "lucide-react";

// The Performance page's charts (visibility, and answers citing the client's site, plus each
// tile's trend line). Same look as the client tabs' charts: the latest figures in the
// accent blue, a starting benchmark in zinc-400 gray, one axis, a legend for two series and a
// hover tooltip.
const ACCENT = "#2563eb";
const START = "#a1a1aa";

export interface StartNowRow {
  id: string;
  name: string;
  start: number | null; // %, null = no start figure
  startLabel: string | null; // "ISA benchmark, May 3, 2026", or why there's no start figure
  now: number; // % in the latest Live Search
  nowLabel: string; // "Live Search, Nov 30, 2026"
}

const pct = (v: number) => `${v.toFixed(1)}%`;

/** A percentage per campaign at its start and in its latest Live Search, one row per campaign. */
export function StartNowChart({ rows }: { rows: StartNowRow[] }) {
  const [hover, setHover] = useState<string | null>(null);
  if (!rows.length) {
    return <EmptyState icon={ChartBar} title="No Live Search results yet" compact bare />;
  }
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-zinc-600 dark:text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-4 rounded-sm" style={{ background: START }} /> Start
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: ACCENT }} /> Latest Live Search
        </span>
      </div>
      <div className="space-y-2">
        {rows.map((r) => (
          <div
            key={r.id}
            className="relative grid grid-cols-[9rem_1fr_3.5rem] items-center gap-3"
            onMouseEnter={() => setHover(r.id)}
            onMouseLeave={() => setHover(null)}
          >
            <div className="truncate text-xs font-medium text-zinc-700 dark:text-zinc-300" title={r.name}>
              {r.name}
            </div>
            <div className="relative flex h-6 flex-col justify-center gap-0.5">
              {/* gridlines at 25 / 50 / 75 / 100% */}
              {[25, 50, 75, 100].map((g) => (
                <span key={g} className="absolute inset-y-0 w-px bg-zinc-100 dark:bg-zinc-900" style={{ left: `${g}%` }} />
              ))}
              <span
                className="relative h-1.5 rounded-r-[4px]"
                style={{ width: `${Math.max(r.start ?? 0, 0.6)}%`, background: r.start == null ? "transparent" : START }}
              />
              <span className="relative h-2.5 rounded-r-[4px]" style={{ width: `${Math.max(r.now, 0.6)}%`, background: ACCENT }} />
            </div>
            <div className="text-right text-xs tabular-nums text-zinc-900 dark:text-zinc-100">{pct(r.now)}</div>
            {hover === r.id && (
              <div className="pointer-events-none absolute left-[9.75rem] top-full z-10 mt-1 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">{r.name}</div>
                <div className="text-zinc-600 dark:text-zinc-400">
                  Start: {r.start == null ? (r.startLabel ?? "none") : `${pct(r.start)} (${r.startLabel})`}
                </div>
                <div className="text-zinc-600 dark:text-zinc-400">
                  Latest: {pct(r.now)} ({r.nowLabel})
                </div>
                {r.start != null && (
                  <div className="text-zinc-600 dark:text-zinc-400">
                    Change: {r.now - r.start >= 0 ? "+" : ""}
                    {(r.now - r.start).toFixed(1)} pts
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-[9rem_1fr_3.5rem] gap-3 text-[10px] tabular-nums text-zinc-400 dark:text-zinc-600">
        <span />
        <div className="relative h-3">
          {[0, 25, 50, 75, 100].map((g) => (
            // 25% and 75% only where there's room for them (not on a phone)
            <span key={g} className={`absolute -translate-x-1/2 ${g % 50 ? "hidden sm:inline" : ""}`} style={{ left: `${g}%` }}>
              {g}%
            </span>
          ))}
        </div>
        <span />
      </div>
    </div>
  );
}

export interface TileTrendPoint {
  key: string;
  label: string; // "Nov 2026"
  value: number | null; // null = no campaign had a figure that month
  n: number; // campaigns averaged
}

const TREND_H = 92;
const TPAD = { top: 10, right: 8, bottom: 18, left: 34 };

/** A tile's trend line: one point per month, a gap where no campaign had a figure yet. */
export function TileTrend({ points, unit }: { points: TileTrendPoint[]; unit: "%" | "pts" }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useChartWidth(320);
  const values = points.map((p) => p.value).filter((v): v is number => v != null);
  const fmt = (v: number) => (unit === "%" ? `${v.toFixed(1)}%` : `${v >= 0 ? "+" : ""}${v.toFixed(1)} pts`);
  if (!values.length) {
    return <div className="mt-3 h-[92px] text-xs text-zinc-400 dark:text-zinc-600">No figures in this period.</div>;
  }
  // A round axis: 0 (or the lowest value, when below 0) up to a 1, 2 or 5 step above the highest.
  const lo = Math.min(0, ...values);
  const hiRaw = Math.max(...values);
  const step = (() => {
    const raw = Math.max(hiRaw - lo, 1) / 2;
    const p10 = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map((m) => m * p10).find((s) => s >= raw) ?? raw;
  })();
  const hi = Math.max(step, Math.ceil(hiRaw / step) * step);
  const inner = width - TPAD.left - TPAD.right;
  const innerH = TREND_H - TPAD.top - TPAD.bottom;
  const x = (i: number) => TPAD.left + (points.length === 1 ? inner / 2 : (i / (points.length - 1)) * inner);
  const y = (v: number) => TPAD.top + innerH - ((v - lo) / (hi - lo || 1)) * innerH;
  // The line, broken where a month has no figure.
  const segments: string[] = [];
  let open = false;
  points.forEach((p, i) => {
    if (p.value == null) {
      open = false;
      return;
    }
    segments.push(`${open ? "L" : "M"} ${x(i)} ${y(p.value)}`);
    open = true;
  });
  const slot = points.length > 1 ? inner / (points.length - 1) : inner;
  const short = (label: string) => label.replace(/ (\d{2})(\d{2})$/, " '$2");
  const tick = (v: number) => (unit === "%" ? `${v}%` : `${v > 0 ? "+" : ""}${v}`);
  const last = points.length - 1;
  const h = hover !== null ? points[hover] : null;

  return (
    <div ref={ref} className="relative mt-3">
      <svg viewBox={`0 0 ${width} ${TREND_H}`} className="w-full" style={{ height: TREND_H }} onMouseLeave={() => setHover(null)}>
        {[lo, hi].map((t) => (
          <g key={t}>
            <line x1={TPAD.left} x2={width - TPAD.right} y1={y(t)} y2={y(t)} className="stroke-zinc-100 dark:stroke-zinc-900" />
            <text x={TPAD.left - 5} y={y(t) + 3} textAnchor="end" className="fill-zinc-400 text-[9px] dark:fill-zinc-600">
              {tick(t)}
            </text>
          </g>
        ))}
        {lo < 0 && <line x1={TPAD.left} x2={width - TPAD.right} y1={y(0)} y2={y(0)} className="stroke-zinc-200 dark:stroke-zinc-800" />}
        <path d={segments.join(" ")} pathLength={1} fill="none" stroke={ACCENT} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="draw-line" />
        {points.map((p, i) =>
          p.value == null ? null : (
            <circle key={p.key} cx={x(i)} cy={y(p.value)} r={hover === i ? 4 : i === last ? 3 : 2} fill={ACCENT} stroke="white" strokeWidth={1} />
          ),
        )}
        {points.map((p, i) => (
          <rect key={`hit-${p.key}`} x={x(i) - slot / 2} y={0} width={slot} height={TREND_H} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
        <text x={x(0)} y={TREND_H - 4} textAnchor="start" className="fill-zinc-400 text-[9px] dark:fill-zinc-600">
          {short(points[0].label)}
        </text>
        <text x={x(last)} y={TREND_H - 4} textAnchor="end" className="fill-zinc-400 text-[9px] dark:fill-zinc-600">
          {short(points[last].label)}
        </text>
      </svg>
      {h && hover !== null && (
        <div
          className={`pointer-events-none absolute z-10 -translate-y-[calc(100%+6px)] whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs shadow-sm dark:border-zinc-800 dark:bg-zinc-900 ${
            // kept inside the tile at either edge
            hover >= points.length - 3 ? "-translate-x-full" : hover <= 2 ? "" : "-translate-x-1/2"
          }`}
          style={{ left: `${(x(hover) / width) * 100}%`, top: `${(y(h.value ?? lo) / TREND_H) * 100}%` }}
        >
          <div className="font-medium text-zinc-900 dark:text-zinc-100">{h.value == null ? "No figures yet" : fmt(h.value)}</div>
          <div className="text-zinc-500 dark:text-zinc-400">
            {h.label}
            {h.n ? ` · ${h.n} campaign${h.n === 1 ? "" : "s"}` : ""}
          </div>
        </div>
      )}
    </div>
  );
}
