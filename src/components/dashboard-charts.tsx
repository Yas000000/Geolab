"use client";

import { useState } from "react";
import { Trophy } from "lucide-react";
import { SLOTS } from "@/components/competitor-rank-chart";
import { PlatformLogo } from "@/components/platform-logos";
import { DomainIcon } from "@/components/site-icon";
import { smoothSegments } from "@/lib/chart-path";
import { labelStride, useChartWidth } from "@/lib/use-chart-width";

// The Dashboard tab's charts (the user's request, 2026-12-09: lots of colorful graphs, charts
// and dials on one short page). Colors, checked for color-blind safety with the dataviz
// validator in both modes:
//   - brands: the GEO Rankings charts' own slots (SLOTS), the client always blue, its three most
//     visible competitors orange, aqua and yellow, every other brand gray. A brand keeps its
//     color in every chart here.
//   - the three measures in the per-platform bars: Visibility blue, Top 3 green, Citing your
//     site pink.
//   - the three dials: green when the figure is up since the start, black (white in dark mode)
//     when it's flat, down or has no starting point (the user's request, 2026-12-10). The dial's
//     label and its change chip name the measure, so the color only says up or not.
//   - ordered steps (where you rank, what backs a mention): one hue from strong to light, gray
//     for none. The prompt grid's steps are green (the user's request, 2026-12-10).
// Every chart has a legend or names on its marks and a hover readout; figures are printed.
// Client-facing copy, house style: no em dashes, no Oxford commas.

export const METRIC = {
  visibility: { label: "Visibility", bg: "bg-[#2a78d6] dark:bg-[#3987e5]" },
  top3: { label: "Top 3", bg: "bg-[#008300] dark:bg-[#0ca30c]" },
  citing: { label: "Citing your site", bg: "bg-[#e87ba4] dark:bg-[#d55181]" },
} as const;
export type MetricKey = keyof typeof METRIC;

/** A dial's arc: green when up since the start (the same "up" as its change chip), else black. */
const DIAL_UP = "stroke-[#008300] dark:stroke-[#0ca30c]";
const DIAL_NOT_UP = "stroke-zinc-900 dark:stroke-zinc-100";

const GRAY_BG = "bg-zinc-300 dark:bg-zinc-700";
const TRACK = "stroke-zinc-100 dark:stroke-zinc-800";

const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;
const day = (iso: string, withYear = false) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

/** A brand's color slot: by its place in colorKeys (client first), else none (gray). */
function slotOf(colorKeys: string[], key: string) {
  const i = colorKeys.indexOf(key);
  return i >= 0 ? SLOTS[i] : null;
}

/** The hover readout: a small dark box over a chart. */
function Readout({ x, y, children, align = "center" }: { x: number; y: number; children: React.ReactNode; align?: "center" | "left" | "right" }) {
  const shift = align === "center" ? "-translate-x-1/2" : align === "right" ? "-translate-x-full" : "";
  return (
    <div
      role="status"
      style={{ left: x, top: y }}
      className={`pointer-events-none absolute z-10 -translate-y-full ${shift} rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs leading-snug whitespace-nowrap text-white shadow-pop dark:bg-zinc-100 dark:text-zinc-900`}
    >
      {children}
    </div>
  );
}

