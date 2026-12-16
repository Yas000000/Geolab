import { ChartPie, Eye, Hash, Link, Medal, Trophy, type LucideIcon } from "lucide-react";
import { clientHeadline, type HeadlineGroup, type HeadlineMetric, type HeadlineMetricKey } from "@/lib/client-headline";
import { TileIcon, withIcon } from "@/components/ui-icons";
import { CountUp } from "@/components/count-up";
import { Tip } from "@/components/tip";
import { PLATFORM_LABEL } from "@/lib/geo-platform-map";

// "Where you stand": the headline strip at the top of every client tab (src/lib/client-headline.ts
// has the figures and their rules). One location (or a client without locations): a sentence
// and five tiles. All locations: a row per location, never blended. Client-facing copy, house
// style: no em dashes, no Oxford commas.
// The page's hero since 2026-12-08 (the user's request, item 2): a raised card with a thin brand
// red line along its top, the rank as a badge, big numbers and each change as a colored chip
// (rose for a drop, never the brand red). No trend lines in the tiles on purpose: most clients
// have two or three Live Searches, and the start is a benchmark measured differently, so a line
// would mostly show the swing between runs.

const METRICS: { key: HeadlineMetricKey; label: string; icon: LucideIcon }[] = [
  { key: "visibility", label: "Visibility", icon: Eye },
  { key: "top3", label: "Top 3", icon: Medal },
  { key: "position", label: "Average position", icon: Hash },
  { key: "sov", label: "Share of voice", icon: ChartPie },
  { key: "citing", label: "Citing your site", icon: Link },
];

const day = (d: Date, withYear = false) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

const value = (key: HeadlineMetricKey, v: number | null) => (v == null ? "—" : key === "position" ? v.toFixed(1) : `${v.toFixed(1)}%`);

/** "A", "A and B", "A, B and C" (no Oxford comma). */
const andList = (xs: string[]) => xs.reduce((acc, x, i) => (i === 0 ? x : `${acc}${i === xs.length - 1 ? " and " : ", "}${x}`), "");

/**
 * The sentence over the tiles: where the client ranks among the brands the answers name
 * (`platform`: the picked platform's label, its answers only).
 */
function standingSentence(g: HeadlineGroup, short = false, platform: string | null = null): React.ReactNode {
  const where = g.label ? `in ${g.label}` : platform ? `in ${platform} answers` : "in AI answers";
  const { rank, above, below, top } = g.standing;
  const strong = (s: string) => <RankBadge text={s} top={rank != null && rank <= 3} small={short} />;
  if (rank == null) {
    return (
      <>
        {platform ?? "AI tools"} didn&apos;t name you {!short && g.label ? `in ${g.label} ` : ""}in this Live Search.
        {top.length > 0 && ` ${andList(top)} ${top.length === 1 ? "is" : "are"} named most.`}
      </>
    );
  }
  const lead = short ? strong(`#${rank}`) : <>You&apos;re {strong(`#${rank}`)} {where}</>;
  if (rank === 1) return below.length ? <>{lead}, ahead of {andList(below)}.</> : <>{lead}, the only brand named.</>;
  if (rank === 2) return below.length ? <>{lead}, behind {above[0]} and ahead of {below[0]}.</> : <>{lead}, behind {above[0]}.</>;
  if (rank === 3) return <>{lead}, behind {andList(above)}.</>;
  return (
    <>
      {lead}. {andList(top)} {top.length === 1 ? "is" : "are"} named most.
    </>
  );
}

/** The client's rank in the sentence, as a badge ("#1"), with a trophy when it's in the top 3. */
function RankBadge({ text, top, small }: { text: string; top: boolean; small?: boolean }) {
  return (
    <strong
      className={`inline-flex items-center gap-1 rounded-full bg-zinc-900 align-[0.08em] font-semibold tabular-nums text-white dark:bg-zinc-100 dark:text-zinc-900 ${
        small ? "px-1.5 py-px text-[11px] leading-4" : "px-2.5 py-0.5 text-sm leading-5"
      }`}
    >
      {top && <Trophy aria-hidden="true" className={small ? "h-2.5 w-2.5" : "h-3.5 w-3.5"} strokeWidth={2.5} />}
      {text}
    </strong>
  );
}

