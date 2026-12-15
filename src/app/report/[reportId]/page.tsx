import { Fragment } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { PrintButton } from "@/components/print-button";
import { ReportSovDonut, ReportTrendChart, brandColorByName } from "@/components/report-charts";
import type { SerpPromptCell, SerpSection } from "@/lib/report-extras";
import {
  normalizeReportData,
  trafficCaveat,
  type CompareScore,
  type CompetitorFigures,
  type EngineRank,
  type MonthlyReportData,
  type ReportTakeaways,
  type ScoreMetrics,
  type TrafficTotals,
} from "@/lib/monthly-report";

export const dynamic = "force-dynamic";

// Client-facing copy on this page follows the house style: no em dashes, no
// Oxford commas. Empty cells read "n/a", never a dash.

async function getReport(id: string) {
  return prisma.monthlyReport.findUnique({ where: { id }, select: { clientId: true, data: true, takeaways: true, updatedAt: true } });
}

export async function generateMetadata({ params }: { params: Promise<{ reportId: string }> }): Promise<Metadata> {
  const report = await getReport((await params).reportId);
  const d = report ? normalizeReportData(report.data) : undefined;
  return { title: d ? `${d.clientName}: GEO Report, ${d.period.label}${d.location ? `, ${d.location.label}` : ""}` : "GEO Report" };
}

const RED = "#EC1912";

// Print layout: US Letter, one section per page, colors kept when printing.
const PRINT_CSS = `
@page { size: letter; margin: 0; }
.rpt { font-family: "Noway", "Segoe UI", Arial, sans-serif; color: #1a1a1a; }
.rpt-page { width: 8.5in; min-height: 11in; margin: 0 auto 24px; background: #fff; position: relative;
  padding: 0.75in 0.7in; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
.rpt-page::after { content: ""; position: absolute; top: 0; right: 0; width: 1.35in; height: 0.45in;
  background: url("/brand/interdependence-logo.jpg") center / cover no-repeat; }
.rpt-cover { background: ${RED}; color: #fff; display: flex; flex-direction: column; justify-content: center; }
.rpt-cover::after { display: none; }
@media print {
  html, body { background: #fff !important; }
  .rpt { padding: 0 !important; background: #fff !important; }
  .rpt-toolbar { display: none !important; }
  /* Sections flow and start on a fresh sheet; only the cover is pinned to one
     sheet (just under 11in -- exactly 11in can spill a blank page in Chrome). */
  .rpt-page { margin: 0; box-shadow: none; min-height: 0; break-after: page; page-break-after: always; }
  .rpt-cover { height: 10.95in; overflow: hidden; }
  .rpt-page:last-child { break-after: auto; page-break-after: auto; }
  .rpt * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .rpt tr { break-inside: avoid; }
}
`;

const fmtPct = (n: number | null | undefined) => (n == null ? "n/a" : `${n.toFixed(1)}%`);
const fmtRank = (n: number | null | undefined) => (n == null ? "n/a" : n.toFixed(1));
const fmtInt = (n: number | null | undefined) => (n == null ? "n/a" : Math.round(n).toLocaleString("en-US"));
const fmtBest = (n: number | null | undefined) => (n == null ? "Not found" : `#${n}`);
// One engine's rank in Prompt Movement, the Monthly GEO Report tool's way: "2", "—" (not
// mentioned), "n/a" (no answer on that engine to read).
const fmtEngine = (n: number | null | undefined) =>
  n === undefined ? "n/a" : n === null ? "—" : Number.isInteger(n) ? String(n) : n.toFixed(1);

/** "7 → 1": an engine's best rank then and now (now in bold; green in Rank Gains where that engine improved). */
function EngineMove({ cell, showThen, gain }: { cell: EngineRank | undefined; showThen: boolean; gain: boolean }) {
  const now = cell?.now;
  const then = cell?.then;
  const improved = gain && now != null && then !== undefined && (then === null || now < then);
  return (
    <span className="whitespace-nowrap">
      {showThen && (
        <>
          <span className={cell?.then == null ? "text-zinc-400" : ""}>{fmtEngine(cell?.then)}</span>
          <span className="mx-1 text-zinc-400">→</span>
        </>
      )}
      <span className={now == null ? "text-zinc-400" : `font-semibold ${improved ? "text-green-700" : ""}`}>{fmtEngine(now)}</span>
    </span>
  );
}

// Changes are written the way the Monthly GEO Report tool writes them: points
// and relative change together ("+9.6 pts / +27.4%"), counts the same way
// ("+20 / +117.6%"), ranks and positions as a plain difference ("-0.3", lower
// is better). Worked out from the figures as shown (one decimal). From a 0
// starting point there's no relative change, just the difference ("+18",
// "+9.6 pts"): that tool counts 0 as 0.1, which turned 0 -> 18 visits into
// "+17,900.0%" (dropped at the user's request, 2026-11-23; same as the
// Traffic tab, which shows no % when the earlier figure was 0).
type ChangeKind = "pts" | "count" | "rank";
interface ChangeValue {
  text: string;
  tone: "good" | "bad" | "flat";
}