function Swatch({ className }: { className: string }) {
  return <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 flex-none rounded-[3px] ${className}`} />;
}

// ---------------------------------------------------------------------------------------------
// Dials

const ARC_R = 50;
const ARC_CX = 60;
const ARC_CY = 58;

/** Rounded, so the server's and the browser's math print the same numbers. */
function polar(angleDeg: number, r = ARC_R) {
  const a = (angleDeg * Math.PI) / 180;
  const round = (v: number) => Math.round(v * 100) / 100;
  return { x: round(ARC_CX + r * Math.cos(a)), y: round(ARC_CY - r * Math.sin(a)) };
}

/** A round top for a 0-to-top scale that fits `max`: 25, 50, 75 or 100. */
function niceTop(max: number) {
  return Math.min(100, Math.max(25, Math.ceil(max / 25) * 25));
}

/** Whole-number gridlines up to `top`: every 5 to 25%, every 10 to 50%, every 25 above. */
function niceTicks(top: number) {
  const step = top <= 25 ? 5 : top <= 50 ? 10 : 25;
  return Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
}

/** A semicircle arc from 180° (left) to the angle for `value` of 100. */
function arcPath(value: number, r = ARC_R) {
  const v = Math.max(0, Math.min(100, value));
  const start = polar(180, r);
  const end = polar(180 - (v / 100) * 180, r);
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function Dial({
  metric,
  value,
  change,
  startLabel,
}: {
  metric: MetricKey;
  value: number | null;
  change: number | null;
  startLabel: string | null;
}) {
  const m = METRIC[metric];
  const v = value ?? 0;
  const up = change != null && change >= 0.05;
  const tip = polar(180 - (Math.max(0, Math.min(100, v)) / 100) * 180);
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 120 74" className="w-full max-w-[13rem]" role="img" aria-label={`${m.label}: ${value == null ? "no figure" : pct(v)}`}>
        <path d={arcPath(100)} fill="none" strokeWidth={11} strokeLinecap="round" className={TRACK} />
        {[25, 50, 75].map((t) => {
          const a = polar(180 - (t / 100) * 180, ARC_R + 9);
          const b = polar(180 - (t / 100) * 180, ARC_R + 6);
          return <line key={t} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-700" />;
        })}
        {value != null && v > 0 && (
          <>
            <path d={arcPath(v)} pathLength={1} fill="none" strokeWidth={11} strokeLinecap="round" className={`draw-line ${up ? DIAL_UP : DIAL_NOT_UP}`} />
            <circle cx={tip.x} cy={tip.y} r={3.2} className="fade-in fill-white dark:fill-zinc-950" />
          </>
        )}
        <text x={ARC_CX} y={ARC_CY - 8} textAnchor="middle" className="fill-zinc-950 text-[19px] font-semibold tabular-nums dark:fill-zinc-50">
          {value == null ? "—" : pct(v)}
        </text>
        <text x={ARC_CX - ARC_R} y={ARC_CY + 8} textAnchor="middle" dominantBaseline="hanging" className="fill-zinc-400 text-[7px] dark:fill-zinc-500">0</text>
        <text x={ARC_CX + ARC_R} y={ARC_CY + 8} textAnchor="middle" dominantBaseline="hanging" className="fill-zinc-400 text-[7px] dark:fill-zinc-500">100%</text>
      </svg>
      <ChangeLine change={change} unit="pts" startLabel={startLabel} />
    </div>
  );
}

/** "▲ 22.7 pts since start" as a chip; up is better (for position, pass places climbed). */
export function ChangeLine({ change, unit, startLabel }: { change: number | null; unit: string; startLabel: string | null }) {
  if (change == null) return <div className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">{startLabel ? "Not measured at start" : "No starting point yet"}</div>;
  const flat = Math.abs(change) < 0.05;
  const tone = flat
    ? "bg-zinc-100 text-zinc-600 ring-zinc-500/15 dark:bg-zinc-800 dark:text-zinc-300"
    : change > 0
      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-400/20"
      : "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-400/20";
  return (
    <div className="mt-1 flex flex-wrap items-center justify-center gap-x-1.5 text-xs">
      <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold tabular-nums ring-1 ring-inset ${tone}`}>
        {flat ? "No change" : `${change > 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(1)}${unit ? ` ${unit}` : ""}`}
      </span>
      <span className="text-zinc-500 dark:text-zinc-400">since start</span>
    </div>
  );
}