/**
 * The change since the start as a colored chip, then "since start": "▲ 2.3 pts", "▲ 0.4" for
 * average position (places, up is better). Green better, rose worse, gray no change.
 */
function Change({ metric, label, missing }: { metric: { key: HeadlineMetricKey; m: HeadlineMetric }; label: string; missing: string }) {
  const v = metric.m.sinceStart;
  if (v == null) return <div className="text-xs text-zinc-400 dark:text-zinc-500">{missing}</div>;
  const isPosition = metric.key === "position";
  const flat = Math.abs(v) < 0.05;
  const tone = flat
    ? "bg-zinc-100 text-zinc-600 ring-zinc-500/15 dark:bg-zinc-800 dark:text-zinc-300"
    : v > 0
      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-400/20"
      : "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-400/20";
  const n = Math.abs(v).toFixed(1);
  const text = flat ? "No change" : `${v > 0 ? "▲" : "▼"} ${n}${isPosition ? "" : " pts"}`;
  const title = flat
    ? `No change ${label}`
    : isPosition
      ? `${v > 0 ? "Up" : "Down"} ${n} places ${label}`
      : `${v > 0 ? "Up" : "Down"} ${n} percentage points ${label}`;
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
      <Tip tip={title}>
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold tabular-nums ring-1 ring-inset ${tone}`}>{text}</span>
      </Tip>
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>
    </div>
  );
}

function MetricCell({
  clientId,
  g,
  metricKey,
  size,
  platform,
}: {
  clientId: string;
  g: HeadlineGroup;
  metricKey: HeadlineMetricKey;
  size: "tile" | "row";
  platform: string;
}) {
  const m = g.metrics[metricKey];
  const metric = { key: metricKey, m };
  return (
    <>
      <div
        className={`font-semibold tabular-nums tracking-tight text-zinc-950 dark:text-zinc-50 ${
          size === "tile" ? "text-[2.25rem] leading-none" : "text-2xl leading-tight"
        }`}
      >
        {m.now == null ? (
          value(metricKey, m.now)
        ) : (
          <CountUp value={m.now} suffix={metricKey === "position" ? "" : "%"} onceKey={`${clientId}:${g.key}:${platform}:${metricKey}`} />
        )}
      </div>
      <div className={size === "tile" ? "mt-2.5" : "mt-1.5"}>
        <Change metric={metric} label="since start" missing={g.start ? "Not measured at start" : "No starting point yet"} />
      </div>
    </>
  );
}

function About({ located, startFromBenchmark, platform }: { located: boolean; startFromBenchmark: boolean; platform: string | null }) {
  return (
    <details className="group text-xs text-zinc-500 dark:text-zinc-400">
      <summary className="cursor-pointer list-none select-none hover:text-zinc-800 dark:hover:text-zinc-200 [&::-webkit-details-marker]:hidden">
        <span className="underline decoration-dotted underline-offset-2">How these are worked out</span>
      </summary>
      <div className="mt-2 max-w-4xl space-y-1.5 leading-relaxed text-zinc-600 dark:text-zinc-400">
        <p>
          Every figure comes from the latest Live Search, our regular check that asks every prompt to ChatGPT, Claude,
          Gemini and Perplexity with web search on, and from Google&apos;s AI Overview and Bing Copilot answers to the same
          prompts, searched within a day of it.
        </p>
        <p>
          <strong className="font-medium text-zinc-800 dark:text-zinc-200">Visibility:</strong> answers that name you
          or link to your site, out of all answers.{" "}
          <strong className="font-medium text-zinc-800 dark:text-zinc-200">Top 3:</strong> answers that list you among
          the first three brands, out of all answers.{" "}
          <strong className="font-medium text-zinc-800 dark:text-zinc-200">Average position:</strong> where you appear
          in the list when you&apos;re named (1 is first, so lower is better).{" "}
          <strong className="font-medium text-zinc-800 dark:text-zinc-200">Share of voice:</strong> your share of all
          the times any brand is named.{" "}
          <strong className="font-medium text-zinc-800 dark:text-zinc-200">Citing your site:</strong> answers that use
          one of your web pages as a source.
        </p>
        <p>
          Changes are since the start of your campaign, in percentage points (pts), or places for average position. The
          start is your first report (usually the Initial Site Analysis), else your first Live Search.
          {startFromBenchmark && " A first report that didn't measure citing counts as 0."}
          {located && startFromBenchmark && " The same first report is the start for every location."}
        </p>
        {platform && (
          <p>
            With {platform} picked, every figure counts {platform}&apos;s answers only.
            {startFromBenchmark &&
              ` Changes compare with ${platform}'s own figures in your first report: visibility, top 3 and average position when it measured ${platform}. Share of voice and citing were measured for all platforms together there, so they show no change.`}
          </p>
        )}
        <p>The rank compares every brand the answers name, by how often each one is named.</p>
      </div>
    </details>
  );
}

