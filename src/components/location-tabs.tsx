"use client";

import { useRef, useState } from "react";

/**
 * One tab per location over a long per-location section (the user's request, 2026-12-07: the
 * prompt tables of "All locations" one location at a time instead of stacked). The panels are
 * all rendered on the server; only the chosen one shows (the rest still print).
 */
export function LocationTabs({ tabs, children }: { tabs: { key: string; label: string }[]; children: React.ReactNode[] }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (i: number) => {
    const n = (i + tabs.length) % tabs.length;
    setActive(n);
    refs.current[n]?.focus();
  };
  return (
    <div>
      <div role="tablist" aria-label="Location" className="mb-4 flex flex-wrap gap-1 border-b border-zinc-200 print:hidden dark:border-zinc-800">
        {tabs.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`loc-tab-${t.key}`}
            aria-selected={i === active}
            aria-controls={`loc-panel-${t.key}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") move(i + 1);
              if (e.key === "ArrowLeft") move(i - 1);
            }}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              i === active
                ? "border-zinc-900 text-zinc-950 dark:border-zinc-100 dark:text-zinc-50"
                : "border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div
          key={t.key}
          role="tabpanel"
          id={`loc-panel-${t.key}`}
          aria-labelledby={`loc-tab-${t.key}`}
          className={i === active ? "" : "hidden print:block"}
        >
          {children[i]}
        </div>
      ))}
    </div>
  );
}
