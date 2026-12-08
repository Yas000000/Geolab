// Kept out of sortable-table.tsx: that file is a client component, so its exports can't be
// called from server pages.

/** The scroll box around a table: sideways scrolling on small screens; on wide ones it lets sticky headers follow the window. */
export const tableBox = (sticky: boolean) =>
  `rounded-lg border border-zinc-200 dark:border-zinc-800 ${sticky ? "overflow-x-auto xl:overflow-visible" : "overflow-x-auto"}`;
