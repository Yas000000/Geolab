import { prisma } from "@/lib/prisma";
import { RunStatus, SerpEngine } from "@/generated/prisma/client";
import { isLiveSearchModel } from "@/lib/citations";
import { competitorStats, type CompetitorStat } from "@/lib/competitor-table";
import { promptKey } from "@/lib/parse-prompts";
import { daysLabel, isoDay, periodBounds, type ReportPeriod } from "@/lib/report-period";
import { engineSummary, organicSummary, type EngineSummary, type OrganicSummary, type SerpCell, type SerpRow } from "@/lib/serp-results";
import { getTrackedPromptSet } from "@/lib/tracked-prompts";

/**
 * Two report sections added at the user's request (2026-12-15), saved with each new report so
 * reports already sent stay as they were:
 * - Google AI Overviews and Bing Copilot: the Google & Bing tab's figures for the report period,
 *   from the same summary helpers as the tab (serp-results.ts);
 * - charts like the Dashboard's: visibility over time (each Live Search up to the period's end)
 *   and share of voice (the period, the Competitors table's own figures).
 * Both follow the report's location: one location's answers, "none" for answers with no
 * location, or every answer (undefined).
 */

// ── Google AI Overviews and Bing Copilot ───────────────────────────────────

export interface SerpFigures {
  aio: EngineSummary;
  copilot: EngineSummary;
  organic: OrganicSummary;
}

/** A prompt's best result in the period: a rank when it mentioned the client, else why not. */
export type SerpPromptCell = number | "notMentioned" | "notShown" | "n/a";

export interface SerpPromptRow {
  text: string;
  aio: SerpPromptCell;
  copilot: SerpPromptCell;
  organic: number | "notOnPage1" | "n/a"; // the client's site's best page-1 position
}

export interface SerpSection {
  checkDays: string[]; // the days of the period's checks, "YYYY-MM-DD"
  // What it's compared with: the comparison period's checks (Compare With a period), else the
  // client's first check before the period (Compare With a benchmark or the first crawl, which
  // came before Google and Bing were tracked). Null: nothing to compare with.
  compare: { kind: "period" | "firstCheck"; label: string; phrase: string } | null;
  current: SerpFigures;
  previous: SerpFigures | null;
  prompts: SerpPromptRow[];
}

type CompareFor = { kind: string; label: string; period: ReportPeriod | null };

const locationWhere = (locationKey: string | undefined) =>
  locationKey === undefined ? {} : { locationId: locationKey === "none" ? null : locationKey };

async function checksIn(clientId: string, p: { start: string; end: string }) {
  const b = periodBounds(p);
  return prisma.serpCheck.findMany({
    where: { clientId, status: RunStatus.COMPLETE, startedAt: { gte: b.start, lt: b.end } },
    orderBy: { startedAt: "asc" },
    select: { id: true, startedAt: true },
  });
}

async function answersOf(checkIds: string[], locationKey: string | undefined) {
  if (!checkIds.length) return [];
  return prisma.serpAnswer.findMany({
    where: { checkId: { in: checkIds }, ...locationWhere(locationKey) },
    select: {
      checkId: true,
      promptText: true,
      promptKey: true,
      engine: true,
      shown: true,
      error: true,
      named: true,
      mentioned: true,
      rank: true,
      citedAt: true,
      organic: true,
      organicRank: true,
    },
  });
}
type Answer = Awaited<ReturnType<typeof answersOf>>[number];

/** Every answer as a row of the tab's shape, so the tab's own summary helpers count them. */
function asRows(answers: Answer[]): SerpRow[] {
  const rows = new Map<string, SerpRow>();
  for (const a of answers) {
    const key = `${a.checkId}|${a.promptKey}`;
    const row = rows.get(key) ?? { key, text: a.promptText, cells: {}, earlier: [] };
    rows.set(key, row);
    const cell: SerpCell = {
      shown: a.shown,
      error: a.error,
      named: a.named,
      mentioned: a.mentioned,
      rank: a.rank,
      citedAt: a.citedAt,
      brands: [],
      sources: [],
      text: "",
      organic: Array.isArray(a.organic) ? [] : null, // only whether it was collected matters here
      organicRank: a.organicRank,
    };
    row.cells[a.engine] = cell;
  }
  return [...rows.values()];
}

