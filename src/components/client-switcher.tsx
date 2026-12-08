"use client";

import { MenuSelect } from "@/components/menu-select";
import { SiteIcon } from "@/components/site-icon";

/** The team's client picker above every client page: each client's site icon, with a search box. */
export function ClientSwitcher({
  clients,
  currentId,
}: {
  clients: { id: string; name: string; site: string | null }[];
  currentId: string;
}) {
  function handleChange(id: string) {
    if (!id || id === currentId) return;
    // Full navigation, not router.push -- router.push has been observed to
    // silently fail to commit on client dashboard routes (the RSC fetch
    // starts, then aborts with "destination stream closed early" and the
    // URL reverts). Same workaround as model-filter.tsx / date-range-picker.tsx.
    window.location.href = `/clients/${id}/rankings`;
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Client</span>
      <MenuSelect
        ariaLabel="Client"
        searchable
        searchPlaceholder="Find a client"
        value={currentId}
        onSelect={handleChange}
        triggerClassName="min-w-[13rem]"
        options={clients.map((c) => ({
          value: c.id,
          label: c.name,
          sublabel: c.site ?? undefined,
          icon: <SiteIcon clientId={c.id} name={c.name} />,
        }))}
      />
    </div>
  );
}
