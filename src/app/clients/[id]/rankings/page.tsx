import { Fragment } from "react";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { competitorStats } from "@/lib/competitor-table";
import { ModelFilter } from "@/components/model-filter";
import { LocationFilter } from "@/components/location-filter";
import { DateRangePicker } from "@/components/date-range-picker";
import { VisibilityTrendChart, type TrendPoint } from "@/components/visibility-trend-chart";
import {
  CompetitorRankChart,
  type BrandCrawlPoint,
  type RankCrawl,
  type RankSeries,
} from "@/components/competitor-rank-chart";
import { PLATFORM_LABEL, CATEGORY_LABEL } from "@/lib/geo-platform-map";
import { benchmarkDateGroups } from "@/lib/benchmark-dates";
import { isLiveSearchModel } from "@/lib/citations";
import { geoAllTimeRange, parseISODate, resolveComparisonRange, type CompareMode, type DateRange } from "@/lib/date-range";
import { requireTab } from "@/lib/viewer";
import { InfoNote } from "@/components/info-note";
import { ClientHeadline } from "@/components/client-headline";
import { AnswerButton, AnswerViewerProvider, type OpenRequest } from "@/components/answer-viewer";

export const dynamic = "force-dynamic";

async function getClient(id: string) {
  return prisma.client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      domain: true,
      locations: { orderBy: { position: "asc" } },
      // The client's own brand: an answer that only cites its site still counts on its row.
      brands: { where: { isClientBrand: true }, select: { id: true, name: true }, take: 1 },
      runs: {
        orderBy: { startedAt: "asc" },
        include: {
          promptSet: true,
          rawResponses: {
            // Empty text = a failed call (e.g. Gemini's quota errors before
            // 2026-11-12), not an answer that left the client out -- counting
            // it would drag every visibility % down. Same rule as the
            // Citations page and the monthly report.
            where: { responseText: { not: "" } },
            include: {
              prompt: true,
              parsedResult: { include: { mentions: { include: { brand: true } } } },
            },
          },
        },
      },
      benchmarkSnapshots: {
        orderBy: { snapshotDate: "asc" },
        include: { competitors: { orderBy: { visibilityPct: "desc" } }, prompts: true },
      },
    },
  });
}

type ClientData = NonNullable<Awaited<ReturnType<typeof getClient>>>;
type RunData = ClientData["runs"][number];
type RawResponseData = RunData["rawResponses"][number];

interface BrandRow {
  key: string;
  name: string;
  isClientBrand: boolean;
  appearances: number;
  avgPosition: number | null;
  visibilityPct: number;
  delta: number | null;
}

interface PlatformRankCell {
  avgRank: number | null;
  movement: number | null; // + = improved (moved up), - = dropped. null when there's nothing to compare.
  changeTitle: string | null; // hover text spelling out what the Change cell compares
  checks: number;
  answerId: string | null; // the most recent crawl's answer, for the answer viewer; null = no answer
}

// What the Prompt Rankings Change columns compare. No "Compare To" picked:
// each prompt's most recent crawl vs. its first crawl in the date range.
// "periodEmpty": a Compare To period is picked but has no crawls in it.
type PromptChangeMode = "firstLatest" | "period" | "periodEmpty";

// Brands shown in the Competitors section's rank-by-crawl chart.
const RANK_CHART_BRANDS = 5;

// Prompt Rankings' first column: pinned while the platform columns scroll
// sideways, wide enough that a prompt isn't one word per line on a phone.
// From md up it's at least 16rem and takes whatever the (tight, no-wrap)
// number columns leave: pages are 96rem wide (src/lib/page-width.ts) so
// every column shows on load from a 1280px screen up.
// The divider is an inset shadow because a collapsed-table border doesn't
// travel with a sticky cell. Each cell still sets its own background.
const PROMPT_COL =
  "sticky left-0 z-[1] min-w-[11rem] md:min-w-[16rem] shadow-[inset_-1px_0_0_var(--color-zinc-200)] dark:shadow-[inset_-1px_0_0_var(--color-zinc-800)]";

// Failed calls (blank answers) are excluded in getClient's query, so every
// response here is a real answer and only those count as a crawl.
const crawlDay = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

const isLiveRun = (run: RunData) => run.rawResponses.some((r) => isLiveSearchModel(r.modelId));

// The crawls Prompt Rankings' Change (first vs. latest) can start and end at: the
// Live Search ones when the range has any. A Training Data crawl answers from what
// the AI already knows, without searching, so it isn't a starting point for Live
// Search results (Yellowbrick's Oct 12 crawl; the user's call, 2026-11-23). The
// rest of the page still counts it.
function changeRuns(runs: RunData[]): RunData[] {
  const answered = runs.filter((run) => run.rawResponses.length > 0);
  const live = answered.filter(isLiveRun);
  return live.length ? live : answered;
}

// Other brands an answer names: its extracted Mention rows, minus the client's own.
function brandsNamed(r: RawResponseData): number {
  const keys = new Set<string>();
  for (const m of r.parsedResult?.mentions ?? []) {
    if (!m.brand?.isClientBrand) keys.add(m.brandId ?? m.rawLabel.trim().toLowerCase());
  }
  return keys.size;
}

// An answer's brand mentions for Prompt Rankings' Share of Voice: all of them,
// and the client's own (an answer that only cites the client's site has none).
function mentionRows(r: RawResponseData): { mentionRows: number; clientMentionRows: number } {
  const mentions = r.parsedResult?.mentions ?? [];
  return { mentionRows: mentions.length, clientMentionRows: mentions.filter((m) => m.brand?.isClientBrand).length };
}

// A percentage-point Change cell (Visibility, Top-3 Rate, Share of Voice) and its hover text.
type ChangeCell = { change: number | null; title: string | null };

interface PromptRankRow {
  key: string;
  text: string;
  category: string | null;
  checks: number;
  mentioned: number;
  visibilityPct: number;
  visibilityChange: number | null; // pp change vs. the comparison period, or latest vs. first point, platform by platform
  visibilityChangeTitle: string | null;
  top3Rate: number | null; // % of mentions (not of all checks) that ranked top-3
  top3Change: ChangeCell; // pp, worked out the same way as visibilityChange
  shareOfVoicePct: number | null; // this prompt's client-brand mentions as a % of all brands' mentions on this prompt
  sovChange: ChangeCell; // pp, likewise
  platforms: Record<string, PlatformRankCell>;
}

function inWindow(run: RunData, range: DateRange | null): boolean {
  if (!range) return true;
  const endExclusive = new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate() + 1);
  return run.startedAt.getTime() >= range.start.getTime() && run.startedAt.getTime() < endExclusive.getTime();
}

function inDateWindow(date: Date, range: DateRange | null): boolean {
  if (!range) return true;
  const endExclusive = new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate() + 1);
  return date.getTime() >= range.start.getTime() && date.getTime() < endExclusive.getTime();
}

type BenchmarkData = ClientData["benchmarkSnapshots"][number];

// Benchmark dates are UTC calendar days, so they're shown in UTC (a crawl's is a moment, shown locally).
const utcDay = (d: Date, withYear = false) =>
  d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