function figures(answers: Answer[]): SerpFigures {
  const rows = asRows(answers);
  return {
    aio: engineSummary(rows, SerpEngine.GOOGLE_AI_OVERVIEW),
    copilot: engineSummary(rows, SerpEngine.BING_COPILOT),
    organic: organicSummary(rows),
  };
}

/** One engine's best result for a prompt across the period's checks. */
function bestCell(cells: Answer[]): SerpPromptCell {
  const ok = cells.filter((c) => !c.error);
  if (!ok.length) return "n/a";
  const ranks = ok.filter((c) => c.mentioned).map((c) => c.rank ?? 1);
  if (ranks.length) return Math.min(...ranks);
  return ok.some((c) => c.shown) ? "notMentioned" : "notShown";
}

function bestOrganic(cells: Answer[]): SerpPromptRow["organic"] {
  const collected = cells.filter((c) => Array.isArray(c.organic));
  if (!collected.length) return "n/a";
  const ranks = collected.map((c) => c.organicRank).filter((r): r is number => r != null);
  return ranks.length ? Math.min(...ranks) : "notOnPage1";
}

export async function serpSection(
  clientId: string,
  period: ReportPeriod,
  compare: CompareFor,
  locationKey: string | undefined,
): Promise<SerpSection | null> {
  const checks = await checksIn(clientId, period);
  const answers = await answersOf(checks.map((c) => c.id), locationKey);
  if (!answers.length) return null;

  // The comparison's checks.
  let prevChecks: { id: string; startedAt: Date }[] = [];
  let compareInfo: SerpSection["compare"] = null;
  if (compare.kind === "previous" || compare.kind === "custom") {
    if (compare.period) {
      prevChecks = await checksIn(clientId, compare.period);
      compareInfo = { kind: "period", label: compare.label, phrase: compare.label };
    }
  } else {
    const first = await prisma.serpCheck.findFirst({
      where: { clientId, status: RunStatus.COMPLETE, startedAt: { lt: periodBounds(period).start } },
      orderBy: { startedAt: "asc" },
      select: { id: true, startedAt: true },
    });
    if (first) {
      prevChecks = [first];
      const day = daysLabel([isoDay(first.startedAt)]);
      compareInfo = { kind: "firstCheck", label: "First Check", phrase: `the first Google and Bing check (${day})` };
    }
  }
  const prevAnswers = await answersOf(prevChecks.map((c) => c.id), locationKey);

  // Each prompt's best result in the period, in the tracked list's order (as on the tab).
  const byPrompt = new Map<string, { text: string; cells: Answer[] }>();
  const checkOrder = new Map(checks.map((c, i) => [c.id, i]));
  for (const a of [...answers].sort((x, y) => (checkOrder.get(x.checkId) ?? 0) - (checkOrder.get(y.checkId) ?? 0))) {
    const e = byPrompt.get(a.promptKey) ?? { text: a.promptText, cells: [] };
    e.text = a.promptText; // the latest check's wording
    e.cells.push(a);
    byPrompt.set(a.promptKey, e);
  }
  const tracked = await getTrackedPromptSet(clientId);
  const order = new Map((tracked?.prompts ?? []).map((p, i) => [promptKey(p.text), i]));
  const prompts = [...byPrompt.entries()]
    .sort(([ka, a], [kb, b]) => (order.get(ka) ?? 1e6) - (order.get(kb) ?? 1e6) || a.text.localeCompare(b.text))
    .map(([, e]) => ({
      text: e.text,
      aio: bestCell(e.cells.filter((c) => c.engine === SerpEngine.GOOGLE_AI_OVERVIEW)),
      copilot: bestCell(e.cells.filter((c) => c.engine === SerpEngine.BING_COPILOT)),
      organic: bestOrganic(e.cells.filter((c) => c.engine === SerpEngine.GOOGLE_AI_OVERVIEW)),
    }));

  const used = new Set(answers.map((a) => a.checkId));
  return {
    checkDays: [...new Set(checks.filter((c) => used.has(c.id)).map((c) => isoDay(c.startedAt)))],
    compare: prevAnswers.length ? compareInfo : null,
    current: figures(answers),
    previous: prevAnswers.length ? figures(prevAnswers) : null,
    prompts,
  };
}

// ── Charts ────────────────────────────────────────────────────────────────

export interface ReportTrendSeries {
  key: string;
  name: string;
  isClientBrand: boolean;
  values: (number | null)[]; // visibility % per Live Search; null = a competitor not named in that one
}

