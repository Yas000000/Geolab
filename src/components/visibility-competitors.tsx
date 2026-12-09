"use client";

import { useState, type ReactNode } from "react";
import { labelStride, useChartWidth } from "@/lib/use-chart-width";
import { smoothSegments } from "@/lib/chart-path";
import { SLOTS, slotsFor, type RankCrawl, type RankSeries } from "@/components/competitor-rank-chart";
import type { TrendPoint } from "@/components/visibility-trend-chart";

// GEO Rankings' visibility chart with the top competitors' lines, beside a ranking of the most
// named brands (the user's request, 2026-12-07, item 5 of the GUI plan; built once the brand
// lists read whole answers). The client's line is the visibility chart's (its benchmark start
// included); each competitor's is its visibility crawl by crawl, from the same per-crawl figures
// as the Competitors chart further down, in the same colors (client first, then the Competitors
// table's order). A competitor has no point at a benchmark: those only measured the client.
// Live Search crawls only: a Training Search crawl answers from the AI's memory without searching,
// so it isn't comparable (the strip and the Prompt Rankings changes skip it too).
// One card with its `header` since 2026-12-08 (item 4 of the look-and-feel work): the chart and
// the ranking side by side inside it, smooth lines through the real points and the client's
// latest value labeled at the end of its line.

export interface RankingRow {
  rank: number; // in the Competitors table's order (most named first)
  key: string;
  name: string;
  isClientBrand: boolean;
  visibilityPct: number;
  sharePct: number;
}

const BENCHMARK_COLOR = "#a1a1aa";
const HEIGHT = 290;
const PADDING = { top: 16, right: 16, bottom: 28, left: 36 };
const INNER_H = HEIGHT - PADDING.top - PADDING.bottom;

