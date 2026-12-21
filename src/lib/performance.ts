import { prisma } from "@/lib/prisma";
import { NOT_SAMPLE } from "@/lib/sample-client";
import { isLiveSearchModel, siteDomain, summarizeCitations } from "@/lib/citations";
import { benchmarkPromptFigures, scoreMetrics, type ScoreMetrics } from "@/lib/monthly-report";

// The Performance page (team only): where every active campaign stands, from its latest
// Live Search, against where it started, plus averages across all of them (the user's
// request, 2026-11-30). Scores use the reports' own formulas (scoreMetrics,
// benchmarkPromptFigures) and citations the Citations tab's (summarizeCitations); "start" is
// the comparison reports use by default: the client's first imported benchmark (its ISA),
// else its first Live Search.

export interface CampaignCitations {
  answers: number; // answers in the latest Live Search
  citing: number; // answers citing the client's site (a source on it, or its address in the text)
  pct: number;
  ownPages: number; // different pages of the client's site among the sources
  // At the start: the benchmark's own figure, or the first Live Search's. A start benchmark that didn't
  // measure it counts as 0 (the user's call, 2026-12-07, for AKIC, Peerless VR, Scottsdale Mint, Vision
  // Care Direct and Yellowbrick; the reports' rule too, zeroFillBenchmark): startAssumedZero.
  startPct: number | null;
  startAssumedZero: boolean;
}

/**
 * A tile's change since the start: the mean start and the mean now over the campaigns that
 * have both (so now - start = changePts), and how many those are. Campaigns with no start
 * figure are left out (citing: a start benchmark that didn't measure it counts as 0, see
 * CampaignCitations.startPct).
 */
export interface SinceStart {
  start: number | null;
  now: number | null;
  changePts: number | null;
  n: number;
}

export interface CampaignSnapshot {
  id: string;
  name: string;
  prompts: number; // tracked now
  latest: (ScoreMetrics & { date: Date }) | null; // the latest Live Search; null = none yet
  start: { visibilityPct: number; date: Date; label: string } | null;
  changePts: number | null; // latest visibility minus start, percentage points
  startTop3: number | null; // top 3 at the start (a benchmark's stated or worked-out figure), when known
  citations: CampaignCitations | null; // null = no Live Search, or one from before citations were saved
}

/** One month of a tile's trend line: the average across the campaigns with a figure by then. */
export interface TrendPoint {
  key: string; // "2026-11"
  label: string; // "Nov 2026"
  value: number | null; // null = no campaign had a figure yet
  n: number; // campaigns averaged
}

export interface PerformanceData {
  campaigns: CampaignSnapshot[];
  averages: {
    visibilityNow: number | null; // mean over campaigns with a Live Search
    visibilityStart: number | null; // mean start, over campaigns with both a start and a Live Search
    changePts: number | null; // mean change, same campaigns
    top3Pct: number | null;
    withLive: number;
    withChange: number;
    up: number; // campaigns whose visibility is above their start
    citingPct: number | null; // mean share of answers citing the client's site
    ownPages: number; // client pages cited, all campaigns together
    withCitations: number;
    // Each tile's change since the start (the user's request, 2026-12-07: since the campaigns began, not monthly).
    sinceStart: { visibility: SinceStart; top3: SinceStart; citing: SinceStart };
  };
  // The tiles' figures month by month over the last TREND_MONTHS months (this one included): each
  // campaign counts with its latest figure by the end of the month, from its benchmarks, update
  // points and Live Searches, so this month's point is the tile. Same campaigns as the tiles.
  trends: { visibility: TrendPoint[]; change: TrendPoint[]; top3: TrendPoint[]; citing: TrendPoint[] };
}

/** How many months each tile's trend line covers, this one included (the user's call, 2026-11-30: 6, was 12). */
export const TREND_MONTHS = 6;

/** The page's and the exports' order: highest visibility first, campaigns without a Live Search yet at the end. */
export const byVisibility = (campaigns: CampaignSnapshot[]) =>
  [...campaigns].sort((x, y) => (y.latest?.visibilityPct ?? -1) - (x.latest?.visibilityPct ?? -1));

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, c) => a + c, 0) / xs.length : null);

