import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { StatusPill } from "@/components/status-pill";
import { PLATFORM_LABEL, CATEGORY_LABEL } from "@/lib/geo-platform-map";
import { requireTeamPage } from "@/lib/viewer";
import { PAGE_WIDTH } from "@/lib/page-width";
import { SectionIcon, TileIcon, withIcon } from "@/components/ui-icons";
import { Eye, Gauge, Layers, ListOrdered, Medal, Smile, Users, type LucideIcon } from "lucide-react";

export const dynamic = "force-dynamic";

async function getRun(id: string) {
  return prisma.run.findUnique({
    where: { id },
    include: {
      client: true,
      promptSet: { include: { prompts: { orderBy: { position: "asc" } } } },
      rawResponses: {
        include: {
          prompt: true,
          location: true,
          parsedResult: { include: { mentions: { include: { brand: true } } } },
        },
      },
    },
  });
}

type RunData = NonNullable<Awaited<ReturnType<typeof getRun>>>;
type RawResponseData = RunData["rawResponses"][number];

function computeStats(rawResponses: RawResponseData[]) {
  const total = rawResponses.length;
  const mentioned = rawResponses.filter((r) => r.parsedResult?.clientBrandMentioned);
  const mentionedCount = mentioned.length;

  const promptIds = new Set(rawResponses.map((r) => r.promptId));
  const promptsWithMention = new Set(
    mentioned.map((r) => r.promptId),
  );

  const visibilityScore = total ? (mentionedCount / total) * 100 : 0;
  const detectionRate = promptIds.size
    ? (promptsWithMention.size / promptIds.size) * 100
    : 0;
  const top3Count = mentioned.filter(
    (r) => r.parsedResult?.clientBrandRank != null && r.parsedResult.clientBrandRank <= 3,
  ).length;
  const top3Rate = mentionedCount ? (top3Count / mentionedCount) * 100 : 0;
  const nonNegativeCount = mentioned.filter(
    (r) => r.parsedResult?.sentiment !== "NEGATIVE",
  ).length;
  const sentimentScore = mentionedCount ? (nonNegativeCount / mentionedCount) * 100 : 0;

  const byPlatform = new Map<
    string,
    { total: number; mentioned: number; ranks: number[] }
  >();
  for (const r of rawResponses) {
    const bucket = byPlatform.get(r.platform) ?? { total: 0, mentioned: 0, ranks: [] };
    bucket.total += 1;
    if (r.parsedResult?.clientBrandMentioned) {
      bucket.mentioned += 1;
      if (r.parsedResult.clientBrandRank != null) bucket.ranks.push(r.parsedResult.clientBrandRank);
    }
    byPlatform.set(r.platform, bucket);
  }

  const brandCounts = new Map<
    string,
    { name: string; isClientBrand: boolean; appearances: number }
  >();
  for (const r of rawResponses) {
    for (const m of r.parsedResult?.mentions ?? []) {
      const key = m.brand?.id ?? `raw:${m.rawLabel.toLowerCase()}`;
      const existing = brandCounts.get(key);
      if (existing) {
        existing.appearances += 1;
      } else {
        brandCounts.set(key, {
          name: m.brand?.name ?? m.rawLabel,
          isClientBrand: m.brand?.isClientBrand ?? false,
          appearances: 1,
        });
      }
    }
  }
  const brandTable = Array.from(brandCounts.values()).sort(
    (a, b) => b.appearances - a.appearances,
  );

  return {
    total,
    mentionedCount,
    visibilityScore,
    detectionRate,
    top3Rate,
    sentimentScore,
    byPlatform,
    brandTable,
  };
}

// Each number box's icon, by its label (the user's request, 2026-12-07).
const STAT_ICON: Record<string, LucideIcon> = { "Visibility Score": Eye, "Detection Rate": Gauge, "Top-3 Rate": Medal, "Sentiment Score": Smile };

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className={`text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 ${withIcon}`}>
        {STAT_ICON[label] && <TileIcon icon={STAT_ICON[label]} />}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{sub}</div>}
    </div>
  );
}