export function VisibilityCompetitorsCard({
  points: allPoints,
  crawls,
  series,
  ranking,
  latestLabel,
  header,
}: {
  points: TrendPoint[];
  crawls: RankCrawl[];
  series: RankSeries[];
  ranking: RankingRow[];
  latestLabel: string | null;
  header?: ReactNode;
}) {
  const [showCompetitors, setShowCompetitors] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [plotRef, width] = useChartWidth();

  const training = new Set(crawls.filter((c) => c.isTraining).map((c) => c.runId));
  const points = allPoints.filter((p) => p.isBenchmark || !training.has(p.runId));
  const slot = slotsFor(series);
  const client = series.find((s) => s.isClientBrand);
  const competitors = series.filter((s) => !s.isClientBrand);
  const crawlIdx = new Map(crawls.map((c, i) => [c.runId, i]));
  // A competitor's visibility at each x position of the client's line (none at a benchmark).
  const valueAt = (s: RankSeries, p: TrendPoint): number | null => {
    const i = crawlIdx.get(p.runId);
    return i == null ? null : (s.points[i]?.visibilityPct ?? null);
  };
  const shown = showCompetitors ? competitors : [];

  const innerW = width - PADDING.left - PADDING.right;
  const xFor = (i: number) => (points.length === 1 ? PADDING.left + innerW / 2 : PADDING.left + (i / (points.length - 1)) * innerW);
  const yFor = (v: number) => PADDING.top + INNER_H - (Math.max(0, Math.min(100, v)) / 100) * INNER_H;
  const colHalf = points.length === 1 ? innerW / 2 : innerW / (points.length - 1) / 2;
  const stride = labelStride(points.length, innerW);
  const last = points.length - 1;

  const pathOf = (vals: (number | null)[]) => smoothSegments(vals.map((v, i) => (v == null ? null : { x: xFor(i), y: yFor(v) })));

  // The client's latest value, labeled beside its last dot (left of it, above unless that's off the top).
  const endText = points.length ? `${points[last].value.toFixed(0)}%` : "";
  const endW = endText.length * 7 + 12;
  const endDotY = points.length ? yFor(points[last].value) : 0;
  const endX = points.length === 1 ? xFor(last) - endW / 2 : xFor(last) - endW + 6;
  const endY = endDotY - 26 >= 2 ? endDotY - 26 : endDotY + 10;
  const dim = (key: string) => (highlight && highlight !== key ? "opacity-20" : "");

  const tipRows =
    hoverIdx == null
      ? []
      : [
          { key: client?.key ?? "client", name: client?.name ?? "You", isClient: true, v: points[hoverIdx].value as number | null },
          ...shown.map((s) => ({ key: s.key, name: s.name, isClient: false, v: valueAt(s, points[hoverIdx]) })),
        ]
          .filter((r) => r.v != null)
          .sort((a, b) => (b.v ?? 0) - (a.v ?? 0));

  return (
    <div className="card">
      {header && <div className="px-4 pt-4 sm:px-5">{header}</div>}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 px-4 pt-1 pb-4 sm:px-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Share of answers that name each brand, Live Search by Live Search.</div>
          {competitors.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-600 select-none dark:text-zinc-400">
              <input
                type="checkbox"
                checked={showCompetitors}
                onChange={(e) => setShowCompetitors(e.target.checked)}
                className="h-3.5 w-3.5 accent-zinc-800 dark:accent-zinc-200"
              />
              Show competitors
            </label>
          )}
        </div>
        <div ref={plotRef} className="relative">
          <svg
            viewBox={`0 0 ${width} ${HEIGHT}`}
            className="w-full"
            style={{ height: HEIGHT }}
            role="img"
            aria-label="Visibility over time for you and your top competitors"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {[0, 25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line
                  x1={PADDING.left}
                  x2={width - PADDING.right}
                  y1={yFor(v)}
                  y2={yFor(v)}
                  stroke="currentColor"
                  strokeDasharray={v === 0 ? undefined : "3 4"}
                  className="text-zinc-200 dark:text-zinc-800"
                  strokeWidth={1}
                />
                <text x={PADDING.left - 8} y={yFor(v)} textAnchor="end" dominantBaseline="middle" className="fill-zinc-400 text-[10px] tabular-nums dark:fill-zinc-600">
                  {v}%
                </text>
              </g>
            ))}
            {hoverIdx != null && (
              <line x1={xFor(hoverIdx)} x2={xFor(hoverIdx)} y1={PADDING.top} y2={PADDING.top + INNER_H} stroke="currentColor" className="text-zinc-300 dark:text-zinc-700" />
            )}

            {shown.map((s) => {
              const vals = points.map((p) => valueAt(s, p));
              return (
                <g key={s.key} className={`transition-opacity ${dim(s.key)}`}>
                  <path d={pathOf(vals)} pathLength={1} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`draw-line ${slot.get(s.key)?.stroke ?? ""}`} />
                  {vals.map((v, i) =>
                    v == null ? null : (
                      <circle key={i} cx={xFor(i)} cy={yFor(v)} r={hoverIdx === i ? 3.5 : 2.5} className={`${slot.get(s.key)?.fill} stroke-white dark:stroke-zinc-950`} strokeWidth={1} />
                    ),
                  )}
                </g>
              );
            })}

            {/* The client's line on top. */}
            <g className={`transition-opacity ${client ? dim(client.key) : ""}`}>
              <path d={pathOf(points.map((p) => p.value))} pathLength={1} fill="none" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className={`draw-line ${SLOTS[0].stroke}`} />
              {points.map((p, i) =>
                p.isBenchmark ? (
                  <rect
                    key={p.runId}
                    x={xFor(i) - 4.5}
                    y={yFor(p.value) - 4.5}
                    width={9}
                    height={9}
                    fill="white"
                    stroke={BENCHMARK_COLOR}
                    strokeWidth={2}
                    transform={`rotate(45 ${xFor(i)} ${yFor(p.value)})`}
                    className="dark:fill-zinc-950"
                  />
                ) : (
                  <circle key={p.runId} cx={xFor(i)} cy={yFor(p.value)} r={hoverIdx === i ? 5 : 4} className={`${SLOTS[0].fill} stroke-white dark:stroke-zinc-950`} strokeWidth={1.5} />
                ),
              )}
            </g>

            {points.length > 0 && hoverIdx !== last && (
              <g aria-hidden="true">
                <rect x={endX} y={endY} width={endW} height={18} rx={9} className="fill-zinc-900 dark:fill-zinc-100" />
                <text
                  x={endX + endW / 2}
                  y={endY + 9}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-white text-[11px] font-semibold tabular-nums dark:fill-zinc-900"
                >
                  {endText}
                </text>
              </g>
            )}

            {points.map((p, i) =>
              (last - i) % stride === 0 ? (
                <text key={p.runId} x={xFor(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-zinc-400 text-[10px] dark:fill-zinc-600">
                  {p.dateLabel}
                </text>
              ) : null,
            )}

            {points.map((p, i) => (
              <rect
                key={`hit-${p.runId}`}
                x={xFor(i) - colHalf}
                y={0}
                width={colHalf * 2}
                height={HEIGHT}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              />
            ))}
          </svg>

          {hoverIdx != null && (
            <div
              className={`pointer-events-none absolute top-2 z-10 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs shadow-pop dark:border-zinc-800 dark:bg-zinc-900 ${
                hoverIdx > last / 2 ? "-translate-x-[calc(100%+10px)]" : "translate-x-[10px]"
              }`}
              style={{ left: xFor(hoverIdx) }}
            >
              <div className="mb-1 font-medium text-zinc-900 dark:text-zinc-100">
                {points[hoverIdx].dateLabel}
                {points[hoverIdx].isBenchmark && <span className="ml-1 font-normal text-zinc-400">(benchmark)</span>}
              </div>
              {tipRows.map((r) => (
                <div key={r.key} className="flex items-center gap-2 whitespace-nowrap">
                  <span className={`h-2 w-2 flex-none rounded-full ${r.isClient ? SLOTS[0].bg : slot.get(r.key)?.bg}`} />
                  <span className={r.isClient ? "font-semibold text-zinc-900 dark:text-zinc-100" : "text-zinc-600 dark:text-zinc-400"}>{r.name}</span>
                  <span className="ml-auto pl-3 tabular-nums text-zinc-900 dark:text-zinc-100">{(r.v as number).toFixed(0)}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
          {[...(client ? [client] : []), ...shown].map((s) => (
            <li
              key={s.key}
              className="flex cursor-default items-center gap-1.5"
              onMouseEnter={() => setHighlight(s.key)}
              onMouseLeave={() => setHighlight(null)}
            >
              <span className={`h-2 w-2 rounded-full ${slot.get(s.key)?.bg}`} />
              <span className={s.isClientBrand ? "font-semibold text-zinc-900 dark:text-zinc-100" : ""}>{s.name}</span>
            </li>
          ))}
          {points.some((p) => p.isBenchmark) && (
            <li className="flex items-center gap-1.5">
              <span className="h-2 w-2 rotate-45 border-2 border-zinc-400" />
              Benchmark (you only)
            </li>
          )}
        </ul>
      </div>

      <div className="min-w-0 border-t border-zinc-100 lg:border-t-0 lg:border-l dark:border-zinc-900">
        <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-900">
          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Most named brands</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            {latestLabel ? `Most recent crawl, ${latestLabel}` : "Most recent crawl"} · visibility and share of voice
          </div>
        </div>
        <ol>
          {ranking.map((r) => {
            const color = slot.get(r.key)?.bg;
            return (
              <li
                key={r.key}
                className={`flex items-center gap-2.5 border-b border-zinc-100 px-4 py-2 text-sm last:border-b-0 dark:border-zinc-900 ${
                  r.isClientBrand ? "bg-blue-50 dark:bg-blue-950/40" : ""
                }`}
                onMouseEnter={() => setHighlight(r.key)}
                onMouseLeave={() => setHighlight(null)}
              >
                <span className="w-6 flex-none tabular-nums text-zinc-400 dark:text-zinc-500">#{r.rank}</span>
                <span className={`h-2 w-2 flex-none rounded-full ${color ?? "bg-zinc-200 dark:bg-zinc-700"}`} />
                <span className={`min-w-0 flex-1 truncate ${r.isClientBrand ? "font-semibold text-zinc-950 dark:text-zinc-50" : "text-zinc-800 dark:text-zinc-200"}`} title={r.name}>
                  {r.name}
                  {r.isClientBrand && (
                    <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                      You
                    </span>
                  )}
                </span>
                <span className="text-right tabular-nums">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">{r.visibilityPct.toFixed(1)}%</span>
                  <span className="block text-[11px] text-zinc-400 dark:text-zinc-500">{r.sharePct.toFixed(1)}% SoV</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      </div>
    </div>
  );
}
