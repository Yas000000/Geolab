import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { BarChart3, ChartLine, ChartPie, Gauge, Globe, Grid3x3, Link2, ListOrdered, Medal, type LucideIcon } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireTab } from "@/lib/viewer";
import { clientDashboard } from "@/lib/client-dashboard";
import { PLATFORM_LABEL, UNMARKED_PLATFORMS } from "@/lib/geo-platform-map";
import { ClientTitle } from "@/components/client-title";
import { LocationFilter } from "@/components/location-filter";
import { EmptyState, EmptyAction } from "@/components/empty-state";
import { SectionIcon, withIcon } from "@/components/ui-icons";
import {
  BackingBars,
  CitedSites,
  Dial,
  Leaderboard,
  PlatformBars,
  PositionLadder,
  PromptGrid,
  RankMix,
  RankTile,
  SovDonut,
  TrendChart,
} from "@/components/dashboard-charts";

// The Dashboard tab (the user's request, 2026-12-09): the GEO Rankings and Citations figures as
// one short page of colorful charts and dials. Data: src/lib/client-dashboard.ts (the same
// helpers as those tabs and "Where you stand"); charts: src/components/dashboard-charts.tsx.
// Team only unless a client login is given the tab in Access (not among its defaults).
// Client-facing copy, house style: no em dashes, no Oxford commas.

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "A", "A and B", "A, B and C" (no Oxford comma). */
const andList = (xs: string[]) => xs.reduce((acc, x, i) => (i === 0 ? x : `${acc}${i === xs.length - 1 ? " and " : ", "}${x}`), "");

function Panel({
  title,
  icon,
  note,
  className = "",
  children,
}: {
  title: string;
  icon: LucideIcon;
  note?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`card flex min-w-0 flex-col px-5 py-4 ${className}`}>
      <h2 className={`text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-400 ${withIcon}`}>
        <SectionIcon icon={icon} />
        {title}
      </h2>
      {note && <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{note}</p>}
      <div className="mt-3 flex-1">{children}</div>
    </section>
  );
}

function KpiCard({ label, icon, children }: { label: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col items-center px-4 pt-3.5 pb-4">
      <h2 className={`mb-2 self-start text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-400 ${withIcon}`}>
        <SectionIcon icon={icon} />
        {label}
      </h2>
      <div className="flex w-full flex-1 flex-col items-center justify-center">{children}</div>
    </section>
  );
}

// The platforms that don't mark which source backs which claim, by name.
function unmarked(platforms: string[]): string {
  const names = platforms.filter((p) => UNMARKED_PLATFORMS.includes(p)).map((p) => PLATFORM_LABEL[p] ?? p);
  return names.length ? `${andList(names)} ${names.length === 1 ? "doesn't mark its" : "don't mark their"} claims.` : "";
}