const NBSP = "\u00a0";
const signed = (x: number, digits: number) =>
  `${x > 0 ? "+" : ""}${x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

function change(cur: number | null | undefined, prev: number | null | undefined, kind: ChangeKind): ChangeValue | null {
  if (cur == null || prev == null) return null;
  const digits = kind === "count" ? 0 : 1;
  const round = (x: number) => Number(x.toFixed(digits));
  const c = round(cur);
  const p = round(prev);
  const diff = round(c - p);
  const tone = diff === 0 ? "flat" : (kind === "rank" ? diff < 0 : diff > 0) ? "good" : "bad";
  if (kind === "rank") return { text: signed(diff, 1), tone };
  const abs = `${signed(diff, digits)}${kind === "pts" ? `${NBSP}pts` : ""}`;
  if (p === 0) return { text: abs, tone };
  return { text: `${abs} / ${signed(((c - p) / p) * 100, 1)}%`, tone };
}

const TONE_TEXT = { good: "text-green-700", bad: "text-red-700", flat: "text-zinc-500" } as const;
const TONE_PILL = { good: "bg-green-100 text-green-800", bad: "bg-red-100 text-red-800", flat: "bg-zinc-100 text-zinc-600" } as const;

/** A change in a table cell: green when better, red when worse, "n/a" when there's nothing to compare. */
function Change({ cur, prev, kind }: { cur: number | null | undefined; prev: number | null | undefined; kind: ChangeKind }) {
  const v = change(cur, prev, kind);
  if (!v) return <span className="text-zinc-400">n/a</span>;
  return <span className={`font-semibold ${TONE_TEXT[v.tone]}`}>{v.text}</span>;
}

function SectionHeader({ n, title, sub }: { n: number; title: string; sub: string }) {
  return (
    <div className="mb-6">
      <div className="text-[10px] font-bold tracking-[0.22em] uppercase" style={{ color: RED }}>
        Section {String(n).padStart(2, "0")}
      </div>
      <h2 className="mt-1 text-[26px] font-bold tracking-tight text-[#1E1E1E]">{title}</h2>
      <p className="mt-1 text-[12px] text-zinc-500">{sub}</p>
      <div className="mt-4 h-[2px]" style={{ background: `linear-gradient(90deg, ${RED} 0%, transparent 60%)` }} />
    </div>
  );
}

function Takeaway({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <div className="mt-5 rounded-lg border-l-4 bg-[#FAF5F5] px-4 py-3 text-[12.5px] leading-relaxed" style={{ borderColor: RED }}>
      <span className="font-bold">Key Takeaway: </span>
      {text}
    </div>
  );
}

/** then: "in September 2026" / "at the ISA benchmark"; missing: the footer when there's no comparison figure. */
function StatCard({
  label,
  value,
  prev,
  diff,
  then,
  missing,
}: {
  label: string;
  value: string;
  prev: string | null;
  diff: ChangeValue | null;
  then: string;
  missing: string;
}) {
  return (
    <div className="rounded-lg border border-[#E8D8D8] px-4 py-3">
      <div className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">{label}</div>
      <div className="mt-1 text-[26px] font-bold text-[#1E1E1E] tabular-nums">{value}</div>
      {prev != null ? (
        <>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            was {prev} {then}
          </div>
          {diff && (
            <div className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${TONE_PILL[diff.tone]}`}>
              {diff.text}
            </div>
          )}
        </>
      ) : (
        <div className="mt-0.5 text-[11px] text-zinc-500">{missing}</div>
      )}
    </div>
  );
}

const th = "px-3 py-2 text-left text-[10px] font-bold tracking-wider text-zinc-500 uppercase";
const thR = `${th} text-right`;
const td = "px-3 py-1.5 text-[12px]";
const tdR = `${td} text-right tabular-nums`;

function Table({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#E8D8D8]">
      <table className="w-full border-collapse">{children}</table>
    </div>
  );
}

/**
 * The scorecard tiles. A figure an imported benchmark doesn't have comes back
 * as prev: null (the tile shows why); a figure a tracked period has but that
 * was empty (e.g. no rank when never mentioned) shows "n/a".
 */
function scoreCards(cur: ScoreMetrics, prev: CompareScore | null, fromBenchmark: boolean) {
  const then = <T,>(v: T | null | undefined, fmt: (x: T | null) => string) =>
    !prev || (fromBenchmark && v == null) ? null : fmt(v ?? null);
  return [
    { label: "Visibility", value: fmtPct(cur.visibilityPct), prev: then(prev?.visibilityPct, fmtPct), diff: change(cur.visibilityPct, prev?.visibilityPct, "pts") },
    { label: "Avg Rank When Found", value: fmtRank(cur.avgRankWhenFound), prev: then(prev?.avgRankWhenFound, fmtRank), diff: change(cur.avgRankWhenFound, prev?.avgRankWhenFound, "rank") },
    { label: "#1 Rankings", value: fmtInt(cur.rank1Count), prev: then(prev?.rank1Count, fmtInt), diff: change(cur.rank1Count, prev?.rank1Count, "count") },
    { label: "Top-3 Visibility", value: fmtPct(cur.top3Pct), prev: then(prev?.top3Pct, fmtPct), diff: change(cur.top3Pct, prev?.top3Pct, "pts") },
    { label: "Sentiment Score", value: fmtPct(cur.sentimentPct), prev: then(prev?.sentimentPct, fmtPct), diff: change(cur.sentimentPct, prev?.sentimentPct, "pts") },
  ];
}

/**
 * The Google AI Overviews and Bing Copilot tiles (2026-12-15), in three columns: AI Overview,
 * Google page 1, Copilot. The first three are also the Locations at a Glance rows.
 */
function serpCards(s: SerpSection) {
  const rate = (n: number, d: number) => (d ? (n / d) * 100 : null);
  const cur = s.current;
  const prev = s.previous;
  const page1 = (f: SerpSection["current"] | null) => (f && f.organic.searched ? rate(f.organic.onPage1, f.organic.searched) : null);
  // Google's own results were added on Dec 15, 2026: a check before then has none to compare with.
  const organicThen = !!prev && prev.organic.searched > 0;
  const card = (label: string, now: number | null, then: number | null | undefined, kind: ChangeKind, had = !!prev) => ({
    label,
    value: kind === "rank" ? fmtRank(now) : fmtPct(now),
    prev: had ? (kind === "rank" ? fmtRank(then) : fmtPct(then)) : null,
    diff: had ? change(now, then, kind) : null,
    ...(prev && !had ? { missing: "Not checked then" } : {}),
  });
  return [
    card("AI Overview Mentions", rate(cur.aio.mentioned, cur.aio.asked), prev && rate(prev.aio.mentioned, prev.aio.asked), "pts"),
    card("Google Page 1", page1(cur), page1(prev), "pts", organicThen),
    card("Copilot Mentions", rate(cur.copilot.mentioned, cur.copilot.asked), prev && rate(prev.copilot.mentioned, prev.copilot.asked), "pts"),
    card("AI Overview Avg Rank", cur.aio.averageRank, prev?.aio.averageRank, "rank"),
    card("Google Avg Position", cur.organic.averagePosition, prev?.organic.averagePosition, "rank", organicThen),
    card("Copilot Avg Rank", cur.copilot.averageRank, prev?.copilot.averageRank, "rank"),
  ];
}

/** Share of voice (2026-12-15): the Dashboard's donut, from the Competitors table's own figures. */
function SovBox({ charts, brand, P }: { charts: NonNullable<MonthlyReportData["charts"]>; brand: string; P: string }) {
  return (
    <div className="rounded-lg border border-[#E8D8D8] px-5 py-4">
      <h3 className="text-[13px] font-bold text-[#1E1E1E]">Share of Voice</h3>
      <p className="mb-3 text-[11px] text-zinc-500">
        Each brand&apos;s share of every brand mention in AI answers in {P}: {brand} and the three brands mentioned most.
      </p>
      <ReportSovDonut segments={charts.sov} colorKeys={charts.colorKeys} />
    </div>
  );
}

