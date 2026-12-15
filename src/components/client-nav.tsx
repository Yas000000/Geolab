"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { FileText, Globe, LayoutDashboard, MousePointerClick, Quote, Search, Send, Settings, Target, Trophy, Users, type LucideIcon } from "lucide-react";

// Each tab's icon (the user's request, 2026-12-07: icons in the side menu), from the same set as
// the section headings (src/components/ui-icons.tsx).
const NAV_ITEMS: { segment: string; label: string; icon: LucideIcon }[] = [
  { segment: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { segment: "traffic", label: "GEO Traffic", icon: MousePointerClick },
  { segment: "rankings", label: "GEO Rankings", icon: Trophy },
  { segment: "citations", label: "Citations", icon: Quote },
  { segment: "searches", label: "AI Searches", icon: Search },
  // Team only (2026-12-14): not one of CLIENT_TABS, so a client login never has it.
  { segment: "google-bing", label: "Google & Bing", icon: Globe },
  // Admin only (2026-12-15): ADMIN_TABS in src/lib/auth.ts.
  { segment: "backlinks", label: "Backlink Targets", icon: Target },
  { segment: "outreach", label: "Outreach Plan", icon: Send },
  { segment: "competitors", label: "Competitors", icon: Users },
  { segment: "reports", label: "Reports", icon: FileText },
  { segment: "settings", label: "Settings", icon: Settings },
];

// Date-range state lives in the URL (see date-range-picker.tsx), scoped per
// page by Next.js default -- carry it across sidebar nav so picking a range
// on Rankings and switching to Traffic (or back) doesn't reset to All Time.
// "location": the Location dropdown's choice (clients tracked in several places) carries across tabs too.
const CARRIED_PARAMS = ["start", "end", "preset", "n", "compare", "compareStart", "compareEnd", "location"];

/**
 * `tabs`: the tab segments a client login may open; null for a team login, which sees them all
 * but `hidden` (the admin-only tabs, for a login that isn't an admin).
 */
export function ClientNav({
  clientId,
  tabs,
  hidden = [],
}: {
  clientId: string;
  tabs: readonly string[] | null;
  hidden?: readonly string[];
}) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((item) => (tabs ? tabs.includes(item.segment) : true) && !hidden.includes(item.segment));
  const searchParams = useSearchParams();

  const carried = new URLSearchParams();
  for (const key of CARRIED_PARAMS) {
    const value = searchParams.get(key);
    if (value) carried.set(key, value);
  }
  const qs = carried.toString();

  // On phones the nav is a horizontally scrolling tab row; tabs past the edge
  // (e.g. Settings) would otherwise load scrolled out of view.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, [pathname]);

  // From md up the sidebar stays in view while the page scrolls (the user's ask, 2026-11-23):
  // sticky 1.5rem from the top, and self-start so it's only as tall as its links (stretched
  // to the row's full height, sticky would have nowhere to move). Phones keep the tab row.
  return (
    <nav
      ref={navRef}
      aria-label="Client sections"
      className="relative -mx-4 flex gap-1 overflow-x-auto px-4 sm:-mx-6 sm:px-6 md:sticky md:top-6 md:mx-0 md:block md:w-44 md:shrink-0 md:self-start md:space-y-1 md:overflow-visible md:px-0"
    >
      {items.map((item) => {
        const href = `/clients/${clientId}/${item.segment}${qs ? `?${qs}` : ""}`;
        const active = pathname === `/clients/${clientId}/${item.segment}` || pathname.startsWith(`/clients/${clientId}/${item.segment}/`);
        return (
          <Link
            key={item.segment}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium ${
              active
                ? "bg-brand text-white" // Interdependence red, like the top bar (kept from the 2026-11-23 branding)
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
            }`}
          >
            <item.icon aria-hidden="true" className={`h-4 w-4 flex-none ${active ? "" : "opacity-70"}`} strokeWidth={2} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
