import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ModelFilter } from "@/components/model-filter";
import { LocationFilter } from "@/components/location-filter";
import { DateRangePicker } from "@/components/date-range-picker";
import { PLATFORM_LABEL } from "@/lib/geo-platform-map";
import { geoAllTimeRange, parseISODate, resolveComparisonRange, type CompareMode, type DateRange } from "@/lib/date-range";
import { citationTrackedRuns, isOwnSite, siteDomain, summarizeCitations, type CitedAnswer } from "@/lib/citations";
import { summarizeMentionBacking, type BackingCounts } from "@/lib/mention-backing";
import { requireTab } from "@/lib/viewer";
import { InfoNote } from "@/components/info-note";

export const dynamic = "force-dynamic";

const LIVE_SEARCH_TAG = "live search"; // in every Live Search RawResponse.modelId (python_pipeline/platforms.py)

async function getClient(id: string) {
  return prisma.client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      domain: true,
      otherNames: true,
      exactNameMatch: true,
      benchmarkSnapshots: { select: { snapshotDate: true } },
      locations: { orderBy: { position: "asc" }, select: { id: true, label: true } },
      brands: { where: { isClientBrand: true }, select: { name: true, aliases: { select: { alias: true } } } },
      runs: {
        where: { status: "COMPLETE" },
        orderBy: { startedAt: "asc" },
        select: {
          id: true,
          startedAt: true,
          rawResponses: {
            // Empty text = the call failed (e.g. Gemini's 429 quota errors); not an answer.
            where: { modelId: { contains: LIVE_SEARCH_TAG, mode: "insensitive" }, responseText: { not: "" } },
            select: {
              id: true,
              platform: true,
              locationId: true,
              responseText: true, // an answer naming the client's site counts as citing it
              prompt: { select: { text: true, category: true } },
              citations: {
                orderBy: { position: "asc" },
                select: { url: true, title: true, domain: true, spans: true },
              },
              // For Backlink Targets' rank columns (rank is stored for every mention; an
              // answer that only cites the client's site is stored as a #1 mention).
              parsedResult: { select: { clientBrandMentioned: true, clientBrandRank: true } },
            },
          },
        },
      },
    },
  });
}

type ClientData = NonNullable<Awaited<ReturnType<typeof getClient>>>;

function inWindow(date: Date, range: DateRange | null): boolean {
  if (!range) return true;
  const endExclusive = new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate() + 1);
  return date.getTime() >= range.start.getTime() && date.getTime() < endExclusive.getTime();
}

// location: one location's answers (its id; "" = answers searched with no location), or every answer.
function answersIn(client: ClientData, range: DateRange | null, platform: string | undefined, location?: string): CitedAnswer[] {
  return citationTrackedRuns(client.runs)
    .filter((run) => inWindow(run.startedAt, range))
    .flatMap((run) => run.rawResponses)
    .filter((r) => !platform || r.platform === platform)
    .filter((r) => location === undefined || (r.locationId ?? "") === location)
    .map((r) => ({
      platform: r.platform,
      promptText: r.prompt.text,
      promptCategory: r.prompt.category,
      citations: r.citations,
      responseText: r.responseText,
    }));
}

function Delta({ value, unit = "pp" }: { value: number | null; unit?: string }) {
  if (value == null) return <span className="text-zinc-300 dark:text-zinc-700">—</span>;
  const cls =
    value > 0
      ? "text-emerald-600 dark:text-emerald-400"
      : value < 0
        ? "text-red-600 dark:text-red-400"
        : "text-zinc-400 dark:text-zinc-600";
  return (
    <span className={cls}>
      {value > 0 ? "▲" : value < 0 ? "▼" : "–"} {Math.abs(value).toFixed(1)}
      {unit}
    </span>
  );
}

function YouBadge() {
  return (
    <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
      You
    </span>
  );
}