/**
 * `platform`: the platform picked above the box (the `model` URL param on GEO Rankings and
 * Citations, 2026-12-15): its answers only. Left out or empty: every platform.
 */
export async function ClientHeadline({ clientId, location, platform = "" }: { clientId: string; location: string; platform?: string }) {
  const groups = await clientHeadline(clientId, location, platform || undefined);
  const platformLabel = platform ? (PLATFORM_LABEL[platform] ?? null) : null;
  if (!groups.length) return null;
  const single = groups.length === 1;
  const sameDay = groups.every((g) => day(g.date, true) === day(groups[0].date, true));
  const located = groups.some((g) => g.label != null);
  const startFromBenchmark = groups.some((g) => g.start?.fromBenchmark);

  return (
    <section aria-labelledby="where-you-stand" className="card-raised mb-8 overflow-hidden">
      <div aria-hidden="true" className="h-1 bg-brand" />
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-zinc-100 px-5 py-3.5 dark:border-zinc-900">
        <h2 id="where-you-stand" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Where you stand
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {sameDay ? `Latest Live Search, ${day(groups[0].date, true)}` : "Latest Live Search in each location"}
          {single
            ? ` · ${groups[0].answers} ${platformLabel ? `${platformLabel} ` : ""}answers`
            : platformLabel
              ? ` · ${platformLabel} only`
              : ""}
        </p>
      </div>

      {single ? (
        <div>
          <p className="px-5 pt-4 text-lg leading-snug text-zinc-800 dark:text-zinc-200">{standingSentence(groups[0], false, platformLabel)}</p>
          <div className="grid grid-cols-2 gap-y-2 px-1 pb-3 pt-2 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-zinc-100 dark:lg:divide-zinc-900">
            {METRICS.map((m) => (
              <div key={m.key} className="min-w-0 px-4 py-3">
                <div className={`mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 ${withIcon}`}>
                  <TileIcon icon={m.icon} />
                  {m.label}
                </div>
                <MetricCell clientId={clientId} g={groups[0]} metricKey={m.key} size="tile" platform={platform} />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="sticky left-0 z-[1] bg-white px-5 pb-1 pt-3 font-medium dark:bg-zinc-950">Location</th>
                {METRICS.map((m) => (
                  <th key={m.key} className="whitespace-nowrap px-3 pb-1 pt-3 font-medium">
                    <span className={withIcon}>
                      <TileIcon icon={m.icon} />
                      {m.label}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {groups.map((g) => (
                <tr key={g.key} className="align-top">
                  <td className="sticky left-0 z-[1] min-w-[11rem] bg-white px-5 py-3.5 sm:min-w-[13rem] dark:bg-zinc-950">
                    <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{g.label}</div>
                    <div className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{standingSentence(g, true, platformLabel)}</div>
                    {!sameDay && <div className="mt-0.5 text-xs text-zinc-400 dark:text-zinc-500">Live Search of {day(g.date, true)}</div>}
                  </td>
                  {METRICS.map((m) => (
                    <td key={m.key} className="whitespace-nowrap px-3 py-3.5">
                      <MetricCell clientId={clientId} g={g} metricKey={m.key} size="row" platform={platform} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="border-t border-zinc-100 bg-zinc-50/60 px-5 py-2.5 dark:border-zinc-900 dark:bg-transparent">
        <About located={located} startFromBenchmark={startFromBenchmark} platform={platformLabel} />
      </div>
    </section>
  );
}
