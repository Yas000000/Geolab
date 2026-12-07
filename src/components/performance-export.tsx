"use client";

// The Performance page's export buttons (the user's request, 2026-12-07). Save as PDF prints the
// page (the reports' way: the browser's "Save as PDF"); Excel and CSV download from
// /api/performance/export. Hidden when printing.
const button =
  "inline-flex items-center rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900";

export function PerformanceExport() {
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Export</span>
      <button type="button" onClick={() => window.print()} className={button}>
        Save as PDF
      </button>
      <a href="/api/performance/export?format=xlsx" className={button}>
        Download Excel
      </a>
      <a href="/api/performance/export?format=csv" className={button}>
        Download CSV
      </a>
    </div>
  );
}