type BenchmarkRow = BenchmarkData["prompts"][number];
// A row can be measured on its own day (MacuMira's Claude rows: Oct 19, from the
// October report), else on the benchmark's date.
const rowDate = (s: BenchmarkData, row: BenchmarkRow) => row.measuredOn ?? s.snapshotDate;
// How a benchmark point reads in a Change hover: "Jun 1 (ISA benchmark)".
const benchmarkDay = (s: BenchmarkData, date: Date = s.snapshotDate) => `${utcDay(date)} (${s.source} benchmark)`;
// Rows measured on another day than `from` (the benchmark's date, or a prompt's
// earliest row): ["9 prompts Jun 1", "Claude Oct 19"] (src/lib/benchmark-dates.ts).
function otherDays(from: Date, rows: BenchmarkRow[], withYear = false): string[] {
  return benchmarkDateGroups(from, rows).map((g) =>
    g.platform
      ? `${PLATFORM_LABEL[g.platform] ?? g.platform} ${utcDay(g.date, withYear)}`
      : `${g.prompts} ${g.prompts === 1 ? "prompt" : "prompts"} ${utcDay(g.date, withYear)}`,
  );
}

// A benchmark with a prompt row per platform (MacuMira's) can start each
// platform's Change; one with combined rows only (Yellowbrick's ISA) can't,
// because one figure for every platform isn't any platform's rank (the user's
// call, 2026-11-18).
const perPlatformRows = (s: BenchmarkData) => s.prompts.filter((p) => p.platform != null);

// "A, B and C": house style, no Oxford comma.
const andList = (xs: string[]) => xs.reduce((acc, x, i) => (i === 0 ? x : `${acc}${i === xs.length - 1 ? " and " : ", "}${x}`), "");