export default async function ClientDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const viewer = await requireTab(id, "dashboard");
  const client = await prisma.client.findUnique({
    where: { id },
    select: { id: true, locations: { orderBy: { position: "asc" }, select: { id: true, label: true } } },
  });
  if (!client) notFound();

  // One location at a time, never blended (like "Where you stand"): the URL's, else the first.
  const asked = typeof sp.location === "string" ? sp.location : "";
  const located = client.locations.length > 0;
  const location = located ? (client.locations.find((l) => l.id === asked)?.id ?? client.locations[0].id) : "";
  const locationLabel = located ? client.locations.find((l) => l.id === location)?.label : null;

  const data = await clientDashboard(id, location);

  const header = (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <ClientTitle clientId={id} />
      </div>
      {located && (
        <LocationFilter
          locations={client.locations.map((l) => ({ key: l.id, label: l.label }))}
          includeAll={false}
          fallback={client.locations[0].id}
        />
      )}
    </header>
  );

  if (!data) {
    return (
      <div>
        {header}
        <EmptyState
          icon={Gauge}
          title={`No Live Search yet${locationLabel ? ` in ${locationLabel}` : ""}`}
          action={viewer.role === "TEAM" ? <EmptyAction href={`/clients/${id}/settings`}>Run one from Settings</EmptyAction> : undefined}
        >
          The dashboard fills in from the first Live Search.
        </EmptyState>
      </div>
    );
  }

  const h = data.headline;
  const startLabel = h.start ? `${h.start.source === "First Live Search" ? "first Live Search" : `${h.start.source} benchmark`}, ${day(h.start.date)}` : null;
  const { rank, top, below, above } = h.standing;
  const sentence =
    rank == null
      ? `Not named in this Live Search. ${andList(top)} ${top.length === 1 ? "is" : "are"} named most.`
      : rank === 1
        ? below.length
          ? `Ahead of ${andList(below)}.`
          : "The only brand named."
        : rank <= 3
          ? `Behind ${andList(above)}.`
          : `${andList(top)} ${top.length === 1 ? "is" : "are"} named most.`;
  const iso = (d: Date) => d.toISOString();

  return (
    <div>
      {header}

      <p className="-mt-2 mb-4 text-xs text-zinc-500 dark:text-zinc-400">
        Latest Live Search, {day(data.latestDate)}
        {locationLabel ? ` · ${locationLabel}` : ""} · {data.answers} answers from {andList(data.platforms.map((p) => p.label))}. Changes are since
        the start{startLabel ? ` (${startLabel})` : ""}.
      </p>

      <div className="space-y-4">
        {/* The headline figures: the same as "Where you stand" on every tab. */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard label="Your rank" icon={Medal}>
            <RankTile rank={rank} brands={h.standing.brands} sentence={sentence} />
          </KpiCard>
          <KpiCard label="Visibility" icon={Gauge}>
            <Dial metric="visibility" value={h.metrics.visibility.now} change={h.metrics.visibility.sinceStart} startLabel={startLabel} />
          </KpiCard>
          <KpiCard label="Top 3" icon={Gauge}>
            <Dial metric="top3" value={h.metrics.top3.now} change={h.metrics.top3.sinceStart} startLabel={startLabel} />
          </KpiCard>
          <KpiCard label="Citing your site" icon={Gauge}>
            <Dial metric="citing" value={h.metrics.citing.now} change={h.metrics.citing.sinceStart} startLabel={startLabel} />
          </KpiCard>
          <KpiCard label="Average position" icon={ListOrdered}>
            <PositionLadder position={h.metrics.position.now} change={h.metrics.position.sinceStart} startLabel={startLabel} />
          </KpiCard>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <Panel
            title="Visibility over time"
            icon={ChartLine}
            note="Share of answers that name each brand, Live Search by Live Search: you and the three competitors named most now."
            className="lg:col-span-8"
          >
            <TrendChart
              dates={data.trend.dates.map(iso)}
              series={data.trend.series}
              start={data.trend.start ? { ...data.trend.start, date: iso(data.trend.start.date) } : null}
              colorKeys={data.colorKeys}
            />
          </Panel>
          <Panel
            title="Share of voice"
            icon={ChartPie}
            note={`Each brand's share of every time any of the ${h.standing.brands} brands is named.`}
            className="lg:col-span-4"
          >
            <SovDonut segments={data.sov} colorKeys={data.colorKeys} />
          </Panel>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="By AI platform" icon={BarChart3} note="Visibility, top 3 and citing your site on each platform.">
            <PlatformBars platforms={data.platforms} />
          </Panel>
          <Panel title="Where you rank" icon={ListOrdered} note="Your place in each platform's answers.">
            <RankMix platforms={data.platforms} />
          </Panel>
          <Panel
            title="What backs your mentions"
            icon={Link2}
            note={`The page an answer links to the claim that mentions you. ${unmarked(data.platforms.map((p) => p.platform))}`}
          >
            {data.backing && data.backing.total.mentioning > 0 ? (
              <BackingBars
                rows={[
                  { key: "all", label: "All platforms", platform: null, counts: data.backing.total },
                  ...data.backing.byPlatform.map((b) => ({ key: b.platform, label: b.label, platform: b.platform, counts: b.counts })),
                ]}
              />
            ) : (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">No mentions with linked claims in this Live Search.</p>
            )}
          </Panel>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Brands named most" icon={Medal} note={`Share of answers that name each brand, of ${h.standing.brands} brands named.`}>
            <Leaderboard leaders={data.leaders} colorKeys={data.colorKeys} />
          </Panel>
          <Panel
            title="Sites AI cites most"
            icon={Globe}
            note={`Share of answers citing each site, of ${data.citations.sitesCited} sites cited.`}
          >
            <CitedSites sites={data.citations.topSites} />
          </Panel>
        </div>

        <Panel
          title="Every prompt, every platform"
          icon={Grid3x3}
          note={`One square per answer, ${data.prompts.length} prompts in your tracked order. Hover a square for the prompt.`}
        >
          <PromptGrid prompts={data.prompts} platforms={data.promptPlatforms.map((p) => ({ key: p, label: data.platforms.find((x) => x.platform === p)?.label ?? p }))} />
        </Panel>
      </div>
    </div>
  );
}
