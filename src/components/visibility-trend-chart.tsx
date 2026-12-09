"use client";

import { useId, useState, type ReactNode } from "react";
import { labelStride, useChartWidth } from "@/lib/use-chart-width";
import { smoothArea, smoothPath } from "@/lib/chart-path";

export interface TrendPoint {
  runId: string;
  dateLabel: string;
  value: number; // 0-100
  isBenchmark?: boolean; // a historical baseline point (see benchmark-import.ts), not a tracked run
}

const BENCHMARK_COLOR = "#a1a1aa"; // zinc-400 -- visually distinct from the real-data accent blue

const ACCENT = "#2563eb";
const HEIGHT = 200;
const PADDING = { top: 20, right: 16, bottom: 28, left: 36 };
const INNER_HEIGHT = HEIGHT - PADDING.top - PADDING.bottom;

/**
 * A client's visibility crawl by crawl, in one card with its `header` (the user's request,
 * 2026-12-08, item 4: the "Visibility over time" box and its chart were two boxes). A smooth
 * line through the real points (dots), a fill that fades out, the latest value labeled at the
 * end of the line and a crosshair with the value on hover.
 */
export function VisibilityTrendChart({ points, header }: { points: TrendPoint[]; header?: ReactNode }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [plotRef, width] = useChartWidth();
  const gradientId = `vt-fill-${useId().replace(/:/g, "")}`;

  if (points.length === 0) {
    return (
      <div className="card p-4 sm:px-5">
        {header}
        <div className="flex h-40 items-center justify-center text-sm text-zinc-400 dark:text-zinc-600">No completed runs yet.</div>
      </div>
    );
  }

  const innerWidth = width - PADDING.left - PADDING.right;
  const xFor = (i: number) =>
    points.length === 1
      ? PADDING.left + innerWidth / 2
      : PADDING.left + (i / (points.length - 1)) * innerWidth;
  const yFor = (v: number) => PADDING.top + INNER_HEIGHT - (Math.max(0, Math.min(100, v)) / 100) * INNER_HEIGHT;
  const colHalf = points.length === 1 ? innerWidth / 2 : innerWidth / (points.length - 1) / 2;
  const stride = labelStride(points.length, innerWidth);
  const last = points.length - 1;
  const xy = points.map((p, i) => ({ x: xFor(i), y: yFor(p.value) }));
  const baseY = PADDING.top + INNER_HEIGHT;

  // The latest value, labeled beside the last dot (left of it, above unless that's off the top).
  const endText = `${points[last].value.toFixed(0)}%`;
  const endW = endText.length * 7 + 12;
  const endAbove = xy[last].y - 26 >= 2;
  const endX = points.length === 1 ? xy[last].x - endW / 2 : xy[last].x - endW + 6;
  const endY = endAbove ? xy[last].y - 26 : xy[last].y + 10;

  return (
    <div className="card p-4 sm:px-5">
      {header}
      <div ref={plotRef} className="relative">
        <svg
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="w-full"
          style={{ height: HEIGHT }}
          data-chart="visibility-trend"
          role="img"
          aria-label={`Visibility over time, latest ${endText}`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACCENT} stopOpacity={0.2} />
              <stop offset="100%" stopColor={ACCENT} stopOpacity={0} />
            </linearGradient>
          </defs>
          {[0, 50, 100].map((v) => (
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
              <text
                x={PADDING.left - 8}
                y={yFor(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-zinc-400 text-[10px] tabular-nums dark:fill-zinc-600"
              >
                {v}%
              </text>
            </g>
          ))}

          {points.length > 1 && <path d={smoothArea(xy, baseY)} fill={`url(#${gradientId})`} stroke="none" className="fade-in" />}
          {points.length > 1 && (
            <path d={smoothPath(xy)} pathLength={1} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="draw-line" />
          )}

          {hoverIdx !== null && (
            <line
              x1={xy[hoverIdx].x}
              x2={xy[hoverIdx].x}
              y1={PADDING.top - 6}
              y2={baseY}
              stroke="currentColor"
              className="text-zinc-300 dark:text-zinc-700"
            />
          )}

          {points.map((p, i) => {
            const r = hoverIdx === i ? 5.5 : 4;
            return (
              <g key={p.runId}>
                {p.isBenchmark ? (
                  <rect
                    x={xy[i].x - r}
                    y={xy[i].y - r}
                    width={r * 2}
                    height={r * 2}
                    fill="white"
                    stroke={BENCHMARK_COLOR}
                    strokeWidth={2}
                    transform={`rotate(45 ${xy[i].x} ${xy[i].y})`}
                    className="dark:fill-zinc-950"
                  />
                ) : (
                  <circle
                    cx={xy[i].x}
                    cy={xy[i].y}
                    r={hoverIdx === i ? 5.5 : i === last ? 4.5 : 3.5}
                    fill={ACCENT}
                    stroke="white"
                    strokeWidth={2}
                    className="dark:stroke-zinc-950"
                  />
                )}
                {(last - i) % stride === 0 && (
                  <text x={xy[i].x} y={HEIGHT - 8} textAnchor="middle" className="fill-zinc-400 text-[10px] dark:fill-zinc-600">
                    {p.dateLabel}
                  </text>
                )}
              </g>
            );
          })}

          {hoverIdx !== last && (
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

          {/* Hit targets: one column per point, far wider than the dots, so a
              tap on a phone lands without aiming at a 7px circle. */}
          {points.map((p, i) => (
            <rect
              key={`hit-${p.runId}`}
              x={xy[i].x - colHalf}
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

        {hoverIdx !== null && (
          <div
            className={`pointer-events-none absolute z-10 -translate-y-[calc(100%+10px)] rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs whitespace-nowrap shadow-pop dark:border-zinc-800 dark:bg-zinc-900 ${
              hoverIdx === 0 && points.length > 1
                ? "-translate-x-2"
                : hoverIdx === last && points.length > 1
                  ? "-translate-x-[calc(100%-8px)]"
                  : "-translate-x-1/2"
            }`}
            style={{ left: xy[hoverIdx].x, top: xy[hoverIdx].y }}
          >
            <div className="text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
              {points[hoverIdx].value.toFixed(0)}%
              {points[hoverIdx].isBenchmark && (
                <span className="ml-1 text-xs font-normal text-zinc-400 dark:text-zinc-500">(benchmark)</span>
              )}
            </div>
            <div className="text-zinc-500 dark:text-zinc-400">{points[hoverIdx].dateLabel}</div>
          </div>
        )}
      </div>
    </div>
  );
}