// Per-platform columns, each with its own +/- Change. With a "Compare To"
// period picked in the date picker, Change is vs. that period -- the same
// mechanism driving the Competitors table's Change column. Without one, it
// is each prompt's most recent crawl vs. its first point in the range: the
// benchmark, for the platforms its prompt table covers (the benchmark is the
// start of tracking, so it comes first), else its first crawl. Only the crawls
// in `changeRunIds` (see changeRuns) are first or latest points.
// The Rank, % and Top-3/Share of Voice figures are the most recent crawl's
// (`figureRunId`), and the table lists that crawl's prompts (the user's call,
// 2026-12-01); with "Compare To", the other period's most recent crawl
// (`comparisonFigureRunId`) is what they're compared with.
function buildPromptRankings(
  primaryRuns: RunData[],
  comparisonRuns: RunData[],
  mode: PromptChangeMode,
  platforms: string[],
  benchmarks: BenchmarkData[],
  changeRunIds: Set<string>,
  figureRunId: string | null,
  comparisonFigureRunId: string | null,
): PromptRankRow[] {
  const hasComparison = mode === "period";
  interface CrawlPoint {
    runId: string; // a crawl's run id, or "benchmark:<id>"
    date: Date;
    label: string; // how it reads in the Change hover: "Nov 18", "Jun 1 (ISA benchmark)"
    rank: number | null; // null = the client isn't in this answer
    brandsNamed: number; // other brands this answer names
    // Share of Voice at this point, the column's way: brand mentions in the answer
    // (every brand, the client included) and how many of them are the client.
    mentionRows: number;
    clientMentionRows: number;
  }
  interface PlatformAcc {
    primaryRanks: number[];
    primaryChecks: number;
    comparisonRanks: number[];
    first: CrawlPoint | null;
    latest: CrawlPoint | null;
    answerId: string | null; // the figure crawl's answer (the answer viewer opens it)
  }
  interface Acc {
    text: string;
    category: string | null;
    checks: number;
    mentioned: number;
    top3Count: number;
    totalMentionRows: number; // all brands' mentions on this prompt, for Share of Voice
    clientMentionRows: number;
    comparisonChecks: number;
    comparisonMentioned: number;
    comparisonTop3Count: number;
    comparisonTotalMentionRows: number;
    comparisonClientMentionRows: number;
    byPlatform: Map<string, PlatformAcc>;
  }
  const acc = new Map<string, Acc>();

  function ensurePlatform(a: Acc, platform: string): PlatformAcc {
    let p = a.byPlatform.get(platform);
    if (!p) {
      p = { primaryRanks: [], primaryChecks: 0, comparisonRanks: [], first: null, latest: null, answerId: null };
      a.byPlatform.set(platform, p);
    }
    return p;
  }

  for (const run of primaryRuns) {
    for (const r of run.rawResponses) {
      const key = r.prompt.text.trim().toLowerCase();
      let a = acc.get(key);
      if (!a) {
        a = {
          text: r.prompt.text,
          category: r.prompt.category,
          checks: 0,
          mentioned: 0,
          top3Count: 0,
          totalMentionRows: 0,
          clientMentionRows: 0,
          comparisonChecks: 0,
          comparisonMentioned: 0,
          comparisonTop3Count: 0,
          comparisonTotalMentionRows: 0,
          comparisonClientMentionRows: 0,
          byPlatform: new Map(),
        };
        acc.set(key, a);
      }
      const mentioned = !!r.parsedResult?.clientBrandMentioned;
      const platformAcc = ensurePlatform(a, r.platform);
      const isFigureRun = run.id === figureRunId;
      if (isFigureRun) {
        a.checks += 1;
        if (mentioned) a.mentioned += 1;
        platformAcc.primaryChecks += 1;
        platformAcc.answerId ??= r.id;
        if (mentioned) {
          const rank = r.parsedResult?.clientBrandRank;
          if (rank != null) {
            platformAcc.primaryRanks.push(rank);
            if (rank <= 3) a.top3Count += 1;
          }
        }
      }
      if (changeRunIds.has(run.id)) {
        const point: CrawlPoint = {
          runId: run.id,
          date: run.startedAt,
          label: crawlDay(run.startedAt),
          // Every mention has a rank: outside the AI's list it's #1 (parser
          // rule), and an answer that only cites the client's site is stored as
          // #1 too (run-persistence.ts). So rank != null = the client is in it.
          rank: mentioned ? (r.parsedResult?.clientBrandRank ?? 1) : null,
          brandsNamed: brandsNamed(r),
          ...mentionRows(r),
        };
        if (!platformAcc.first || point.date < platformAcc.first.date) platformAcc.first = point;
        if (!platformAcc.latest || point.date >= platformAcc.latest.date) platformAcc.latest = point;
      }
      if (isFigureRun) {
        const rows = mentionRows(r);
        a.totalMentionRows += rows.mentionRows;
        a.clientMentionRows += rows.clientMentionRows;
      }
    }
  }

  // A benchmark's per-platform rows start those platforms' Change (Rank and
  // Visibility) when it's earlier than the first crawl -- only for prompts
  // tracked in this range, matched by the same text key.
  if (mode === "firstLatest") {
    const firstCrawl = Math.min(...primaryRuns.filter((run) => changeRunIds.has(run.id)).map((run) => run.startedAt.getTime()));
    for (const snap of benchmarks) {
      const rows = perPlatformRows(snap);
      if (!rows.length || snap.snapshotDate.getTime() >= firstCrawl) continue;
      const runId = `benchmark:${snap.id}`;
      for (const row of rows) {
        const a = acc.get(row.promptText.trim().toLowerCase());
        const date = rowDate(snap, row);
        if (!a || date.getTime() >= firstCrawl) continue;
        const point: CrawlPoint = {
          runId,
          date,
          label: benchmarkDay(snap, date),
          rank: row.position, // null = the client isn't in that answer
          brandsNamed: row.brandsNamed ?? 0,
          // The benchmark's brands: the others it counted, plus the client when it's in the answer.
          mentionRows: (row.brandsNamed ?? 0) + (row.position != null ? 1 : 0),
          clientMentionRows: row.position != null ? 1 : 0,
        };
        const p = ensurePlatform(a, row.platform!);
        if (!p.first || point.date < p.first.date) p.first = point;
      }
    }
  }

  // Comparison-period ranks only matter for prompts already tracked in the
  // primary period -- a prompt that only existed in the comparison window
  // isn't "currently tracked," so it doesn't get a new row.
  if (hasComparison) {
    for (const run of comparisonRuns) {
      if (run.id !== comparisonFigureRunId) continue;
      for (const r of run.rawResponses) {
        const key = r.prompt.text.trim().toLowerCase();
        const a = acc.get(key);
        if (!a) continue;
        a.comparisonChecks += 1;
        const mentioned = !!r.parsedResult?.clientBrandMentioned;
        if (mentioned) a.comparisonMentioned += 1;
        const rank = r.parsedResult?.clientBrandRank;
        if (mentioned && rank != null) {
          ensurePlatform(a, r.platform).comparisonRanks.push(rank);
          if (rank <= 3) a.comparisonTop3Count += 1;
        }
        const rows = mentionRows(r);
        a.comparisonTotalMentionRows += rows.mentionRows;
        a.comparisonClientMentionRows += rows.clientMentionRows;
      }
    }
  }

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, c) => a + c, 0) / arr.length : null);

  // Change is always a number (user's rules, 2026-11-13): an answer the
  // client isn't in counts as one place below the last brand it names, but
  // never better than one place below the client's rank in the other crawl,
  // so dropping out always reads as a drop and appearing as a gain. Without
  // that floor, an answer naming no brands would count a missing client as #1.
  // Missing from both answers: nothing moved, so no number.
  function firstLatestRankChange(p: PlatformAcc | undefined): Pick<PlatformRankCell, "movement" | "changeTitle"> {
    const f = p?.first;
    const l = p?.latest;
    if (!f || !l) return { movement: null, changeTitle: null };
    if (f.runId === l.runId) {
      return { movement: null, changeTitle: `Only one crawl with an answer so far (${l.label})` };
    }
    if (f.rank == null && l.rank == null) {
      return { movement: null, changeTitle: `Not in the answer on ${f.label} or ${l.label}` };
    }
    const counted = (pt: CrawlPoint, other: CrawlPoint) =>
      pt.rank ?? Math.max(pt.brandsNamed + 1, (other.rank ?? 0) + 1);
    const describe = (pt: CrawlPoint, other: CrawlPoint) =>
      pt.rank != null
        ? `#${pt.rank}`
        : `not in the answer (it names ${pt.brandsNamed} other ${pt.brandsNamed === 1 ? "brand" : "brands"}), counted as #${counted(pt, other)}`;
    return {
      movement: counted(f, l) - counted(l, f),
      changeTitle: `${describe(f, l)} on ${f.label} → ${describe(l, f)} on ${l.label}`,
    };
  }

  // Visibility, Top-3 Rate and Share of Voice Change, platform by platform like
  // Rank Change: each platform's latest answer vs. its own first point (its
  // benchmark row, else its first crawl), counting only the platforms with an
  // answer at both ends. Counting every answer at each end let a platform present
  // at one end only move the figure by itself: Golden's benchmark has no Claude,
  // so the same one platform naming it read as 1 of 3 -> 1 of 4, -8pp (the user's
  // call, 2026-11-23). Each end's figure uses its column's own formula: Top-3
  // Rate = answers ranking the client top 3 / answers naming it; Share of Voice =
  // the client's brand mentions / every brand's (added 2026-11-23).
  function firstLatestChanges(a: Acc): Record<"visibility" | "top3" | "sov", ChangeCell> {
    const none = { change: null, title: null };
    const counted: { platform: string; first: CrawlPoint; latest: CrawlPoint }[] = [];
    const onlyOne: string[] = []; // one answer so far
    const noCrawl: string[] = []; // a benchmark row, but no crawl answer in this range
    for (const platform of platforms) {
      const p = a.byPlatform.get(platform);
      const name = PLATFORM_LABEL[platform] ?? platform;
      if (!p?.first) continue;
      if (!p.latest) noCrawl.push(name);
      else if (p.first.runId === p.latest.runId) onlyOne.push(name);
      else counted.push({ platform, first: p.first, latest: p.latest });
    }
    if (!counted.length) {
      const one = { change: null, title: onlyOne.length ? "Only one crawl with an answer so far" : null };
      return { visibility: one, top3: one, sov: one };
    }
    const left = [
      ...(onlyOne.length ? [`${andList(onlyOne)} not counted: only one answer so far`] : []),
      ...(noCrawl.length ? [`${andList(noCrawl)} not counted: no crawl answer in this range`] : []),
    ];
    const n = counted.length;
    const firsts = counted.map((c) => c.first);
    const latests = counted.map((c) => c.latest);
    const named = (pts: CrawlPoint[]) => pts.filter((pt) => pt.rank != null).length;
    const fNamed = named(firsts);
    const lNamed = named(latests);
    const top3 = (pts: CrawlPoint[]) => pts.filter((pt) => pt.rank != null && pt.rank <= 3).length;
    const sum = (pts: CrawlPoint[], k: "mentionRows" | "clientMentionRows") => pts.reduce((s, pt) => s + pt[k], 0);
    // "May 28 (ISA benchmark)", or with platforms at other points: "May 12 (ISA benchmark); Claude Oct 19"
    // (MacuMira) or "Oct 13; Gemini and Perplexity Nov 12" (Yellowbrick's later platforms).
    const when = (end: "first" | "latest") => {
      const groups = new Map<string, { date: number; platforms: string[] }>();
      for (const c of counted) {
        const pt = c[end];
        const g = groups.get(pt.label) ?? { date: pt.date.getTime(), platforms: [] };
        g.platforms.push(PLATFORM_LABEL[c.platform] ?? c.platform);
        groups.set(pt.label, g);
      }
      const [[headLabel], ...rest] = [...groups.entries()].sort((x, y) => x[1].date - y[1].date);
      const tag = headLabel.match(/ \(.*\)$/)?.[0] ?? ""; // "(ISA benchmark)", said once
      return [
        headLabel,
        ...rest.map(([label, g]) => `${andList(g.platforms)} ${tag && label.endsWith(tag) ? label.slice(0, -tag.length) : label}`),
      ].join("; ");
    };
    const platformsWord = n === 1 ? "platform" : "platforms";
    const start = when("first");
    const end = when("latest");
    const tail = `(${andList(counted.map((c) => PLATFORM_LABEL[c.platform] ?? c.platform))})` + left.map((s) => `. ${s}`).join("");
    const visibility = {
      change: ((lNamed - fNamed) / n) * 100,
      title: `Named by ${fNamed} of ${n} ${platformsWord} on ${start} → ${lNamed} of ${n} on ${end} ${tail}`,
    };

    // Top-3 Rate is a share of the answers naming the client, so it needs a mention at both ends.
    const fTop = top3(firsts);
    const lTop = top3(latests);
    const top3Cell: ChangeCell =
      fNamed && lNamed
        ? {
            change: (lTop / lNamed - fTop / fNamed) * 100,
            title: `Top 3 in ${fTop} of the ${fNamed} answers naming you on ${start} → ${lTop} of ${lNamed} on ${end} ${tail}`,
          }
        : { change: null, title: `No Top-3 Rate to compare: named by ${fNamed} of ${n} ${platformsWord} on ${start} → ${lNamed} of ${n} on ${end} ${tail}` };

    // Share of Voice needs brands named at both ends.
    const fAll = sum(firsts, "mentionRows");
    const lAll = sum(latests, "mentionRows");
    const fMine = sum(firsts, "clientMentionRows");
    const lMine = sum(latests, "clientMentionRows");
    const sov: ChangeCell =
      fAll && lAll
        ? {
            change: (lMine / lAll - fMine / fAll) * 100,
            title: `Your share of brand mentions: ${fMine} of ${fAll} on ${start} → ${lMine} of ${lAll} on ${end} ${tail}`,
          }
        : { change: null, title: `No brands named on ${!fAll ? start : end}, so no Share of Voice to compare ${tail}` };

    return { visibility, top3: fNamed || lNamed ? top3Cell : none, sov };
  }

  return Array.from(acc.entries())
    .filter(([, a]) => a.checks > 0) // the most recent crawl's prompts
    .map(([key, a]) => {
      const platformCells: Record<string, PlatformRankCell> = {};
      for (const platform of platforms) {
        const p = a.byPlatform.get(platform);
        const avgRank = p ? avg(p.primaryRanks) : null;
        let change: Pick<PlatformRankCell, "movement" | "changeTitle"> = { movement: null, changeTitle: null };
        if (mode === "firstLatest") {
          change = firstLatestRankChange(p);
        } else if (hasComparison) {
          const comparisonAvgRank = p ? avg(p.comparisonRanks) : null;
          if (avgRank != null && comparisonAvgRank != null) change = { ...change, movement: comparisonAvgRank - avgRank };
        }
        platformCells[platform] = { avgRank, ...change, checks: p?.primaryChecks ?? 0, answerId: p?.answerId ?? null };
      }
      const visibilityPct = a.checks ? (a.mentioned / a.checks) * 100 : 0;
      const top3Rate = a.mentioned ? (a.top3Count / a.mentioned) * 100 : null;
      const shareOfVoicePct = a.totalMentionRows ? (a.clientMentionRows / a.totalMentionRows) * 100 : null;
      const none: ChangeCell = { change: null, title: null };
      let changes: Record<"visibility" | "top3" | "sov", ChangeCell> = { visibility: none, top3: none, sov: none };
      if (mode === "firstLatest") {
        changes = firstLatestChanges(a);
      } else if (hasComparison) {
        // This range's figure minus the Compare To period's, each by the column's own formula.
        const diff = (cur: number | null, prev: number | null): ChangeCell => ({
          change: cur != null && prev != null ? cur - prev : null,
          title: null,
        });
        changes = {
          visibility: diff(visibilityPct, a.comparisonChecks ? (a.comparisonMentioned / a.comparisonChecks) * 100 : null),
          top3: diff(top3Rate, a.comparisonMentioned ? (a.comparisonTop3Count / a.comparisonMentioned) * 100 : null),
          sov: diff(
            shareOfVoicePct,
            a.comparisonTotalMentionRows ? (a.comparisonClientMentionRows / a.comparisonTotalMentionRows) * 100 : null,
          ),
        };
      }

      return {
        key,
        text: a.text,
        category: a.category,
        checks: a.checks,
        mentioned: a.mentioned,
        visibilityPct,
        visibilityChange: changes.visibility.change,
        visibilityChangeTitle: changes.visibility.title,
        top3Rate,
        top3Change: changes.top3,
        shareOfVoicePct,
        sovChange: changes.sov,
        platforms: platformCells,
      };
    })
    .sort((a, b) => b.visibilityPct - a.visibilityPct);
}

