import { Tip } from "@/components/tip";

/**
 * A small colored change beside a value in a table (the user's request, 2026-12-07: changes
 * next to their values, in place of separate Change columns). Green better, red worse, gray no
 * change (rose, not the brand red, so a drop never reads as branding); nothing when there's nothing
 * to compare. `title` is the hover text saying what was
 * compared.
 *   pp    percentage points: "+25pp", "-3pp"
 *   rank  places moved: "▲1" up (better), "▼2" down, "±0" same place
 */
export function ChangeChip({
  value,
  kind,
  title,
  decimals = 0,
}: {
  value: number | null | undefined;
  kind: "pp" | "rank";
  title?: string | null;
  decimals?: number;
}) {
  if (value == null) return null;
  // A rank change is whole places, or a tenth for averages; a pp change rounds to `decimals`.
  const shown = Math.abs(value) < (kind === "rank" ? 0.05 : 0.5 * 10 ** -decimals) ? 0 : value;
  const tone =
    shown > 0 ? "text-emerald-600 dark:text-emerald-400" : shown < 0 ? "text-rose-600 dark:text-rose-400" : "text-zinc-400 dark:text-zinc-500";
  const n = Math.abs(shown);
  const num = kind === "rank" ? (Number.isInteger(n) ? String(n) : n.toFixed(1)) : n.toFixed(decimals);
  const text =
    kind === "rank" ? (shown > 0 ? `▲${num}` : shown < 0 ? `▼${num}` : "±0") : shown > 0 ? `+${num}pp` : shown < 0 ? `-${num}pp` : "±0pp";
  const chip = <span className={`ml-1.5 text-[11px] font-medium tabular-nums ${tone}`}>{text}</span>;
  return title ? <Tip tip={title}>{chip}</Tip> : chip;
}

/** A rank as "#2" (or "#2.5" for an average that isn't whole); "—" for none. */
export function rankText(rank: number | null | undefined): string {
  if (rank == null) return "—";
  return Math.abs(rank - Math.round(rank)) < 0.05 ? `#${Math.round(rank)}` : `#${rank.toFixed(1)}`;
}