/** One prompt's best result on an engine: "#2", or why there's no rank. */
function SerpResultCell({ v, none }: { v: SerpPromptCell | "notOnPage1"; none: string }) {
  if (typeof v === "number") return <span className="font-semibold">#{v}</span>;
  const text = v === "notMentioned" ? "Not mentioned" : v === "notShown" ? none : v === "notOnPage1" ? "Not on page 1" : "n/a";
  return <span className="text-zinc-500">{text}</span>;
}

function TrafficRow({ label, cur, prev }: { label: string; cur: number | null; prev: number | null | undefined }) {
  return (
    <tr className="border-t border-[#F0E6E6]">
      <td className={td}>{label}</td>
      <td className={tdR}>{prev === undefined ? "n/a" : fmtInt(prev)}</td>
      <td className={`${tdR} font-semibold`}>{fmtInt(cur)}</td>
      <td className={tdR}>
        <Change cur={cur} prev={prev} kind="count" />
      </td>
    </tr>
  );
}

/** A competitor's figure for one metric, or "n/a". */
function fig(f: CompetitorFigures | null, k: keyof CompetitorFigures) {
  const v = f?.[k];
  return v == null ? "n/a" : k === "position" ? v.toFixed(1) : `${v.toFixed(1)}%`;
}

/**
 * The sections drawn from AI answers: scorecard, platforms, prompt movement,
 * competitors and citations. An All locations report draws them once per
 * location (each location's own figures and takeaways, its name in each
 * title). A plain function (not a component), called in page order so the
 * section numbers in `counter` run through the whole report.
 */
