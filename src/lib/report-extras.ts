import { prisma } from "@/lib/prisma";
import { RunStatus } from "@/generated/prisma/client";
import { isLiveSearchModel } from "@/lib/citations";
import { competitorStats, type CompetitorStat } from "@/lib/competitor-table";
import { isoDay, periodBounds, type ReportPeriod } from "@/lib/report-period";

/**
 * The report's charts, added at the user's request (2026-12-15) and saved with each new report so
 * reports already sent stay as they were: visibility over time (each Live Search up to the
 * period's end) and share of voice (the period, the Competitors table's own figures), like the
 * Dashboard's. Both follow the report's location: one location's answers, "none" for answers with
 * no location, or every answer (undefined). (A Google AI Overviews and Bing Copilot section was
 * here too until the same day, when the two became platforms counted in every section.)
 */

const locationWhere = (locationKey: string | undefined) =>
  locationKey === undefined ? {} : { locationId: locationKey === "none" ? null : locationKey };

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