/** Average position on a 1 to 10 ladder: the client's marker, 1 (first named) on the left. */
export function PositionLadder({ position, change, startLabel }: { position: number | null; change: number | null; startLabel: string | null }) {
  const steps = Array.from({ length: 10 }, (_, i) => i + 1);
  const at = position == null ? null : Math.min(10, Math.max(1, position));
  return (
    <div className="flex flex-col items-center">
      <div className="text-[2.4rem] leading-none font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50">
        {position == null ? "—" : position.toFixed(1)}
      </div>
      <div className="relative mt-4 w-full max-w-[13rem]">
        <div className="flex gap-[3px]">
          {steps.map((s) => (
            <div
              key={s}
              className={`h-2 flex-1 first:rounded-l-full last:rounded-r-full ${
                s <= 3 ? "bg-[#008300]/70 dark:bg-[#0ca30c]/70" : "bg-zinc-200 dark:bg-zinc-800"
              }`}
            />
          ))}
        </div>
        {at != null && (
          <span
            aria-hidden="true"
            style={{ left: `${((at - 1) / 9) * 100}%` }}
            className="fade-in absolute -top-1.5 h-5 w-1.5 -translate-x-1/2 rounded-full bg-zinc-900 ring-2 ring-white dark:bg-zinc-100 dark:ring-zinc-950"
          />
        )}
        <div className="mt-1 flex justify-between text-[10px] text-zinc-400 dark:text-zinc-500">
          <span>#1</span>
          <span>Top 3 in green</span>
          <span>#10</span>
        </div>
      </div>
      <ChangeLine change={change} unit="" startLabel={startLabel} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Visibility over time

export function TrendChart({
  dates,
  series,
  start,
  colorKeys,
}: {
  dates: string[];
  series: { key: string; name: string; isClientBrand: boolean; values: (number | null)[] }[];
  start: { date: string; value: number; label: string } | null;
  colorKeys: string[];
}) {
  const [ref, width] = useChartWidth(640);
  const [hover, setHover] = useState<number | null>(null);
  const H = 210;
  const P = { top: 14, right: 16, bottom: 26, left: 36 };
  // Points: the start benchmark (client only) first, then each Live Search.
  const xs = [...(start ? [start.date] : []), ...dates];
  const n = xs.length;
  const innerW = Math.max(10, width - P.left - P.right);
  const innerH = H - P.top - P.bottom;
  const x = (i: number) => P.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  // The scale runs from 0 to a round top over the highest point (25, 50, 75 or 100%).
  const top = niceTop(Math.max(start?.value ?? 0, ...series.flatMap((s) => s.values.filter((v): v is number => v != null))));
  const y = (v: number) => P.top + innerH - (v / top) * innerH;
  const ticks = niceTicks(top);
  const off = start ? 1 : 0;
  const stride = labelStride(n, innerW, 56);
  const ordered = [...series].sort((a, b) => Number(a.isClientBrand) - Number(b.isClientBrand)); // client drawn last, on top

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${width} ${H}`} style={{ height: H }} className="w-full" role="img" aria-label="Visibility over time, you and your top competitors">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.left} x2={width - P.right} y1={y(t)} y2={y(t)} className="stroke-zinc-100 dark:stroke-zinc-900" />
            <text x={P.left - 6} y={y(t) + 3} textAnchor="end" className="fill-zinc-400 text-[10px] tabular-nums dark:fill-zinc-600">
              {t}%
            </text>
          </g>
        ))}
        {xs.map((d, i) =>
          (n - 1 - i) % stride === 0 ? (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" className="fill-zinc-400 text-[10px] dark:fill-zinc-500">
              {i === 0 && start ? "Start" : day(d)}
            </text>
          ) : null,
        )}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={P.top} y2={P.top + innerH} className="stroke-zinc-300 dark:stroke-zinc-700" />}
        {ordered.map((s) => {
          const slot = slotOf(colorKeys, s.key);
          const pts = [
            ...(start ? [s.isClientBrand ? { x: x(0), y: y(start.value) } : null] : []),
            ...s.values.map((v, i) => (v == null ? null : { x: x(i + off), y: y(v) })),
          ];
          return (
            <g key={s.key}>
              <path
                d={smoothSegments(pts)}
                pathLength={1}
                fill="none"
                strokeWidth={s.isClientBrand ? 3 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`draw-line ${slot?.stroke ?? "stroke-zinc-400"}`}
              />
              {pts.map((p, i) =>
                p ? (
                  i === 0 && start && s.isClientBrand ? (
                    <rect
                      key={i}
                      x={p.x - 4.5}
                      y={p.y - 4.5}
                      width={9}
                      height={9}
                      transform={`rotate(45 ${p.x} ${p.y})`}
                      className="fill-white stroke-zinc-500 dark:fill-zinc-950"
                      strokeWidth={1.5}
                    />
                  ) : (
                    <circle
                      key={i}
                      cx={p.x}
                      cy={p.y}
                      r={hover === i ? 4.5 : 3}
                      className={`${slot?.fill ?? "fill-zinc-400"} stroke-white dark:stroke-zinc-950`}
                      strokeWidth={1.5}
                    />
                  )
                ) : null,
              )}
            </g>
          );
        })}
        {xs.map((_, i) => (
          <rect
            key={i}
            x={x(i) - innerW / Math.max(1, n - 1) / 2}
            y={P.top}
            width={innerW / Math.max(1, n - 1)}
            height={innerH}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      {hover != null && (
        <Readout x={x(hover)} y={P.top} align={hover === 0 ? "left" : hover === n - 1 ? "right" : "center"}>
          <div className="mb-1 font-semibold">{hover === 0 && start ? `${start.label}, ${day(start.date, true)}` : `Live Search, ${day(xs[hover], true)}`}</div>
          {series.map((s) => {
            const v = hover === 0 && start ? (s.isClientBrand ? start.value : null) : s.values[hover - off];
            if (v == null) return null;
            return (
              <div key={s.key} className="flex items-center gap-2">
                <Swatch className={slotOf(colorKeys, s.key)?.bg ?? GRAY_BG} />
                <span className="flex-1">{s.name}</span>
                <span className="font-semibold tabular-nums">{pct(v)}</span>
              </div>
            );
          })}
        </Readout>
      )}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <Swatch className={slotOf(colorKeys, s.key)?.bg ?? GRAY_BG} />
            <span className={s.isClientBrand ? "font-semibold text-zinc-900 dark:text-zinc-100" : ""}>{s.name}</span>
          </span>
        ))}
        {start && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2 w-2 rotate-45 border border-zinc-500" />
            Start ({start.label})
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Share of voice

export function SovDonut({ segments, colorKeys }: { segments: { key: string; name: string; isClientBrand: boolean; pct: number }[]; colorKeys: string[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const R = 62;
  const SW = 20;
  const C = 2 * Math.PI * R;
  const gap = 2; // px of surface between segments
  // Where each segment starts along the ring.
  const starts = segments.map((_, i) => segments.slice(0, i).reduce((a, s) => a + (s.pct / 100) * C, 0));
  const own = segments.find((s) => s.isClientBrand);
  const shown = hover ? segments.find((s) => s.key === hover) : own;
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
      <svg viewBox="0 0 160 160" className="h-40 w-40 flex-none" role="img" aria-label="Share of voice">
        <g transform="rotate(-90 80 80)">
        <circle cx={80} cy={80} r={R} fill="none" strokeWidth={SW} className={TRACK} />
        {segments.map((s, i) => {
          const len = (s.pct / 100) * C;
          const dash = Math.max(0, len - gap);
          return (
            <circle
              key={s.key}
              cx={80}
              cy={80}
              r={R}
              fill="none"
              strokeWidth={hover === s.key ? SW + 4 : SW}
              strokeDasharray={`${dash} ${C - dash}`}
              strokeDashoffset={-starts[i]}
              className={`fade-in transition-[stroke-width] ${slotOf(colorKeys, s.key)?.stroke ?? "stroke-zinc-200 dark:stroke-zinc-800"}`}
              onMouseEnter={() => setHover(s.key)}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
        </g>
        <g>
          <text x={80} y={78} textAnchor="middle" className="fill-zinc-950 text-[22px] font-semibold tabular-nums dark:fill-zinc-50">
            {shown ? pct(shown.pct) : "—"}
          </text>
          <text x={80} y={96} textAnchor="middle" className="fill-zinc-500 text-[10px] dark:fill-zinc-400">
            {shown ? (shown.isClientBrand ? "Your share" : shown.name.length > 18 ? `${shown.name.slice(0, 17)}…` : shown.name) : ""}
          </text>
        </g>
      </svg>
      <ul className="w-full min-w-0 space-y-1.5 text-sm">
        {segments.map((s) => (
          <li
            key={s.key}
            className={`flex items-center gap-2 rounded-md px-1.5 py-0.5 ${hover === s.key ? "bg-zinc-100 dark:bg-zinc-900" : ""}`}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(null)}
          >
            <Swatch className={slotOf(colorKeys, s.key)?.bg ?? "bg-zinc-200 dark:bg-zinc-800"} />
            <span className={`min-w-0 flex-1 truncate ${s.isClientBrand ? "font-semibold text-zinc-950 dark:text-zinc-50" : "text-zinc-700 dark:text-zinc-300"}`}>
              {s.name}
            </span>
            <span className="tabular-nums text-zinc-900 dark:text-zinc-100">{pct(s.pct)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Per platform: Visibility, Top 3 and Citing side by side

export function PlatformBars({ platforms }: { platforms: { platform: string; label: string; visibility: number; top3: number; citing: number; answers: number }[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const keys: MetricKey[] = ["visibility", "top3", "citing"];
  const H = 150;
  const top = niceTop(Math.max(...platforms.flatMap((p) => keys.map((k) => p[k]))));
  // One column per platform, shared by the bars and the names under them, so six platforms fit
  // the card at any width (2026-12-16: with AI Overview and Copilot the fixed-width bars ran past
  // its right edge). Bars take what the column leaves, 16px at most. The names show once the card
  // has room for them; below that the logos and figures stay and the name is in the bar's hover
  // box (and for screen readers).
  const columns = { gridTemplateColumns: `repeat(${platforms.length}, minmax(0, 1fr))` };
  return (
    <div className="@container">
      <div className="relative ml-8 grid items-end gap-x-1.5" style={{ height: H + 4, ...columns }}>
        {niceTicks(top).map((t) => (
          <div key={t} aria-hidden="true" className="absolute inset-x-0 border-t border-zinc-100 dark:border-zinc-900" style={{ bottom: (t / top) * H }}>
            <span className="absolute -left-8 -translate-y-1/2 text-[10px] tabular-nums text-zinc-400 dark:text-zinc-600">{t}%</span>
          </div>
        ))}
        {platforms.map((p) => (
          <div
            key={p.platform}
            className="relative z-[1] flex h-full min-w-0 items-end justify-center gap-[2px]"
            onMouseEnter={() => setHover(p.platform)}
            onMouseLeave={() => setHover(null)}
          >
            {keys.map((k) => (
              <div
                key={k}
                className={`grow-bar min-w-0 max-w-4 flex-1 rounded-t-[4px] ${METRIC[k].bg} ${hover && hover !== p.platform ? "opacity-40" : ""}`}
                style={{ height: `${Math.max(1, (p[k] / top) * H)}px` }}
              />
            ))}
            {hover === p.platform && (
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-pop dark:bg-zinc-100 dark:text-zinc-900">
                <div className="mb-1 font-semibold">
                  {p.label} · {p.answers} answers
                </div>
                {keys.map((k) => (
                  <div key={k} className="flex items-center gap-2">
                    <Swatch className={METRIC[k].bg} />
                    <span className="flex-1">{METRIC[k].label}</span>
                    <span className="font-semibold tabular-nums">{pct(p[k])}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {/* Row by row (logos, names, figures), so a name on two lines doesn't push its figure down. */}
      <div
        className="relative mt-2 ml-8 grid gap-x-1.5 gap-y-0.5 border-t border-zinc-200 pt-2 text-center text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400"
        style={columns}
      >
        {platforms.map((p) => (
          <div key={`logo-${p.platform}`} className="flex justify-center">
            <PlatformLogo platform={p.platform} className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
          </div>
        ))}
        {platforms.map((p) => (
          <span key={`name-${p.platform}`} className="sr-only min-w-0 leading-tight @min-[22rem]:not-sr-only">
            {p.label}
          </span>
        ))}
        {platforms.map((p) => (
          <span key={`pct-${p.platform}`} className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {pct(p.visibility, 0)}
          </span>
        ))}
      </div>
      <Legend items={keys.map((k) => ({ label: METRIC[k].label, className: METRIC[k].bg }))} />
    </div>
  );
}

function Legend({ items }: { items: { label: string; className: string }[] }) {
  return (
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <Swatch className={i.className} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Where you rank in each platform's answers (one hue, strongest = ranked first)

const RANK_STEPS = [
  { key: "first", label: "#1", className: "bg-[#1c5cab] dark:bg-[#9ec5f4]" },
  { key: "top3", label: "#2 or #3", className: "bg-[#3987e5] dark:bg-[#5598e7]" },
  { key: "lower", label: "Lower down", className: "bg-[#86b6ef] dark:bg-[#256abf]" },
  { key: "notNamed", label: "Not named", className: "bg-zinc-200 dark:bg-zinc-800" },
] as const;

export function RankMix({ platforms }: { platforms: { platform: string; label: string; answers: number; rankMix: Record<(typeof RANK_STEPS)[number]["key"], number> }[] }) {
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div>
      <div className="space-y-3">
        {platforms.map((p) => (
          <div key={p.platform}>
            <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
              <PlatformLogo platform={p.platform} className="h-3.5 w-3.5" />
              <span className="flex-1">{p.label}</span>
              <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                #1 in {p.rankMix.first} of {p.answers}
              </span>
            </div>
            <div className="flex h-5 gap-[2px] overflow-hidden rounded-[4px]">
              {RANK_STEPS.map((s) => {
                const n = p.rankMix[s.key];
                if (!n) return null;
                const id = `${p.platform}:${s.key}`;
                return (
                  <div
                    key={s.key}
                    className={`grow-bar-x relative h-full ${s.className} ${hover && hover !== id ? "opacity-50" : ""}`}
                    style={{ width: `${(n / Math.max(1, p.answers)) * 100}%` }}
                    onMouseEnter={() => setHover(id)}
                    onMouseLeave={() => setHover(null)}
                  >
                    {hover === id && (
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-pop dark:bg-zinc-100 dark:text-zinc-900">
                        {p.label}: {s.label} in {n} of {p.answers} answers
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <Legend items={RANK_STEPS.map((s) => ({ label: s.label, className: s.className }))} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The brands named most (ranked bars)

export function Leaderboard({
  leaders,
  colorKeys,
}: {
  leaders: { key: string; name: string; isClientBrand: boolean; visibilityPct: number; sharePct: number; avgPosition: number | null }[];
  colorKeys: string[];
}) {
  const max = Math.max(1, ...leaders.map((l) => l.visibilityPct));
  return (
    <ol className="space-y-2">
      {leaders.map((l, i) => {
        const slot = slotOf(colorKeys, l.key);
        return (
          <li key={l.key} className="group">
            <div className="mb-0.5 flex items-baseline gap-2 text-xs">
              <span className="w-5 tabular-nums text-zinc-400 dark:text-zinc-500">#{i + 1}</span>
              <span className={`min-w-0 flex-1 truncate ${l.isClientBrand ? "font-semibold text-zinc-950 dark:text-zinc-50" : "text-zinc-700 dark:text-zinc-300"}`}>
                {l.name}
                {l.isClientBrand && (
                  <span className="ml-1.5 rounded bg-blue-100 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                    You
                  </span>
                )}
              </span>
              <span className="tabular-nums font-medium text-zinc-900 dark:text-zinc-100">{pct(l.visibilityPct)}</span>
            </div>
            <div className="ml-7 h-2 rounded-full bg-zinc-100 dark:bg-zinc-900">
              <div
                className={`grow-bar-x h-full rounded-full ${slot?.bg ?? GRAY_BG}`}
                style={{ width: `${(l.visibilityPct / max) * 100}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------------------------
// The sites AI answers cite most

const CITE_OWN = "bg-[#e87ba4] dark:bg-[#d55181]";
const CITE_OTHER = "bg-[#f4bfd3] dark:bg-[#6e2a45]";

export function CitedSites({ sites }: { sites: { domain: string; isOwn: boolean; sharePct: number; answers: number }[] }) {
  const max = Math.max(1, ...sites.map((s) => s.sharePct));
  return (
    <div>
      <ol className="space-y-2">
        {sites.map((s) => (
          <li key={s.domain}>
            <div className="mb-0.5 flex items-center gap-2 text-xs">
              <DomainIcon domain={s.domain} size={14} />
              <span className={`min-w-0 flex-1 truncate ${s.isOwn ? "font-semibold text-zinc-950 dark:text-zinc-50" : "text-zinc-700 dark:text-zinc-300"}`}>
                {s.domain}
                {s.isOwn && (
                  <span className="ml-1.5 rounded bg-blue-100 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                    You
                  </span>
                )}
              </span>
              <span className="tabular-nums font-medium text-zinc-900 dark:text-zinc-100">{pct(s.sharePct)}</span>
            </div>
            <div className="ml-[22px] h-2 rounded-full bg-zinc-100 dark:bg-zinc-900">
              <div
                className={`grow-bar-x h-full rounded-full ${s.isOwn ? CITE_OWN : CITE_OTHER}`}
                style={{ width: `${(s.sharePct / max) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
      <Legend
        items={[
          { label: "Your site", className: CITE_OWN },
          { label: "Other sites", className: CITE_OTHER },
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// What backs a mention

const BACKING_STEPS = [
  { key: "own", label: "Your page linked", className: "bg-[#e87ba4] dark:bg-[#d55181]" },
  { key: "thirdParty", label: "Only other sites linked", className: "bg-[#f4bfd3] dark:bg-[#6e2a45]" },
  { key: "none", label: "Nothing linked", className: "bg-zinc-200 dark:bg-zinc-800" },
] as const;

export function BackingBars({
  rows,
}: {
  rows: { key: string; label: string; platform: string | null; counts: { mentioning: number; own: number; thirdParty: number; none: number } }[];
}) {
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div>
      <div className="space-y-3">
        {rows.map((r) => (
          <div key={r.key}>
            <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300">
              {r.platform && <PlatformLogo platform={r.platform} className="h-3.5 w-3.5" />}
              <span className={`flex-1 ${r.platform ? "" : "font-semibold text-zinc-900 dark:text-zinc-100"}`}>{r.label}</span>
              <span className="tabular-nums text-zinc-500 dark:text-zinc-400">{r.counts.mentioning} mentions</span>
            </div>
            <div className={`flex gap-[2px] overflow-hidden rounded-[4px] ${r.platform ? "h-3.5" : "h-6"}`}>
              {r.counts.mentioning === 0 ? (
                <div className="h-full w-full bg-zinc-100 dark:bg-zinc-900" />
              ) : (
                BACKING_STEPS.map((s) => {
                  const n = r.counts[s.key];
                  if (!n) return null;
                  const id = `${r.key}:${s.key}`;
                  const share = (n / r.counts.mentioning) * 100;
                  return (
                    <div
                      key={s.key}
                      className={`grow-bar-x relative flex h-full items-center justify-center ${s.className} ${hover && hover !== id ? "opacity-50" : ""}`}
                      style={{ width: `${share}%` }}
                      onMouseEnter={() => setHover(id)}
                      onMouseLeave={() => setHover(null)}
                    >
                      {!r.platform && share >= 12 && (
                        <span className={`text-[11px] font-semibold tabular-nums ${s.key === "none" ? "text-zinc-700 dark:text-zinc-200" : "text-white"}`}>
                          {Math.round(share)}%
                        </span>
                      )}
                      {hover === id && (
                        <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-pop dark:bg-zinc-100 dark:text-zinc-900">
                          {r.label}: {s.label.toLowerCase()} in {n} of {r.counts.mentioning} mentions
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>
      <Legend items={BACKING_STEPS.map((s) => ({ label: s.label, className: s.className }))} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Every prompt on every platform: one small square each

// Shades of green, strongest for #1 (validated as an ordinal ramp on the white card and the
// dark card, 2026-12-10).
const CELL_STEPS = [
  { test: (v: number) => v === 1, label: "#1", className: "bg-[#006300] dark:bg-[#93d493]" },
  { test: (v: number) => v === 2 || v === 3, label: "#2 or #3", className: "bg-[#2e9a2e] dark:bg-[#3aa83a]" },
  { test: (v: number) => v > 3, label: "Lower down", className: "bg-[#7cc77c] dark:bg-[#1d6b1d]" },
];

export function PromptGrid({
  prompts,
  platforms,
}: {
  prompts: { text: string; category: string | null; cells: Record<string, number | "notNamed" | "noAnswer"> }[];
  platforms: { key: string; label: string }[];
}) {
  const [hover, setHover] = useState<{ p: number; k: string; x: number; y: number } | null>(null);
  const cellOf = (v: number | "notNamed" | "noAnswer") => {
    if (v === "noAnswer") return { label: "No answer", className: "bg-white ring-1 ring-inset ring-zinc-200 dark:bg-zinc-950 dark:ring-zinc-800" };
    if (v === "notNamed") return { label: "Not named", className: "bg-zinc-200 dark:bg-zinc-800" };
    const s = CELL_STEPS.find((c) => c.test(v))!;
    return { label: v >= 99 ? "Named, not in a list" : `Ranked #${v}`, className: s.className };
  };
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="overflow-x-auto pb-1">
        <div className="inline-grid min-w-full gap-y-[3px]" style={{ gridTemplateColumns: `6.5rem repeat(${prompts.length}, minmax(9px, 1fr))` }}>
          {platforms.map((pl) => (
            <div key={pl.key} className="contents">
              <div className="flex items-center gap-1.5 pr-2 text-xs text-zinc-700 dark:text-zinc-300">
                <PlatformLogo platform={pl.key} className="h-3.5 w-3.5" />
                {pl.label}
              </div>
              {prompts.map((pr, i) => {
                const c = cellOf(pr.cells[pl.key] ?? "noAnswer");
                return (
                  <div
                    key={i}
                    className={`mx-[1px] h-4 rounded-[3px] ${c.className} ${hover && (hover.p !== i || hover.k !== pl.key) ? "opacity-70" : ""}`}
                    onMouseEnter={(e) => {
                      const box = (e.currentTarget.offsetParent as HTMLElement | null)?.getBoundingClientRect();
                      const me = e.currentTarget.getBoundingClientRect();
                      setHover({ p: i, k: pl.key, x: me.left - (box?.left ?? 0) + me.width / 2, y: me.top - (box?.top ?? 0) });
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {hover && (
        <Readout x={hover.x} y={hover.y - 4} align={hover.p < prompts.length * 0.2 ? "left" : hover.p > prompts.length * 0.8 ? "right" : "center"}>
          <div className="max-w-[18rem] font-semibold whitespace-normal">{prompts[hover.p].text}</div>
          <div>
            {platforms.find((p) => p.key === hover.k)?.label}: {cellOf(prompts[hover.p].cells[hover.k] ?? "noAnswer").label}
          </div>
        </Readout>
      )}
      <Legend
        items={[
          ...CELL_STEPS.map((s) => ({ label: s.label, className: s.className })),
          { label: "Not named", className: "bg-zinc-200 dark:bg-zinc-800" },
        ]}
      />
    </div>
  );
}

/** The rank tile: "#5 of 338 brands" with a trophy in the top 3. */
export function RankTile({ rank, brands, sentence }: { rank: number | null; brands: number; sentence: string }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="flex items-center gap-2">
        {rank != null && rank <= 3 && <Trophy aria-hidden="true" className="h-8 w-8 text-[#eda100]" strokeWidth={2} />}
        <span className="text-[2.6rem] leading-none font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50">
          {rank == null ? "—" : `#${rank}`}
        </span>
      </div>
      <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">of {brands} brands named</div>
      <p className="mt-2 text-xs leading-snug text-zinc-600 dark:text-zinc-400">{sentence}</p>
    </div>
  );
}
