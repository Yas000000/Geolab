import { prisma } from "@/lib/prisma";
import { clientHeadline, type HeadlineGroup } from "@/lib/client-headline";
import { competitorStats, type CompetitorStat } from "@/lib/competitor-table";
import { scoreMetrics } from "@/lib/monthly-report";
import { isLiveSearchModel, siteDomain, summarizeCitations } from "@/lib/citations";
import { summarizeMentionBacking, type BackingCounts } from "@/lib/mention-backing";
import { PLATFORM_LABEL, PLATFORM_ORDER } from "@/lib/geo-platform-map";

// The Dashboard tab (the user's request, 2026-12-09: "a dashboard page with information from the
// Rankings and Citations pages and lots of colorful graphs, charts, dials"). Everything comes from
// the same helpers those tabs use, so the figures always match them:
//   - the dials, rank and position: "Where you stand" (clientHeadline), so they match the strip
//     on every tab;
//   - brands (trend, share of voice, leaderboard): competitorStats, the Competitors table's rule;
//   - per platform: scoreMetrics (the reports' formula) and summarizeCitations (Citations tab);
//   - what backs a mention: summarizeMentionBacking, as on Citations (Perplexity marks no claims,
//     so it's left out there too).
// A client tracked in several places is shown one location at a time, never blended, like
// "Where you stand".

// Platforms in column order: the four AI platforms, then AI Overview and Copilot (2026-12-15).

export interface TrendSeries {
  key: string;
  name: string;
  isClientBrand: boolean;
  values: (number | null)[]; // visibility % per Live Search; null = not named in that one
}

export interface DashboardData {
  clientName: string;
  ownDomain: string | null;
  headline: HeadlineGroup;
  latestDate: Date;
  answers: number;
  // Visibility over time: one point per Live Search (dates), the start benchmark separately.
  trend: { dates: Date[]; series: TrendSeries[]; start: { date: Date; value: number; label: string } | null };
  // Share of voice in the latest Live Search: the client, its top competitors, everyone else.
  sov: { key: string; name: string; isClientBrand: boolean; pct: number }[];
  // The brands named most in the latest Live Search, by visibility.
  leaders: (CompetitorStat & { colorKey: string | null })[];
  // Per platform, the latest Live Search.
  platforms: {
    platform: string;
    label: string;
    answers: number;
    visibility: number;
    top3: number;
    citing: number;
    rankMix: { first: number; top3: number; lower: number; notNamed: number }; // answer counts
  }[];
  citations: {
    answersWithSources: number;
    sitesCited: number;
    ownSitePct: number;
    topSites: { domain: string; isOwn: boolean; sharePct: number; answers: number }[];
  };
  backing: { total: BackingCounts; byPlatform: { platform: string; label: string; counts: BackingCounts }[] } | null;
  // Every tracked prompt's rank on each platform in the latest Live Search.
  prompts: { text: string; category: string | null; cells: Record<string, number | "notNamed" | "noAnswer"> }[];
  promptPlatforms: string[];
  // The brands given a series color (client first), for every chart's legend.
  colorKeys: string[];
}

/**
 * `location`: a location id, "none" (answers with no location) or "" (a client without
 * locations). Null when there's no Live Search for it yet.
 */