export interface ReportCharts {
  // The brands given a color, client first, then its three most mentioned competitors in the
  // period (the Competitors table's top three), so a brand has the same color in both charts.
  colorKeys: string[];
  colorNames: string[];
  // Each Live Search up to the end of the period (the Dashboard's rule), and the starting point
  // when the report compares with an imported benchmark. Null: fewer than two Live Searches, or no
  // Live Search in the period.
  trend: { dates: string[]; series: ReportTrendSeries[]; start: { date: string; value: number; label: string } | null } | null;
  // Share of voice in the period, from the same figures as the Competitors table.
  sov: { key: string; name: string; isClientBrand: boolean; pct: number }[];
}

type StatAnswer = Parameters<typeof competitorStats>[0][number];

export async function reportCharts(
  clientId: string,
  period: ReportPeriod,
  locationKey: string | undefined,
  periodAnswers: StatAnswer[],
  ownBrand: { key: string; name: string } | null,
  clientName: string,
  start: { date: string; value: number; label: string } | null,
): Promise<ReportCharts | null> {
  if (!periodAnswers.length) return null;
  const stats = competitorStats(periodAnswers, ownBrand);
  const clientStat: CompetitorStat | null = stats.find((s) => s.isClientBrand) ?? null;
  const clientKey = clientStat?.key ?? ownBrand?.key ?? "client";
  const clientLabel = clientStat?.name ?? ownBrand?.name ?? clientName;
  const top = stats.filter((s) => !s.isClientBrand).slice(0, 3); // by mentions, as the table ranks them
  const colorKeys = [clientKey, ...top.map((s) => s.key)];
  const colorNames = [clientLabel, ...top.map((s) => s.name)];

  // Share of voice: the client, those three, then every other brand together.
  const shown = [{ key: clientKey, name: clientLabel, isClientBrand: true, pct: clientStat?.sharePct ?? 0 }, ...top.map((s) => ({ key: s.key, name: s.name, isClientBrand: false, pct: s.sharePct }))];
  const other = Math.max(0, 100 - shown.reduce((a, s) => a + s.pct, 0));
  const sov = [...shown, ...(other > 0.05 ? [{ key: "other", name: "Every other brand", isClientBrand: false, pct: other }] : [])];

  // Visibility over time: each Live Search up to the period's end, this location's answers.
  const end = periodBounds(period).end;
  const runs = await prisma.run.findMany({
    where: { clientId, status: RunStatus.COMPLETE, startedAt: { lt: end } },
    orderBy: { startedAt: "asc" },
    select: { id: true, startedAt: true, rawResponses: { where: { responseText: { not: "" } }, select: { modelId: true }, take: 1 } },
  });
  const live = runs.filter((r) => r.rawResponses.length && isLiveSearchModel(r.rawResponses[0].modelId));
  const answers = live.length
    ? await prisma.rawResponse.findMany({
        where: { runId: { in: live.map((r) => r.id) }, responseText: { not: "" }, ...locationWhere(locationKey) },
        select: {
          runId: true,
          parsedResult: {
            select: {
              clientBrandMentioned: true,
              clientBrandRank: true,
              mentions: { select: { position: true, rawLabel: true, brand: { select: { id: true, name: true, isClientBrand: true } } } },
            },
          },
        },
      })
    : [];
  const byRun = new Map<string, typeof answers>();
  for (const a of answers) byRun.set(a.runId, [...(byRun.get(a.runId) ?? []), a]);
  const shownRuns = live.filter((r) => byRun.has(r.id));
  const perRun = shownRuns.map((r) => new Map(competitorStats(byRun.get(r.id)!, ownBrand).map((s) => [s.key, s.visibilityPct])));
  const series: ReportTrendSeries[] = [
    { key: clientKey, name: clientLabel, isClientBrand: true, values: perRun.map((m) => m.get(clientKey) ?? 0) },
    ...top.map((s) => ({ key: s.key, name: s.name, isClientBrand: false, values: perRun.map((m) => m.get(s.key) ?? null) })),
  ];
  const inPeriod = shownRuns.some((r) => r.startedAt >= periodBounds(period).start);
  // At least two Live Searches: with one, the competitors are lone dots and there's no trend to read.
  const trend = inPeriod && shownRuns.length >= 2 ? { dates: shownRuns.map((r) => isoDay(r.startedAt)), series, start } : null;

  return { colorKeys, colorNames, trend, sov };
}
