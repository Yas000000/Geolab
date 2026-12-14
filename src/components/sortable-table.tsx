"use client";

import { createContext, Fragment, useContext, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import { Tip } from "@/components/tip";

// A table whose column headers sort it (the user's request, 2026-12-07: sort arrows and headers
// that stay visible while scrolling). The page builds the cells on the server as usual; this only
// reorders the rows. It opens in the page's own order; a header click sorts by that column (its
// natural direction first: best rank or largest number), a second click reverses it. Empty
// values always sort last.

export type SortValue = string | number | null;

export interface SortableColumn {
  label: React.ReactNode;
  className?: string; // the header cell's classes (padding, alignment, widths)
  align?: "left" | "right" | "center";
  sort?: "asc" | "desc"; // the first click's direction; leave out for a column that doesn't sort
  title?: string;
}

export interface SortableRow {
  key: string;
  values: SortValue[]; // one per column, what it sorts by
  className?: string;
  cells: React.ReactNode; // the row's <td> cells
  // Rows shown under this one only once a <RowToggle> in its cells opens them (AI Searches'
  // earlier runs, 2026-12-14). They move with the row when the table is sorted.
  sub?: { key: string; className?: string; cells: React.ReactNode }[];
}

const OpenRows = createContext<{ open: Set<string>; toggle: (key: string) => void } | null>(null);

/** A button for a row's cells that shows or hides that row's sub rows. */
export function RowToggle({ rowKey, show, hide }: { rowKey: string; show: string; hide: string }) {
  const rows = useContext(OpenRows);
  if (!rows) return null;
  const isOpen = rows.open.has(rowKey);
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={() => rows.toggle(rowKey)}
      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
    >
      <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${isOpen ? "rotate-90" : ""}`} />
      {isOpen ? hide : show}
    </button>
  );
}

function compare(x: SortValue, y: SortValue): number {
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y), undefined, { sensitivity: "base", numeric: true });
}

export function SortableTable({
  columns,
  rows,
  sticky = false,
  headClassName = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400",
  stickyBg = "bg-zinc-100 dark:bg-zinc-900",
  tableClassName = "w-full text-sm",
  bodyClassName = "divide-y divide-zinc-100 dark:divide-zinc-900",
}: {
  columns: SortableColumn[];
  rows: SortableRow[];
  sticky?: boolean; // headers stay at the top of the window while the table scrolls past
  headClassName?: string;
  stickyBg?: string;
  tableClassName?: string;
  bodyClassName?: string;
}) {
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const shown = sort
    ? [...rows].sort((a, b) => {
        const x = a.values[sort.col];
        const y = b.values[sort.col];
        if (x == null || y == null) return compare(x, y); // empty last, whichever way
        return sort.dir === "asc" ? compare(x, y) : compare(y, x);
      })
    : rows;

  return (
    <OpenRows.Provider value={{ open, toggle }}>
    <table className={tableClassName}>
      <thead className={headClassName}>
        <tr>
          {columns.map((c, i) => {
            const active = sort?.col === i;
            const Icon = active ? (sort!.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
            const align = c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left";
            // A column pinned sideways (the prompt column on phones) brings its own higher z-index.
            const z = /(^|\s)z-\[/.test(c.className ?? "") ? "" : "z-[2]";
            const cls = `${c.className ?? "px-4 py-2"} ${align} font-medium ${sticky ? `sticky top-0 ${z} ${stickyBg}` : ""}`;
            if (!c.sort) {
              return (
                <th key={i} className={cls}>
                  <Tip tip={c.title}>{c.label}</Tip>
                </th>
              );
            }
            const next = active ? (sort!.dir === "asc" ? "desc" : "asc") : c.sort;
            return (
              <th
                key={i}
                className={cls}
                aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
              >
                <Tip tip={c.title}>
                <button
                  type="button"
                  onClick={() => setSort({ col: i, dir: next })}
                  className={`group inline-flex items-center gap-1 uppercase tracking-wide hover:text-zinc-900 dark:hover:text-zinc-100 ${
                    c.align === "right" ? "flex-row-reverse" : ""
                  } ${active ? "text-zinc-900 dark:text-zinc-100" : ""}`}
                >
                  <span>{c.label}</span>
                  <Icon
                    aria-hidden="true"
                    strokeWidth={2.25}
                    className={`h-3 w-3 flex-none ${active ? "" : "opacity-30 group-hover:opacity-70"}`}
                  />
                </button>
                </Tip>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody className={bodyClassName}>
        {shown.map((r) => (
          <Fragment key={r.key}>
            <tr className={r.className}>{r.cells}</tr>
            {open.has(r.key) &&
              r.sub?.map((s) => (
                <tr key={s.key} className={s.className}>
                  {s.cells}
                </tr>
              ))}
          </Fragment>
        ))}
      </tbody>
    </table>
    </OpenRows.Provider>
  );
}
