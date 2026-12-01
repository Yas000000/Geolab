import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { LocationFilter } from "@/components/location-filter";
import { InfoNote } from "@/components/info-note";
import { PLATFORM_LABEL } from "@/lib/geo-platform-map";
import { isOwnSite, shortUrl, siteDomain } from "@/lib/citations";
import { requireTeamPage } from "@/lib/viewer";

export const dynamic = "force-dynamic";

// Backlink Targets (team only, its own tab: the user's request, 2026-12-01, first
// built on the Citations tab). Each prompt's rank on every platform and the
// client's own pages its answers cite, from the most recent Live Search crawl. A
// prompt whose answers cite a client page but that isn't #1 on every platform that
// answered is a backlink target: build links to those pages. Client logins never
// see it: "backlinks" isn't one of CLIENT_TABS (src/lib/auth.ts), so src/proxy.ts
// turns them away, and requireTeamPage below does too.

const LIVE_SEARCH_TAG = "live search"; // in every Live Search RawResponse.modelId (python_pipeline/platforms.py)

// Live Search answers (failed calls, with empty text, aren't answers), optionally from one location.
const liveAnswers = (locationId?: string | null) => ({
  modelId: { contains: LIVE_SEARCH_TAG, mode: "insensitive" as const },
  responseText: { not: "" },
  ...(locationId !== undefined ? { locationId } : {}),
});

/** The most recent completed crawl with Live Search citations (in one location, when given), and its answers. */
async function latestCrawl(clientId: string, locationId?: string | null) {
  const run = await prisma.run.findFirst({
    where: { clientId, status: "COMPLETE", rawResponses: { some: { ...liveAnswers(locationId), citations: { some: {} } } } },
    orderBy: { startedAt: "desc" },
    select: { id: true, startedAt: true },
  });
  if (!run) return null;
  const answers = await prisma.rawResponse.findMany({
    where: { runId: run.id, ...liveAnswers(locationId) },
    select: {
      platform: true,
      prompt: { select: { text: true } },
      citations: { orderBy: { position: "asc" }, select: { url: true, domain: true } },
      // Every mention has a rank; an answer that only cites the client's site is stored as a #1 mention.
      // mentions: the brands the answer names, for where an answer that leaves the client out counts it.
      parsedResult: {
        select: {
          clientBrandMentioned: true,
          clientBrandRank: true,
          mentions: { select: { brandId: true, rawLabel: true, brand: { select: { isClientBrand: true } } } },
        },
      },
    },
  });
  return { date: run.startedAt, answers };
}

type CrawlAnswer = NonNullable<Awaited<ReturnType<typeof latestCrawl>>>["answers"][number];

interface BacklinkRow {
  text: string;
  // Per platform: the client's rank (null = not named), or "none" when that platform gave no answer.
  ranks: Record<string, number | null | "none">;
  pages: { url: string; platforms: string[] }[];
  notFirst: number; // platforms that answered without ranking the client #1
  gap: number; // places below #1, added up across those platforms (see placesBelowFirst)
  target: boolean;
}

/**
 * How many places below #1 one answer puts the client: its rank minus 1, or, when the
 * answer doesn't name it, one place below the last brand it names, as on GEO Rankings
 * (the user's rule, 2026-11-13), and never better than #2, since it isn't #1 there.
 */
function placesBelowFirst(a: CrawlAnswer): number {
  const pr = a.parsedResult!;
  if (pr.clientBrandMentioned) return (pr.clientBrandRank ?? 1) - 1;
  const others = new Set<string>();
  for (const m of pr.mentions) {
    if (!m.brand?.isClientBrand) others.add(m.brandId ?? m.rawLabel.trim().toLowerCase());
  }
  return Math.max(others.size + 1, 2) - 1;
}

// One key per page: no "#section" ending, no trailing slash, host without "www.".
function pageKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return url;
  }
}

function backlinkRows(answers: CrawlAnswer[], platforms: string[], ownDomain: string | null): BacklinkRow[] {
  const byPrompt = new Map<string, { text: string; answers: CrawlAnswer[] }>();
  for (const a of answers) {
    const key = a.prompt.text.trim().toLowerCase();
    const p = byPrompt.get(key) ?? { text: a.prompt.text, answers: [] };
    p.answers.push(a);
    byPrompt.set(key, p);
  }
  const rows = [...byPrompt.values()].map(({ text, answers: list }) => {
    const ranks: BacklinkRow["ranks"] = {};
    let gap = 0;
    for (const platform of platforms) {
      const a = list.find((x) => x.platform === platform && x.parsedResult);
      ranks[platform] = !a ? "none" : a.parsedResult!.clientBrandMentioned ? (a.parsedResult!.clientBrandRank ?? 1) : null;
      if (a) gap += placesBelowFirst(a);
    }
    const pages = new Map<string, { url: string; platforms: Set<string> }>();
    for (const a of list) {
      for (const c of a.citations) {
        if (!isOwnSite(c.domain, ownDomain)) continue;
        const key = pageKey(c.url);
        const page = pages.get(key) ?? { url: c.url.split("#")[0], platforms: new Set<string>() };
        page.platforms.add(a.platform);
        pages.set(key, page);
      }
    }
    const notFirst = platforms.filter((p) => ranks[p] !== "none" && ranks[p] !== 1).length;
    return {
      text,
      ranks,
      pages: [...pages.values()]
        .map((p) => ({ url: p.url, platforms: platforms.filter((pl) => p.platforms.has(pl)) }))
        .sort((x, y) => y.platforms.length - x.platforms.length || x.url.localeCompare(y.url)),
      notFirst,
      gap,
      target: pages.size > 0 && notFirst > 0,
    };
  });
  // Targets first: not #1 on the most platforms first, then the most places below #1 added up
  // (the user's call, 2026-12-01: most room for growth first); then pages already #1
  // everywhere; then prompts citing no page of the client's.
  const group = (r: BacklinkRow) => (r.target ? 0 : r.pages.length ? 1 : 2);
  return rows.sort(
    (x, y) => group(x) - group(y) || y.notFirst - x.notFirst || y.gap - x.gap || x.text.localeCompare(y.text),
  );
}

