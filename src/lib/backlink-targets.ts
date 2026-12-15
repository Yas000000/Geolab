import { prisma } from "@/lib/prisma";
import { isOwnSite } from "@/lib/citations";
import { sortPlatforms } from "@/lib/geo-platform-map";

// Backlink Targets: each prompt's rank on every platform and the client's own pages its
// answers cite, from the most recent Live Search crawl. A prompt whose answers cite a
// client page but that isn't #1 on every platform that answered is a backlink target:
// build links to those pages (the user's request, 2026-12-01). Used by the Backlink
// Targets tab (src/app/clients/[id]/backlinks) and the Linking Order fill
// (src/lib/linking-order.ts), so both always agree.

const LIVE_SEARCH_TAG = "live search"; // in every Live Search RawResponse.modelId (python_pipeline/platforms.py)

// Live Search answers (failed calls, with empty text, aren't answers), optionally from one location.
export const liveAnswers = (locationId?: string | null) => ({
  modelId: { contains: LIVE_SEARCH_TAG, mode: "insensitive" as const },
  responseText: { not: "" },
  ...(locationId !== undefined ? { locationId } : {}),
});

/** The most recent completed crawl with Live Search citations (in one location, when given), and its answers. */
export async function latestCrawl(clientId: string, locationId?: string | null) {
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

export type CrawlAnswer = NonNullable<Awaited<ReturnType<typeof latestCrawl>>>["answers"][number];

/** Every platform the client's Live Searches have asked, in the usual column order. */
export async function livePlatforms(clientId: string): Promise<string[]> {
  const rows = await prisma.rawResponse.findMany({
    where: { run: { clientId }, ...liveAnswers() },
    distinct: ["platform"],
    select: { platform: true },
  });
  return sortPlatforms(rows.map((r) => r.platform as string));
}

/**
 * The places a client's answers come from: each of its locations, plus "No location"
 * when it has Live Search answers searched with none. Empty for a client without
 * locations (all its answers are one scope).
 */
export async function locationScopes(client: { id: string; locations: { id: string; label: string }[] }) {
  if (!client.locations.length) return [];
  const hasUnlocated = !!(await prisma.rawResponse.findFirst({
    where: { run: { clientId: client.id }, ...liveAnswers(null) },
    select: { id: true },
  }));
  return [
    ...client.locations.map((l) => ({ id: l.id as string | null, key: l.id, label: l.label })),
    ...(hasUnlocated ? [{ id: null, key: "none", label: "No location" }] : []),
  ];
}

export interface BacklinkRow {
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

/** One key per page: no "#section" ending, no trailing slash, host without "www.". */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return url;
  }
}

export function backlinkRows(answers: CrawlAnswer[], platforms: string[], ownDomain: string | null): BacklinkRow[] {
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
