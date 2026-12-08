import type { LucideIcon } from "lucide-react";

// The portal's icons (the user's request, 2026-12-07: icons in the side menu, section headings
// and number boxes). One set, lucide, so every icon shares the same line weight and corners.
// Decorative only: the text beside each one carries the meaning, so they're hidden from
// screen readers.

/** Beside a section heading: the heading's own blue, sized to its text. */
export function SectionIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon aria-hidden="true" className="h-4 w-4 flex-none" strokeWidth={2.25} />;
}

/** Beside a number box's label: small and muted, so the number stays the focus. */
export function TileIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon aria-hidden="true" className="h-3.5 w-3.5 flex-none text-zinc-400 dark:text-zinc-500" strokeWidth={2} />;
}

/** The heading classes plus room for the icon. */
export const withIcon = "flex items-center gap-1.5";
