import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { LocationFilter } from "@/components/location-filter";
import { InfoNote } from "@/components/info-note";
import { PLATFORM_LABEL } from "@/lib/geo-platform-map";
import { shortUrl, siteDomain } from "@/lib/citations";
import { backlinkRows, latestCrawl, livePlatforms, locationScopes, pageKey, type BacklinkRow } from "@/lib/backlink-targets";
import { requireTab } from "@/lib/viewer";
import { ClientHeadline } from "@/components/client-headline";
import { SortableTable, type SortableColumn } from "@/components/sortable-table";
import { tableBox } from "@/components/table-box";
import { LocationTabs } from "@/components/location-tabs";
import { SectionIcon, withIcon } from "@/components/ui-icons";
import { ClientTitle } from "@/components/client-title";
import { Target } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState, EmptyAction } from "@/components/empty-state";
import { Tip } from "@/components/tip";

// The browser tab's title (the client layout puts the client name before it).
export const metadata: Metadata = { title: "Backlink Targets" };

export const dynamic = "force-dynamic";

// Backlink Targets (its own tab: the user's request, 2026-12-01, first built on the
// Citations tab). The rules live in src/lib/backlink-targets.ts, shared with the Linking
// Order fill. Team only at first; since 2026-12-09 a client login can be given it in Access
// (one of CLIENT_TABS, off by default).