function answerSections({
  d,
  t,
  counter,
  location,
}: {
  d: MonthlyReportData;
  t: ReportTakeaways;
  counter: { n: number };
  location?: string;
}) {
  const brand = d.brandName ?? d.clientName;
  const c = d.compare;
  const P = d.period.label;
  const isBenchmark = c.kind === "benchmark";
  const cur = d.scorecard.current;
  const prev = d.scorecard.previous;
  // How the comparison reads inside a sentence: "in September 2026", "at the ISA benchmark".
  const then = isBenchmark ? `at the ${c.source} benchmark` : c.kind === "firstCrawl" ? "at the first crawl" : `in ${c.label}`;
  const missing = isBenchmark ? "Not part of the benchmark" : `No data ${then}`;
  // Nothing to compare with: drop the "then" and change columns instead of filling them with n/a.
  // Against an imported benchmark, each platform is compared with its own figures when it has
  // them (uncovered: platforms it didn't include), else with its one all-platform figure.
  const platformsCompared = d.platforms.some((p) => p.previous);
  const uncovered = c.byPlatform ? d.platforms.filter((p) => !p.previous).map((p) => p.label) : [];
  // Benchmark rows measured on another day: "those for 9 prompts are from Jun 1, 2026", "Claude's are from Oct 19, 2026".
  const measuredLater = c.dateNotes ?? [];
  const competitorsCompared = d.competitors.some((x) => x.previous);
  // Answers citing the site in the comparison: an imported benchmark's own figure when it has
  // one (MacuMira's, from its keyword.com export), else it counts as 0 there.
  const citingThen =
    d.citations?.previous?.ownSitePct ?? c.ownSiteCitedPct ?? (c.assumedZero?.includes("Answers Citing Your Site") ? 0 : null);
  // "A, B and C": house style, no Oxford comma.
  const andList = (xs: string[]) => xs.reduce((acc, x, i) => (i === 0 ? x : `${acc}${i === xs.length - 1 ? " and " : ", "}${x}`), "");
  // How the benchmark's scorecard figures were filled in, for the note under the tiles.
  const fromTable = {
    rank1: !!c.fromPromptTable?.includes("#1 Rankings"),
    top3: !!c.fromPromptTable?.includes("Top-3 Visibility"),
  };
  const benchmarkNote = isBenchmark
    ? [
        // Only the figures worked out from its prompt table; ones the benchmark states need no note.
        c.fromPromptTable?.length &&
          `${[
            fromTable.rank1 && `#1 Rankings ${then} counts its prompts where ${brand} ranked #1`,
            fromTable.top3 && `Top-3 Visibility${fromTable.rank1 ? "" : ` ${then}`} is its visibility from prompts ranked in the top 3`,
          ]
            .filter(Boolean)
            .join(", and ")}, from its prompt table.`,
        c.sentimentScore != null && `Its sentiment score of ${c.sentimentScore}/100 counts as ${c.sentimentScore}%.`,
        c.assumedZero?.length &&
          `It didn't report ${andList(c.assumedZero)}, so ${c.assumedZero.length === 1 ? "that counts" : "those count"} as 0 there.`,
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  const cards = scoreCards(cur, prev, isBenchmark).map((card) => ({ ...card, missing }));
  // Prompt Movement's engine columns (reports saved before 2026-11-18 have none and keep
  // their best-rank columns). engineThen: each engine's own "then"; combinedThen: the
  // comparison only has one figure per prompt (Yellowbrick's ISA), shown in its own column.
  const engineCols = d.prompts.engines ?? [];
  const engineThen = d.prompts.compared && !!d.prompts.thenByEngine;
  const combinedThen = d.prompts.compared && !d.prompts.thenByEngine && engineCols.length > 0;
  const titled = (x: string) => (location ? `${x}: ${location}` : x);

  return (
    <>
      {/* Executive Scorecard */}
      <section className="rpt-page">
        <SectionHeader n={++counter.n} title={titled("Executive Scorecard")} sub={`How often AI answers mention ${brand}, ${P} compared with ${c.phrase}.`} />
        {cur.checks === 0 ? (
          <p className="text-[13px] text-zinc-600">No AI answers were checked in {P}.</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3">
              {cards.map((card) => (
                <StatCard key={card.label} then={then} {...card} />
              ))}
              {d.citations && (
                <StatCard
                  label="Answers Citing Your Site"
                  value={fmtPct(d.citations.current.ownSitePct)}
                  prev={citingThen != null ? fmtPct(citingThen) : null}
                  diff={change(d.citations.current.ownSitePct, citingThen, "pts")}
                  then={then}
                  missing={missing}
                />
              )}
            </div>
            <Takeaway text={t.scorecard} />
            <p className="mt-6 text-[11px] leading-relaxed text-zinc-500">
              Based on {fmtInt(cur.checks)} AI answers from {d.runs.current.runs} tracking run
              {d.runs.current.runs === 1 ? "" : "s"} in {P} ({d.runs.current.live} with live web search and{" "}
              {d.runs.current.training} from the AI&apos;s training data)
              {prev?.checks != null ? `, compared with ${fmtInt(prev.checks)} answers ${then}` : ""}.
              {isBenchmark && prev && ` The comparison figures are from ${c.phrase}.`}
              {benchmarkNote && ` ${benchmarkNote}`}{" "}
              Visibility is the share of answers that mention {brand}. Top-3 Visibility is the share of all answers
              where {brand} is listed in the top 3. Sentiment Score is the share of mentions that are not negative.
            </p>
          </>
        )}
      </section>

      {/* Visibility Over Time (2026-12-15): the Dashboard's chart, Live Search by Live Search up to the period's end */}
      {d.charts?.trend && (
        <section className="rpt-page">
          <SectionHeader
            n={++counter.n}
            title={titled("Visibility Over Time")}
            sub={`How often AI answers mention ${brand} and its three most mentioned competitors, Live Search by Live Search, up to the end of ${P}, and each brand's share of voice.`}
          />
          <ReportTrendChart trend={d.charts.trend} colorKeys={d.charts.colorKeys} period={d.period} />
          <p className="mt-6 text-[11px] leading-relaxed text-zinc-500">
            Each point is one Live Search: ChatGPT, Claude, Gemini and Perplexity answering every tracked prompt with live web
            search{location ? ` as if from ${location}` : ""}. The figure is the share of its answers that mention the brand.
            The shaded band is {P}
            {d.charts.trend.start ? `, and the first point is ${c.phrase}` : ""}. The Executive Scorecard combines every
            answer in {P}
            {d.runs.current.training > 0 ? ", including answers from the AI's training data, which aren't charted here" : ""}, so
            its figures can differ from any single point. Like any AI answer, these vary from one search to the next.
          </p>
          {d.charts.sov.length > 0 && (
            <div className="mt-6">
              <SovBox charts={d.charts} brand={brand} P={P} />
            </div>
          )}
        </section>
      )}

      {/* Platforms */}
      {d.platforms.length > 0 && (
        <section className="rpt-page">
          <SectionHeader
            n={++counter.n}
            title={titled("Visibility by AI Platform")}
            sub={platformsCompared ? `How each AI platform's answers treated the brand in ${P}, compared with ${c.phrase}.` : `How each AI platform's answers treated the brand in ${P}.`}
          />
          <Table>
            <thead className="bg-[#FAF5F5]">
              <tr>
                <th className={th}>Platform</th>
                {platformsCompared && <th className={thR}>{isBenchmark && !c.byPlatform ? `${c.label} (All Platforms)` : c.label}</th>}
                <th className={thR}>{platformsCompared ? P : "Visibility"}</th>
                {platformsCompared && <th className={thR}>Change</th>}
                {platformsCompared && <th className={thR}>Avg Rank Then</th>}
                <th className={thR}>{platformsCompared ? "Avg Rank Now" : "Avg Rank When Found"}</th>
                {platformsCompared && <th className={thR}>Avg Rank Change</th>}
              </tr>
            </thead>
            <tbody>
              {d.platforms.map((p) => (
                <tr key={p.platform} className="border-t border-[#F0E6E6]">
                  <td className={`${td} font-semibold`}>{p.label}</td>
                  {platformsCompared && <td className={tdR}>{fmtPct(p.previous?.visibilityPct)}</td>}
                  <td className={`${tdR} font-semibold`}>{fmtPct(p.current?.visibilityPct)}</td>
                  {platformsCompared && (
                    <td className={tdR}>
                      <Change cur={p.current?.visibilityPct} prev={p.previous?.visibilityPct} kind="pts" />
                    </td>
                  )}
                  {platformsCompared && <td className={tdR}>{fmtRank(p.previous?.avgRank)}</td>}
                  <td className={tdR}>{fmtRank(p.current?.avgRank)}</td>
                  {platformsCompared && (
                    <td className={tdR}>
                      <Change cur={p.current?.avgRank} prev={p.previous?.avgRank} kind="rank" />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
          {isBenchmark && platformsCompared && (
            <p className="mt-2 text-[11px] text-zinc-500">
              {c.byPlatform
                ? `Each platform is compared with its own figures at the ${c.source} benchmark (${c.date})${measuredLater.length ? `; ${andList(measuredLater)}` : ""}.${uncovered.length ? ` ${andList(uncovered)} ${uncovered.length === 1 ? "wasn't" : "weren't"} part of it, so ${uncovered.length === 1 ? "it has" : "they have"} no change.` : ""}`
                : `The ${c.source} benchmark was measured across all platforms combined, so each platform's change is measured from that combined figure.`}
            </p>
          )}
          <Takeaway text={t.platforms} />
        </section>
      )}

      {/* Prompt Movement */}
      {cur.checks > 0 && (
        <section className="rpt-page">
          <SectionHeader n={++counter.n} title={titled("Prompt Movement")} sub={`Where ${brand} gained ground across the ${d.prompts.tracked} tracked prompts, and where a competitor still leads.`} />
          {engineCols.length > 0 && (
            <p className="-mt-2 mb-4 text-[11px] text-zinc-500">
              {engineThen
                ? `Each AI platform's best rank ${then}, then in ${P}.`
                : combinedThen
                  ? `The ${c.source} benchmark has one figure per prompt for all platforms combined, shown first; each AI platform's column is its best rank in ${P}.`
                  : `Each AI platform's best rank in ${P}.`}{" "}
              A dash means {brand} wasn&apos;t mentioned, and n/a means there was no answer on that platform to read. Which list a prompt is in goes
              by its best rank on any platform.
            </p>
          )}
          {[
            { title: "New Wins", note: `Not mentioned ${then}, mentioned now.`, rows: d.prompts.newWins, watch: false },
            {
              title: "Rank Gains",
              note: `A better best rank now than ${then}, including prompts that went from not found to ranked.`,
              rows: d.prompts.rankGains,
              watch: false,
            },
            { title: "Watchlist", note: "Mentioned, but another brand holds the #1 spot.", rows: d.prompts.watchlist, watch: true },
          ].map((b) => (
            <div key={b.title} className="mb-5">
              <h3 className="text-[13px] font-bold text-[#1E1E1E]">
                {b.title} {(d.prompts.compared || b.watch) && <span className="font-normal text-zinc-500">({b.rows.length})</span>}
              </h3>
              <p className="mb-2 text-[11px] text-zinc-500">{b.note}</p>
              {!d.prompts.compared && !b.watch ? (
                <p className="text-[12px] text-zinc-500">No prompt results {then} to compare with.</p>
              ) : b.rows.length === 0 ? (
                <p className="text-[12px] text-zinc-500">None in {P}.</p>
              ) : engineCols.length ? (
                // Per engine, like the Monthly GEO Report tool's Win/Loss tables.
                <Table>
                  <thead className="bg-[#FAF5F5]">
                    <tr>
                      <th className={th}>Prompt</th>
                      {combinedThen && <th className={`${thR} whitespace-nowrap`}>{c.label} (All Platforms)</th>}
                      {engineCols.map((e) => (
                        <th key={e.platform} className={`${th} text-center`}>
                          {e.label}
                        </th>
                      ))}
                      {b.watch && <th className={th}>Most Often #1</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.slice(0, 12).map((m) => (
                      <tr key={m.text} className="border-t border-[#F0E6E6]">
                        <td className={td}>{m.text}</td>
                        {combinedThen && <td className={tdR}>{m.previouslyTracked ? fmtEngine(m.previousBestRank) : "n/a"}</td>}
                        {engineCols.map((e) => (
                          <td key={e.platform} className={`${td} text-center tabular-nums`}>
                            <EngineMove cell={m.engines?.[e.platform]} showThen={engineThen} gain={b.title === "Rank Gains"} />
                          </td>
                        ))}
                        {b.watch && <td className={td}>{m.outrankedBy ?? "n/a"}</td>}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              ) : (
                <Table>
                  <thead className="bg-[#FAF5F5]">
                    <tr>
                      <th className={th}>Prompt</th>
                      {d.prompts.compared && <th className={thR}>Best Rank Then</th>}
                      <th className={thR}>{d.prompts.compared ? "Best Rank Now" : "Best Rank"}</th>
                      {b.watch && <th className={th}>Most Often #1</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.slice(0, 12).map((m) => (
                      <tr key={m.text} className="border-t border-[#F0E6E6]">
                        <td className={td}>{m.text}</td>
                        {d.prompts.compared && <td className={tdR}>{m.previouslyTracked ? fmtBest(m.previousBestRank) : "n/a"}</td>}
                        <td className={`${tdR} font-semibold`}>{fmtBest(m.currentBestRank)}</td>
                        {b.watch && <td className={td}>{m.outrankedBy ?? "n/a"}</td>}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
              {b.rows.length > 12 && <p className="mt-1 text-[11px] text-zinc-500">Showing 12 of {b.rows.length}.</p>}
            </div>
          ))}
          <Takeaway text={t.prompts} />
        </section>
      )}

      {/* Competitors: the GEO Rankings tab's table for the period, with changes */}
      {d.competitors.length > 0 && (
        <section className="rpt-page">
          <SectionHeader
            n={++counter.n}
            title={titled("Competitors")}
            sub={`The most mentioned brands in AI answers in ${P}${competitorsCompared ? `, compared with ${c.phrase}` : ""}.`}
          />
          {/* Share of voice sits under the trend chart; here only when there's no chart (it would push the table onto a second page) */}
          {d.charts && !d.charts.trend && d.charts.sov.length > 0 && (
            <div className="mb-6">
              <SovBox charts={d.charts} brand={brand} P={P} />
            </div>
          )}
          <Table>
            <thead className="bg-[#FAF5F5]">
              <tr>
                <th className={th}>Rank</th>
                <th className={th}>Brand</th>
                <th className={thR}>Position</th>
                {competitorsCompared && <th className={thR}>Change</th>}
                <th className={thR}>Visibility</th>
                {competitorsCompared && <th className={thR}>Change</th>}
                <th className={thR}>Share of Voice</th>
                {competitorsCompared && <th className={thR}>Change</th>}
              </tr>
            </thead>
            <tbody>
              {d.competitors.map((row) => (
                <tr key={row.name} className={`border-t border-[#F0E6E6] ${row.isClient ? "bg-[#FDECEC] font-semibold" : ""}`}>
                  <td className={`${td} tabular-nums text-zinc-500`}>{row.rank != null ? `#${row.rank}` : "n/a"}</td>
                  <td className={td}>
                    {/* The brand's color in the charts, so the table and the charts read together. */}
                    {brandColorByName(d.charts, row.name) && (
                      <span
                        aria-hidden="true"
                        className="mr-1.5 inline-block h-2 w-2 rounded-[2px] align-middle"
                        style={{ background: brandColorByName(d.charts, row.name)! }}
                      />
                    )}
                    {row.name}
                  </td>
                  <td className={tdR}>{fig(row.current, "position")}</td>
                  {competitorsCompared && (
                    <td className={tdR}>
                      <Change cur={row.current?.position} prev={row.previous?.position} kind="rank" />
                    </td>
                  )}
                  <td className={tdR}>{fig(row.current, "visibilityPct")}</td>
                  {competitorsCompared && (
                    <td className={tdR}>
                      <Change cur={row.current?.visibilityPct} prev={row.previous?.visibilityPct} kind="pts" />
                    </td>
                  )}
                  <td className={tdR}>{fig(row.current, "sharePct")}</td>
                  {competitorsCompared && (
                    <td className={tdR}>
                      <Change cur={row.current?.sharePct} prev={row.previous?.sharePct} kind="pts" />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
            Rank is by mentions in {P}. Position is the brand&apos;s average place in the answers that list it (lower is
            better). Visibility is the share of AI answers that mention the brand. Share of Voice is the brand&apos;s share
            of all brand mentions.
            {isBenchmark && competitorsCompared
              ? ` Changes are from the ${c.source} benchmark: ${brand}'s from its own figures there (which have no Share of Voice for ${brand}), and other brands' from its top ${c.competitors?.length ?? 0} competitors, so brands outside that list have none (n/a).`
              : ""}
          </p>
          <Takeaway text={t.competitors} />
          {/* The benchmark's own competitor list (and how its websites matched tracked brands) is
              still saved with the report (compare.competitors) and drives the changes above; the
              user asked for the table itself to be left out of the report (2026-11-17). */}
        </section>
      )}

      {/* Citations */}
      {d.citations && (
        <section className="rpt-page">
          <SectionHeader n={++counter.n} title={titled("AI Citations")} sub="The web pages AI answers linked to as sources. Only answers from live web search carry citations." />
          <div className="mb-5 grid grid-cols-3 gap-3">
            <StatCard
              label="Answers Citing Your Site"
              value={fmtPct(d.citations.current.ownSitePct)}
              prev={citingThen != null ? fmtPct(citingThen) : null}
              diff={change(d.citations.current.ownSitePct, citingThen, "pts")}
              then={then}
              missing={missing}
            />
            <StatCard
              label="Live Search Answers"
              value={fmtInt(d.citations.current.answers)}
              prev={d.citations.previous ? fmtInt(d.citations.previous.answers) : null}
              diff={change(d.citations.current.answers, d.citations.previous?.answers, "count")}
              then={then}
              missing={missing}
            />
            <StatCard label="Sites Cited" value={fmtInt(d.citations.current.sitesCited)} prev={null} diff={null} then={then} missing={`In ${P}`} />
          </div>
          {/* Takeaway up top here: this section runs long, and at the bottom it could land alone on the next sheet. */}
          <div className="mb-5">
            <Takeaway text={t.citations} />
          </div>
          <h3 className="mb-2 text-[13px] font-bold text-[#1E1E1E]">Most Cited Sites</h3>
          <Table>
            <thead className="bg-[#FAF5F5]">
              <tr>
                <th className={th}>Site</th>
                {d.citations.previous && <th className={thR}>Share Then</th>}
                <th className={thR}>{d.citations.previous ? "Share Now" : "Share"}</th>
                {d.citations.previous && <th className={thR}>Change</th>}
              </tr>
            </thead>
            <tbody>
              {d.citations.topSites.map((s) => (
                <tr key={s.domain} className={`border-t border-[#F0E6E6] ${s.isOwn ? "bg-[#FDECEC] font-semibold" : ""}`}>
                  <td className={td}>{s.domain}</td>
                  {d.citations!.previous && <td className={tdR}>{fmtPct(s.previousSharePct)}</td>}
                  <td className={tdR}>{fmtPct(s.sharePct)}</td>
                  {d.citations!.previous && (
                    <td className={tdR}>
                      <Change cur={s.sharePct} prev={s.previousSharePct} kind="pts" />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="mt-1 text-[11px] text-zinc-500">Share is the percentage of live search answers that cite the site at least once.</p>
          {d.citations.ownPages.length > 0 && (
            <>
              <h3 className="mt-5 mb-2 text-[13px] font-bold text-[#1E1E1E]">Your Most Cited Pages</h3>
              <Table>
                <thead className="bg-[#FAF5F5]">
                  <tr>
                    <th className={th}>Page</th>
                    <th className={thR}>Answers</th>
                  </tr>
                </thead>
                <tbody>
                  {d.citations.ownPages.map((p) => (
                    <tr key={p.url} className="border-t border-[#F0E6E6]">
                      <td className={td}>
                        <a href={p.url} className="underline" style={{ color: RED }}>
                          {p.title ?? p.url}
                        </a>
                      </td>
                      <td className={tdR}>{p.answers}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </>
          )}
        </section>
      )}

      {/* Google AI Overviews and Bing Copilot (2026-12-15): the Google & Bing tab's figures for the period */}
      {d.serp && cur.checks > 0 && serpPage({ s: d.serp, t, brand, P, site: d.domain, location, n: ++counter.n, title: titled("Google AI Overviews and Bing Copilot"), comparePhrase: c.phrase, compareKind: c.kind, compareLabel: c.label })}
    </>
  );
}

/** The Google AI Overviews and Bing Copilot section (its own function: answerSections is long enough). */
function serpPage({
  s,
  t,
  brand,
  P,
  site,
  location,
  n,
  title,
  comparePhrase,
  compareKind,
  compareLabel,
}: {
  s: SerpSection;
  t: ReportTakeaways;
  brand: string;
  P: string;
  site: string | null;
  location: string | undefined;
  n: number;
  title: string;
  comparePhrase: string;
  compareKind: string;
  compareLabel: string;
}) {
  const compared = !!(s.previous && s.compare);
  // "in November 2026" or "at the first check", for the tiles' "was" line.
  const then = s.compare?.kind === "period" ? `in ${s.compare.label}` : "at the first check";
  // Why a tile has no "was": the comparison period had no check, or Google and Bing were first
  // checked in this period (a benchmark or the first crawl came before they were tracked).
  const days = s.checkDays.map((d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }));
  const missing = compareKind === "previous" || compareKind === "custom" ? `No check in ${compareLabel}` : `First checked ${days[0]}`;
  const cards = serpCards(s);
  const cur = s.current;
  const checks = s.checkDays.length;
  const siteName = site ? site.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "") : `${brand}'s site`;
  const andList = (xs: string[]) => xs.reduce((acc, x, i) => (i === 0 ? x : `${acc}${i === xs.length - 1 ? " and " : ", "}${x}`), "");
  return (
    <section className="rpt-page">
      <SectionHeader
        n={n}
        title={title}
        sub={`Google's AI Overviews, Google's page-1 results and Bing Copilot's answers for the tracked prompts in ${P}${compared ? `, compared with ${s.compare!.phrase}` : ""}.`}
      />
      <div className="grid grid-cols-3 gap-3">
        {cards.map((card) => (
          <StatCard key={card.label} then={then} missing={missing} {...card} />
        ))}
      </div>
      {/* Takeaway up top: the prompt table below runs long. */}
      <div className="mb-5">
        <Takeaway text={t.serp} />
      </div>
      <p className="mb-5 text-[11px] leading-relaxed text-zinc-500">
        Based on {fmtInt(cur.aio.asked)} Google searches and {fmtInt(cur.copilot.asked)} Bing Copilot answers from{" "}
        {checks === 1 ? `the ${days[0]} check` : `${checks} checks in ${P} (${andList(days)})`}, each prompt searched the way a person would
        {location ? ` from ${location}` : ""}. Google showed an AI Overview for {fmtInt(cur.aio.shown)} of the searches (
        {fmtPct(cur.aio.asked ? (cur.aio.shown / cur.aio.asked) * 100 : null)}). AI Overview Mentions is the share of all the
        searches whose AI Overview mentions {brand} or cites {siteName}, so a search with no AI Overview counts as not
        mentioned; a mention only in the sources ranks #1, the same rule as the rest of this report. Google Page 1 is the share
        of the same searches where {siteName} is among Google&apos;s regular page-1 results
        {cur.organic.searched ? `, and it was the first result in ${fmtInt(cur.organic.first)}` : ""}. These answers are kept
        apart from ChatGPT, Claude, Gemini and Perplexity, so they don&apos;t change any other figure in this report.
        {compared && s.compare?.kind === "firstCheck" && ` The comparison is ${s.compare.phrase}, since this report compares the AI platforms with ${comparePhrase}, before Google and Bing were tracked.`}
      </p>
      <h3 className="mb-2 text-[13px] font-bold text-[#1E1E1E]">Every Prompt</h3>
      <Table>
        <thead className="bg-[#FAF5F5]">
          <tr>
            <th className={th}>Prompt</th>
            <th className={`${th} text-center`}>AI Overview</th>
            <th className={`${th} text-center`}>Google</th>
            <th className={`${th} text-center`}>Copilot</th>
          </tr>
        </thead>
        <tbody>
          {s.prompts.map((p) => (
            <tr key={p.text} className="border-t border-[#F0E6E6]">
              <td className={td}>{p.text}</td>
              <td className={`${td} text-center whitespace-nowrap`}>
                <SerpResultCell v={p.aio} none="No AI Overview" />
              </td>
              <td className={`${td} text-center whitespace-nowrap`}>
                <SerpResultCell v={p.organic} none="Not on page 1" />
              </td>
              <td className={`${td} text-center whitespace-nowrap`}>
                <SerpResultCell v={p.copilot} none="No answer" />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
        {checks > 1 ? `Each prompt's best result across the ${checks} checks. ` : ""}AI Overview and Copilot show {brand}&apos;s
        place in the answer&apos;s list; Google shows where {siteName} ranks among the regular results. The prompts are
        questions, not keywords, so Google&apos;s column isn&apos;t a keyword ranking.
      </p>
    </section>
  );
}

/**
 * All locations: each location's headline figures side by side, before their chapters. No
 * traffic: it's the whole site, once, at the end (the user took per-location traffic off, 2026-11-20).
 */
function locationsAtAGlance({ d, counter }: { d: MonthlyReportData; counter: { n: number } }) {
  const chapters = d.byLocation ?? [];
  const isBenchmark = d.compare.kind === "benchmark";
  const then = isBenchmark ? `at the ${d.compare.source} benchmark` : d.compare.kind === "firstCrawl" ? "at the first crawl" : `in ${d.compare.label}`;
  const metric = (l: (typeof chapters)[number]) => {
    const cards = scoreCards(l.data.scorecard.current, l.data.scorecard.previous, isBenchmark);
    const cit = l.data.citations;
    const citingThen =
      cit?.previous?.ownSitePct ?? l.data.compare.ownSiteCitedPct ?? (l.data.compare.assumedZero?.includes("Answers Citing Your Site") ? 0 : null);
    return [
      ...cards,
      ...(cit
        ? [{ label: "Answers Citing Your Site", value: fmtPct(cit.current.ownSitePct), prev: citingThen != null ? fmtPct(citingThen) : null, diff: change(cit.current.ownSitePct, citingThen, "pts") }]
        : []),
      // Google and Bing (2026-12-15): their mention rates and Google page 1; "was" is that section's own comparison.
      ...(l.data.serp ? serpCards(l.data.serp).slice(0, 3) : []),
    ];
  };
  // Every measure any location has, in order.
  const labels = [...new Set(chapters.flatMap((l) => metric(l).map((m) => m.label)))];
  // Google and Bing compare with their first check when the report compares with a benchmark or the first crawl.
  const serpFirstCheck = chapters.map((l) => l.data.serp?.compare).find((x) => x?.kind === "firstCheck")?.phrase ?? null;
  return (
    <section className="rpt-page">
      <SectionHeader
        n={++counter.n}
        title="Locations at a Glance"
        sub={`How often AI answers mention ${d.brandName ?? d.clientName} in each location, ${d.period.label}, searched as if from there.`}
      />
      <Table>
        <thead className="bg-[#FAF5F5]">
          <tr>
            <th className={th}>Measure</th>
            {chapters.map((l) => (
              <th key={l.key} className={thR}>
                {l.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label) => (
            <tr key={label} className="border-t border-[#F0E6E6]">
              <td className={`${td} font-semibold`}>{label}</td>
              {chapters.map((l) => {
                const m = metric(l).find((x) => x.label === label);
                return (
                  <td key={l.key} className={tdR}>
                    <div className="font-semibold">{m?.value ?? "n/a"}</div>
                    {m?.prev != null && (
                      <div className="text-[10.5px] text-zinc-500">
                        was {m.prev}
                        {m.diff && <span className={`ml-1 font-semibold ${TONE_TEXT[m.diff.tone]}`}>{m.diff.text}</span>}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="border-t border-[#F0E6E6]">
            <td className={td}>AI answers checked</td>
            {chapters.map((l) => (
              <td key={l.key} className={tdR}>
                {fmtInt(l.data.scorecard.current.checks)}
              </td>
            ))}
          </tr>
        </tbody>
      </Table>
      <p className="mt-4 text-[11px] leading-relaxed text-zinc-500">
        Each location&apos;s answers were searched as if from there; the figures are never combined across locations. &quot;Was&quot;
        is {then}
        {isBenchmark ? ", the same benchmark for every location" : ""}
        {serpFirstCheck ? `; for the Google and Bing rows it's ${serpFirstCheck}, since they were tracked after that` : ""}. Each
        location&apos;s own chapter follows, with its platforms, prompts, competitors and citations
        {chapters.some((l) => l.data.serp) ? ", then Google and Bing" : ""}.
      </p>
    </section>
  );
}

export default async function MonthlyReportPage({ params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  const report = await getReport(reportId);
  if (!report) notFound();
  const d = normalizeReportData(report.data);
  const t = report.takeaways as unknown as ReportTakeaways;
  const c = d.compare;
  const P = d.period.label;
  const isBenchmark = c.kind === "benchmark";
  const prevTraffic: TrafficTotals | null | undefined = d.traffic?.previous;
  const trafficLabel = c.trafficPeriod?.label ?? c.label;
  const trafficNote = d.traffic ? trafficCaveat(d.traffic, P, trafficLabel) : null;
  // Section numbers run through the whole report, chapters included.
  const counter = { n: 0 };

  return (
    <div className="rpt min-h-screen bg-zinc-200 py-6">
      <style>{PRINT_CSS}</style>
      <div className="rpt-toolbar mx-auto mb-4 flex w-[8.5in] items-center justify-between">
        <a href={`/clients/${report.clientId}/reports`} className="text-sm text-zinc-600 hover:underline">
          ← Reports
        </a>
        <PrintButton />
      </div>

      {/* Cover */}
      <section className="rpt-page rpt-cover">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/interdependence-logo.jpg" alt="Interdependence" className="absolute top-[0.6in] left-[0.5in] w-[3in]" />
        <div className="mb-8 text-[11px] font-semibold tracking-[0.18em] text-white/80 uppercase">GEO Report</div>
        <h1 className="text-[44px] leading-tight font-bold tracking-tight">{d.clientName}</h1>
        <p className="mt-2 text-[17px] text-white/85">AI Visibility Report for {P}</p>
        <div className="my-10 h-[3px] w-[60px] bg-white" />
        <div className="space-y-2 text-[13px] text-white/85">
          {d.domain && (
            <div>
              <strong className="text-white">Website:</strong> {d.domain}
            </div>
          )}
          <div>
            <strong className="text-white">Period:</strong> {P} compared with {c.phrase}
          </div>
          {(d.location || d.byLocation) && (
            <div>
              <strong className="text-white">{d.byLocation ? "Locations" : "Location"}:</strong>{" "}
              {d.byLocation ? d.byLocation.map((l) => l.label).join(", ") : d.location?.label}
              {" (answers searched as if from there)"}
            </div>
          )}
          <div>
            <strong className="text-white">AI platforms:</strong> {d.platforms.map((p) => p.label).join(", ") || "n/a"}
          </div>
          {(d.serp || d.byLocation?.some((l) => l.data.serp)) && (
            <div>
              <strong className="text-white">Search engines:</strong> Google AI Overviews, Google page-1 results and Bing Copilot
            </div>
          )}
        </div>
        <div className="absolute right-[0.7in] bottom-[0.6in] left-[0.7in] flex justify-between border-t border-white/35 pt-4 text-[11px] text-white/75">
          <span>Prepared by Interdependence</span>
          <span>{P}</span>
        </div>
      </section>

      {d.byLocation ? (
        <>
          {locationsAtAGlance({ d, counter })}
          {d.byLocation.map((l) => (
            <Fragment key={l.key}>{answerSections({ d: l.data, t: l.takeaways, counter, location: l.label })}</Fragment>
          ))}
        </>
      ) : (
        answerSections({ d, t, counter, location: d.location?.label })
      )}

      {/* Traffic + crawler access */}
      {(d.traffic || d.crawl) && (
        <section className="rpt-page">
          {d.traffic && (
            <>
              <SectionHeader
                n={++counter.n}
                title="AI Platform Traffic"
                sub={
                  // Whole site in every report; "whole" so a location's report isn't read as that location's visits.
                  d.location || d.byLocation
                    ? "Visits to the whole website that Google Analytics attributes to AI platforms."
                    : "Visits to the website that Google Analytics attributes to AI platforms."
                }
              />
              <Table>
                <thead className="bg-[#FAF5F5]">
                  <tr>
                    <th className={th}>Source</th>
                    <th className={thR}>{trafficLabel}</th>
                    <th className={thR}>{P}</th>
                    <th className={thR}>Change</th>
                  </tr>
                </thead>
                <tbody>
                  <TrafficRow label="AI Assistant channel" cur={d.traffic.current.aiAssistant} prev={prevTraffic?.aiAssistant} />
                  <TrafficRow label="Referrals from AI platforms" cur={d.traffic.current.referralAi} prev={prevTraffic?.referralAi} />
                  <TrafficRow label="Unassigned visits from AI platforms" cur={d.traffic.current.unassignedAi} prev={prevTraffic?.unassignedAi} />
                  <TrafficRow label="Measured AI visits, total" cur={d.traffic.current.measuredAiTotal} prev={prevTraffic?.measuredAiTotal} />
                </tbody>
              </Table>
              {(isBenchmark || c.kind === "firstCrawl") && c.trafficPeriod && (
                <p className="mt-2 text-[11px] text-zinc-500">
                  {c.trafficPeriod.label} is the {d.traffic.current.daysInPeriod} days up to {c.phrase}.
                </p>
              )}
              {trafficNote && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-900">{trafficNote}</p>}
              <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
                Direct visits arrive with no referrer, so AI visits among them can&apos;t be measured. Industry research
                puts 21% to 47% of Direct visits as AI-referred, which would mean about{" "}
                {fmtInt(d.traffic.current.directAiEstimate.low)} to {fmtInt(d.traffic.current.directAiEstimate.high)} of{" "}
                {P}&apos;s {fmtInt(d.traffic.current.direct)} Direct visits. That range is an estimate, not a
                measurement. Visits from Google&apos;s AI Overviews are counted as ordinary Google Search traffic and
                can&apos;t be separated.
              </p>
              <Takeaway text={t.traffic} />
            </>
          )}
          {d.crawl && (
            <div className={d.traffic ? "mt-10" : ""}>
              {d.traffic ? (
                <h3 className="mb-1 text-[16px] font-bold text-[#1E1E1E]">AI Crawler Access</h3>
              ) : (
                <SectionHeader n={++counter.n} title="AI Crawler Access" sub="Whether each AI platform can reach the website." />
              )}
              <p className="mb-2 text-[11px] text-zinc-500">
                Checked{" "}
                {new Date(d.crawl.checkedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}{" "}
                against {d.crawl.url}. A site AI platforms can&apos;t reach can&apos;t be cited.
              </p>
              <Table>
                <tbody>
                  {d.crawl.results.map((r) => (
                    <tr key={r.label} className="border-t border-[#F0E6E6] first:border-t-0">
                      <td className={`${td} font-semibold`}>{r.label}</td>
                      <td className={`${td} ${r.success ? "text-green-700" : "text-red-700"}`}>
                        {r.success ? "Reached the site" : "Could not confirm access"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
