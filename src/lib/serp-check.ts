import { Agent, fetch as undiciFetch } from "undici";
import { prisma } from "@/lib/prisma";
import { Prisma, RunStatus, SerpEngine } from "@/generated/prisma/client";
import { getTrackedPromptSet } from "@/lib/tracked-prompts";
import { liveAsks, pipelineLocations } from "@/lib/client-locations";
import { labelNamesClient, pipelineAliases } from "@/lib/client-names";
import { isOwnSite, siteDomain } from "@/lib/citations";
import { promptKey } from "@/lib/parse-prompts";
import { internalHeaders } from "@/lib/internal-key";
import { pythonJson } from "@/lib/python-reply";
import { isDue } from "@/lib/due-clients";
import { STALE_RUN_MS } from "@/lib/scheduled-run";
import { mapSentiment, type PipelineSentiment } from "@/lib/geo-platform-map";
import { syncCheckRuns } from "@/lib/serp-platforms";

/**
 * The Google & Bing check (the user's go-ahead, 2026-12-14): each tracked prompt's Google AI
 * Overview and Bing Copilot answer, fetched through SerpApi by the Python function
 * api/serp_check.py and saved to SerpCheck / SerpAnswer. It runs on the client's Live Search
 * schedule (the nightly check queues it after the night's Live Searches) or from the tab's Check
 * now button. The tab is team only; since 2026-12-15 the AI Overview and Copilot answers are also
 * copied into the Live Search run they go with, so they count on every page (serp-platforms.ts).
 */

// SerpApi searches per prompt asked (per location): Google ~1.8, since most AI Overviews load in
// a second search, plus Copilot's 1 (the 2026-12-14 tests: 15 searches for 9 overviews).
export const SERP_SEARCHES_PER_ASK = 2.8;
// The plan allows 1,000 searches an hour (Developer plan); the nightly check paces the night's
// checks to about this many an hour, so one client's burst on top still stays under it.
export const SERP_SEARCHES_PER_HOUR = 600;

// The check can take up to the Python function's 800s limit. Since 2026-12-15 its reply starts at
// once and keeps the line busy (src/lib/python-reply.ts); these limits stay as a backstop.
const serpAgent = new Agent({ headersTimeout: 900_000, bodyTimeout: 900_000 });

