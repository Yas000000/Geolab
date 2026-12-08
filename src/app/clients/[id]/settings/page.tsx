import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { StatusPill } from "@/components/status-pill";
import { ClientSettingsForm } from "@/components/client-settings-form";
import { OtherNamesForm } from "@/components/other-names-form";
import { RunNowButton } from "@/components/run-now-button";
import { TrackedPromptsEditor } from "@/components/tracked-prompts-editor";
import { getTrackedPromptSet } from "@/lib/tracked-prompts";
import { formatPromptsText, promptKey } from "@/lib/parse-prompts";
import { ClientLocationsPanel } from "@/components/client-locations-panel";
import { AnalyticsImportButton } from "@/components/analytics-import-button";
import { ClientLifecyclePanel } from "@/components/client-lifecycle";
import { CrawlCheckPanel } from "@/components/crawl-check-panel";
import { CRAWL_CHECK_INTERVAL_DAYS, CRAWL_VENDOR_LABEL, CRAWL_VENDOR_METHOD, latestCrawlCheck, siteUrl } from "@/lib/crawl-check";
import { requireTab } from "@/lib/viewer";
import { CLIENT_TABS, cleanTabs } from "@/lib/auth";
import { SectionIcon, withIcon } from "@/components/ui-icons";
import { Archive, Bot, CalendarClock, Clock, KeyRound, ListChecks, MapPin, Play, Tag } from "lucide-react";

export const dynamic = "force-dynamic";

// Snapshot dates are UTC-midnight, one row per day -- format in UTC, and
// on the server only (passed down as plain strings), so the browser's own
// timezone can't shift the day or cause a hydration mismatch.
function utcDay(d: Date) {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

async function getAnalyticsCoverage(clientId: string, hasGa4: boolean, hasGsc: boolean): Promise<string[]> {
  const [ga4, gsc] = await Promise.all([
    prisma.analyticsSnapshot.aggregate({
      where: { clientId, sessions: { not: null } },
      _count: true,
      _min: { date: true },
      _max: { date: true },
    }),
    prisma.searchConsoleSnapshot.aggregate({
      where: { clientId, clicks: { not: null } },
      _count: true,
      _min: { date: true },
      _max: { date: true },
    }),
  ]);
  const line = (label: string, agg: typeof ga4) =>
    agg._count && agg._min.date && agg._max.date
      ? `${label}: ${agg._count} days (${utcDay(agg._min.date)} to ${utcDay(agg._max.date)})`
      : `${label}: no data yet`;
  return [...(hasGa4 ? [line("Google Analytics", ga4)] : []), ...(hasGsc ? [line("Search Console", gsc)] : [])];
}

async function getClient(id: string) {
  return prisma.client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      domain: true,
      schedule: true,
      scheduledLiveSearch: true,
      showAiConversions: true,
      otherNames: true,
      exactNameMatch: true,
      locations: { orderBy: { position: "asc" }, include: { _count: { select: { rawResponses: true } } } },
      ga4PropertyId: true,
      gscSiteUrl: true,
      archivedAt: true,
      login: { select: { email: true, allowedTabs: true, disabledAt: true } },
      runs: {
        orderBy: { startedAt: "desc" },
        include: {
          promptSet: true,
          _count: { select: { rawResponses: true } },
        },
      },
    },
  });
}