export async function clientDashboard(clientId: string, location: string): Promise<DashboardData | null> {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: {
      name: true,
      domain: true,
      otherNames: true,
      exactNameMatch: true,
      locations: { select: { id: true } },
      brands: { where: { isClientBrand: true }, select: { id: true, name: true, aliases: { select: { alias: true } } } },
    },
  });
  if (!client) return null;
  const located = client.locations.length > 0;

  const [headline] = await clientHeadline(clientId, location);
  if (!headline) return null;

  // Live Search runs, oldest first (a completed run whose first real answer came from the Live
  // Search models), as "Where you stand" picks them.
  const runs = await prisma.run.findMany({
    where: { clientId, status: "COMPLETE" },
    orderBy: { startedAt: "asc" },
    select: { id: true, startedAt: true, rawResponses: { where: { responseText: { not: "" } }, select: { modelId: true }, take: 1 } },
  });
  const live = runs.filter((r) => r.rawResponses.length && isLiveSearchModel(r.rawResponses[0].modelId));
  const locationWhere = located ? { locationId: location === "none" ? null : location } : {};

  const answers = await prisma.rawResponse.findMany({
    where: { runId: { in: live.map((r) => r.id) }, responseText: { not: "" }, ...locationWhere },
    select: {
      id: true,
      runId: true,
      platform: true,
      prompt: { select: { text: true, category: true, position: true } },
      citations: { select: { url: true, title: true, domain: true, spans: true } },
      parsedResult: {
        select: {
          clientBrandMentioned: true,
          clientBrandRank: true,
          sentiment: true,
          mentions: { select: { position: true, rawLabel: true, brand: { select: { id: true, name: true, isClientBrand: true } } } },
        },
      },
    },
  });
  const byRun = new Map<string, typeof answers>();
  for (const a of answers) byRun.set(a.runId, [...(byRun.get(a.runId) ?? []), a]);
  const shownRuns = live.filter((r) => byRun.has(r.id));
  const latestRun = shownRuns.at(-1);
  if (!latestRun) return null;
  const latest = byRun.get(latestRun.id)!;

  const ownBrand = client.brands[0] ? { key: client.brands[0].id, name: client.brands[0].name } : null;
  const ownDomain = siteDomain(client.domain);

  // Brands: the latest Live Search's stats, the client and its three most visible competitors get colors.
  const stats = competitorStats(latest, ownBrand);
  const clientStat = stats.find((s) => s.isClientBrand) ?? null;
  const topCompetitors = stats
    .filter((s) => !s.isClientBrand)
    .sort((x, y) => y.visibilityPct - x.visibilityPct || y.appearances - x.appearances)
    .slice(0, 3);
  const colorKeys = [clientStat?.key ?? "client", ...topCompetitors.map((s) => s.key)];

  // Visibility over time.
  const perRun = shownRuns.map((r) => new Map(competitorStats(byRun.get(r.id)!, ownBrand).map((s) => [s.key, s.visibilityPct])));
  const trendSeries: TrendSeries[] = [
    ...(clientStat
      ? [{ key: clientStat.key, name: clientStat.name, isClientBrand: true, values: perRun.map((m) => m.get(clientStat.key) ?? 0) }]
      : [{ key: "client", name: client.name, isClientBrand: true, values: perRun.map(() => 0) }]),
    ...topCompetitors.map((s) => ({ key: s.key, name: s.name, isClientBrand: false, values: perRun.map((m) => m.get(s.key) ?? null) })),
  ];
  const vis = headline.metrics.visibility;
  const trendStart =
    headline.start?.fromBenchmark && vis.now != null && vis.sinceStart != null
      ? { date: headline.start.date, value: vis.now - vis.sinceStart, label: `${headline.start.source} benchmark` }
      : null;

  // Share of voice.
  const sovShown = [clientStat, ...topCompetitors].filter((s): s is CompetitorStat => !!s);
  const sovOther = Math.max(0, 100 - sovShown.reduce((a, s) => a + s.sharePct, 0));
  const sov = [
    ...sovShown.map((s) => ({ key: s.key, name: s.name, isClientBrand: s.isClientBrand, pct: s.sharePct })),
    ...(sovOther > 0.05 ? [{ key: "other", name: "Every other brand", isClientBrand: false, pct: sovOther }] : []),
  ];

  // Leaderboard: the top 8 by visibility, always including the client.
  const byVisibility = [...stats].sort((x, y) => y.visibilityPct - x.visibilityPct || y.appearances - x.appearances);
  let leaders = byVisibility.slice(0, 8);
  if (clientStat && !leaders.some((s) => s.isClientBrand)) leaders = [...leaders.slice(0, 7), clientStat];
  const colored = new Set(colorKeys);

  // Answer text, only where it can matter (as Citations does): the client's site named in the
  // text counts as citing it, and backing needs the text of answers that mention the client.
  const names = client.exactNameMatch
    ? [...client.brands.map((b) => b.name), ...client.otherNames]
    : [...client.brands.flatMap((b) => [b.name, ...b.aliases.map((a) => a.alias)]), ...client.otherNames];
  const texts =
    names.length || ownDomain
      ? await prisma.rawResponse.findMany({
          where: {
            id: { in: latest.map((a) => a.id) },
            OR: [
              ...names.map((n) => ({ responseText: { contains: n, mode: "insensitive" as const } })),
              ...(ownDomain
                ? [
                    { responseText: { contains: ownDomain, mode: "insensitive" as const } },
                    { citations: { some: { domain: { endsWith: ownDomain } } } },
                  ]
                : []),
            ],
          },
          select: { id: true, responseText: true },
        })
      : [];
  const textById = new Map(texts.map((t) => [t.id, t.responseText]));
  const cited = (list: typeof latest) =>
    summarizeCitations(
      list.map((a) => ({
        platform: a.platform,
        promptText: a.prompt.text,
        promptCategory: a.prompt.category,
        citations: a.citations,
        responseText: textById.get(a.id),
      })),
      ownDomain,
    );

  // Per platform.
  const present = PLATFORM_ORDER.filter((p) => latest.some((a) => a.platform === p));
  const platforms = present.map((p) => {
    const list = latest.filter((a) => a.platform === p);
    const score = scoreMetrics(list);
    const ranks = list.map((a) => (a.parsedResult?.clientBrandMentioned ? (a.parsedResult.clientBrandRank ?? null) : undefined));
    return {
      platform: p,
      label: PLATFORM_LABEL[p] ?? p,
      answers: list.length,
      visibility: score.visibilityPct,
      top3: score.top3Pct,
      citing: cited(list).ownSitePct,
      rankMix: {
        first: ranks.filter((r) => r === 1).length,
        top3: ranks.filter((r) => r === 2 || r === 3).length,
        // Named but further down the list, or named with no list position.
        lower: ranks.filter((r) => r === null || (typeof r === "number" && r > 3)).length,
        notNamed: ranks.filter((r) => r === undefined).length,
      },
    };
  });

  // Citations.
  const summary = cited(latest);
  const hasSources = latest.some((a) => a.citations.length > 0);

  // What backs the mentions (claims marked by ChatGPT, Claude and Gemini only: Perplexity, AI
  // Overview and Copilot mark none, so they have no spans).
  const spanAnswers = latest.filter((a) => a.platform !== "PERPLEXITY" && a.citations.some((c) => c.spans != null));
  const backingSummary = spanAnswers.length
    ? summarizeMentionBacking(
        spanAnswers.map((a) => ({ platform: a.platform, text: textById.get(a.id) ?? "", citations: a.citations })),
        names,
        ownDomain,
        client.exactNameMatch,
      )
    : null;

  // Prompt grid.
  const promptMap = new Map<string, { text: string; category: string | null; position: number; cells: Record<string, number | "notNamed" | "noAnswer"> }>();
  for (const a of latest) {
    const key = a.prompt.text.trim().toLowerCase();
    const row = promptMap.get(key) ?? { text: a.prompt.text, category: a.prompt.category, position: a.prompt.position, cells: {} };
    row.cells[a.platform] = a.parsedResult?.clientBrandMentioned ? (a.parsedResult.clientBrandRank ?? 99) : "notNamed";
    promptMap.set(key, row);
  }
  const prompts = [...promptMap.values()]
    .sort((x, y) => x.position - y.position)
    .map((r) => {
      for (const p of present) if (!(p in r.cells)) r.cells[p] = "noAnswer";
      return { text: r.text, category: r.category, cells: r.cells };
    });

  return {
    clientName: client.name,
    ownDomain,
    headline,
    latestDate: latestRun.startedAt,
    answers: latest.length,
    trend: { dates: shownRuns.map((r) => r.startedAt), series: trendSeries, start: trendStart },
    sov,
    leaders: leaders.map((s) => ({ ...s, colorKey: colored.has(s.key) ? s.key : null })),
    platforms,
    citations: {
      answersWithSources: hasSources ? summary.answersWithCitations : 0,
      sitesCited: summary.sites.length,
      ownSitePct: summary.ownSitePct,
      topSites: summary.sites.slice(0, 8).map((s) => ({ domain: s.domain, isOwn: s.isOwn, sharePct: s.sharePct, answers: s.answers })),
    },
    backing: backingSummary
      ? {
          total: backingSummary.total,
          byPlatform: PLATFORM_ORDER.filter((p) => backingSummary.byPlatform[p]).map((p) => ({
            platform: p,
            label: PLATFORM_LABEL[p] ?? p,
            counts: backingSummary.byPlatform[p],
          })),
        }
      : null,
    prompts,
    promptPlatforms: [...present],
    colorKeys,
  };
}