/** PYTHON_SERP_CHECK_URL wins for local dev; otherwise the stable production domain (see scheduled-run.ts pipelineUrl). */
function serpCheckUrl(): string {
  if (process.env.PYTHON_SERP_CHECK_URL) return process.env.PYTHON_SERP_CHECK_URL;
  return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/api/serp_check`;
}

const ENGINE: Record<string, SerpEngine> = {
  google_ai_overview: SerpEngine.GOOGLE_AI_OVERVIEW,
  bing_copilot: SerpEngine.BING_COPILOT,
};

interface SerpCheckCell {
  promptText: string;
  locationId: string | null;
  engine: string;
  shown: boolean;
  responseText: string;
  error: string | null;
  citations: { url: string; title: string | null; domain: string }[];
  // Google only: the same search's page-1 regular results; null when that search failed.
  organic?: { position: number; url: string; title: string | null; domain: string }[] | null;
  searches: number;
  parsed: { mentioned: boolean; rank: number | null; sentiment?: PipelineSentiment; excerpt?: string; extractedBrands: string[] };
}

export type SerpCheckResult =
  | { ok: true; checkId: string; searches: number; answers: number }
  | { ok: false; reason: "already_running" | "archived" | "not_found" | "no_brand" | "no_prompts" | "no_key"; message: string }
  | { ok: false; reason: "failed"; checkId: string; message: string };

/** How many prompts a check asks (each once per location it's tracked in), and about how many searches that is. */
export async function serpCheckSize(clientId: string): Promise<{ asks: number; searches: number }> {
  const [set, locations] = await Promise.all([
    getTrackedPromptSet(clientId),
    prisma.clientLocation.findMany({ where: { clientId }, select: { id: true } }),
  ]);
  const asks = liveAsks(set?.prompts ?? [], new Set(locations.map((l) => l.id)));
  return { asks, searches: Math.round(asks * SERP_SEARCHES_PER_ASK) };
}

export async function runSerpCheck(clientId: string, triggeredBy: string): Promise<SerpCheckResult> {
  if (!process.env.SERPAPI_KEY) {
    return { ok: false, reason: "no_key", message: "SERPAPI_KEY isn't set on Vercel yet, so Google & Bing can't be checked." };
  }
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { name: true, domain: true, otherNames: true, exactNameMatch: true, archivedAt: true },
  });
  if (!client) return { ok: false, reason: "not_found", message: "Client not found." };
  if (client.archivedAt) return { ok: false, reason: "archived", message: "This client is archived." };

  const inProgress = await prisma.serpCheck.findFirst({ where: { clientId, status: RunStatus.RUNNING } });
  if (inProgress) {
    if (Date.now() - inProgress.startedAt.getTime() < STALE_RUN_MS) {
      return { ok: false, reason: "already_running", message: "A Google & Bing check is already running for this client." };
    }
    // Stopped by the platform's time limit without reaching its own catch: stop it blocking.
    await prisma.serpCheck.update({
      where: { id: inProgress.id },
      data: { status: RunStatus.FAILED, completedAt: new Date(), error: "Stopped without finishing" },
    });
  }

  const brand = await prisma.brand.findFirst({ where: { clientId, isClientBrand: true }, select: { name: true } });
  if (!brand) return { ok: false, reason: "no_brand", message: "This client has no brand set up." };
  const set = await getTrackedPromptSet(clientId);
  if (!set?.prompts.length) return { ok: false, reason: "no_prompts", message: "This client has no tracked prompts." };

  const check = await prisma.serpCheck.create({ data: { clientId, triggeredBy, status: RunStatus.RUNNING } });
  const fail = async (message: string): Promise<SerpCheckResult> => {
    console.error(`[serp-check] check ${check.id} (client ${clientId}) failed: ${message}`);
    await prisma.serpCheck.update({
      where: { id: check.id },
      data: { status: RunStatus.FAILED, completedAt: new Date(), error: message.slice(0, 1000) },
    });
    return { ok: false, reason: "failed", checkId: check.id, message };
  };

  let results: SerpCheckCell[];
  let searches: number;
  try {
    const res = await undiciFetch(serpCheckUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...internalHeaders() },
      body: JSON.stringify({
        brand: brand.name,
        aliases: pipelineAliases({ name: brand.name, domain: client.domain, otherNames: client.otherNames, exactNameMatch: client.exactNameMatch }),
        exact_match: client.exactNameMatch,
        prompts: set.prompts.map((p) => ({ text: p.text, locationIds: p.locationIds ?? [] })),
        locations: await pipelineLocations(clientId),
      }),
      dispatcher: serpAgent,
    });
    if (!res.ok) return fail(`serp_check returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = await pythonJson<{ results: SerpCheckCell[]; meta: { searches: number } }>(res, "serp_check");
    results = body.results;
    searches = body.meta?.searches ?? 0;
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  try {
    const own = siteDomain(client.domain);
    const names = { name: brand.name, domain: client.domain, otherNames: client.otherNames, exactNameMatch: client.exactNameMatch };
    const rows = results
      .filter((r) => ENGINE[r.engine])
      .map((r) => {
        const sources = (r.citations ?? []).map((c, i) => ({ position: i + 1, url: c.url, title: c.title, domain: c.domain }));
        const citedAt = r.shown ? (sources.find((s) => isOwnSite(s.domain, own))?.position ?? null) : null;
        const named = r.shown && r.parsed.mentioned;
        const organic = ENGINE[r.engine] === SerpEngine.GOOGLE_AI_OVERVIEW && Array.isArray(r.organic) ? r.organic : null;
        const ownOrganic = (organic ?? []).filter((o) => isOwnSite(o.domain, own)).map((o) => o.position);
        return {
          checkId: check.id,
          promptText: r.promptText,
          promptKey: promptKey(r.promptText),
          locationId: r.locationId,
          engine: ENGINE[r.engine],
          shown: r.shown,
          text: r.responseText ?? "",
          error: r.error ? r.error.slice(0, 500) : null,
          named,
          citedAt,
          // The portal's rule (2026-11-12/13): the client's own site cited counts as a mention, and
          // a mention the text doesn't place in a list (or a cited-only one) ranks #1.
          mentioned: named || citedAt !== null,
          rank: named ? namedRank(r, names) : citedAt !== null ? 1 : null,
          brands: r.shown ? r.parsed.extractedBrands : [],
          sources,
          organic: organic ?? Prisma.DbNull,
          organicRank: ownOrganic.length ? Math.min(...ownOrganic) : null,
          sentiment: named && r.parsed.sentiment ? mapSentiment(r.parsed.sentiment) : null,
          excerpt: named && r.parsed.excerpt ? r.parsed.excerpt : null,
        };
      });
    await prisma.serpAnswer.createMany({ data: rows });
    await prisma.serpCheck.update({
      where: { id: check.id },
      data: { status: RunStatus.COMPLETE, completedAt: new Date(), searches },
    });
    // Into the Live Search run they go with, so they count on every page. The check itself is
    // done and saved either way.
    await syncCheckRuns(check.id).catch((err) => console.error(`[serp-check] check ${check.id}: copying its answers into a run failed:`, err));
    return { ok: true, checkId: check.id, searches, answers: rows.length };
  } catch (err) {
    return fail(`saving the answers failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Where an answer that names the client ranks it: its place among the companies the answer
 * recommends, in the brand extraction's order. Not the parser's list position the four AI
 * platforms use: Copilot puts each company in a heading with bullet points under it, and AI
 * Overviews nest bullet points under each company, so counting bullets put AKIC #13 in an
 * overview where it's the 4th company (2026-12-14 test). Named but not among the companies
 * (a passing mention): #1, the portal's rule for a name outside the AI's list. With no
 * extraction to go on (its call failed), the parser's position.
 */
function namedRank(r: SerpCheckCell, names: Parameters<typeof labelNamesClient>[1]): number {
  const brands = r.parsed.extractedBrands ?? [];
  if (!brands.length) return r.parsed.rank ?? 1;
  const at = brands.findIndex((b) => labelNamesClient(b, names));
  return at >= 0 ? at + 1 : 1;
}

/** The scheduled path (the queue consumer): never throws, since a throw would make the queue check again. */
export async function runScheduledSerpCheck(clientId: string): Promise<void> {
  try {
    const result = await runSerpCheck(clientId, "cron");
    if (!result.ok) console.log(`[serp-check] client ${clientId} wasn't checked: ${result.reason} (${result.message})`);
  } catch (err) {
    console.error(`[serp-check] client ${clientId}:`, err);
  }
}

/** The queue job the nightly check sends for one client's Google & Bing check. */
export interface SerpCheckJob {
  kind: "serp-check";
  clientId: string;
}

/**
 * Clients due a Google & Bing check tonight: the same schedule rule as their Live Search
 * (src/lib/due-clients.ts), counted from their last completed check, so one that fails is
 * tried again the following nights like a Live Search. With the size of each, for pacing.
 */
export async function serpChecksDue(now: Date): Promise<{ clientId: string; searches: number }[]> {
  if (!process.env.SERPAPI_KEY) return [];
  const clients = await prisma.client.findMany({
    where: { schedule: { not: "MANUAL" }, archivedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      schedule: true,
      serpChecks: { where: { status: RunStatus.COMPLETE }, orderBy: { startedAt: "desc" }, take: 1, select: { startedAt: true } },
    },
  });
  const due = clients.filter((c) => isDue(c.schedule, c.serpChecks[0]?.startedAt ?? null, now));
  return Promise.all(due.map(async (c) => ({ clientId: c.id, searches: (await serpCheckSize(c.id)).searches })));
}

/**
 * When each of the night's checks starts, in minutes after the nightly check: one after the
 * other, paced so the searches come to about SERP_SEARCHES_PER_HOUR (and at least 3 minutes apart).
 */
export function serpCheckStarts(searches: number[], firstStartMinutes: number): number[] {
  const starts: number[] = [];
  let used = 0;
  for (const n of searches) {
    const paced = firstStartMinutes + (used / SERP_SEARCHES_PER_HOUR) * 60;
    starts.push(Math.ceil(Math.max(paced, starts.length ? starts[starts.length - 1] + 3 : firstStartMinutes)));
    used += n;
  }
  return starts;
}
