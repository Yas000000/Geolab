"use client";

import { useSearchParams, usePathname } from "next/navigation";
import { PlatformLogo } from "@/components/platform-logos";
import { Tip } from "@/components/tip";

/**
 * The AI platform buttons (the user's request, 2026-12-08, item 3: buttons with the platforms'
 * logos in place of the "All Models" dropdown): All, then each platform the page has answers
 * from. On a phone the buttons show the logos only. The choice is the `model` URL param.
 */
export function ModelFilter({ platforms }: { platforms: { key: string; label: string }[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.get("model") ?? "";

  function handleChange(value: string) {
    if (value === current) return;
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set("model", value);
    else params.delete("model");
    const qs = params.toString();
    // Full navigation, not router.push -- router.push has been observed to
    // silently fail to commit on this route (the RSC fetch starts, then gets
    // aborted with "destination stream closed early" and the URL reverts) --
    // see the same fix + explanation in date-range-picker.tsx.
    window.location.assign(qs ? `${pathname}?${qs}` : pathname);
  }

  const buttons = [{ key: "", label: "All" }, ...platforms];
  return (
    <div
      role="group"
      aria-label="AI platform"
      className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-zinc-200 bg-white p-0.5 shadow-card dark:border-zinc-800 dark:bg-zinc-950"
    >
      {buttons.map((b) => {
        const on = b.key === current;
        return (
          <Tip key={b.key || "all"} tip={b.key ? `${b.label} only` : "All platforms"}>
          <button
            type="button"
            aria-pressed={on}
            onClick={() => handleChange(b.key)}
            className={`inline-flex flex-none items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20 ${
              on
                ? "bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            }`}
          >
            {b.key && <PlatformLogo platform={b.key} />}
            <span className={b.key ? "sr-only sm:not-sr-only" : ""}>{b.label}</span>
          </button>
          </Tip>
        );
      })}
    </div>
  );
}
