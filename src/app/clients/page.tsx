import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { NOT_SAMPLE } from "@/lib/sample-client";
import { StatusPill } from "@/components/status-pill";
import { LocalDay, RestoreButton } from "@/components/client-lifecycle";
import { requireTeamPage } from "@/lib/viewer";
import { PAGE_WIDTH } from "@/lib/page-width";
import { InfoNote } from "@/components/info-note";
import { EmptyState, EmptyAction } from "@/components/empty-state";
import { DomainIcon } from "@/components/site-icon";
import { Tip } from "@/components/tip";
import { performanceData, type CampaignSnapshot } from "@/lib/performance";
import { nextScheduledNight } from "@/lib/due-clients";
import { CalendarClock, ListChecks, MapPin, Users } from "lucide-react";
import type { Metadata } from "next";

// The browser tab's title.
export const metadata: Metadata = { title: "Clients · GEO Reporting Portal" };

export const dynamic = "force-dynamic";

// The Clients list as a portfolio (look and feel item 11, the user's request, 2026-12-09): a card
// per active client with its site icon, its visibility in the latest Live Search and the change
// since the start, top 3 and citing, and when it last ran and runs next. Figures come from the
// Performance page's own calculation (src/lib/performance.ts), so the two pages always agree.
// Team only. Alphabetical, like the client picker. No trend lines, for the same reason as
// "Where you stand": most clients have two or three Live Searches.

async function getClients() {
  return prisma.client.findMany({
    where: NOT_SAMPLE, // the guide's sample client (src/lib/sample-client.ts)
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      domain: true,
      schedule: true,
      scheduledLiveSearch: true,
      lastScheduledRunAt: true,
      archivedAt: true,
      _count: { select: { runs: true, locations: true } },
      runs: { orderBy: { startedAt: "desc" }, take: 1, select: { status: true, startedAt: true } },
    },
  });
}

type ClientRow = Awaited<ReturnType<typeof getClients>>[number];

const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1)}%`);
const host = (domain: string) => domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");

/** The change since the start as a chip, like "Where you stand": green up, rose down, gray none. */
function ChangePill({ pts, startLabel }: { pts: number; startLabel: string }) {
  const flat = Math.abs(pts) < 0.05;
  const tone = flat
    ? "bg-zinc-100 text-zinc-600 ring-zinc-500/15 dark:bg-zinc-800 dark:text-zinc-300"
    : pts > 0
      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-400/20"
      : "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-400/20";
  return (
    <Tip tip={`Since ${startLabel}`}>
      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset ${tone}`}>
        {flat ? "No change" : `${pts > 0 ? "▲" : "▼"} ${Math.abs(pts).toFixed(1)} pts`}
      </span>
    </Tip>
  );
}