export default async function ClientSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTab(id, "settings");
  const client = await getClient(id);
  if (!client) notFound();
  const trackedPromptSet = await getTrackedPromptSet(id);
  const analyticsCoverage =
    client.ga4PropertyId || client.gscSiteUrl
      ? await getAnalyticsCoverage(id, Boolean(client.ga4PropertyId), Boolean(client.gscSiteUrl))
      : null;
  const crawlCheck = await latestCrawlCheck(id);

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">{client.name}</h1>
        {client.domain && <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{client.domain}</p>}
      </header>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Play} />
          Run Now
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <RunNowButton clientId={id} />
        </div>
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={MapPin} />
          Locations
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <ClientLocationsPanel
            clientId={id}
            locations={client.locations.map((l) => ({
              id: l.id,
              label: l.label,
              country: l.country,
              region: l.region,
              city: l.city,
              answers: l._count.rawResponses,
            }))}
          />
        </div>
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Tag} />
          Other Names
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <OtherNamesForm clientId={id} initialNames={client.otherNames} initialExact={client.exactNameMatch} />
        </div>
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={ListChecks} />
          Tracked Prompts
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <TrackedPromptsEditor
            clientId={id}
            initialText={formatPromptsText(trackedPromptSet?.prompts ?? [])}
            locations={client.locations.map((l) => ({ id: l.id, label: l.label }))}
            initialLocations={Object.fromEntries((trackedPromptSet?.prompts ?? []).map((p) => [promptKey(p.text), p.locationIds ?? []]))}
          />
        </div>
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={CalendarClock} />
          Scheduling &amp; Integrations
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <ClientSettingsForm
            clientId={id}
            initialSchedule={client.schedule}
            initialGa4PropertyId={client.ga4PropertyId ?? ""}
            initialGscSiteUrl={client.gscSiteUrl ?? ""}
            initialScheduledLiveSearch={client.scheduledLiveSearch}
            initialShowAiConversions={client.showAiConversions}
          />
          {analyticsCoverage && (
            <div className="mt-4 border-t border-zinc-100 pt-4 dark:border-zinc-900">
              <AnalyticsImportButton clientId={id} coverage={analyticsCoverage} />
            </div>
          )}
        </div>
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Bot} />
          AI Crawler Access
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <CrawlCheckPanel
            clientId={id}
            url={crawlCheck?.url ?? (client.domain ? siteUrl(client.domain) : null)}
            checkedAtLabel={crawlCheck ? utcDay(crawlCheck.checkedAt) : null}
            rows={(crawlCheck?.results ?? []).map((r) => ({
              vendor: r.vendor,
              label: CRAWL_VENDOR_LABEL[r.vendor] ?? r.vendor,
              method: CRAWL_VENDOR_METHOD[r.vendor] ?? r.tier,
              success: r.success,
              detail: r.detail,
            }))}
            scheduleNote={
              client.schedule === "MANUAL"
                ? `Runs automatically every ${CRAWL_CHECK_INTERVAL_DAYS} days once this client is on a recurring schedule.`
                : `Runs automatically every ${CRAWL_CHECK_INTERVAL_DAYS} days.`
            }
          />
        </div>
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Clock} />
          Run History
        </h2>
        {client.runs.length === 0 ? (
          <div className="rounded-lg border border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            No runs yet for this client.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2 font-medium">Started</th>
                  <th className="px-4 py-2 font-medium">Prompt Set</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium tabular-nums">Responses</th>
                  <th className="px-4 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {client.runs.map((run) => (
                  <tr key={run.id} className="bg-white dark:bg-zinc-950">
                    <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">{run.startedAt.toLocaleString()}</td>
                    <td className="px-4 py-3 text-zinc-500 dark:text-zinc-400">{run.promptSet.label}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={run.status} />
                    </td>
                    <td className="px-4 py-3 tabular-nums">{run._count.rawResponses}</td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/runs/${run.id}`}
                        className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        View results →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={KeyRound} />
          Client Login
        </h2>
        <div className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {client.login ? (
              <>
                {client.name} signs in as <strong className="text-zinc-900 dark:text-zinc-100">{client.login.email}</strong>
                {client.login.disabledAt ? " (turned off)" : ""} and sees{" "}
                {cleanTabs(client.login.allowedTabs).length
                  ? cleanTabs(client.login.allowedTabs)
                      .map((t) => CLIENT_TABS.find((c) => c.segment === t)?.label)
                      .join(", ")
                  : "no tabs yet"}
                .
              </>
            ) : (
              `${client.name} has no login yet. Set one up to let them see their own reports in the portal.`
            )}
          </p>
          <Link
            href={`/access/clients/${id}`}
            className="inline-flex shrink-0 items-center self-start rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 sm:self-auto dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            {client.login ? "Manage access" : "Set up access"}
          </Link>
        </div>
      </section>

      <section>
        <h2 className={`mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
          <SectionIcon icon={Archive} />
          Archive or Delete
        </h2>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <ClientLifecyclePanel
            clientId={id}
            name={client.name}
            archivedAt={client.archivedAt?.toISOString() ?? null}
            runCount={client.runs.length}
            answerCount={client.runs.reduce((n, r) => n + r._count.rawResponses, 0)}
          />
        </div>
      </section>
    </div>
  );
}
