"use client";

import { useState } from "react";

// The Performance page's charts (visibility, and answers citing the client's site). Same
// look as the client tabs' charts: the latest figures in the accent blue, a starting
// benchmark in zinc-400 gray, one axis, a legend for the two series and a hover tooltip.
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
    return <div className="py-10 text-center text-sm text-zinc-400 dark:text-zinc-600">No Live Search results yet.</div>;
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
