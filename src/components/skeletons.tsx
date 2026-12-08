import { PAGE_WIDTH } from "@/lib/page-width";

// Loading screens (the user's request, 2026-12-08, item 5): gray shapes in the page's layout that
// appear at once while the server works out the figures, so a click never seems to do nothing.
// Used by the loading.tsx files. The sweep stops for anyone whose computer reduces motion.

function Bar({ className }: { className: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

function Loading({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading</span>
      {children}
    </div>
  );
}

function HeaderSkeleton({ filters = 2 }: { filters?: number }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-2.5">
        <Bar className="h-7 w-52" />
        <Bar className="h-4 w-40" />
      </div>
      <div className="flex gap-2">
        {Array.from({ length: filters }, (_, i) => (
          <Bar key={i} className={`h-9 rounded-lg ${i === 0 ? "w-56" : "w-28"}`} />
        ))}
      </div>
    </div>
  );
}

function TableSkeleton({ rows = 6, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`card overflow-hidden ${className}`}>
      <div className="flex gap-6 border-b border-zinc-100 bg-zinc-50 px-4 py-3 dark:border-zinc-900 dark:bg-zinc-900/40">
        <Bar className="h-3 w-40" />
        <Bar className="ml-auto h-3 w-16" />
        <Bar className="h-3 w-16" />
        <Bar className="h-3 w-16" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-zinc-100 px-4 py-3.5 last:border-b-0 dark:border-zinc-900">
          <Bar className={`h-3.5 ${["w-72", "w-56", "w-64", "w-48"][i % 4]}`} />
          <Bar className="ml-auto h-3.5 w-12" />
          <Bar className="h-3.5 w-12" />
          <Bar className="h-3.5 w-12" />
        </div>
      ))}
    </div>
  );
}

/** A client tab (inside the client layout, so the menu and client picker stay put). */
export function ClientTabSkeleton() {
  return (
    <Loading>
      <HeaderSkeleton filters={3} />
      <div className="card-raised mb-8 overflow-hidden">
        <div className="h-1 bg-zinc-200 dark:bg-zinc-800" />
        <div className="flex justify-between border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-900">
          <Bar className="h-5 w-36" />
          <Bar className="h-4 w-48" />
        </div>
        <div className="px-5 pt-4">
          <Bar className="h-6 w-96 max-w-full" />
        </div>
        <div className="grid grid-cols-2 gap-y-2 px-1 pb-4 pt-2 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="space-y-3 px-4 py-3">
              <Bar className="h-3 w-24" />
              <Bar className="h-9 w-28" />
              <Bar className="h-5 w-32 rounded-full" />
            </div>
          ))}
        </div>
      </div>
      <div className="card mb-8 p-4 sm:px-5">
        <div className="mb-4 flex justify-between border-b border-zinc-100 pb-3 dark:border-zinc-900">
          <Bar className="h-4 w-40" />
          <Bar className="h-7 w-20" />
        </div>
        <Bar className="h-56 w-full rounded-lg" />
      </div>
      <Bar className="mb-3 h-4 w-44" />
      <TableSkeleton />
    </Loading>
  );
}

/** A team page with a title and a table or list (Clients, Access, Linking Order, a run). */
export function ListPageSkeleton() {
  return (
    <div className="flex-1 bg-canvas dark:bg-black">
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10`}>
        <Loading>
          <HeaderSkeleton filters={1} />
          <TableSkeleton rows={8} />
        </Loading>
      </div>
    </div>
  );
}

/** Performance: title, four number boxes, two charts. */
export function PerformanceSkeleton() {
  return (
    <div className="flex-1 bg-canvas dark:bg-black">
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10`}>
        <Loading>
          <HeaderSkeleton filters={3} />
          <Bar className="mb-8 h-16 w-full rounded-xl" />
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="card space-y-3 px-5 py-4">
                <Bar className="h-3 w-32" />
                <Bar className="h-9 w-24" />
                <Bar className="h-3 w-full" />
                <Bar className="h-3 w-4/5" />
                <Bar className="mt-4 h-20 w-full rounded-lg" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="card space-y-3 px-5 py-4">
                <Bar className="h-4 w-64" />
                {Array.from({ length: 6 }, (_, j) => (
                  <Bar key={j} className="h-3 w-full" />
                ))}
              </div>
            ))}
          </div>
        </Loading>
      </div>
    </div>
  );
}
