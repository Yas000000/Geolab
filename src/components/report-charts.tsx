import { smoothSegments } from "@/lib/chart-path";
import type { ReportCharts } from "@/lib/report-extras";

// The report's two charts (the user's request, 2026-12-15: "like the Dashboard"). Drawn on the
// server as plain SVG at the printed page's width, always in light colors and with every figure
// printed on the page: a report is read on paper or as a PDF, so there's no hover and no dark
// mode. Colors are the Dashboard's light ones (competitor-rank-chart SLOTS): the client blue,
// its three most mentioned competitors orange, aqua and yellow, every other brand gray.
// Client-facing copy, house style: no em dashes, no Oxford commas.

const SLOT_HEX = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"];
const GRAY = "#a1a1aa";
const RED = "#EC1912";

/** A brand's color by its place in the colored list (client first), else gray. */
export function brandColor(colorKeys: string[], key: string): string {
  const i = colorKeys.indexOf(key);
  return i >= 0 && i < SLOT_HEX.length ? SLOT_HEX[i] : GRAY;
}

/** The color for a brand named in the Competitors table, or null when it has none in the charts. */
export function brandColorByName(charts: Pick<ReportCharts, "colorNames"> | null | undefined, name: string): string | null {
  const i = charts?.colorNames.indexOf(name) ?? -1;
  return i >= 0 && i < SLOT_HEX.length ? SLOT_HEX[i] : null;
}