/** A campaign's figures at one moment: a benchmark or a Live Search. */
interface Point {
  date: Date;
  visibility: number;
  top3: number | null;
  citing: number | null;
}

export async function performanceData(): Promise<PerformanceData> {
  const clients = await prisma.client.findMany({
    where: { archivedAt: null, ...NOT_SAMPLE },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      domain: true,
      benchmarkSnapshots: {
        where: { ownVisibilityPct: { not: null } },
        orderBy: { snapshotDate: "asc" },
        select: {
          source: true,
          snapshotDate: true,
          ownVisibilityPct: true,
          ownTop3Pct: true,
          ownRank1Count: true,
          ownSiteCitedPct: true,
          prompts: { select: { platform: true, position: true, visibilityPct: true } },
        },
      },
      promptSets: {
        where: { prompts: { some: {} } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { _count: { select: { prompts: true } } },
      },
    },
  });
  const ids = clients.map((c) => c.id);

  // Each client's Live Searches, oldest first: a run is Live Search when its answers came
  // from the Live Search models (failed calls, with empty text, don't count).
  const runs = await prisma.run.findMany({
    where: { clientId: { in: ids }, status: "COMPLETE" },
    orderBy: { startedAt: "asc" },
    select: {
      id: true,
      clientId: true,
      startedAt: true,
      rawResponses: { where: { responseText: { not: "" } }, select: { modelId: true }, take: 1 },
    },
  });
  const liveRuns = new Map<string, { id: string; startedAt: Date }[]>();
  for (const run of runs) {
    if (!run.rawResponses.length || !isLiveSearchModel(run.rawResponses[0].modelId)) continue;
    liveRuns.set(run.clientId, [...(liveRuns.get(run.clientId) ?? []), run]);
  }
  const answers = await prisma.rawResponse.findMany({
    where: { runId: { in: [...liveRuns.values()].flat().map((r) => r.id) }, responseText: { not: "" } },
    select: {
      runId: true,
      platform: true,
      responseText: true,
      prompt: { select: { text: true, category: true } },
      citations: { select: { url: true, title: true, domain: true } },
      parsedResult: { select: { clientBrandMentioned: true, clientBrandRank: true, sentiment: true } },
    },
  });
  const byRun = new Map<string, typeof answers>();
  for (const a of answers) byRun.set(a.runId, [...(byRun.get(a.runId) ?? []), a]);
  const score = (runId: string) => scoreMetrics(byRun.get(runId) ?? []);
  // Citations in one Live Search, counted as on the Citations tab. A run where no answer
  // cited anything is from before citations were saved (citationTrackedRuns): null.
  const citationsOf = (runId: string, domain: string | null) => {
    const runAnswers = byRun.get(runId) ?? [];
    if (!runAnswers.some((a) => a.citations.length > 0)) return null;
    return summarizeCitations(
      runAnswers.map((a) => ({
        platform: a.platform,
        promptText: a.prompt.text,
        promptCategory: a.prompt.category,
        citations: a.citations,
        responseText: a.responseText,
      })),
      siteDomain(domain),
    );
  };

  const pointsOf = new Map<string, Point[]>();
  const campaigns: CampaignSnapshot[] = clients.map((c) => {
    const lives = liveRuns.get(c.id) ?? [];
    const latestRun = lives.at(-1);
    const firstRun = lives[0];
    const latest = latestRun ? { ...score(latestRun.id), date: latestRun.startedAt } : null;
    const bench = c.benchmarkSnapshots[0];
    const start = bench
      ? { visibilityPct: bench.ownVisibilityPct!, date: bench.snapshotDate, label: `${bench.source} benchmark` }
      : firstRun && firstRun.id !== latestRun?.id
        ? { visibilityPct: score(firstRun.id).visibilityPct, date: firstRun.startedAt, label: "First Live Search" }
        : null;

    const points: Point[] = [
      ...c.benchmarkSnapshots.map((b) => ({
        date: b.snapshotDate,
        visibility: b.ownVisibilityPct!,
        top3: benchmarkPromptFigures(b.ownVisibilityPct, b.prompts, { rank1Count: b.ownRank1Count, top3Pct: b.ownTop3Pct }).top3Pct,
        citing: b.ownSiteCitedPct,
      })),
      ...lives.map((r) => {
        const m = score(r.id);
        return { date: r.startedAt, visibility: m.visibilityPct, top3: m.top3Pct, citing: citationsOf(r.id, c.domain)?.ownSitePct ?? null };
      }),
    ].sort((x, y) => x.date.getTime() - y.date.getTime());
    pointsOf.set(c.id, points);

    const summary = latestRun ? citationsOf(latestRun.id, c.domain) : null;
    const startTop3 = bench
      ? benchmarkPromptFigures(bench.ownVisibilityPct, bench.prompts, { rank1Count: bench.ownRank1Count, top3Pct: bench.ownTop3Pct }).top3Pct
      : start
        ? score(firstRun!.id).top3Pct
        : null;
    const startCiting = bench ? (bench.ownSiteCitedPct ?? 0) : start ? (citationsOf(firstRun!.id, c.domain)?.ownSitePct ?? null) : null;
    return {
      id: c.id,
      name: c.name,
      prompts: c.promptSets[0]?._count.prompts ?? 0,
      latest,
      start,
      changePts: latest && start ? latest.visibilityPct - start.visibilityPct : null,
      startTop3,
      citations: summary && {
        answers: summary.answers,
        citing: summary.answersCitingOwnSite,
        pct: summary.ownSitePct,
        ownPages: summary.pages.filter((p) => p.isOwn).length,
        startPct: startCiting,
        startAssumedZero: !!bench && bench.ownSiteCitedPct == null,
      },
    };
  });

  const live = campaigns.filter((c) => c.latest);
  const both = live.filter((c) => c.changePts != null);
  const cited = campaigns.filter((c) => c.citations);

  // Trend lines: the last TREND_MONTHS calendar months, this one included, in UTC.
  const now = new Date();
  const trends: PerformanceData["trends"] = { visibility: [], change: [], top3: [], citing: [] };
  for (let i = TREND_MONTHS - 1; i >= 0; i--) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const cutoff = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)).getTime();
    const key = month.toISOString().slice(0, 7);
    const label = month.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    const vis: number[] = [], chg: number[] = [], top: number[] = [], cit: number[] = [];
    for (const c of live) {
      const pts = (pointsOf.get(c.id) ?? []).filter((p) => p.date.getTime() < cutoff);
      if (!pts.length) continue;
      const last = pts.at(-1)!;
      vis.push(last.visibility);
      if (c.start && c.start.date.getTime() < cutoff) chg.push(last.visibility - c.start.visibilityPct);
      const t = pts.filter((p) => p.top3 != null).at(-1);
      if (t) top.push(t.top3!);
      const ci = pts.filter((p) => p.citing != null).at(-1);
      if (ci) cit.push(ci.citing!);
    }
    const add = (list: TrendPoint[], xs: number[]) => list.push({ key, label, value: mean(xs), n: xs.length });
    add(trends.visibility, vis);
    add(trends.change, chg);
    add(trends.top3, top);
    add(trends.citing, cit);
  }

  const sinceStart = (pairs: [number | null, number][]): SinceStart => {
    const known = pairs.filter((x): x is [number, number] => x[0] != null);
    const start = mean(known.map(([s]) => s));
    const now = mean(known.map(([, n]) => n));
    return { start, now, changePts: start != null && now != null ? now - start : null, n: known.length };
  };

  return {
    campaigns,
    averages: {
      visibilityNow: mean(live.map((c) => c.latest!.visibilityPct)),
      visibilityStart: mean(both.map((c) => c.start!.visibilityPct)),
      changePts: mean(both.map((c) => c.changePts!)),
      top3Pct: mean(live.map((c) => c.latest!.top3Pct)),
      withLive: live.length,
      withChange: both.length,
      up: both.filter((c) => c.changePts! > 0).length,
      citingPct: mean(cited.map((c) => c.citations!.pct)),
      ownPages: cited.reduce((a, c) => a + c.citations!.ownPages, 0),
      withCitations: cited.length,
      sinceStart: {
        visibility: sinceStart(live.map((c) => [c.start?.visibilityPct ?? null, c.latest!.visibilityPct])),
        top3: sinceStart(live.map((c) => [c.startTop3, c.latest!.top3Pct])),
        citing: sinceStart(cited.map((c) => [c.citations!.startPct, c.citations!.pct])),
      },
    },
    trends,
  };
}
