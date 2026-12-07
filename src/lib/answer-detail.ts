import { prisma } from "@/lib/prisma";
import { isOwnSite, shortUrl, siteDomain } from "@/lib/citations";
import { PLATFORM_LABEL } from "@/lib/geo-platform-map";
import type { Viewer } from "@/lib/auth";

// One AI answer as the answer viewer shows it (the user's request, 2026-12-07, item 3 of the
// GUI plan): the full text, the brands it names in order, the sources it cites, and what to
// highlight as the client (its names and its domain, as the pipeline counts them).

export interface AnswerBrand {
  name: string;
  position: number | null;
  isClient: boolean;
  siteOnly?: boolean; // the client counted from its site alone (no name in the answer): #1 by the portal's rule
}

export interface AnswerSource {
  url: string;
  title: string | null;
  short: string;
  isOwn: boolean;
}

export interface AnswerDetail {
  id: string;
  platform: string;
  platformLabel: string;
  date: string; // ISO
  location: string | null;
  prompt: string;
  text: string;
  mentioned: boolean;
  rank: number | null;
  sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE" | null;
  brands: AnswerBrand[];
  sources: AnswerSource[];
  highlight: { names: string[]; domain: string | null; exact: boolean };
}

/** Some titles arrive URL-encoded (as in src/lib/citations.ts). */
function readable(title: string | null): string | null {
  if (!title || !/%[0-9A-Fa-f]{2}/.test(title)) return title;
  try {
    return decodeURIComponent(title);
  } catch {
    return title;
  }
}

/**
 * The answer, or why it can't be shown. A team login sees any; a client login only its own
 * client's answers, and only with the GEO Rankings tab (where the viewer opens from).
 */
export async function answerDetail(id: string, viewer: Viewer | null): Promise<AnswerDetail | { error: string }> {
  if (!viewer) return { error: "Please sign in again." };
  if (typeof id !== "string" || !/^[a-z0-9]{10,40}$/i.test(id)) return { error: "That answer couldn't be found." };
  const r = await prisma.rawResponse.findUnique({
    where: { id },
    select: {
      id: true,
      platform: true,
      responseText: true,
      createdAt: true,
      prompt: { select: { text: true } },
      location: { select: { label: true } },
      run: {
        select: {
          clientId: true,
          startedAt: true,
          client: {
            select: {
              name: true,
              domain: true,
              otherNames: true,
              exactNameMatch: true,
              brands: { where: { isClientBrand: true }, select: { name: true, aliases: { select: { alias: true } } } },
            },
          },
        },
      },
      parsedResult: {
        select: {
          clientBrandMentioned: true,
          clientBrandRank: true,
          sentiment: true,
          mentions: { select: { position: true, rawLabel: true, brandId: true, brand: { select: { name: true, isClientBrand: true } } } },
        },
      },
      citations: { orderBy: { position: "asc" }, select: { url: true, title: true, domain: true } },
    },
  });
  if (!r) return { error: "That answer couldn't be found." };
  if (viewer.role !== "TEAM" && (viewer.clientId !== r.run.clientId || !viewer.allowedTabs.includes("rankings"))) {
    return { error: "That answer couldn't be found." };
  }

  const client = r.run.client;
  const ownDomain = siteDomain(client.domain);
  const p = r.parsedResult;
  const mentioned = !!p?.clientBrandMentioned;

  // Brands in the order the answer names them, each once.
  const seen = new Set<string>();
  const brands: AnswerBrand[] = [];
  const sorted = [...(p?.mentions ?? [])].sort((a, b) => (a.position ?? 9999) - (b.position ?? 9999));
  for (const m of sorted) {
    const key = m.brandId ?? m.rawLabel.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    brands.push({ name: m.brand?.name ?? m.rawLabel, position: m.position, isClient: !!m.brand?.isClientBrand });
  }
  // Counted from its site alone: listed last, since the text never names it.
  if (mentioned && !brands.some((b) => b.isClient)) {
    brands.push({ name: client.brands[0]?.name ?? client.name, position: p?.clientBrandRank ?? 1, isClient: true, siteOnly: true });
  }

  // The client's names as the pipeline counts them (the Citations tab's list): under "Match the
  // name exactly" only its own names, otherwise its brand's aliases too.
  const names = client.exactNameMatch
    ? [client.name, ...client.brands.map((b) => b.name), ...client.otherNames]
    : [client.name, ...client.brands.flatMap((b) => [b.name, ...b.aliases.map((a) => a.alias)]), ...client.otherNames];

  const urls = new Set<string>();
  const sources: AnswerSource[] = [];
  for (const c of r.citations) {
    if (urls.has(c.url)) continue;
    urls.add(c.url);
    sources.push({ url: c.url, title: readable(c.title), short: shortUrl(c.url), isOwn: isOwnSite(c.domain, ownDomain) });
  }

  return {
    id: r.id,
    platform: r.platform,
    platformLabel: PLATFORM_LABEL[r.platform] ?? r.platform,
    date: r.run.startedAt.toISOString(),
    location: r.location?.label ?? null,
    prompt: r.prompt.text,
    text: r.responseText,
    mentioned,
    rank: mentioned ? (p?.clientBrandRank ?? 1) : null,
    sentiment: mentioned ? (p?.sentiment ?? null) : null,
    brands,
    sources,
    highlight: { names: [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))], domain: ownDomain, exact: client.exactNameMatch },
  };
}
