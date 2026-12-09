import type { LucideIcon } from "lucide-react";

// An empty page or section (look and feel item 10, the user's request, 2026-12-09): an icon, a
// short title, one line on why and, where there's something to do about it, a button. Replaces
// the single gray sentence in a box. Client-facing copy, house style: no em dashes, no Oxford
// commas. `bare` drops the card, for a space that already sits in one (a chart's box).

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  compact = false,
  bare = false,
  className = "",
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
  bare?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`${bare ? "" : "card"} flex flex-col items-center text-center ${compact ? "px-4 py-7" : "px-6 py-12"} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`mb-3 flex items-center justify-center rounded-full bg-zinc-100 text-zinc-500 ring-[6px] ring-zinc-50 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-950 ${
          compact ? "h-9 w-9" : "h-11 w-11"
        }`}
      >
        <Icon className={compact ? "h-4 w-4" : "h-5 w-5"} strokeWidth={2} />
      </span>
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h3>
      {children && <p className="mt-1 max-w-md text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** The button in an empty state: a link to wherever the fix is (a plain link, like the rest of the portal's Settings links). */
export function EmptyAction({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      className="inline-flex items-center rounded-full bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200"
    >
      {children}
    </a>
  );
}
