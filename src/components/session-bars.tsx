"use client";

import { useState } from "react";
import { useChartWidth } from "@/lib/use-chart-width";

export interface SessionDay {
  day: string; // YYYY-MM-DD (UTC)
  value: number;
}

const DEFAULT_HEIGHT = 120;
const PADDING = { top: 10, right: 4, bottom: 20, left: 4 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const label = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};

/** The Monday (UTC) of the week a day falls in, as YYYY-MM-DD. */
function weekOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * GEO Traffic's visits chart (the user's request, 2026-12-08, item 4: the spiky daily dotted lines
 * read as noise): a bar per day, or per week (Monday to Sunday) when `bucket` is "week", for a
 * long range. Hover or tap a bar for its total.
 */
export function SessionBars({
  days,
  bucket,
  color = "#2563eb",
  height: HEIGHT = DEFAULT_HEIGHT,
}: {
  days: SessionDay[];
  bucket: "day" | "week";
  color?: string;
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [ref, WIDTH] = useChartWidth(400);

  if (days.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center rounded-lg bg-zinc-50 text-xs text-zinc-400 dark:bg-zinc-900/40 dark:text-zinc-600">
        No data in range
      </div>
    );
  }

  // Days in order, summed into weeks when asked.
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const bars: { key: string; value: number; label: string; tip: string; partial?: boolean }[] = [];
  if (bucket === "week") {
    const byWeek = new Map<string, { value: number; days: number }>();
    for (const d of sorted) {
      const w = byWeek.get(weekOf(d.day)) ?? { value: 0, days: 0 };
      byWeek.set(weekOf(d.day), { value: w.value + d.value, days: w.days + 1 });
    }
    const weeks = [...byWeek];
    weeks.forEach(([w, { value, days: n }], i) => {
      // The first and last weeks can be cut short by the date range (or by today), so their
      // totals aren't comparable with a whole week: drawn lighter and labeled, never read as a drop.
      const partial = n < 7 && (i === 0 || i === weeks.length - 1);
      bars.push({ key: w, value, label: label(w), tip: `Week of ${label(w)}${partial ? ` (${n} of 7 days)` : ""}`, partial });
    });
  } else {
    for (const d of sorted) bars.push({ key: d.day, value: d.value, label: label(d.day), tip: label(d.day) });
  }

  const innerW = WIDTH - PADDING.left - PADDING.right;
  const innerH = HEIGHT - PADDING.top - PADDING.bottom;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const slot = innerW / bars.length;
  const gap = slot > 6 ? 2 : slot > 3 ? 1 : 0;
  const barW = Math.max(1, slot - gap);
  const baseY = PADDING.top + innerH;
  const radius = Math.min(3, barW / 2);
  // Axis labels: first, last and a few between, at least ~56px apart.
  const every = Math.max(1, Math.ceil(56 / slot));
  const lastIdx = bars.length - 1;

  return (
    <div ref={ref} className="relative">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full"
        style={{ height: HEIGHT }}
        role="img"
        aria-label={`Visits per ${bucket}, highest ${max.toLocaleString()}`}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1={PADDING.left} x2={WIDTH - PADDING.right} y1={baseY + 0.5} y2={baseY + 0.5} stroke="currentColor" className="text-zinc-200 dark:text-zinc-800" />
        {bars.map((b, i) => {
          const h = b.value > 0 ? Math.max(2, (b.value / max) * innerH) : 0;
          const x = PADDING.left + i * slot + gap / 2;
          const y = baseY - h;
          const r = Math.min(radius, h);
          const d =
            h === 0
              ? ""
              : `M ${x} ${baseY} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + barW - r} Q ${x + barW} ${y} ${x + barW} ${y + r} V ${baseY} Z`;
          return (
            <g key={b.key}>
              {d && (
                <path
                  d={d}
                  fill={color}
                  fillOpacity={(hoverIdx == null || hoverIdx === i ? 0.9 : 0.35) * (b.partial ? 0.4 : 1)}
                  className="transition-[fill-opacity]"
                />
              )}
              {(i === lastIdx || ((lastIdx - i) % every === 0 && lastIdx - i >= every * 0.6)) && (
                <text x={x + barW / 2} y={HEIGHT - 5} textAnchor={i === lastIdx ? "end" : i * slot < 28 ? "start" : "middle"} className="fill-zinc-400 text-[10px] dark:fill-zinc-600">
                  {b.label}
                </text>
              )}
            </g>
          );
        })}
        {bars.map((b, i) => (
          <rect
            key={`hit-${b.key}`}
            x={PADDING.left + i * slot}
            y={0}
            width={slot}
            height={HEIGHT}
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() => setHoverIdx(i)}
            onClick={() => setHoverIdx(i)}
          />
        ))}
      </svg>

      {hoverIdx !== null && (
        <div
          className={`pointer-events-none absolute top-0 z-10 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs whitespace-nowrap shadow-pop dark:border-zinc-800 dark:bg-zinc-900 ${
            hoverIdx > lastIdx / 2 ? "-translate-x-[calc(100%+6px)]" : "translate-x-[6px]"
          }`}
          style={{ left: `${((PADDING.left + (hoverIdx + 0.5) * slot) / WIDTH) * 100}%` }}
        >
          <div className="text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {bars[hoverIdx].value.toLocaleString()} visit{bars[hoverIdx].value === 1 ? "" : "s"}
          </div>
          <div className="text-zinc-500 dark:text-zinc-400">{bars[hoverIdx].tip}</div>
        </div>
      )}
      {bars.some((b) => b.partial) && (
        <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">Lighter bars are weeks only partly in this date range.</p>
      )}
    </div>
  );
}
