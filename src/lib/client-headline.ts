import { prisma } from "@/lib/prisma";
import { isLiveSearchModel, siteDomain, summarizeCitations } from "@/lib/citations";
import { benchmarkPromptFigures, scoreMetrics } from "@/lib/monthly-report";
import { competitorStats, nameKeys } from "@/lib/competitor-table";
import { Platform } from "@/generated/prisma/client";

// The headline strip at the top of every client tab ("Where you stand", the user's request,
// 2026-12-07, item 1 of the GUI plan in Documents\GEO Portal GUI Research): five figures
// from the client's latest Live Search, each with its change since the start of the campaign
// (only that: the user took out the change since the previous Live Search, 2026-12-07), plus
// where the client ranks among the brands the answers name. Each figure uses the formula the
// rest of the portal already uses:
//   Visibility        answers naming the client (its site counts) / answers   (scoreMetrics, as Performance)
//   Top 3             answers ranking the client in the top three / answers   (scoreMetrics, as Performance)
//   Average position  the client's rank when named                            (scoreMetrics, as the reports)
//   Share of voice    the client's brand mentions / all brands' mentions      (competitorStats, the Competitors table)
//   Citing your site  answers citing the client's site / answers              (summarizeCitations, the Citations tab)
// The start is the client's first imported benchmark (its ISA), else its first Live Search,
// as on the Performance page; a benchmark that didn't measure citing counts as 0 there (the
// user's call, 2026-12-07). Locations are never blended (the user's rule, 2026-11-18): one
// group per location, the same benchmark starting each.
// With a platform picked above the box (GEO Rankings and Citations, the user's request,
// 2026-12-15): every figure counts that platform's answers only, from the latest Live Search
// that has them. Its start is the benchmark's own figures for that platform (each platform
// against its own, the user's rule, 2026-11-18): visibility, top 3 and average position from
// the benchmark's rows for it. Share of voice and citing were only measured for all platforms
// together, and a platform the benchmark didn't cover (AI Overview and Copilot, or every
// platform when it has one combined figure) has none: "Not measured at start".

export type HeadlineMetricKey = "visibility" | "top3" | "position" | "sov" | "citing";

export interface HeadlineMetric {
  now: number | null;
  // Percentage points for the % figures; for position, places moved up (+ = better, a lower rank).
  sinceStart: number | null;
}

export interface HeadlineGroup {
  key: string; // a location id, "none" (answers with no location), or "" (a client without locations)
  label: string | null; // the location's name; null for a client without locations
  date: Date; // the latest Live Search with answers here
  answers: number;
  start: { date: Date; fromBenchmark: boolean; source: string } | null;
  metrics: Record<HeadlineMetricKey, HeadlineMetric>;
  // Where the client ranks among the brands the latest answers name, by how often each is named
  // (the Competitors table's order). rank null = not named at all.
  standing: { rank: number | null; brands: number; above: string[]; below: string[]; top: string[] };
}

const answerSelect = {
  id: true,
  runId: true,
  locationId: true,
  platform: true,
  prompt: { select: { text: true, category: true } },
  citations: { select: { url: true, title: true, domain: true } },
  parsedResult: {
    select: {
      clientBrandMentioned: true,
      clientBrandRank: true,
      sentiment: true,
      mentions: { select: { position: true, rawLabel: true, brand: { select: { id: true, name: true, isClientBrand: true } } } },
    },
  },
} as const;

interface Figures {
  visibility: number;
  top3: number;
  position: number | null;
  sov: number;
  citing: number | null; // null = a run from before citations were saved
}

/**
 * `location`: the Location dropdown's value ("" = all locations, a location id, or "none").
 * Returns one group per location shown, in the client's location order; [] when the client
 * has no Live Search yet.
 */
