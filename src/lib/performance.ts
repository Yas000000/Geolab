import { prisma } from "@/lib/prisma";
import { isLiveSearchModel, siteDomain, summarizeCitations } from "@/lib/citations";
import { scoreMetrics, type ScoreMetrics } from "@/lib/monthly-report";

// The Performance page (team only): where every active campaign stands, from its latest
// Live Search, against where it started, plus averages across all of them (the user's
// request, 2026-11-30). Scores use the reports' own formulas (scoreMetrics) and citations
// the Citations tab's (summarizeCitations); "start" is the comparison reports use by
// default: the client's first imported benchmark (its ISA), else its first Live Search.

export interface CampaignCitations {
  answers: number; // answers in the latest Live Search
  citing: number; // answers citing the client's site (a source on it, or its address in the text)
  pct: number;
  ownPages: number; // different pages of the client's site among the sources
  startPct: number | null; // the start benchmark's own figure, when it has one
}

export interface CampaignSnapshot {
  id: string;
  name: string;
  prompts: number; // tracked now
  latest: (ScoreMetrics & { date: Date }) | null; // the latest Live Search; null = none yet
  start: { visibilityPct: number; date: Date; label: string } | null;
  changePts: number | null; // latest visibility minus start, percentage points
  citations: CampaignCitations | null; // null = no Live Search, or one from before citations were saved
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
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, c) => a + c, 0) / xs.length : null);

export async function performanceData(): Promise<PerformanceData> {
  const clients = await prisma.client.findMany({
    where: { archivedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      domain: true,
      benchmarkSnapshots: {
        where: { ownVisibilityPct: { not: null } },
        orderBy: { snapshotDate: "asc" },
        take: 1,
        select: { source: true, snapshotDate: true, ownVisibilityPct: true, ownSiteCitedPct: true },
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

  // Each client's first and latest Live Search: a run is Live Search when its answers
  // came from the Live Search models (failed calls, with empty text, don't count).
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
  const firstLive = new Map<string, { id: string; startedAt: Date }>();
  const latestLive = new Map<string, { id: string; startedAt: Date }>();
  for (const run of runs) {
    if (!run.rawResponses.length || !isLiveSearchModel(run.rawResponses[0].modelId)) continue;
    if (!firstLive.has(run.clientId)) firstLive.set(run.clientId, run);
    latestLive.set(run.clientId, run);
  }
  const scoredRunIds = [...new Set([...latestLive.values(), ...firstLive.values()].map((r) => r.id))];
  const answers = await prisma.rawResponse.findMany({
    where: { runId: { in: scoredRunIds }, responseText: { not: "" } },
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

  const campaigns: CampaignSnapshot[] = clients.map((c) => {
    const latestRun = latestLive.get(c.id);
    const latest = latestRun ? { ...score(latestRun.id), date: latestRun.startedAt } : null;
    const bench = c.benchmarkSnapshots[0];
    const firstRun = firstLive.get(c.id);
    const start = bench
      ? { visibilityPct: bench.ownVisibilityPct!, date: bench.snapshotDate, label: `${bench.source} benchmark` }
      : firstRun && firstRun.id !== latestRun?.id
        ? { visibilityPct: score(firstRun.id).visibilityPct, date: firstRun.startedAt, label: "First Live Search" }
        : null;

    // Citations in the latest Live Search, counted as on the Citations tab. A run where no
    // answer cited anything is from before citations were saved (citationTrackedRuns).
    let citations: CampaignCitations | null = null;
    const runAnswers = latestRun ? (byRun.get(latestRun.id) ?? []) : [];
    if (runAnswers.some((a) => a.citations.length > 0)) {
      const summary = summarizeCitations(
        runAnswers.map((a) => ({
          platform: a.platform,
          promptText: a.prompt.text,
          promptCategory: a.prompt.category,
          citations: a.citations,
          responseText: a.responseText,
        })),
        siteDomain(c.domain),
      );
      citations = {
        answers: summary.answers,
        citing: summary.answersCitingOwnSite,
        pct: summary.ownSitePct,
        ownPages: summary.pages.filter((p) => p.isOwn).length,
        startPct: bench?.ownSiteCitedPct ?? null,
      };
    }

    return {
      id: c.id,
      name: c.name,
      prompts: c.promptSets[0]?._count.prompts ?? 0,
      latest,
      start,
      changePts: latest && start ? latest.visibilityPct - start.visibilityPct : null,
      citations,
    };
  });

  const live = campaigns.filter((c) => c.latest);
  const both = live.filter((c) => c.changePts != null);
  const cited = campaigns.filter((c) => c.citations);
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
    },
  };
}