function ClientCard({ client, campaign, now }: { client: ClientRow; campaign: CampaignSnapshot | undefined; now: Date }) {
  const latest = campaign?.latest ?? null;
  const lastRun = client.runs[0];
  const next = nextScheduledNight(client.schedule, client.lastScheduledRunAt, now);
  const kind = client.scheduledLiveSearch ? "Live Search" : "Training Search";
  const startLabel = campaign?.start ? `${campaign.start.label.replace(/^First /, "first ")}, ${day(campaign.start.date)}` : "the start";

  return (
    <Link
      href={`/clients/${client.id}/rankings`}
      className="card lift group flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/20"
    >
      <div className="flex items-start gap-3 px-5 pt-4">
        {client.domain ? (
          <span className="flex-none rounded-lg bg-white p-1 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
            <DomainIcon domain={client.domain} size={24} large letter={client.name} />
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-zinc-950 group-hover:underline dark:text-zinc-50">{client.name}</div>
          {client.domain && <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">{host(client.domain)}</div>}
        </div>
        {lastRun && lastRun.status !== "COMPLETE" && <StatusPill status={lastRun.status} />}
      </div>

      <div className="px-5 pt-4">
        <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Visibility</div>
        {latest ? (
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="text-3xl leading-none font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50">
              {pct(latest.visibilityPct)}
            </span>
            {campaign?.changePts != null && <ChangePill pts={campaign.changePts} startLabel={startLabel} />}
          </div>
        ) : (
          <div className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">No Live Search yet</div>
        )}
      </div>

      {latest && (
        <dl className="mt-3 grid grid-cols-2 gap-3 px-5 text-sm">
          <div>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Top 3</dt>
            <dd className="font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{pct(latest.top3Pct)}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Citing your site</dt>
            <dd className="font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{pct(campaign?.citations?.pct)}</dd>
          </div>
        </dl>
      )}

      <div className="mt-auto pt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-100 px-5 py-3 text-xs text-zinc-500 dark:border-zinc-900 dark:text-zinc-400">
          {latest && <span>Live Search {day(latest.date)}</span>}
          {!latest && lastRun && <span>Last run {day(lastRun.startedAt)}</span>}
          {next && !client.archivedAt && (
            <span className="inline-flex items-center gap-1">
              <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
              Next {kind} {day(next)}
            </span>
          )}
          {campaign && campaign.prompts > 0 && (
            <span className="inline-flex items-center gap-1">
              <ListChecks aria-hidden="true" className="h-3.5 w-3.5" />
              {campaign.prompts} prompts
            </span>
          )}
          {client._count.locations > 0 && (
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
              {client._count.locations} location{client._count.locations === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export default async function ClientsPage() {
  await requireTeamPage();
  const [all, perf] = await Promise.all([getClients(), performanceData()]);
  const campaigns = new Map(perf.campaigns.map((c) => [c.id, c]));
  const clients = all.filter((c) => !c.archivedAt);
  const archived = all
    .filter((c) => c.archivedAt)
    .sort((a, b) => (b.archivedAt?.getTime() ?? 0) - (a.archivedAt?.getTime() ?? 0));
  const now = new Date();

  return (
    <div className="flex-1 bg-canvas dark:bg-black">
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10`}>
        <header className="mb-8 flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">Clients</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {clients.length} client{clients.length === 1 ? "" : "s"} tracked
            </p>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/settings"
              className="text-sm font-medium text-zinc-600 hover:underline dark:text-zinc-400"
            >
              Settings
            </Link>
            <Link
              href="/clients/new"
              className="inline-flex items-center rounded-full bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              + Add Client
            </Link>
          </div>
        </header>

        {clients.length === 0 ? (
          <EmptyState
            icon={Users}
            title={archived.length > 0 ? "No active clients" : "No clients yet"}
            action={archived.length > 0 ? undefined : <EmptyAction href="/clients/new">+ Add Client</EmptyAction>}
          >
            {archived.length > 0 ? "Archived clients are listed below." : "Add a client to start tracking it."}
          </EmptyState>
        ) : (
          <>
            <InfoNote className="mb-4">
              Each client&apos;s latest Live Search, with the change in visibility since its start (its first report,
              else its first Live Search). The same figures as Performance.
            </InfoNote>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {clients.map((client) => (
                <ClientCard key={client.id} client={client} campaign={campaigns.get(client.id)} now={now} />
              ))}
            </div>
          </>
        )}

        {archived.length > 0 && (
          <details className="group mt-8">
            <summary className="cursor-pointer select-none text-sm font-semibold uppercase tracking-wide text-blue-600 hover:text-blue-700 dark:text-blue-500 dark:hover:text-blue-400">
              Archived clients ({archived.length})
            </summary>
            <InfoNote className="mt-2">
              Archived clients keep all their data but don&apos;t run on a schedule. Open one to view its history, or
              restore it here.
            </InfoNote>
            <ul className="mt-3 divide-y divide-zinc-100 overflow-hidden card dark:divide-zinc-900">
              {archived.map((client) => (
                <li
                  key={client.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 text-sm dark:bg-zinc-950"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/clients/${client.id}/rankings`}
                      className="font-medium text-zinc-700 hover:underline dark:text-zinc-300"
                    >
                      {client.name}
                    </Link>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {client.domain ? `${client.domain} · ` : ""}
                      {client._count.runs} run{client._count.runs === 1 ? "" : "s"} · archived{" "}
                      <LocalDay iso={client.archivedAt!.toISOString()} />
                    </div>
                  </div>
                  <RestoreButton clientId={client.id} small />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