export async function clientHeadline(clientId: string, location: string, platformParam?: string): Promise<HeadlineGroup[]> {
  // Only a real platform filters (a stray value in the address shows every platform).
  const platform = platformParam && (Object.values(Platform) as string[]).includes(platformParam) ? (platformParam as Platform) : null;
  const [client, runs] = await Promise.all([
    prisma.client.findUnique({
      where: { id: clientId },
      select: {
        name: true,
        domain: true,
        otherNames: true,
        locations: { orderBy: { position: "asc" }, select: { id: true, label: true } },
        brands: { where: { isClientBrand: true }, select: { id: true, name: true }, take: 1 },
        benchmarkSnapshots: {
          where: { ownVisibilityPct: { not: null } },
          orderBy: { snapshotDate: "asc" },
          take: 1,
          select: {
            source: true,
            snapshotDate: true,
            ownVisibilityPct: true,
            ownPosition: true,
            ownTop3Pct: true,
            ownRank1Count: true,
            ownSiteCitedPct: true,
            prompts: { select: { platform: true, position: true, visibilityPct: true } },
            competitors: { select: { name: true, shareOfVoicePct: true } },
          },
        },
      },
    }),
    // Live Search runs, oldest first: a completed run whose answers came from the Live Search
    // models (empty text = a failed call, not an answer).
    prisma.run.findMany({
      where: { clientId, status: "COMPLETE" },
      orderBy: { startedAt: "asc" },
      select: { id: true, startedAt: true, rawResponses: { where: { responseText: { not: "" } }, select: { modelId: true }, take: 1 } },
    }),
  ]);
  if (!client) return [];
  const live = runs.filter((r) => r.rawResponses.length && isLiveSearchModel(r.rawResponses[0].modelId));
  if (!live.length) return [];

  // Which locations each Live Search has answers for.
  const located = client.locations.length > 0;
  const present = await prisma.rawResponse.groupBy({
    by: ["runId", "locationId"],
    where: { runId: { in: live.map((r) => r.id) }, responseText: { not: "" }, ...(platform ? { platform } : {}) },
    _count: { _all: true },
  });
  const keyOf = (locationId: string | null) => (located ? (locationId ?? "none") : "");
  const runsFor = new Map<string, typeof live>();
  for (const run of live) {
    const keys = new Set(present.filter((p) => p.runId === run.id).map((p) => keyOf(p.locationId)));
    for (const k of keys) runsFor.set(k, [...(runsFor.get(k) ?? []), run]);
  }
  const order = located ? [...client.locations.map((l) => ({ key: l.id, label: l.label })), { key: "none", label: "No location" }] : [{ key: "", label: null }];
  const shown = order.filter((g) => runsFor.has(g.key) && (!located || !location || location === g.key));
  if (!shown.length) return [];

  const bench = client.benchmarkSnapshots[0] ?? null;
  const plan = shown.map((g) => {
    const list = runsFor.get(g.key)!;
    const latest = list.at(-1)!;
    const first = !bench && list[0].id !== latest.id ? list[0] : null;
    return { ...g, latest, first };
  });

  // The answers these groups need: their latest and (no benchmark) first Live Search.
  const runIds = [...new Set(plan.flatMap((p) => [p.latest.id, p.first?.id]).filter((x): x is string => !!x))];
  const locationFilter = located && location ? { locationId: location === "none" ? null : location } : {};
  const answers = await prisma.rawResponse.findMany({
    where: { runId: { in: runIds }, responseText: { not: "" }, ...locationFilter, ...(platform ? { platform } : {}) },
    select: answerSelect,
  });
  // An answer that names the client's site in its text counts as citing it (the user's rule):
  // only answers whose text contains the domain are fetched with their text.
  const ownDomain = siteDomain(client.domain);
  const texts = ownDomain
    ? await prisma.rawResponse.findMany({
        where: { id: { in: answers.map((a) => a.id) }, responseText: { contains: ownDomain, mode: "insensitive" } },
        select: { id: true, responseText: true },
      })
    : [];
  const textById = new Map(texts.map((t) => [t.id, t.responseText]));
  const ownBrand = client.brands[0] ? { key: client.brands[0].id, name: client.brands[0].name } : null;

  type Answer = (typeof answers)[number];
  const answersOf = (runId: string, key: string) => answers.filter((a) => a.runId === runId && keyOf(a.locationId) === key);

  const figures = (list: Answer[]): Figures => {
    const score = scoreMetrics(list);
    const own = competitorStats(list, ownBrand).find((s) => s.isClientBrand);
    const cited = list.some((a) => a.citations.length > 0);
    const citing = cited
      ? summarizeCitations(
          list.map((a) => ({
            platform: a.platform,
            promptText: a.prompt.text,
            promptCategory: a.prompt.category,
            citations: a.citations,
            responseText: textById.get(a.id),
          })),
          ownDomain,
        ).ownSitePct
      : null;
    return { visibility: score.visibilityPct, top3: score.top3Pct, position: score.avgRankWhenFound, sov: own?.sharePct ?? 0, citing };
  };

  // The benchmark's own figures (its share of voice: the client's row in its competitor list).
  const benchFigures = (): Figures | null => {
    if (!bench) return null;
    if (platform) {
      // That platform's rows, as the report's Visibility by AI Platform reads them: found = a position.
      const rows = bench.prompts.filter((r) => r.platform === platform);
      const ranks = rows.map((r) => r.position).filter((r): r is number => r != null);
      const pct = (n: number) => (rows.length ? (n / rows.length) * 100 : NaN);
      return {
        visibility: pct(ranks.length),
        top3: pct(ranks.filter((r) => r <= 3).length),
        position: ranks.length ? ranks.reduce((a, r) => a + r, 0) / ranks.length : null,
        sov: NaN,
        citing: NaN,
      };
    }
    const keys = new Set(
      [client.name, ...client.brands.map((b) => b.name), ...client.otherNames, ...(ownDomain ? [ownDomain] : [])].flatMap(nameKeys),
    );
    const ownRow = bench.competitors.find((c) => nameKeys(c.name).some((k) => keys.has(k)));
    return {
      visibility: bench.ownVisibilityPct!,
      top3: benchmarkPromptFigures(bench.ownVisibilityPct, bench.prompts, { rank1Count: bench.ownRank1Count, top3Pct: bench.ownTop3Pct }).top3Pct ?? NaN,
      position: bench.ownPosition,
      sov: ownRow?.shareOfVoicePct ?? NaN,
      citing: bench.ownSiteCitedPct ?? 0,
    };
  };
  const fromBench = benchFigures();

  const known = (x: number | null | undefined): x is number => x != null && !Number.isNaN(x);
  const diff = (now: number | null, then: number | null | undefined) => (known(now) && known(then) ? now - then : null);
  // Position: a lower rank is better, so moving from #3 to #2 is +1 (up one place).
  const climb = (now: number | null, then: number | null | undefined) => (known(now) && known(then) ? then - now : null);

  return plan.map((p) => {
    const latestAnswers = answersOf(p.latest.id, p.key);
    const now = figures(latestAnswers);
    const start = fromBench ?? (p.first ? figures(answersOf(p.first.id, p.key)) : null);
    const metric = (k: keyof Figures): HeadlineMetric => {
      const change = k === "position" ? climb : diff;
      return { now: now[k], sinceStart: start ? change(now[k], start[k]) : null };
    };

    const stats = competitorStats(latestAnswers, ownBrand);
    const at = stats.findIndex((s) => s.isClientBrand);
    const names = (xs: typeof stats) => xs.map((s) => s.name);
    return {
      key: p.key,
      label: p.label,
      date: p.latest.startedAt,
      answers: latestAnswers.length,
      start: bench
        ? { date: bench.snapshotDate, fromBenchmark: true, source: bench.source }
        : p.first
          ? { date: p.first.startedAt, fromBenchmark: false, source: "First Live Search" }
          : null,
      metrics: {
        visibility: metric("visibility"),
        top3: metric("top3"),
        position: metric("position"),
        sov: metric("sov"),
        citing: metric("citing"),
      },
      standing: {
        rank: at >= 0 ? at + 1 : null,
        brands: stats.length,
        above: at >= 0 ? names(stats.slice(0, at)) : [],
        below: at >= 0 ? names(stats.slice(at + 1, at + 3)) : [],
        top: names(stats.filter((s) => !s.isClientBrand).slice(0, 3)),
      },
    };
  });
}