const crawlDay = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default async function BacklinkTargetsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  await requireTeamPage();
  const sp = await searchParams;

  const client = await prisma.client.findUnique({
    where: { id },
    select: { id: true, name: true, domain: true, locations: { orderBy: { position: "asc" }, select: { id: true, label: true } } },
  });
  if (!client) notFound();
  const ownDomain = siteDomain(client.domain);

  // Every platform the client's Live Searches have asked, in the usual column order.
  const platforms = (
    await prisma.rawResponse.findMany({
      where: { run: { clientId: id }, ...liveAnswers() },
      distinct: ["platform"],
      select: { platform: true },
    })
  )
    .map((r) => r.platform as string)
    .sort();

  // Location dropdown (clients tracked in several places): "All locations" shows each one's
  // table in turn; one location shows just that one. Same entries as the other tabs.
  const locationParam = typeof sp.location === "string" ? sp.location : "";
  const hasUnlocated =
    client.locations.length > 0 &&
    !!(await prisma.rawResponse.findFirst({ where: { run: { clientId: id }, ...liveAnswers(null) }, select: { id: true } }));
  const locations = client.locations.length
    ? [
        ...client.locations.map((l) => ({ id: l.id as string | null, key: l.id, label: l.label })),
        ...(hasUnlocated ? [{ id: null, key: "none", label: "No location" }] : []),
      ]
    : [];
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
          <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">{client.name}</h1>
          {client.domain && <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{client.domain}</p>}
        </div>
        {locations.length > 0 && <LocationFilter locations={locations.map((l) => ({ key: l.key, label: l.label }))} />}
      </header>

      <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">Backlink Targets</h2>
      <InfoNote className="mb-5">
        Only your team sees this tab. Each prompt&apos;s rank on every AI platform and the pages on {site} its answers
        cite, from the most recent Live Search crawl. A prompt is a backlink target when its answers cite one of your
        pages but it isn&apos;t #1 on every platform, so those pages are the ones to build links to. Each page lists the
        platforms that cited it. Targets come first, most room for growth first: those not #1 on the most platforms,
        then the most places below #1 added up across platforms (an answer that doesn&apos;t name you counts as one place
        below the last brand it names). #1 includes answers that cite your site without naming you. A dash means the
        answer didn&apos;t name you and n/a means that platform gave no answer.
      </InfoNote>

      <div className="space-y-10">
        {views.map((v) => (
          <section key={v.key}>
            {v.label && <h3 className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</h3>}
            {!v.crawl ? (
              <div className="rounded-lg border border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                No Live Search crawl with citations yet. Citations only come from Live Search; run one from{" "}
                <a href={`/clients/${id}/settings`} className="underline">
                  Settings
                </a>
                .
              </div>
            ) : (
              <BacklinkTable rows={v.rows} platforms={platforms} crawlDate={crawlDay(v.crawl.date)} site={site} />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

/** The table, with a line summing up the targets above it. */
function BacklinkTable({ rows, platforms, crawlDate, site }: { rows: BacklinkRow[]; platforms: string[]; crawlDate: string; site: string }) {
  const targets = rows.filter((r) => r.target);
  const targetPages = new Set(targets.flatMap((r) => r.pages.map((p) => pageKey(p.url))));
  const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";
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
      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className={thead}>
            <tr>
              <th className="min-w-[14rem] px-4 py-2 font-medium">Prompt</th>
              {platforms.map((p) => (
                <th key={p} className="px-2 py-2 text-center font-medium whitespace-nowrap">
                  {PLATFORM_LABEL[p] ?? p}
                </th>
              ))}
              <th className="min-w-[16rem] px-4 py-2 font-medium">Your Cited Pages</th>
              <th className="px-4 py-2 font-medium whitespace-nowrap">Backlink Target</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {rows.map((r) => (
              <tr key={r.text} className={r.target ? "bg-amber-50/60 dark:bg-amber-950/20" : "bg-white dark:bg-zinc-950"}>
                <td className="px-4 py-2 align-top text-zinc-700 dark:text-zinc-300">{r.text}</td>
                {platforms.map((p) => {
                  const rank = r.ranks[p];
                  return (
                    <td key={p} className="px-2 py-2 text-center align-top tabular-nums whitespace-nowrap">
                      {rank === "none" ? (
                        <span className="text-zinc-400 dark:text-zinc-600" title="No answer from this platform in this crawl">
                          n/a
                        </span>
                      ) : rank == null ? (
                        <span className="text-zinc-300 dark:text-zinc-700" title="Not named in this answer">
                          —
                        </span>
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
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