const pct = (v: number) => `${v.toFixed(1)}%`;
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** A round top for a 0-to-top scale that fits `max`: 25, 50, 75 or 100 (the Dashboard's scale). */
const niceTop = (max: number) => Math.min(100, Math.max(25, Math.ceil(max / 25) * 25));
const niceTicks = (top: number) => {
  const step = top <= 25 ? 5 : top <= 50 ? 10 : 25;
  return Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
};

function Swatch({ color, diamond = false }: { color: string; diamond?: boolean }) {
  return diamond ? (
    <span aria-hidden="true" className="inline-block h-2 w-2 rotate-45 border border-zinc-500" />
  ) : (
    <span aria-hidden="true" className="inline-block h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: color }} />
  );
}

/** Visibility over time: one point per Live Search up to the period's end, the period shaded. */
export function ReportTrendChart({
  trend,
  colorKeys,
  period,
}: {
  trend: NonNullable<ReportCharts["trend"]>;
  colorKeys: string[];
  period: { start: string; end: string; label: string };
}) {
  const W = 680;
  const H = 240;
  const P = { top: 26, right: 18, bottom: 26, left: 38 };
  const { dates, series, start } = trend;
  const xs = [...(start ? [start.date] : []), ...dates];
  const off = start ? 1 : 0;
  const n = xs.length;
  const innerW = W - P.left - P.right;
  const innerH = H - P.top - P.bottom;
  const step = n <= 1 ? innerW : innerW / (n - 1);
  const x = (i: number) => P.left + (n <= 1 ? innerW / 2 : i * step);
  const top = niceTop(Math.max(start?.value ?? 0, ...series.flatMap((s) => s.values.filter((v): v is number => v != null))));
  const y = (v: number) => P.top + innerH - (v / top) * innerH;
  // Date labels at least ~56px apart, counted back from the latest so it always shows.
  const stride = Math.max(1, Math.ceil(56 / step));
  // The report period: the Live Searches inside it, shaded.
  const inside = dates.map((d, i) => (d >= period.start && d <= period.end ? i + off : -1)).filter((i) => i >= 0);
  const band =
    inside.length > 0
      ? {
          x1: Math.max(P.left - 6, x(inside[0]) - step / 2),
          x2: Math.min(W - P.right + 6, x(inside[inside.length - 1]) + step / 2),
        }
      : null;
  const ordered = [...series].sort((a, b) => Number(a.isClientBrand) - Number(b.isClientBrand)); // client drawn last, on top
  const client = series.find((s) => s.isClientBrand);
  const latest = (s: (typeof series)[number]) => [...s.values].reverse().find((v): v is number => v != null) ?? null;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Visibility over time, ${client?.name ?? "the client"} and its top competitors`}>
        {band && (
          <g>
            <rect x={band.x1} y={P.top - 16} width={band.x2 - band.x1} height={innerH + 16} fill="#FAF0F0" />
            <text x={(band.x1 + band.x2) / 2} y={P.top - 5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={RED}>
              {period.label}
            </text>
          </g>
        )}
        {niceTicks(top).map((t) => (
          <g key={t}>
            <line x1={P.left} x2={W - P.right} y1={y(t)} y2={y(t)} stroke="#ECECEC" />
            <text x={P.left - 6} y={y(t) + 3} textAnchor="end" fontSize={9.5} fill="#8A8A8A">
              {t}%
            </text>
          </g>
        ))}
        {xs.map((d, i) =>
          (n - 1 - i) % stride === 0 ? (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize={9.5} fill="#8A8A8A">
              {i === 0 && start ? "Start" : shortDay(d)}
            </text>
          ) : null,
        )}
        {ordered.map((s) => {
          const color = brandColor(colorKeys, s.key);
          const pts = [
            ...(start ? [s.isClientBrand ? { x: x(0), y: y(start.value) } : null] : []),
            ...s.values.map((v, i) => (v == null ? null : { x: x(i + off), y: y(v) })),
          ];
          return (
            <g key={s.key}>
              <path
                d={smoothSegments(pts)}
                fill="none"
                stroke={color}
                strokeWidth={s.isClientBrand ? 3 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {pts.map((p, i) =>
                p ? (
                  i === 0 && start && s.isClientBrand ? (
                    <rect key={i} x={p.x - 4.5} y={p.y - 4.5} width={9} height={9} transform={`rotate(45 ${p.x} ${p.y})`} fill="#fff" stroke="#71717a" strokeWidth={1.5} />
                  ) : (
                    <circle key={i} cx={p.x} cy={p.y} r={3} fill={color} stroke="#fff" strokeWidth={1.5} />
                  )
                ) : null,
              )}
            </g>
          );
        })}
        {/* The client's figure at each point, so the page needs no hover. */}
        {client &&
          [...(start ? [start.value] : []), ...client.values].map((v, i) =>
            v != null && (n - 1 - i) % stride === 0 ? (
              <text key={i} x={x(i)} y={y(v) - 8} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={SLOT_HEX[0]}>
                {Math.round(v)}%
              </text>
            ) : null,
          )}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-zinc-600">
        {series.map((s) => {
          const v = latest(s);
          return (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <Swatch color={brandColor(colorKeys, s.key)} />
              <span className={s.isClientBrand ? "font-semibold text-[#1E1E1E]" : ""}>{s.name}</span>
              {v != null && <span className="tabular-nums text-zinc-500">{pct(v)} latest</span>}
            </span>
          );
        })}
        {start && (
          <span className="inline-flex items-center gap-1.5">
            <Swatch color="" diamond />
            Start ({start.label})
          </span>
        )}
      </div>
    </div>
  );
}

/** Share of voice in the period: each colored brand's share of all brand mentions, the rest together. */
export function ReportSovDonut({ segments, colorKeys }: { segments: ReportCharts["sov"]; colorKeys: string[] }) {
  const R = 62;
  const SW = 22;
  const C = 2 * Math.PI * R;
  const gap = 2; // px of white between segments
  const starts = segments.map((_, i) => segments.slice(0, i).reduce((a, s) => a + (s.pct / 100) * C, 0));
  const own = segments.find((s) => s.isClientBrand);
  return (
    <div className="flex items-center gap-6">
      <svg viewBox="0 0 160 160" className="h-[150px] w-[150px] flex-none" role="img" aria-label="Share of voice">
        <g transform="rotate(-90 80 80)">
          <circle cx={80} cy={80} r={R} fill="none" strokeWidth={SW} stroke="#F2F2F2" />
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
                strokeWidth={SW}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={-starts[i]}
                stroke={s.key === "other" ? "#E4E4E7" : brandColor(colorKeys, s.key)}
              />
            );
          })}
        </g>
        <text x={80} y={80} textAnchor="middle" fontSize={21} fontWeight={700} fill="#1E1E1E">
          {own ? pct(own.pct) : "n/a"}
        </text>
        <text x={80} y={97} textAnchor="middle" fontSize={9.5} fill="#71717a">
          {own ? "Your share" : ""}
        </text>
      </svg>
      <ul className="min-w-0 flex-1 space-y-1.5 text-[12px]">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <Swatch color={s.key === "other" ? "#E4E4E7" : brandColor(colorKeys, s.key)} />
            <span className={`min-w-0 flex-1 truncate ${s.isClientBrand ? "font-semibold text-[#1E1E1E]" : "text-zinc-700"}`}>{s.name}</span>
            <span className="tabular-nums text-[#1E1E1E]">{pct(s.pct)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