function BackingCell({ counts, kind }: { counts: BackingCounts; kind: "own" | "thirdParty" | "none" }) {
  const n = counts[kind];
  return (
    <td className="px-4 py-2 text-right whitespace-nowrap tabular-nums">
      {n}
      <span className="ml-1.5 text-xs font-normal text-zinc-400 dark:text-zinc-500">
        {counts.mentioning ? `${Math.round((n / counts.mentioning) * 100)}%` : "–"}
      </span>
    </td>
  );
}

// --- Backlink Targets (team only; the user's request, 2026-12-01) -----------
// Each prompt's rank on every platform and the client's own pages its answers
// cite, from the most recent Live Search crawl. A prompt whose answers cite a
// client page but that isn't #1 on every platform that answered is a backlink
// target: build links to those pages.

interface BacklinkRow {
  text: string;
  // Per platform: the client's rank (null = not named), or "none" when that platform gave no answer.
  ranks: Record<string, number | null | "none">;
  pages: { url: string; platforms: string[] }[];
  notFirst: number; // platforms that answered without ranking the client #1
  target: boolean;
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

function backlinkRows(answers: ClientData["runs"][number]["rawResponses"], platforms: string[], ownDomain: string | null): BacklinkRow[] {
  const byPrompt = new Map<string, { text: string; answers: typeof answers }>();
  for (const a of answers) {
    const key = a.prompt.text.trim().toLowerCase();
    const p = byPrompt.get(key) ?? { text: a.prompt.text, answers: [] };
    p.answers.push(a);
    byPrompt.set(key, p);
  }
  const rows = [...byPrompt.values()].map(({ text, answers: list }) => {
    const ranks: BacklinkRow["ranks"] = {};
    for (const platform of platforms) {
      const a = list.find((x) => x.platform === platform && x.parsedResult);
      ranks[platform] = !a ? "none" : a.parsedResult!.clientBrandMentioned ? (a.parsedResult!.clientBrandRank ?? 1) : null;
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
      target: pages.size > 0 && notFirst > 0,
    };
  });
  // Targets first, furthest from #1 everywhere first; then pages already #1 everywhere; then prompts citing no page of the client's.
  const group = (r: BacklinkRow) => (r.target ? 0 : r.pages.length ? 1 : 2);
  return rows.sort((x, y) => group(x) - group(y) || y.notFirst - x.notFirst || x.text.localeCompare(y.text));
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "");
    return u.hostname.replace(/^www\./, "") + path;
  } catch {
    return url;
  }
}

