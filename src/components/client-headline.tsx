import { clientHeadline, type HeadlineGroup, type HeadlineMetric, type HeadlineMetricKey } from "@/lib/client-headline";

// "Where you stand": the headline strip at the top of every client tab (src/lib/client-headline.ts
// has the figures and their rules). One location (or a client without locations): a sentence
// and five tiles. All locations: a row per location, never blended. Client-facing copy, house
// style: no em dashes, no Oxford commas.

const METRICS: { key: HeadlineMetricKey; label: string }[] = [
  { key: "visibility", label: "Visibility" },
  { key: "top3", label: "Top 3" },
  { key: "position", label: "Average position" },
  { key: "sov", label: "Share of voice" },
  { key: "citing", label: "Citing your site" },
];

const day = (d: Date, withYear = false) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

const value = (key: HeadlineMetricKey, v: number | null) => (v == null ? "—" : key === "position" ? v.toFixed(1) : `${v.toFixed(1)}%`);

/** "A", "A and B", "A, B and C" (no Oxford comma). */
const andList = (xs: string[]) => xs.reduce((acc, x, i) => (i === 0 ? x : `${acc}${i === xs.length - 1 ? " and " : ", "}${x}`), "");

/** The sentence over the tiles: where the client ranks among the brands the answers name. */
function standingSentence(g: HeadlineGroup, short = false): React.ReactNode {
  const where = g.label ? `in ${g.label}` : "in AI answers";
  const { rank, above, below, top } = g.standing;
  const strong = (s: string) => <strong className="font-semibold text-zinc-950 dark:text-zinc-50">{s}</strong>;
  if (rank == null) {
    return (
      <>
        AI tools didn&apos;t name you {!short && g.label ? `in ${g.label} ` : ""}in this Live Search.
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

/** A change line: "+2.3 pts since Nov 23", "Up 0.4 since start"; green better, red worse. */
function Change({ metric, which, label, missing }: { metric: { key: HeadlineMetricKey; m: HeadlineMetric }; which: "sinceLast" | "sinceStart"; label: string; missing: string }) {
  const v = metric.m[which];
  if (v == null) return <div className="text-xs text-zinc-400 dark:text-zinc-500">{missing}</div>;
  const isPosition = metric.key === "position";
  const flat = Math.abs(v) < 0.05;
  const tone = flat ? "text-zinc-500 dark:text-zinc-400" : v > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400";
  const text = flat
    ? "No change"
    : isPosition
      ? `${v > 0 ? "Up" : "Down"} ${Math.abs(v).toFixed(1)}`
      : `${v > 0 ? "+" : "-"}${Math.abs(v).toFixed(1)} pts`;
  return (
    <div className="text-xs">
      <span className={`font-medium tabular-nums ${tone}`}>{text}</span>{" "}
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>
    </div>
  );
}

function changeLabels(g: HeadlineGroup) {
  return {
    last: g.previousDate ? `since ${day(g.previousDate)}` : "",
    lastMissing: g.previousDate ? "Not measured before" : "First Live Search",
    start: "since start",
    startMissing: g.start ? "Not measured at start" : "No starting point yet",
  };
}

function MetricCell({ g, metricKey, size }: { g: HeadlineGroup; metricKey: HeadlineMetricKey; size: "tile" | "row" }) {
  const m = g.metrics[metricKey];
  const l = changeLabels(g);
  const metric = { key: metricKey, m };
  return (
    <>
      <div
        className={`font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 ${size === "tile" ? "text-2xl" : "text-lg leading-tight"}`}
      >
        {value(metricKey, m.now)}
      </div>
      <div className="mt-1 space-y-0.5">
        <Change metric={metric} which="sinceLast" label={l.last} missing={l.lastMissing} />
        <Change metric={metric} which="sinceStart" label={l.start} missing={l.startMissing} />
      </div>
    </>
  );
}

function About({ located, startFromBenchmark }: { located: boolean; startFromBenchmark: boolean }) {
  return (
    <details className="group text-xs text-zinc-500 dark:text-zinc-400">
      <summary className="cursor-pointer list-none select-none hover:text-zinc-800 dark:hover:text-zinc-200 [&::-webkit-details-marker]:hidden">
        <span className="underline decoration-dotted underline-offset-2">How these are worked out</span>
      </summary>
      <div className="mt-2 max-w-4xl space-y-1.5 leading-relaxed text-zinc-600 dark:text-zinc-400">
        <p>
          Every figure comes from the latest Live Search, our monthly check that asks every prompt to ChatGPT, Claude,
          Gemini and Perplexity with web search on.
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
          Changes are in percentage points (pts), or places for average position, against the Live Search before and
          against the start of your campaign: your first report (usually the Initial Site Analysis), else your first
          Live Search.
          {startFromBenchmark && " A first report that didn't measure citing counts as 0."}
          {located && startFromBenchmark && " The same first report is the start for every location."}
        </p>
        <p>The rank compares every brand the answers name, by how often each one is named.</p>
      </div>
    </details>
  );
}

export async function ClientHeadline({ clientId, location }: { clientId: string; location: string }) {
  const groups = await clientHeadline(clientId, location);
  if (!groups.length) return null;
  const single = groups.length === 1;
  const sameDay = groups.every((g) => day(g.date, true) === day(groups[0].date, true));
  const located = groups.some((g) => g.label != null);
  const startFromBenchmark = groups.some((g) => g.start?.fromBenchmark);

  return (
    <section aria-labelledby="where-you-stand" className="mb-8 rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-zinc-100 px-4 py-3 dark:border-zinc-900">
        <h2 id="where-you-stand" className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Where you stand
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {sameDay ? `Latest Live Search, ${day(groups[0].date, true)}` : "Latest Live Search in each location"}
          {single && ` · ${groups[0].answers} answers`}
        </p>
      </div>

      {single ? (
        <div>
          <p className="px-4 pt-3 text-sm text-zinc-700 dark:text-zinc-300">{standingSentence(groups[0])}</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
            {METRICS.map((m) => (
              <div key={m.key} className="min-w-0 px-4 py-3">
                <div className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{m.label}</div>
                <MetricCell g={groups[0]} metricKey={m.key} size="tile" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="sticky left-0 z-[1] bg-white px-4 pb-1 pt-3 font-medium dark:bg-zinc-950">Location</th>
                {METRICS.map((m) => (
                  <th key={m.key} className="whitespace-nowrap px-3 pb-1 pt-3 font-medium">
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {groups.map((g) => (
                <tr key={g.key} className="align-top">
                  <td className="sticky left-0 z-[1] min-w-[11rem] bg-white px-4 py-3 sm:min-w-[13rem] dark:bg-zinc-950">
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">{g.label}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{standingSentence(g, true)}</div>
                    {!sameDay && <div className="mt-0.5 text-xs text-zinc-400 dark:text-zinc-500">Live Search of {day(g.date, true)}</div>}
                  </td>
                  {METRICS.map((m) => (
                    <td key={m.key} className="whitespace-nowrap px-3 py-3">
                      <MetricCell g={g} metricKey={m.key} size="row" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="border-t border-zinc-100 px-4 py-2.5 dark:border-zinc-900">
        <About located={located} startFromBenchmark={startFromBenchmark} />
      </div>
    </section>
  );
}
