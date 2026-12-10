"use client";

import { useSearchParams, usePathname } from "next/navigation";
import { MapPin } from "lucide-react";
import { MenuSelect } from "@/components/menu-select";

/**
 * The Location menu for clients tracked in several places (MacuMira: Canada, Australia, New
 * Zealand): "All locations" (the default) shows each one side by side; picking one shows the
 * page for that location alone. The choice is the `location` URL param, which the tab links
 * carry (client-nav.tsx).
 */
/**
 * `includeAll` false (the Dashboard, which never blends locations): no "All locations", and
 * `fallback` is the one shown when the URL names none.
 */
export function LocationFilter({
  locations,
  includeAll = true,
  fallback = "",
}: {
  locations: { key: string; label: string }[];
  includeAll?: boolean;
  fallback?: string;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const asked = searchParams.get("location") ?? "";
  const current = includeAll || locations.some((l) => l.key === asked) ? asked : fallback;

  function handleChange(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set("location", value);
    else params.delete("location");
    const qs = params.toString();
    // Full navigation, like ModelFilter: router.push has failed to commit on these routes.
    window.location.href = qs ? `${pathname}?${qs}` : pathname;
  }

  return (
    <MenuSelect
      ariaLabel="Location"
      value={current}
      onSelect={handleChange}
      align="right"
      icon={<MapPin aria-hidden="true" className="h-4 w-4 flex-none text-zinc-400" />}
      options={[...(includeAll ? [{ value: "", label: "All locations" }] : []), ...locations.map((l) => ({ value: l.key, label: l.label }))]}
    />
  );
}