export default async function ClientCitationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const viewer = await requireTab(id, "citations");
  const sp = await searchParams;
  const platformFilter = typeof sp.model === "string" && sp.model ? sp.model : undefined;

  const startParam = typeof sp.start === "string" ? sp.start : undefined;
  const endParam = typeof sp.end === "string" ? sp.end : undefined;
  const dateRange: DateRange | null =
    startParam && endParam ? { start: parseISODate(startParam), end: parseISODate(endParam) } : null;
  const compareMode = (typeof sp.compare === "string" ? sp.compare : "none") as CompareMode;
  const compareStartParam = typeof sp.compareStart === "string" ? sp.compareStart : undefined;
  const compareEndParam = typeof sp.compareEnd === "string" ? sp.compareEnd : undefined;
  const customCompareRange: DateRange | null =
    compareStartParam && compareEndParam
      ? { start: parseISODate(compareStartParam), end: parseISODate(compareEndParam) }
      : null;

  const client = await getClient(id);
  if (!client) notFound();

  // Location dropdown (clients tracked in several places): "All locations" shows each one side
  // by side; one location filters the whole page to it. Same entries as the Rankings tab.
  const locationParam = typeof sp.location === "string" ? sp.location : "";
  const hasUnlocated = citationTrackedRuns(client.runs).some((run) => run.rawResponses.some((r) => !r.locationId));
  const locations = client.locations.length
    ? [
        ...client.locations.map((l) => ({ id: l.id, key: l.id, label: l.label })),
        ...(hasUnlocated ? [{ id: "", key: "none", label: "No location" }] : []),
      ]
    : [];
  const selected = locations.find((l) => l.key === locationParam) ?? null;
  const locationId = selected ? selected.id : undefined;

  const ownDomain = siteDomain(client.domain);
  const allTimeRange = geoAllTimeRange(
    client.runs.map((r) => r.startedAt),
    client.benchmarkSnapshots.map((s) => s.snapshotDate),
  );
  // On All Time, "Compare To" resolves against the All Time span itself -- the dates the
  // picker prints as "vs. ..." -- so Last Period / Last Year falls before the first crawl.
  const comparisonRange = resolveComparisonRange(dateRange ?? allTimeRange, compareMode, customCompareRange);
  const platformsAvailable = Array.from(
    new Set(citationTrackedRuns(client.runs).flatMap((run) => run.rawResponses.map((r) => r.platform))),
  ).sort();

  const primaryAnswers = answersIn(client, dateRange, platformFilter, locationId);
  const summary = summarizeCitations(primaryAnswers, ownDomain);
  const comparisonAnswers = comparisonRange ? answersIn(client, comparisonRange, platformFilter, locationId) : [];
  const comparison = comparisonAnswers.length ? summarizeCitations(comparisonAnswers, ownDomain) : null;
  const comparisonShare = new Map(comparison?.sites.map((s) => [s.domain, s.sharePct]) ?? []);
  const ownPages = summary.pages.filter((p) => p.isOwn);

  // Backlink Targets (team only): the most recent Live Search crawl in the range with
  // answers here, every platform regardless of the Models filter.
  const inLocation = (r: { locationId: string | null }) => locationId === undefined || (r.locationId ?? "") === locationId;
  const backlinkRun =
    viewer.role === "TEAM"
      ? citationTrackedRuns(client.runs)
          .filter((run) => inWindow(run.startedAt, dateRange) && run.rawResponses.some(inLocation))
          .at(-1)
      : undefined;
  const backlinks = backlinkRun ? backlinkRows(backlinkRun.rawResponses.filter(inLocation), platformsAvailable, ownDomain) : [];

  // Per prompt: how many answers, how many cite the client, and the sites cited most.
  const byPrompt = new Map<string, CitedAnswer[]>();
  for (const a of primaryAnswers) {
    const key = a.promptText.trim().toLowerCase();
    byPrompt.set(key, [...(byPrompt.get(key) ?? []), a]);
  }
  const promptRows = [...byPrompt.values()]
    .map((answers) => ({ text: answers[0].promptText, summary: summarizeCitations(answers, ownDomain) }))
    .sort((a, b) => b.summary.answersCitingOwnSite - a.summary.answersCitingOwnSite || a.text.localeCompare(b.text));

  // What backs your mentions: only crawls that saved per-claim citation spans
  // (Live Search since 2026-11-13), and not Perplexity, which gives none.
  // A mention is any reference to the client: name, domain in the text, or
  // the client's site cited (see src/lib/mention-backing.ts). Answer text is
  // fetched only for answers that could matter -- ones whose text contains a
  // client name or the client's domain, or that cite the client's site -- so
  // the page doesn't pull every answer's full text.
  const brandName = client.brands[0]?.name ?? client.name;
  // Under "Match the name exactly" only the client's own names count, never the aliases the
  // competitor-name merge stored on its brand.
  const brandNames = client.exactNameMatch
    ? [...client.brands.map((b) => b.name), ...client.otherNames]
    : [...client.brands.flatMap((b) => [b.name, ...b.aliases.map((a) => a.alias)]), ...client.otherNames];
  const spanRuns = citationTrackedRuns(client.runs).filter(
    (run) => inWindow(run.startedAt, dateRange) && run.rawResponses.some((r) => r.citations.some((c) => c.spans != null)),
  );
  const backingScope = spanRuns
    .flatMap((run) => run.rawResponses)
    .filter((r) => r.platform !== "PERPLEXITY" && (!platformFilter || r.platform === platformFilter))
    .filter((r) => locationId === undefined || (r.locationId ?? "") === locationId);
  const backingTexts =
    backingScope.length && brandNames.length
      ? await prisma.rawResponse.findMany({
          where: {
            id: { in: backingScope.map((r) => r.id) },
            OR: [
              ...brandNames.map((n) => ({ responseText: { contains: n, mode: "insensitive" as const } })),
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
  const textById = new Map(backingTexts.map((r) => [r.id, r.responseText]));
  const backing = summarizeMentionBacking(
    backingScope.map((r) => ({ platform: r.platform, text: textById.get(r.id) ?? "", citations: r.citations })),
    brandNames,
    ownDomain,
    client.exactNameMatch,
  );
  const backingPlatforms = Object.keys(backing.byPlatform).sort((a, b) =>
    (PLATFORM_LABEL[a] ?? a).localeCompare(PLATFORM_LABEL[b] ?? b),
  );

  const ownSiteDelta = comparison ? summary.ownSitePct - comparison.ownSitePct : null;
  const card = "rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950";
  const cardLabel = "text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400";
  const sectionTitle = "mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500";
  const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">{client.name}</h1>
          {client.domain && <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{client.domain}</p>}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {locations.length > 0 && <LocationFilter locations={locations.map((l) => ({ key: l.key, label: l.label }))} />}
          <ModelFilter platforms={platformsAvailable.map((p) => ({ key: p, label: PLATFORM_LABEL[p] ?? p }))} />
          <DateRangePicker allTimeRange={allTimeRange} />
        </div>
      </header>

      {selected && (
        <p className="-mt-3 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          Showing <span className="font-medium text-zinc-900 dark:text-zinc-100">{selected.label}</span> only
          {selected.id ? ": answers searched as if from there." : ": answers searched with no location set."}
        </p>
      )}

      {locations.length > 0 && !selected ? (
        <AllLocations
          views={locations.map((l) => {
            const answers = answersIn(client, dateRange, platformFilter, l.id);
            const before = comparisonRange ? answersIn(client, comparisonRange, platformFilter, l.id) : [];
            return {
              key: l.key,
              label: l.label,
              summary: summarizeCitations(answers, ownDomain),
              comparison: before.length ? summarizeCitations(before, ownDomain) : null,
            };
          })}
          ownDomain={ownDomain}
          platformFilter={platformFilter}
        />
      ) : (
      <>

      {summary.answers === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
          No Live Search answers with citations in this range{platformFilter ? " for this platform" : ""}. Citations
          only come from Live Search, since Training Search answers from the AI&apos;s memory and cites nothing, and
          Live Search runs from before November 6, 2026 didn&apos;t save them.
          {viewer.role === "TEAM" && (
            <>
              {" "}
              Run a Live Search from{" "}
              <a href={`/clients/${id}/settings`} className="underline">
                Settings
              </a>
              .
            </>
          )}
        </div>
      ) : (
        <>
          <section className="mb-8 grid gap-3 sm:grid-cols-3">
            <div className={card}>
              <div className={cardLabel}>Answers Citing Your Site</div>
              <div className="mt-1 flex items-baseline gap-3">
                <div className="text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                  {summary.ownSitePct.toFixed(1)}%
                </div>
                {ownSiteDelta != null && (
                  <span className="text-sm font-medium tabular-nums">
                    <Delta value={ownSiteDelta} />
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {summary.answersCitingOwnSite} of {summary.answers} answer{summary.answers === 1 ? "" : "s"}
                {ownDomain ? ` link to ${ownDomain}` : ""}
              </div>
            </div>
            <div className={card}>
              <div className={cardLabel}>Answers With Sources</div>
              <div className="mt-1 text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                {summary.answersWithCitations}
              </div>
              <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                of {summary.answers} Live Search answer{summary.answers === 1 ? "" : "s"} cited at least one page
              </div>
            </div>
            <div className={card}>
              <div className={cardLabel}>Sites Cited</div>
              <div className="mt-1 text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                {summary.sites.length}
              </div>
              <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {summary.pages.length} different page{summary.pages.length === 1 ? "" : "s"}
                {platformFilter ? ` · ${PLATFORM_LABEL[platformFilter] ?? platformFilter} only` : ""}
              </div>
            </div>
          </section>

          <section className="mb-8">
            <h2 className={sectionTitle}>Most Cited Sites</h2>
            <InfoNote className="mb-3">
              The sites AI answers link to as sources for this client&apos;s prompts. Share is the % of answers that
              cite the site at least once.
              {comparison
                ? " Change is vs. the comparison period."
                : comparisonRange
                  ? " No Live Search answers fall in the selected Compare To period, so Change is blank."
                  : " Pick a \"Compare To\" period to see Change."}
            </InfoNote>
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-sm">
                <thead className={thead}>
                  <tr>
                    <th className="px-4 py-2 font-medium">Rank</th>
                    <th className="px-4 py-2 font-medium">Site</th>
                    <th className="px-4 py-2 text-right font-medium tabular-nums">Answers</th>
                    <th className="px-4 py-2 text-right font-medium tabular-nums">Share</th>
                    {platformsAvailable.map((p) => (
                      <th key={p} className="px-3 py-2 text-right font-medium tabular-nums">
                        {PLATFORM_LABEL[p] ?? p}
                      </th>
                    ))}
                    {comparison && <th className="px-4 py-2 text-right font-medium tabular-nums">Change</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {summary.sites.slice(0, 25).map((s, i) => (
                    <tr key={s.domain} className={s.isOwn ? "bg-blue-50 dark:bg-blue-950/40" : "bg-white dark:bg-zinc-950"}>
                      <td className="px-4 py-2 tabular-nums text-zinc-500 dark:text-zinc-400">#{i + 1}</td>
                      <td className="px-4 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                        {s.domain}
                        {s.isOwn && <YouBadge />}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{s.answers}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{s.sharePct.toFixed(1)}%</td>
                      {platformsAvailable.map((p) => (
                        <td key={p} className="px-3 py-2 text-right tabular-nums text-zinc-600 dark:text-zinc-400">
                          {s.byPlatform[p] ?? <span className="text-zinc-300 dark:text-zinc-700">—</span>}
                        </td>
                      ))}
                      {comparison && (
                        <td className="px-4 py-2 text-right tabular-nums">
                          <Delta value={s.sharePct - (comparisonShare.get(s.domain) ?? 0)} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {summary.sites.length > 25 && (
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                Showing the top 25 of {summary.sites.length} sites.
              </p>
            )}
          </section>

          <section className="mb-8">
            <h2 className={sectionTitle}>Your Cited Pages</h2>
            {ownPages.length === 0 ? (
              <div className="mt-3 rounded-lg border border-zinc-200 bg-white px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                No answer in this range cited a page on {ownDomain ?? "the client's site"}.
              </div>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <thead className={thead}>
                    <tr>
                      <th className="px-4 py-2 font-medium">Page</th>
                      <th className="px-4 py-2 text-right font-medium tabular-nums">Answers</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {ownPages.map((p) => (
                      <tr key={p.url} className="bg-white dark:bg-zinc-950">
                        <td className="px-4 py-2">
                          <a href={p.url} target="_blank" rel="noreferrer" className="text-blue-700 underline dark:text-blue-400">
                            {p.title ?? shortUrl(p.url)}
                          </a>
                          <div className="text-xs break-all text-zinc-400 dark:text-zinc-500">{shortUrl(p.url)}</div>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{p.answers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {backlinkRun && (
            <BacklinkTargets
              rows={backlinks}
              platforms={platformsAvailable}
              crawlDate={backlinkRun.startedAt.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              ownDomain={ownDomain}
              sectionTitle={sectionTitle}
              thead={thead}
            />
          )}

          <section className="mb-8">
            <h2 className={sectionTitle}>What Backs Your Mentions</h2>
            <InfoNote className="mb-3">
              Every answer that mentions {brandName} by name or by linking your site, and the page the AI linked to
              that mention: your own site, a third-party page or nothing. Your Site counts answers that link at least
              one of your pages, even alongside others. ChatGPT, Claude and Gemini only: Perplexity doesn&apos;t say
              which source backs which part of its answer.
              {spanRuns.length > 0 &&
                ` Based on ${spanRuns.length} Live Search crawl${spanRuns.length === 1 ? "" : "s"} in this range; crawls from before mid-November 2026 didn't save this.`}
            </InfoNote>
            {platformFilter === "PERPLEXITY" ? (
              <div className={`${card} text-sm text-zinc-500 dark:text-zinc-400`}>
                Not available for Perplexity. Pick All Models, ChatGPT, Claude or Gemini.
              </div>
            ) : spanRuns.length === 0 ? (
              <div className={`${card} text-sm text-zinc-500 dark:text-zinc-400`}>
                No Live Search crawl in this range saved which source backs each part of an answer. That started in
                mid-November 2026
                {viewer.role === "TEAM" ? (
                  <>
                    ; run a Live Search from{" "}
                    <a href={`/clients/${id}/settings`} className="underline">
                      Settings
                    </a>{" "}
                    to see it.
                  </>
                ) : (
                  "."
                )}
              </div>
            ) : (
              <>
                {backing.total.mentioning === 0 ? (
                  <div className={`${card} text-sm text-zinc-500 dark:text-zinc-400`}>
                    No {platformFilter ? (PLATFORM_LABEL[platformFilter] ?? platformFilter) : "ChatGPT, Claude or Gemini"}{" "}
                    answer in this range mentions {brandName}.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-sm">
                      <thead className={thead}>
                        <tr>
                          <th className="px-4 py-2 font-medium">Engine</th>
                          <th className="px-4 py-2 text-right font-medium tabular-nums">Answers Mentioning You</th>
                          <th className="px-4 py-2 text-right font-medium tabular-nums">Your Site</th>
                          <th className="px-4 py-2 text-right font-medium tabular-nums">Third-Party Only</th>
                          <th className="px-4 py-2 text-right font-medium tabular-nums">Nothing Linked</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                        {[
                          ...backingPlatforms.map((p) => ({ key: p, label: PLATFORM_LABEL[p] ?? p, counts: backing.byPlatform[p], total: false })),
                          ...(backingPlatforms.length > 1
                            ? [{ key: "all", label: "All engines", counts: backing.total, total: true }]
                            : []),
                        ].map((row) => (
                          <tr
                            key={row.key}
                            className={row.total ? "bg-zinc-50 font-medium dark:bg-zinc-900/60" : "bg-white dark:bg-zinc-950"}
                          >
                            <td className="px-4 py-2 whitespace-nowrap text-zinc-900 dark:text-zinc-100">{row.label}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{row.counts.mentioning}</td>
                            <BackingCell counts={row.counts} kind="own" />
                            <BackingCell counts={row.counts} kind="thirdParty" />
                            <BackingCell counts={row.counts} kind="none" />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {backing.pages.length > 0 && (
                  <>
                    <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                      Pages Linked Where AI Mentions You
                    </h3>
                    <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                      <table className="w-full text-sm">
                        <thead className={thead}>
                          <tr>
                            <th className="px-4 py-2 font-medium">Page</th>
                            <th className="px-4 py-2 font-medium">Site</th>
                            <th className="px-4 py-2 text-right font-medium tabular-nums">Answers</th>
                            <th className="px-4 py-2 font-medium">Engines</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                          {backing.pages.slice(0, 15).map((p) => (
                            <tr key={p.url} className={p.isOwn ? "bg-blue-50 dark:bg-blue-950/40" : "bg-white dark:bg-zinc-950"}>
                              <td className="min-w-[13rem] px-4 py-2">
                                <a href={p.url} target="_blank" rel="noreferrer" className="text-blue-700 underline dark:text-blue-400">
                                  {p.title ?? shortUrl(p.url)}
                                </a>
                                <div className="text-xs break-all text-zinc-400 dark:text-zinc-500">{shortUrl(p.url)}</div>
                              </td>
                              <td className="px-4 py-2 whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                                {p.domain}
                                {p.isOwn && <YouBadge />}
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums">{p.answers}</td>
                              <td className="px-4 py-2 whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                                {p.platforms
                                  .map((pl) => PLATFORM_LABEL[pl] ?? pl)
                                  .sort()
                                  .join(", ")}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {backing.pages.length > 15 && (
                      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                        Showing the top 15 of {backing.pages.length} pages.
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </section>

          <section className="mb-8">
            <h2 className={sectionTitle}>Most Cited Pages</h2>
            <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-sm">
                <thead className={thead}>
                  <tr>
                    <th className="px-4 py-2 font-medium">Page</th>
                    <th className="px-4 py-2 font-medium">Site</th>
                    <th className="px-4 py-2 text-right font-medium tabular-nums">Answers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {summary.pages.slice(0, 25).map((p) => (
                    <tr key={p.url} className={p.isOwn ? "bg-blue-50 dark:bg-blue-950/40" : "bg-white dark:bg-zinc-950"}>
                      <td className="px-4 py-2">
                        <a href={p.url} target="_blank" rel="noreferrer" className="text-blue-700 underline dark:text-blue-400">
                          {p.title ?? shortUrl(p.url)}
                        </a>
                        <div className="text-xs break-all text-zinc-400 dark:text-zinc-500">{shortUrl(p.url)}</div>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                        {p.domain}
                        {p.isOwn && <YouBadge />}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{p.answers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className={sectionTitle}>Citations by Prompt</h2>
            <InfoNote className="mb-3">
              For each prompt: how many answers cited your site, and the three sites cited most.
            </InfoNote>
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-sm">
                <thead className={thead}>
                  <tr>
                    <th className="px-4 py-2 font-medium">Prompt</th>
                    <th className="px-4 py-2 text-right font-medium tabular-nums">Cites You</th>
                    <th className="px-4 py-2 font-medium">Top Cited Sites</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {promptRows.map((row) => (
                    <tr key={row.text} className="bg-white dark:bg-zinc-950">
                      <td className="px-4 py-2 text-zinc-700 dark:text-zinc-300">{row.text}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap tabular-nums">
                        {row.summary.answersCitingOwnSite} of {row.summary.answers}
                      </td>
                      <td className="px-4 py-2 text-zinc-600 dark:text-zinc-400">
                        {row.summary.sites.length === 0
                          ? "No sources cited"
                          : row.summary.sites
                              .slice(0, 3)
                              .map((s) => s.domain)
                              .join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      </>
      )}
    </div>
  );
}

/** Backlink Targets: each prompt's ranks and the client pages its answers cite (team only). */
function BacklinkTargets({
  rows,
  platforms,
  crawlDate,
  ownDomain,
  sectionTitle,
  thead,
}: {
  rows: BacklinkRow[];
  platforms: string[];
  crawlDate: string;
  ownDomain: string | null;
  sectionTitle: string;
  thead: string;
}) {
  const targets = rows.filter((r) => r.target);
  const targetPages = new Set(targets.flatMap((r) => r.pages.map((p) => pageKey(p.url))));
  const site = ownDomain ?? "the client's site";
  return (
    <section className="mb-8">
      <h2 className={sectionTitle}>Backlink Targets</h2>
      <InfoNote className="mb-3">
        Team only. Each prompt&apos;s rank on every AI platform and the pages on {site} its answers cite, from the most
        recent Live Search crawl ({crawlDate}) and shown for every platform regardless of the Models filter. A prompt is a
        backlink target when its answers cite one of your pages but it isn&apos;t #1 on every platform, so those pages
        are the ones to build links to. #1 includes answers that cite your site without naming you. A dash means the
        answer didn&apos;t name you and n/a means that platform gave no answer.
      </InfoNote>
      <p className="mb-2 text-sm text-zinc-700 dark:text-zinc-300">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{targets.length}</span> of {rows.length} prompt
        {rows.length === 1 ? "" : "s"} {targets.length === 1 ? "is a backlink target" : "are backlink targets"}
        {targets.length > 0 && (
          <>
            , pointing to <span className="font-semibold text-zinc-900 dark:text-zinc-100">{targetPages.size}</span> page
            {targetPages.size === 1 ? "" : "s"} on {site}
          </>
        )}
        .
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
                            rank === 1
                              ? "font-medium text-emerald-600 dark:text-emerald-400"
                              : "text-zinc-900 dark:text-zinc-100"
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
                    <span className="text-xs text-zinc-400 dark:text-zinc-500">
                      {r.pages.length ? "#1 everywhere" : "No page cited"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * All locations: each location's citation cards and most cited sites side by side
 * (never blended). The detailed tables (pages, what backs your mentions, by prompt)
 * are one location at a time: pick it in the Location dropdown.
 */
function AllLocations({
  views,
  ownDomain,
  platformFilter,
}: {
  views: { key: string; label: string; summary: ReturnType<typeof summarizeCitations>; comparison: ReturnType<typeof summarizeCitations> | null }[];
  ownDomain: string | null;
  platformFilter: string | undefined;
}) {
  const card = "rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950";
  const cardLabel = "text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400";
  const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";
  return (
    <>
      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500">Citations by Location</h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {views.map((v) => {
            const delta = v.comparison ? v.summary.ownSitePct - v.comparison.ownSitePct : null;
            const share = new Map(v.comparison?.sites.map((s) => [s.domain, s.sharePct]) ?? []);
            return (
              <div key={v.key} className="min-w-0 space-y-3">
                <div className={card}>
                  <div className="mb-1 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</div>
                  <div className={cardLabel}>Answers Citing Your Site</div>
                  <div className="mt-1 flex items-baseline gap-3">
                    <div className="text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                      {v.summary.answers ? `${v.summary.ownSitePct.toFixed(1)}%` : "n/a"}
                    </div>
                    {delta != null && (
                      <span className="text-sm font-medium tabular-nums">
                        <Delta value={delta} />
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {v.summary.answersCitingOwnSite} of {v.summary.answers} Live Search answer{v.summary.answers === 1 ? "" : "s"}
                    {ownDomain ? ` link to ${ownDomain}` : ""} · {v.summary.sites.length} sites cited
                    {platformFilter ? ` · ${PLATFORM_LABEL[platformFilter] ?? platformFilter} only` : ""}
                  </div>
                </div>
                {v.summary.sites.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-sm">
                      <thead className={thead}>
                        <tr>
                          <th className="px-2 py-2 font-medium">Rank</th>
                          <th className="px-2 py-2 font-medium">Site</th>
                          <th className="px-2 py-2 text-right font-medium tabular-nums">Share</th>
                          {v.comparison && <th className="px-2 py-2 text-right font-medium tabular-nums">Change</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                        {v.summary.sites.slice(0, 10).map((s, i) => (
                          <tr key={s.domain} className={s.isOwn ? "bg-blue-50 dark:bg-blue-950/40" : "bg-white dark:bg-zinc-950"}>
                            <td className="px-2 py-2 tabular-nums text-zinc-500 dark:text-zinc-400">#{i + 1}</td>
                            <td className="px-2 py-2 font-medium break-all text-zinc-900 dark:text-zinc-100">
                              {s.domain}
                              {s.isOwn && <YouBadge />}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums">{s.sharePct.toFixed(1)}%</td>
                            {v.comparison && (
                              <td className="px-2 py-2 text-right tabular-nums">
                                <Delta value={s.sharePct - (share.get(s.domain) ?? 0)} />
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">No Live Search answers with citations here in this range.</p>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          Share is the % of a location&apos;s answers that cite the site at least once. Top 10 sites per location. Pick a
          location above for its cited pages, what backs your mentions and citations by prompt.
        </p>
      </section>
    </>
  );
}