function RankBadge({ rank }: { rank: number | null | undefined }) {
  if (rank == null) {
    return (
      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-xs font-medium tabular-nums bg-zinc-100 text-zinc-400 dark:bg-zinc-900 dark:text-zinc-600">
        —
      </span>
    );
  }
  const good = rank <= 3;
  return (
    <span
      className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-xs font-semibold tabular-nums ${
        good
          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      }`}
    >
      #{rank}
    </span>
  );
}

function fmtPct(n: number) {
  return `${n.toFixed(0)}%`;
}

function fmtDuration(start: Date, end: Date | null) {
  if (!end) return null;
  const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export default async function RunPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireTeamPage();
  const { id } = await params;
  const run = await getRun(id);
  if (!run) notFound();

  // Stats count real answers only: empty text = a failed call (e.g. Gemini
  // quota errors), not an answer that left the client out. Same rule as the
  // Rankings and Citations pages. Failed calls still show in the grid below.
  const answers = run.rawResponses.filter((r) => r.responseText !== "");
  const failedCalls = run.rawResponses.length - answers.length;
  const failedByPlatform = new Map<string, number>();
  for (const r of run.rawResponses) {
    if (r.responseText === "") failedByPlatform.set(r.platform, (failedByPlatform.get(r.platform) ?? 0) + 1);
  }
  const stats = computeStats(answers);
  const platforms = Array.from(new Set(run.rawResponses.map((r) => r.platform)));
  const duration = fmtDuration(run.startedAt, run.completedAt);

  const promptGroups = new Map<string, RunData["promptSet"]["prompts"]>();
  for (const p of run.promptSet.prompts) {
    const list = promptGroups.get(p.category ?? "uncategorized") ?? [];
    list.push(p);
    promptGroups.set(p.category ?? "uncategorized", list);
  }

  // A Live Search with locations has an answer per prompt, platform and location:
  // one grid per location then (in the client's location order), else one grid.
  const cellByPromptPlatform = new Map<string, RawResponseData>();
  for (const r of run.rawResponses) {
    cellByPromptPlatform.set(`${r.promptId}:${r.platform}:${r.locationId ?? ""}`, r);
  }
  const runLocations = Array.from(
    new Map(run.rawResponses.map((r) => [r.locationId ?? "", r.location] as const)).entries(),
  ).sort((a, b) => (a[1]?.position ?? 999) - (b[1]?.position ?? 999));
  const located = runLocations.some(([id]) => id !== "");

  return (
    <div className="min-h-full bg-zinc-50 dark:bg-black">
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10`}>
        <header className="mb-8">
          <Link
            href={`/clients/${run.client.id}/settings`}
            className="text-sm text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            ← {run.client.name}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">
              {run.client.name}
            </h1>
            <StatusPill status={run.status} />
          </div>
          <div className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {run.client.domain && <span>{run.client.domain} · </span>}
            {run.promptSet.label}
          </div>
          <div className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">
            Started {run.startedAt.toLocaleString()}
            {duration && <> · {duration}</>}
            {run.triggeredBy && <> · triggered by {run.triggeredBy}</>}
          </div>
        </header>

        {run.status === "FAILED" && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            This run failed before results were fully saved. Check the Vercel runtime logs
            for details — failure diagnostics aren&apos;t persisted to the database.
          </div>
        )}

        {run.rawResponses.length > 0 && (
          <>
            <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label="Visibility Score"
                value={fmtPct(stats.visibilityScore)}
                sub={`${stats.mentionedCount} of ${stats.total} answers${
                  failedCalls ? ` (${failedCalls} failed call${failedCalls === 1 ? "" : "s"} not counted)` : ""
                }`}
              />
              <StatCard label="Detection Rate" value={fmtPct(stats.detectionRate)} sub="prompts with ≥1 mention" />
              <StatCard label="Top-3 Rate" value={fmtPct(stats.top3Rate)} sub="of mentions" />
              <StatCard label="Sentiment Score" value={fmtPct(stats.sentimentScore)} sub="non-negative mentions" />
            </div>

            <section className="mb-8">
              <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Layers} />
          Performance by Platform
        </h2>
              <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-4 py-2 font-medium">Platform</th>
                      <th className="px-4 py-2 font-medium tabular-nums">Mentions</th>
                      <th className="px-4 py-2 font-medium tabular-nums">Mention Rate</th>
                      <th className="px-4 py-2 font-medium tabular-nums">Avg Rank</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {platforms.map((platform) => {
                      // Undefined when every call to this platform failed.
                      const b = stats.byPlatform.get(platform);
                      const failed = failedByPlatform.get(platform) ?? 0;
                      const avgRank = b?.ranks.length
                        ? (b.ranks.reduce((a, c) => a + c, 0) / b.ranks.length).toFixed(1)
                        : "—";
                      return (
                        <tr key={platform} className="bg-white dark:bg-zinc-950">
                          <td className="px-4 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                            {PLATFORM_LABEL[platform] ?? platform}
                          </td>
                          <td className="px-4 py-2 tabular-nums">
                            {b ? `${b.mentioned} / ${b.total}` : "No answers"}
                            {failed > 0 && (
                              <span className="ml-2 text-xs text-zinc-400 dark:text-zinc-500">
                                {failed} failed call{failed === 1 ? "" : "s"}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 tabular-nums">{b ? fmtPct((b.mentioned / b.total) * 100) : "—"}</td>
                          <td className="px-4 py-2 tabular-nums">{avgRank}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {stats.brandTable.length > 0 && (
              <section className="mb-8">
                <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Users} />
          Brand Visibility Comparison
        </h2>
                <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-sm">
                    <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                      <tr>
                        <th className="px-4 py-2 font-medium">Brand</th>
                        <th className="px-4 py-2 font-medium tabular-nums">Appearances</th>
                        <th className="px-4 py-2 font-medium tabular-nums">Share of Voice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {stats.brandTable.slice(0, 15).map((b) => (
                        <tr
                          key={b.name}
                          className={
                            b.isClientBrand
                              ? "bg-blue-50 dark:bg-blue-950/40"
                              : "bg-white dark:bg-zinc-950"
                          }
                        >
                          <td className="px-4 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                            {b.name}
                            {b.isClientBrand && (
                              <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                                Client
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 tabular-nums">{b.appearances}</td>
                          <td className="px-4 py-2 tabular-nums">
                            {fmtPct((b.appearances / stats.total) * 100)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section>
              <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={ListOrdered} />
          Prompt-by-Prompt Results
        </h2>
              <div className="space-y-6">
                {runLocations.flatMap(([locationId, location]) => Array.from(promptGroups.entries())
                  // A location's grid lists the prompts asked there (a prompt can be tracked in only some).
                  .map(([category, all]) => [category, all.filter((pr) => platforms.some((pl) => cellByPromptPlatform.has(`${pr.id}:${pl}:${locationId}`)))] as const)
                  .filter(([, prompts]) => prompts.length > 0)
                  .map(([category, prompts]) => (
                  <div key={`${locationId}:${category}`}>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                      {located && <span className="text-zinc-600 dark:text-zinc-300">{location?.label ?? "No location"} · </span>}
                      {CATEGORY_LABEL[category] ?? category}
                    </h3>
                    <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                      <table className="w-full text-sm">
                        <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                          <tr>
                            <th className="px-4 py-2 font-medium">Prompt</th>
                            {platforms.map((p) => (
                              <th key={p} className="px-3 py-2 text-center font-medium">
                                {PLATFORM_LABEL[p] ?? p}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                          {prompts.map((prompt) => (
                            <tr key={prompt.id} className="bg-white dark:bg-zinc-950">
                              <td className="px-4 py-2 text-zinc-700 dark:text-zinc-300">
                                {prompt.text}
                              </td>
                              {platforms.map((platform) => {
                                const cell = cellByPromptPlatform.get(`${prompt.id}:${platform}:${locationId}`);
                                return (
                                  <td key={platform} className="px-3 py-2 text-center">
                                    <RankBadge rank={cell?.parsedResult?.clientBrandRank} />
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )))}
              </div>
            </section>
          </>
        )}

        {run.rawResponses.length === 0 && run.status !== "FAILED" && (
          <div className="rounded-lg border border-zinc-200 bg-white px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            {run.status === "RUNNING" || run.status === "PENDING"
              ? "This run is still in progress — refresh in a bit."
              : "No results found for this run."}
          </div>
        )}
      </div>
    </div>
  );
}