function buildDashboardData(
  client: ClientData,
  platformFilter: string | undefined,
  dateRange: DateRange | null,
  comparisonRange: DateRange | null,
) {
  const completeRuns = client.runs.filter((r) => r.status === "COMPLETE");
  const matchesPlatform = (r: RawResponseData) => !platformFilter || r.platform === platformFilter;

  // Full unbounded span (ignores the active date filter) -- used only to show
  // real dates under the picker's "All Time" option; this page's data
  // starts there anyway. Shared with the Traffic page (see geoAllTimeRange).
  const allTimeRange = geoAllTimeRange(
    completeRuns.map((r) => r.startedAt),
    client.benchmarkSnapshots.map((s) => s.snapshotDate),
  );

  const platformsAvailable = Array.from(
    new Set(completeRuns.flatMap((run) => run.rawResponses.map((r) => r.platform))),
  ).sort();

  const primaryRuns = completeRuns.filter((run) => inWindow(run, dateRange));
  const comparisonRuns = comparisonRange ? completeRuns.filter((run) => inWindow(run, comparisonRange)) : [];

  // Benchmark snapshots in range are the start of the real timeline, not a
  // separate thing -- merged chronologically into the same trend series
  // (flagged isBenchmark so the chart can style the point distinctly) and
  // used below to compute each prompt's movement since the baseline.
  const benchmarksInRange = client.benchmarkSnapshots.filter((s) => inDateWindow(s.snapshotDate, dateRange));

  type DatedPoint = { date: number; point: TrendPoint };
  const datedPoints: DatedPoint[] = [];
  for (const snap of benchmarksInRange) {
    // With the Models filter on one platform, a benchmark with per-platform
    // rows shows that platform's own figure (and no point for a platform it
    // didn't cover); one with combined rows only shows its overall figure.
    // That platform's point sits on the day its rows were measured.
    const rows = perPlatformRows(snap);
    let value = snap.ownVisibilityPct ?? 0;
    let date = snap.snapshotDate;
    if (platformFilter && rows.length) {
      const mine = rows.filter((p) => p.platform === platformFilter);
      if (!mine.length) continue;
      value = (mine.filter((p) => p.position != null).length / mine.length) * 100;
      date = new Date(Math.min(...mine.map((r) => rowDate(snap, r).getTime()))); // its earliest row
    }
    datedPoints.push({
      date: date.getTime(),
      point: {
        runId: `benchmark:${snap.id}`,
        dateLabel: utcDay(date),
        value,
        isBenchmark: true,
      },
    });
  }
  for (const run of primaryRuns) {
    const matching = run.rawResponses.filter(matchesPlatform);
    if (matching.length === 0) continue;
    const mentioned = matching.filter((r) => r.parsedResult?.clientBrandMentioned).length;
    datedPoints.push({
      date: run.startedAt.getTime(),
      point: {
        runId: run.id,
        dateLabel: run.startedAt.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        value: (mentioned / matching.length) * 100,
      },
    });
  }
  const trendPoints: TrendPoint[] = datedPoints.sort((a, b) => a.date - b.date).map((d) => d.point);

  // The Visibility Score, the Competitors table and Prompt Rankings' figures are the
  // most recent crawl's, not every crawl in the range together (the user's call,
  // 2026-12-01: Alaco Ladder showed 65.5% for its three crawls instead of its Dec 1
  // crawl's 72.0%). With "Compare To", the other period's most recent crawl. A Training
  // Data crawl doesn't replace a Live Search one, as for Change.
  const latestCrawl = (runs: RunData[]) => {
    const run = changeRuns(runs.filter((r) => r.rawResponses.some(matchesPlatform))).at(-1);
    if (!run) return null;
    const answers = run.rawResponses.filter(matchesPlatform);
    const mentioned = answers.filter((r) => r.parsedResult?.clientBrandMentioned).length;
    return { date: run.startedAt, answers, checks: answers.length, visibility: (mentioned / answers.length) * 100 };
  };
  const headline = latestCrawl(primaryRuns);
  const headlineVisibility = headline?.visibility ?? 0;

  const comparisonTotal = comparisonRuns.reduce((n, run) => n + run.rawResponses.filter(matchesPlatform).length, 0);
  const comparisonHeadline = latestCrawl(comparisonRuns);
  const comparisonHeadlineVisibility = comparisonHeadline?.visibility ?? null;

  const hasComparison = !!comparisonRange && comparisonTotal > 0;

  // Same formulas as the client report's competitor table (src/lib/competitor-table.ts),
  // over the most recent crawl's answers (and the Compare To period's most recent crawl's).
  const ownBrand = client.brands[0] ? { key: client.brands[0].id, name: client.brands[0].name } : null;
  const comparisonVisibility =
    hasComparison && comparisonHeadline
      ? new Map(competitorStats(comparisonHeadline.answers, ownBrand).map((s) => [s.key, s.visibilityPct]))
      : null;
  const brandTable: BrandRow[] = competitorStats(headline?.answers ?? [], ownBrand).map((s) => ({
    key: s.key,
    name: s.name,
    isClientBrand: s.isClientBrand,
    appearances: s.appearances,
    avgPosition: s.avgPosition,
    visibilityPct: s.visibilityPct,
    delta: comparisonVisibility ? s.visibilityPct - (comparisonVisibility.get(s.key) ?? 0) : null,
  }));

  // Competitor rank by crawl (the bump chart above the Competitors table):
  // each brand's rank within each crawl alone, by mentions -- same brand keys
  // and Models filter as the table. Ties share a rank (1, 1, 3). Shows the
  // table's top brands (the most recent crawl's), plus the client if it isn't among them.
  const rankKeys = brandTable.slice(0, RANK_CHART_BRANDS).map((b) => b.key);
  const clientRow = brandTable.find((b) => b.isClientBrand);
  if (clientRow && !rankKeys.includes(clientRow.key)) rankKeys.push(clientRow.key);
  // Position / Visibility / Share of Voice per crawl use the table's own
  // formulas (avg list position; answers naming it / answers; mentions / all brands'
  // mentions), scoped to that crawl.
  const rankCrawls: RankCrawl[] = [];
  const rankPoints = new Map<string, BrandCrawlPoint[]>(rankKeys.map((k) => [k, []]));
  for (const run of primaryRuns) {
    const matching = run.rawResponses.filter(matchesPlatform);
    const counts = new Map<string, number>();
    const answersWith = new Map<string, number>(); // answers naming the brand (each answer once), for visibility
    const positions = new Map<string, number[]>();
    for (const r of matching) {
      const seen = new Set<string>();
      for (const m of r.parsedResult?.mentions ?? []) {
        const key = m.brand?.id ?? `raw:${m.rawLabel.toLowerCase()}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (!seen.has(key)) answersWith.set(key, (answersWith.get(key) ?? 0) + 1);
        seen.add(key);
        if (m.position != null) positions.set(key, [...(positions.get(key) ?? []), m.position]);
      }
      if (ownBrand && r.parsedResult?.clientBrandMentioned && !seen.has(ownBrand.key)) {
        counts.set(ownBrand.key, (counts.get(ownBrand.key) ?? 0) + 1);
        answersWith.set(ownBrand.key, (answersWith.get(ownBrand.key) ?? 0) + 1);
        positions.set(ownBrand.key, [...(positions.get(ownBrand.key) ?? []), r.parsedResult.clientBrandRank ?? 1]);
      }
    }
    if (counts.size === 0) continue; // no answers (or no brands) for this filter in this crawl
    const sortedCounts = Array.from(counts.values()).sort((a, b) => b - a);
    const totalMentions = sortedCounts.reduce((a, c) => a + c, 0);
    rankCrawls.push({
      runId: run.id,
      dateLabel: crawlDay(run.startedAt),
      isTraining: !run.rawResponses.some((r) => isLiveSearchModel(r.modelId)),
    });
    for (const key of rankKeys) {
      const n = counts.get(key) ?? 0;
      const pos = positions.get(key) ?? [];
      rankPoints.get(key)!.push({
        mentions: n,
        rank: n ? sortedCounts.indexOf(n) + 1 : null,
        avgPosition: pos.length ? pos.reduce((a, c) => a + c, 0) / pos.length : null,
        visibilityPct: ((answersWith.get(key) ?? 0) / matching.length) * 100,
        sovPct: (n / totalMentions) * 100,
      });
    }
  }
  const rankSeries: RankSeries[] = rankKeys.map((key) => {
    const row = brandTable.find((b) => b.key === key)!;
    return { key, name: row.name, isClientBrand: row.isClientBrand, points: rankPoints.get(key)! };
  });

  // Prompt Rankings ignores the Models filter, so whether its comparison
  // period has data is checked on the unfiltered runs (hasComparison above
  // uses the filtered count, which would blank this table's Change for every
  // platform when filtering to one the comparison period lacks).
  const promptChangeMode: PromptChangeMode = !comparisonRange
    ? "firstLatest"
    : comparisonRuns.some((run) => run.rawResponses.length > 0)
      ? "period"
      : "periodEmpty";
  const answeredRuns = changeRuns(primaryRuns); // Change's crawls only (no Training Data ones beside Live Search)
  const trainingSkipped = primaryRuns.some((run) => run.rawResponses.length > 0 && !answeredRuns.includes(run));
  const promptRankings = buildPromptRankings(
    primaryRuns,
    comparisonRuns,
    promptChangeMode,
    platformsAvailable,
    benchmarksInRange,
    new Set(answeredRuns.map((run) => run.id)),
    // Its figures: the most recent crawl (every platform, as the table ignores the Models filter).
    answeredRuns.at(-1)?.id ?? null,
    changeRuns(comparisonRuns).at(-1)?.id ?? null,
  );
  const crawlSpan =
    answeredRuns.length >= 2
      ? { first: crawlDay(answeredRuns[0].startedAt), latest: crawlDay(answeredRuns[answeredRuns.length - 1].startedAt) }
      : null;
  // The benchmark that starts Change for the platforms it covers (see buildPromptRankings), for the note.
  const startBenchmark =
    answeredRuns.length >= 1
      ? benchmarksInRange.find((s) => perPlatformRows(s).length && s.snapshotDate < answeredRuns[0].startedAt)
      : undefined;
  const changeStart = startBenchmark
    ? {
        label: `${startBenchmark.source} benchmark (${utcDay(startBenchmark.snapshotDate, true)}${(() => {
          const others = otherDays(startBenchmark.snapshotDate, perPlatformRows(startBenchmark), true);
          return others.length ? `; ${andList(others)}` : "";
        })()})`,
        latest: crawlDay(answeredRuns[answeredRuns.length - 1].startedAt),
        // In the table's column order.
        platforms: platformsAvailable
          .filter((p) => perPlatformRows(startBenchmark).some((r) => r.platform === p))
          .map((p) => PLATFORM_LABEL[p] ?? p),
        uncovered: platformsAvailable
          .filter((p) => !perPlatformRows(startBenchmark).some((r) => r.platform === p))
          .map((p) => PLATFORM_LABEL[p] ?? p),
      }
    : null;

  // The crawl Prompt Rankings' figures come from: its answers open in the answer viewer and download.
  const figure = answeredRuns.at(-1);
  return {
    figureRun: figure ? { id: figure.id, date: crawlDay(figure.startedAt) } : null,
    platformsAvailable,
    trendPoints,
    headlineVisibility,
    headlineCrawl: headline && { date: crawlDay(headline.date), checks: headline.checks },
    comparisonHeadlineVisibility,
    comparisonHeadlineDate: comparisonHeadline && crawlDay(comparisonHeadline.date),
    hasComparison,
    brandTable,
    promptRankings,
    promptChangeMode,
    crawlSpan,
    changeStart,
    trainingSkipped,
    rankCrawls,
    rankSeries,
    benchmarksInRange,
    allTimeRange,
  };
}

// --- Locations (2026-11-18) -------------------------------------------------
// A client tracked in several places (MacuMira: Canada, Australia, New Zealand)
// gets a Location dropdown. "All locations" (the default) shows each location
// side by side, never blended into one figure; picking one shows this page for
// that location alone. Answers searched with no location (everything before
// locations existed) are their own "No location" entry.

/** The client with only one location's answers ("" = answers with no location). */
function forLocation(client: ClientData, locationId: string): ClientData {
  return {
    ...client,
    runs: client.runs.map((run) => ({
      ...run,
      rawResponses: run.rawResponses.filter((r) => (r.locationId ?? "") === locationId),
    })),
  };
}

type DashboardData = ReturnType<typeof buildDashboardData>;

export default async function ClientRankingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const viewer = await requireTab(id, "rankings");
  const isTeam = viewer.role === "TEAM";
  const sp = await searchParams;
  const model = sp.model;
  const platformFilter = typeof model === "string" && model ? model : undefined;
  const locationParam = typeof sp.location === "string" ? sp.location : "";

  const startParam = typeof sp.start === "string" ? sp.start : undefined;
  const endParam = typeof sp.end === "string" ? sp.end : undefined;
  const dateRange: DateRange | null =
    startParam && endParam ? { start: parseISODate(startParam), end: parseISODate(endParam) } : null;

  const compareMode = (typeof sp.compare === "string" ? sp.compare : "none") as CompareMode;
  const compareStartParam = typeof sp.compareStart === "string" ? sp.compareStart : undefined;
  const compareEndParam = typeof sp.compareEnd === "string" ? sp.compareEnd : undefined;
  const customCompareRange: DateRange | null =
    compareStartParam && compareEndParam
      ? { start: parseISODate(compareStartParam), end: parseISODate(compareEndParam) }
      : null;

  const client = await getClient(id);
  if (!client) notFound();

  // On All Time, "Compare To" resolves against the All Time span itself -- the dates the
  // picker prints as "vs. ..." (same span as buildDashboardData's allTimeRange). Last Period
  // or Last Year then falls before the first crawl, so the page says it has no crawls.
  const allTimeRange = geoAllTimeRange(
    client.runs.filter((r) => r.status === "COMPLETE").map((r) => r.startedAt),
    client.benchmarkSnapshots.map((s) => s.snapshotDate),
  );
  const comparisonRange = resolveComparisonRange(dateRange ?? allTimeRange, compareMode, customCompareRange);

  // The dropdown's entries: the client's locations, plus "No location" when it has
  // answers searched with none. URL value: the location's id, or "none".
  const hasUnlocated = client.runs.some((run) => run.status === "COMPLETE" && run.rawResponses.some((r) => !r.locationId));
  const locations = client.locations.length
    ? [
        ...client.locations.map((l) => ({ id: l.id, key: l.id, label: l.label })),
        ...(hasUnlocated ? [{ id: "", key: "none", label: "No location" }] : []),
      ]
    : [];
  const selected = locations.find((l) => l.key === locationParam) ?? null;

  const whole = buildDashboardData(client, platformFilter, dateRange, comparisonRange);
  const header = (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">{client.name}</h1>
        {client.domain && <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{client.domain}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {locations.length > 0 && <LocationFilter locations={locations.map((l) => ({ key: l.key, label: l.label }))} />}
        <ModelFilter platforms={whole.platformsAvailable.map((p) => ({ key: p, label: PLATFORM_LABEL[p] ?? p }))} />
        <DateRangePicker allTimeRange={whole.allTimeRange} />
      </div>
    </header>
  );
  const headline = <ClientHeadline clientId={id} location={locationParam} />;

  // All locations: each one side by side.
  if (locations.length > 0 && !selected) {
    const views = locations.map((l) => ({
      ...l,
      data: buildDashboardData(forLocation(client, l.id), platformFilter, dateRange, comparisonRange),
    }));
    return (
      <AnswerViewerProvider>
        {header}
        {headline}

        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">
            Visibility by Location
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {views.map((v) => (
              <div key={v.key} className="min-w-0">
                <VisibilityCard title={v.label} data={v.data} platformFilter={platformFilter} />
                <VisibilityTrendChart points={v.data.trendPoints} />
              </div>
            ))}
          </div>
        </section>

        <section className="mb-8">
          <PromptRankingsTitle run={isTeam ? whole.figureRun : null} location="" />
          <InfoNote className="mb-3">
            Each location&apos;s answers, searched as if from there. {COMMON_NOTE} Pick a location above to see one on its own.
          </InfoNote>
          <div className="space-y-8">
            {views.map((v) => (
              <div key={v.key}>
                <h3 className="mb-1 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</h3>
                <InfoNote className="mb-3">{changeNote(v.data)}</InfoNote>
                <PromptRankingTables data={v.data} where={v.label} />
              </div>
            ))}
          </div>
        </section>

        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">
            Competitors by Location
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {views.map((v) => (
              <div key={v.key} className="min-w-0">
                <h3 className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</h3>
                <CompetitorTable data={v.data} platformFilter={platformFilter} limit={10} compact />
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            Top 10 per location, from each one&apos;s most recent crawl. Pick a location above for its full list and each
            competitor&apos;s rank crawl by crawl.
            Competitors are detected automatically from run results; manage the tracked list in{" "}
            <a href={`/clients/${id}/competitors`} className="underline">
              Competitors
            </a>
            .
          </p>
        </section>

        <BenchmarkBaseline benchmarks={whole.benchmarksInRange} />
      </AnswerViewerProvider>
    );
  }

  // One location (or a client with no locations): the full page.
  const data = selected ? buildDashboardData(forLocation(client, selected.id), platformFilter, dateRange, comparisonRange) : whole;
  return (
    <AnswerViewerProvider>
      {header}
      {selected && (
        <p className="-mt-3 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          Showing <span className="font-medium text-zinc-900 dark:text-zinc-100">{selected.label}</span> only
          {selected.id ? ": answers searched as if from there." : ": answers searched with no location set."}
        </p>
      )}
      {headline}

      <section className="mb-8">
        <VisibilityCard data={data} platformFilter={platformFilter} />
        <VisibilityTrendChart points={data.trendPoints} />
      </section>

      <section className="mb-8">
        <PromptRankingsTitle run={isTeam ? data.figureRun : null} location={selected?.key ?? ""} />
        <InfoNote className="mb-3">
          {COMMON_NOTE} {changeNote(data)}
        </InfoNote>
        <PromptRankingTables data={data} where={selected && locations.length > 1 ? selected.label : null} />
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">
          Competitors
        </h2>
        {data.brandTable.length > 0 && data.rankCrawls.length > 0 && (
          <CompetitorRankChart crawls={data.rankCrawls} series={data.rankSeries} brandCount={RANK_CHART_BRANDS} />
        )}
        <CompetitorTable data={data} platformFilter={platformFilter} limit={15} />
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          {data.headlineCrawl ? `From the most recent crawl (${data.headlineCrawl.date}). ` : ""}
          Competitors are detected automatically from run results. Manage the tracked list in{" "}
          <a href={`/clients/${id}/competitors`} className="underline">
            Competitors
          </a>
          .
        </p>
      </section>

      <BenchmarkBaseline benchmarks={data.benchmarksInRange} />
    </AnswerViewerProvider>
  );
}

const COMMON_NOTE =
  "Figures are from the most recent crawl, shown per platform regardless of the Models filter above. An answer that cites your site without naming you counts as #1, the same as a mention outside the AI's list. Click a rank or a prompt to read the full answer.";

/** The Prompt Rankings title, with the team's download of the crawl's answers beside it. */
function PromptRankingsTitle({ run, location }: { run: { id: string; date: string } | null; location: string }) {
  const href = (format: string) =>
    `/api/runs/${run!.id}/answers?format=${format}${location ? `&location=${encodeURIComponent(location)}` : ""}`;
  const link = "font-medium text-blue-700 hover:underline dark:text-blue-400";
  return (
    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">Prompt Rankings</h2>
      {run && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Download all answers from {run.date}:{" "}
          <a href={href("xlsx")} className={link}>
            Excel
          </a>{" "}
          ·{" "}
          <a href={href("csv")} className={link}>
            CSV
          </a>
        </p>
      )}
    </div>
  );
}

/** What the Prompt Rankings Change columns compare, for this view's data. */
function changeNote(data: DashboardData): string {
  const { promptChangeMode, changeStart, crawlSpan, trainingSkipped } = data;
  if (promptChangeMode === "period") return "Change is vs. the comparison period selected in the date picker.";
  if (promptChangeMode === "periodEmpty") return "No crawls fall in the selected Compare To period, so Change is blank.";
  const training = trainingSkipped
    ? " Training Data crawls (answers given without searching the web) aren't a starting point for Live Search, so Change skips them."
    : "";
  const rest =
    " An answer that leaves you out counts as one place below the last brand it names and always below your rank in the other crawl." +
    " Visibility, Top-3 Rate and Share of Voice Change also go platform by platform, from each platform's own first answer, and leave out a platform with only one answer so far." +
    training +
    ' Hover a Change for details, or pick a "Compare To" period in the date picker to compare periods instead.';
  if (changeStart) {
    const uncovered = changeStart.uncovered;
    return `Change is each prompt's most recent crawl (${changeStart.latest}) vs. the ${changeStart.label}, platform by platform, for ${andList(changeStart.platforms)}${uncovered.length ? `; ${andList(uncovered)} ${uncovered.length === 1 ? "wasn't" : "weren't"} part of the benchmark, so ${uncovered.length === 1 ? "its" : "their"} Change starts at ${uncovered.length === 1 ? "its" : "their"} first crawl` : ""}.${rest}`;
  }
  if (crawlSpan) {
    return `Change is each prompt's most recent crawl vs. its first crawl in this range (${crawlSpan.first} to ${crawlSpan.latest}).${rest}`;
  }
  return `Change needs at least two ${trainingSkipped ? "Live Search " : ""}crawls in this range.${training} Pick a "Compare To" period in the date picker to compare periods instead.`;
}

/**
 * The header over a visibility chart (with a location's name in the All locations view): the
 * figure for this view's filters and its most recent crawl. Compact since the "Where you stand"
 * strip above carries the headline figures (2026-12-07).
 */
function VisibilityCard({ data, platformFilter, title }: { data: DashboardData; platformFilter: string | undefined; title?: string }) {
  const { headlineVisibility, headlineCrawl, comparisonHeadlineVisibility, comparisonHeadlineDate, hasComparison } = data;
  const scoreDelta =
    hasComparison && comparisonHeadlineVisibility != null ? headlineVisibility - comparisonHeadlineVisibility : null;
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
      <div>
        {title && <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{title}</div>}
        <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Visibility over time</div>
      </div>
      <div className="text-right">
        <div className="flex items-baseline justify-end gap-2">
          <span className="text-lg font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">{headlineVisibility.toFixed(1)}%</span>
          {scoreDelta != null && (
            <span
              className={`text-sm font-medium tabular-nums ${
                scoreDelta > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : scoreDelta < 0
                    ? "text-red-600 dark:text-red-400"
                    : "text-zinc-400 dark:text-zinc-600"
              }`}
            >
              {scoreDelta > 0 ? "▲" : scoreDelta < 0 ? "▼" : "–"} {Math.abs(scoreDelta).toFixed(1)}pp vs.{" "}
              {comparisonHeadlineVisibility!.toFixed(1)}%{comparisonHeadlineDate ? ` (${comparisonHeadlineDate})` : ""}
            </span>
          )}
        </div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400">
          {headlineCrawl
            ? `Most recent crawl, ${headlineCrawl.date} · ${headlineCrawl.checks} check${headlineCrawl.checks === 1 ? "" : "s"}`
            : "No crawls in this range"}
          {platformFilter ? ` · ${PLATFORM_LABEL[platformFilter] ?? platformFilter} only` : ""}
        </div>
      </div>
    </div>
  );
}

// Prompt Rankings' percentage columns, each with its own Change (Top-3 Rate and
// Share of Voice got theirs 2026-11-23, at the user's request).
const PP_COLUMNS = ["Visibility", "Top-3 Rate", "Share of Voice"] as const;

/**
 * A "%" cell and its Change cell in percentage points: green up, red down, a
 * dash when it rounds to no change or there's nothing to compare. Hover = how
 * the Change was worked out.
 */
function PctWithChange({ pct, cell }: { pct: number | null; cell: ChangeCell }) {
  const pp = cell.change == null ? null : Math.round(cell.change);
  return (
    <>
      <td className="border-l border-zinc-100 px-1.5 py-2 text-right tabular-nums whitespace-nowrap dark:border-zinc-900">
        {pct != null ? `${pct.toFixed(0)}%` : "—"}
      </td>
      <td className="px-1.5 py-2 text-right tabular-nums whitespace-nowrap" title={cell.title ?? undefined}>
        {pp == null ? (
          <span className="text-zinc-300 dark:text-zinc-700">—</span>
        ) : (
          <span
            className={
              pp > 0 ? "text-emerald-600 dark:text-emerald-400" : pp < 0 ? "text-red-600 dark:text-red-400" : "text-zinc-400 dark:text-zinc-600"
            }
          >
            {pp > 0 ? `+${pp}pp` : pp < 0 ? `-${Math.abs(pp)}pp` : "–"}
          </span>
        )}
      </td>
    </>
  );
}

/** Prompt Rankings: a table per category, each platform with its own Rank and Change. A rank or a prompt opens the answer viewer. */
function PromptRankingTables({ data, where = null }: { data: DashboardData; where?: string | null }) {
  const { promptRankings, platformsAvailable, figureRun } = data;
  const requestFor = (p: PromptRankRow, platform: string): OpenRequest => ({
    prompt: p.text,
    where,
    date: figureRun?.date ?? null,
    platform,
    answers: platformsAvailable.map((pl) => {
      const cell = p.platforms[pl];
      return {
        platform: pl,
        label: PLATFORM_LABEL[pl] ?? pl,
        id: cell?.answerId ?? null,
        rank: cell?.avgRank != null ? Math.round(cell.avgRank) : null,
      };
    }),
  });
  if (promptRankings.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
        No completed runs in this range.
      </div>
    );
  }
  const promptGroups = new Map<string, PromptRankRow[]>();
  for (const p of promptRankings) {
    const list = promptGroups.get(p.category ?? "uncategorized") ?? [];
    list.push(p);
    promptGroups.set(p.category ?? "uncategorized", list);
  }
  return (
    <div className="space-y-6">
      {Array.from(promptGroups.entries()).map(([category, prompts]) => (
        <div key={category}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
            {CATEGORY_LABEL[category] ?? category}
          </h3>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  {/* Prompt column stays pinned while the platform columns scroll sideways (phones). */}
                  <th rowSpan={2} className={`${PROMPT_COL} bg-zinc-100 px-4 py-2 align-bottom font-medium dark:bg-zinc-900`}>
                    Prompt
                  </th>
                  {platformsAvailable.map((platform) => (
                    <th
                      key={platform}
                      colSpan={2}
                      className="border-l border-zinc-200 px-2 py-1 text-center font-medium whitespace-nowrap dark:border-zinc-800"
                    >
                      {PLATFORM_LABEL[platform] ?? platform}
                    </th>
                  ))}
                  {PP_COLUMNS.map((label) => (
                    <th
                      key={label}
                      colSpan={2}
                      className="border-l border-zinc-200 px-2 py-1 text-center font-medium whitespace-nowrap dark:border-zinc-800"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
                <tr>
                  {platformsAvailable.map((platform) => (
                    <Fragment key={platform}>
                      <th className="border-l border-zinc-200 px-1.5 py-1.5 text-right text-[10px] font-medium tabular-nums dark:border-zinc-800">
                        Rank
                      </th>
                      <th className="px-1.5 py-1.5 text-right text-[10px] font-medium tabular-nums">Change</th>
                    </Fragment>
                  ))}
                  {PP_COLUMNS.map((label) => (
                    <Fragment key={label}>
                      <th className="border-l border-zinc-200 px-1.5 py-1.5 text-right text-[10px] font-medium tabular-nums dark:border-zinc-800">
                        %
                      </th>
                      <th className="px-1.5 py-1.5 text-right text-[10px] font-medium tabular-nums">Change</th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {prompts.map((p) => (
                  <tr key={p.key} className="bg-white dark:bg-zinc-950">
                    <td className={`${PROMPT_COL} bg-white px-4 py-2 text-zinc-700 dark:bg-zinc-950 dark:text-zinc-300`}>
                      <AnswerButton
                        request={requestFor(p, platformsAvailable.find((pl) => p.platforms[pl]?.answerId) ?? platformsAvailable[0])}
                        title="Read the AI answers to this prompt"
                        className="-mx-1 px-1 text-left"
                      >
                        {p.text}
                      </AnswerButton>
                    </td>
                    {platformsAvailable.map((platform) => {
                      const cell = p.platforms[platform];
                      return (
                        <Fragment key={platform}>
                          <td className="border-l border-zinc-100 px-1.5 py-2 text-right tabular-nums whitespace-nowrap dark:border-zinc-900">
                            <AnswerButton
                              request={requestFor(p, platform)}
                              title={`Read ${PLATFORM_LABEL[platform] ?? platform}'s answer`}
                              className="-mx-1 px-1"
                            >
                              {cell?.avgRank != null ? cell.avgRank.toFixed(1) : "—"}
                            </AnswerButton>
                          </td>
                          <td className="px-1.5 py-2 text-right tabular-nums whitespace-nowrap" title={cell?.changeTitle ?? undefined}>
                            {cell?.movement == null ? (
                              <span className="text-zinc-300 dark:text-zinc-700">—</span>
                            ) : (
                              <span
                                className={
                                  cell.movement > 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : cell.movement < 0
                                      ? "text-red-600 dark:text-red-400"
                                      : "text-zinc-400 dark:text-zinc-600"
                                }
                              >
                                {cell.movement > 0 ? "+" : cell.movement < 0 ? "-" : "–"}
                                {cell.movement !== 0 ? Math.abs(cell.movement).toFixed(1) : ""}
                              </span>
                            )}
                          </td>
                        </Fragment>
                      );
                    })}
                    <PctWithChange pct={p.visibilityPct} cell={{ change: p.visibilityChange, title: p.visibilityChangeTitle }} />
                    <PctWithChange pct={p.top3Rate} cell={p.top3Change} />
                    <PctWithChange pct={p.shareOfVoicePct} cell={p.sovChange} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The Competitors table (compact: narrower cells, for a location's column in the All locations view). */
function CompetitorTable({
  data,
  platformFilter,
  limit,
  compact = false,
}: {
  data: DashboardData;
  platformFilter: string | undefined;
  limit: number;
  compact?: boolean;
}) {
  const { brandTable, hasComparison } = data;
  if (brandTable.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
        No completed runs in this range{platformFilter ? " for this platform" : ""}.
      </div>
    );
  }
  const cell = compact ? "px-2 py-2" : "px-4 py-3";
  const head = compact ? "px-2 py-2" : "px-4 py-2";
  const totalAppearances = brandTable.reduce((a, c) => a + c.appearances, 0);
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-sm">
        <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th className={`${head} font-medium`}>Rank</th>
            <th className={`${head} font-medium`}>Brand</th>
            <th className={`${head} font-medium tabular-nums`}>Position</th>
            <th className={`${head} font-medium tabular-nums`}>Visibility</th>
            <th className={`${head} font-medium tabular-nums`}>Share of Voice</th>
            {hasComparison && <th className={`${head} font-medium tabular-nums`}>Change</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
          {brandTable.slice(0, limit).map((b, i) => {
            const sov = totalAppearances ? (b.appearances / totalAppearances) * 100 : 0;
            return (
              <tr key={b.key} className={b.isClientBrand ? "bg-blue-50 dark:bg-blue-950/40" : "bg-white dark:bg-zinc-950"}>
                <td className={`${cell} tabular-nums text-zinc-500 dark:text-zinc-400`}>#{i + 1}</td>
                <td className={`${cell} font-medium text-zinc-900 dark:text-zinc-100`}>
                  {b.name}
                  {b.isClientBrand && (
                    <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                      You
                    </span>
                  )}
                </td>
                <td className={`${cell} tabular-nums`}>{b.avgPosition != null ? b.avgPosition.toFixed(1) : "—"}</td>
                <td className={`${cell} tabular-nums`}>{b.visibilityPct.toFixed(1)}%</td>
                <td className={`${cell} tabular-nums`}>{sov.toFixed(1)}%</td>
                {hasComparison && (
                  <td className={`${cell} tabular-nums`}>
                    {b.delta == null ? (
                      <span className="text-zinc-400 dark:text-zinc-600">—</span>
                    ) : (
                      <span
                        className={
                          b.delta > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : b.delta < 0
                              ? "text-red-600 dark:text-red-400"
                              : "text-zinc-400 dark:text-zinc-600"
                        }
                      >
                        {b.delta > 0 ? "▲" : b.delta < 0 ? "▼" : "–"} {Math.abs(b.delta).toFixed(1)}pp
                      </span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The imported benchmark's own competitor list (shown once, under everything else). */
function BenchmarkBaseline({ benchmarks }: { benchmarks: DashboardData["benchmarksInRange"] }) {
  if (benchmarks.length === 0) return null;
  return (
    <section className="mt-8">
      <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">
        Benchmark Competitor Baseline
      </h2>
      <InfoNote className="mb-3">
        Competitor standing as of the baseline date (shown on the Visibility chart above).
      </InfoNote>
      <div className="space-y-6">
        {benchmarks.map((snap) => (
          <div
            key={snap.id}
            className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900/40"
          >
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {snap.source} baseline — {snap.snapshotDate.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC", // snapshotDate is stored as a UTC-midnight date-only value; without
                  // pinning the display timezone, a browser/server behind UTC renders the day before.
                })}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                {snap.ownVisibilityPct != null && <span>Visibility: {snap.ownVisibilityPct}%</span>}
                {snap.ownPosition != null && <span>Position: {snap.ownPosition}</span>}
                {snap.ownSentiment != null && <span>Sentiment: {snap.ownSentiment}/100</span>}
              </div>
            </div>

            {snap.competitors.length > 0 && (
              <div className="overflow-x-auto rounded-md border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Brand</th>
                      <th className="px-3 py-1.5 font-medium tabular-nums">Position</th>
                      <th className="px-3 py-1.5 font-medium tabular-nums">Visibility</th>
                      <th className="px-3 py-1.5 font-medium tabular-nums">Sentiment</th>
                      <th className="px-3 py-1.5 font-medium tabular-nums">Share of Voice</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {snap.competitors.map((c) => (
                      <tr key={c.id} className="bg-white dark:bg-zinc-950">
                        <td className="px-3 py-1.5 font-medium text-zinc-900 dark:text-zinc-100">{c.name}</td>
                        <td className="px-3 py-1.5 tabular-nums">{c.position ?? "—"}</td>
                        <td className="px-3 py-1.5 tabular-nums">{c.visibilityPct != null ? `${c.visibilityPct}%` : "—"}</td>
                        <td className="px-3 py-1.5 tabular-nums">{c.sentiment ?? "—"}</td>
                        <td className="px-3 py-1.5 tabular-nums">{c.shareOfVoicePct != null ? `${c.shareOfVoicePct}%` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {snap.sourceNote && <p className="mt-2 text-[11px] text-zinc-400 dark:text-zinc-600">{snap.sourceNote}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