const crawlDay = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default async function BacklinkTargetsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const viewer = await requireTab(id, "backlinks");
  const sp = await searchParams;

  const client = await prisma.client.findUnique({
    where: { id },
    select: { id: true, name: true, domain: true, locations: { orderBy: { position: "asc" }, select: { id: true, label: true } } },
  });
  if (!client) notFound();
  const ownDomain = siteDomain(client.domain);

  const platforms = await livePlatforms(id);

  // Location dropdown (clients tracked in several places): "All locations" shows each one's
  // table in turn; one location shows just that one. Same entries as the other tabs.
  const locationParam = typeof sp.location === "string" ? sp.location : "";
  const locations = await locationScopes(client);
  const selected = locations.find((l) => l.key === locationParam) ?? null;
  const scopes = !locations.length
    ? [{ key: "all", label: null as string | null, locationId: undefined as string | null | undefined }]
    : (selected ? [selected] : locations).map((l) => ({ key: l.key, label: l.label, locationId: l.id }));

  const views = await Promise.all(
    scopes.map(async (s) => {
      const crawl = await latestCrawl(id, s.locationId);
      return { ...s, crawl, rows: crawl ? backlinkRows(crawl.answers, platforms, ownDomain) : [] };
    }),
  );

  const site = ownDomain ?? "the client's site";
  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <ClientTitle clientId={id} />
        </div>
        {locations.length > 0 && <LocationFilter locations={locations.map((l) => ({ key: l.key, label: l.label }))} />}
      </header>

      <ClientHeadline clientId={id} location={typeof sp.location === "string" ? sp.location : ""} />

      <h2 className={`mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
        <SectionIcon icon={Target} />
        Backlink Targets
      </h2>
      <InfoNote
        className="mb-5"
        more={
          <>
            {viewer.role === "TEAM" ? "A client login sees this tab only if it's turned on for them in Access. " : ""}Each prompt&apos;s rank on every AI platform and the pages on {site} its answers
            cite, from the most recent Live Search crawl. A prompt is a backlink target when its answers cite one of your
            pages but it isn&apos;t #1 on every platform. Each page lists the platforms that cited it. Targets come first,
            most room for growth first: those not #1 on the most platforms, then the most places below #1 added up across
            platforms (an answer that doesn&apos;t name you counts as one place below the last brand it names). #1 includes
            answers that cite your site without naming you. A dash means the answer didn&apos;t name you and n/a means that
            platform gave no answer. Click a column heading to sort; the page opens in the targets order.
          </>
        }
      >
        Prompts whose answers cite your pages but don&apos;t rank you #1 everywhere: the pages to build links to.
      </InfoNote>

      {(() => {
        const sections = views.map((v) => (
          <section key={v.key}>
            {v.label && views.length === 1 && <h3 className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</h3>}
            {!v.crawl ? (
              <EmptyState
                icon={Target}
                title="No Live Search with citations yet"
                action={viewer.role === "TEAM" ? <EmptyAction href={`/clients/${id}/settings`}>Run one from Settings</EmptyAction> : undefined}
              >
                Backlink targets come from the sites Live Search answers cite. Training Search cites nothing.
              </EmptyState>
            ) : (
              <BacklinkTable rows={v.rows} platforms={platforms} crawlDate={crawlDay(v.crawl.date)} site={site} />
            )}
          </section>
        ));
        // All locations: one tab per location instead of stacked tables (the user's request, 2026-12-07).
        return views.length > 1 ? (
          <LocationTabs tabs={views.map((v) => ({ key: v.key, label: v.label ?? v.key }))}>{sections}</LocationTabs>
        ) : (
          sections
        );
      })()}
    </div>
  );
}

/** The table, with a line summing up the targets above it. */
function BacklinkTable({ rows, platforms, crawlDate, site }: { rows: BacklinkRow[]; platforms: string[]; crawlDate: string; site: string }) {
  const targets = rows.filter((r) => r.target);
  const targetPages = new Set(targets.flatMap((r) => r.pages.map((p) => pageKey(p.url))));
  return (
    <>
      <p className="mb-2 text-sm text-zinc-700 dark:text-zinc-300">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{targets.length}</span> of {rows.length} prompt
        {rows.length === 1 ? "" : "s"} {targets.length === 1 ? "is a backlink target" : "are backlink targets"}
        {targets.length > 0 && (
          <>
            , pointing to <span className="font-semibold text-zinc-900 dark:text-zinc-100">{targetPages.size}</span> page
            {targetPages.size === 1 ? "" : "s"} on {site}
          </>
        )}
        . Live Search crawl of {crawlDate}.
      </p>
      <div className={tableBox(true)}>
        <SortableTable
          sticky
          columns={[
            { label: "Prompt", className: "min-w-[14rem] px-4 py-2", sort: "asc" },
            ...platforms.map(
              (p): SortableColumn => ({ label: PLATFORM_LABEL[p] ?? p, className: "px-2 py-2 whitespace-nowrap", align: "center", sort: "asc" }),
            ),
            { label: "Your Cited Pages", className: "min-w-[16rem] px-4 py-2", sort: "desc" },
            { label: "Backlink Target", className: "px-4 py-2 whitespace-nowrap", sort: "asc" },
          ]}
          rows={rows.map((r) => ({
            key: r.text,
            className: r.target ? "bg-amber-50/60 dark:bg-amber-950/20" : "bg-white dark:bg-zinc-950",
            // Ranks sort best first, no answer and not named last; targets sort first.
            values: [
              r.text,
              ...platforms.map((p) => {
                const rank = r.ranks[p];
                return rank === "none" || rank == null ? null : rank;
              }),
              r.pages.length,
              r.target ? 0 : r.pages.length ? 1 : 2,
            ],
            cells: (
              <>
                <td className="px-4 py-2 align-top text-zinc-700 dark:text-zinc-300">{r.text}</td>
                {platforms.map((p) => {
                  const rank = r.ranks[p];
                  return (
                    <td key={p} className="px-2 py-2 text-center align-top tabular-nums whitespace-nowrap">
                      {rank === "none" ? (
                        <Tip tip="No answer from this platform in this crawl">
                          <span className="text-zinc-400 dark:text-zinc-600">n/a</span>
                        </Tip>
                      ) : rank == null ? (
                        <Tip tip="Not named in this answer">
                          <span className="text-zinc-300 dark:text-zinc-700">—</span>
                        </Tip>
                      ) : (
                        <span
                          className={
                            rank === 1 ? "font-medium text-emerald-600 dark:text-emerald-400" : "text-zinc-900 dark:text-zinc-100"
                          }
                        >
                          #{rank}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="px-4 py-2 align-top">
                  {r.pages.length === 0 ? (
                    <span className="text-zinc-400 dark:text-zinc-500">None</span>
                  ) : (
                    <ul className="space-y-1">
                      {r.pages.map((pg) => (
                        <li key={pg.url}>
                          <a href={pg.url} target="_blank" rel="noreferrer" className="break-all text-blue-700 underline dark:text-blue-400">
                            {shortUrl(pg.url)}
                          </a>
                          <span className="ml-1.5 text-xs whitespace-nowrap text-zinc-400 dark:text-zinc-500">
                            {pg.platforms.map((pl) => PLATFORM_LABEL[pl] ?? pl).join(", ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="px-4 py-2 align-top whitespace-nowrap">
                  {r.target ? (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                      Yes
                    </span>
                  ) : (
                    <span className="text-xs text-zinc-400 dark:text-zinc-500">{r.pages.length ? "#1 everywhere" : "No page cited"}</span>
                  )}
                </td>
              </>
            ),
          }))}
        />
      </div>
    </>
  );
}
