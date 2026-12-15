import { prisma } from "@/lib/prisma";
import { Platform, Prisma, RunStatus, SerpEngine, type Sentiment } from "@/generated/prisma/client";
import { resolveExtractedBrands } from "@/lib/brand-resolution";
import { isLiveSearchModel } from "@/lib/citations";
import { promptKey } from "@/lib/parse-prompts";
import { SERP_PLATFORMS } from "@/lib/geo-platform-map";

/**
 * AI Overview and Copilot as platforms (the user's call, 2026-12-15: next to Perplexity and in
 * every percentage, on every page and report). A Google & Bing check's answers stay in
 * SerpCheck / SerpAnswer for the Google & Bing tab, and a copy of each one Google or Bing gave
 * goes into the Live Search run it belongs with, as a RawResponse under the GOOGLE_AI_OVERVIEW
 * or BING_COPILOT platform with its ParsedResult, brand Mentions and Citations, saved the way
 * run-persistence.ts saves a Live Search answer. Every page and report reads runs' answers, so
 * they count everywhere without each one knowing about Google & Bing.
 *
 * Which run: the client's latest completed check that started within a day of the run (the
 * scheduled check runs a couple of hours after the night's Live Search; a Live Search retried
 * the next night still finds it). A search with no AI Overview, or one that failed, has no
 * answer to copy, so it's left out like a failed call (the Google & Bing tab counts it as a
 * search that didn't mention the client). Google's regular results aren't a platform: they stay
 * out of every percentage, shown only as Prompt Rankings' Google column (via Run.serpCheckId).
 */

const PAIR_WINDOW_MS = 24 * 60 * 60 * 1000;

const PLATFORM_FOR: Record<SerpEngine, Platform> = {
  GOOGLE_AI_OVERVIEW: Platform.GOOGLE_AI_OVERVIEW,
  BING_COPILOT: Platform.BING_COPILOT,
};

// The model name the copies are saved under: these are live web answers, and every page tells a
// Live Search's answers apart by "Live Search" in the model name (isLiveSearchModel).
const MODEL_ID: Record<SerpEngine, string> = {
  GOOGLE_AI_OVERVIEW: "Google AI Overview (Live Search)",
  BING_COPILOT: "Bing Copilot (Live Search)",
};

type SerpSource = { position: number; url: string; title: string | null; domain: string };
const sourcesOf = (v: Prisma.JsonValue): SerpSource[] =>
  Array.isArray(v)
    ? v.filter(
        (s): s is SerpSource =>
          !!s && typeof s === "object" && typeof (s as SerpSource).url === "string" && typeof (s as SerpSource).domain === "string",
      )
    : [];

/**
 * Puts the AI Overview and Copilot answers of the check that goes with this run (see above) into
 * it, replacing any it had; with no such check, removes them. Only a completed Live Search run.
 */
export async function syncRunSerpAnswers(runId: string): Promise<{ checkId: string | null; answers: number }> {
  const run = await prisma.run.findUnique({
    where: { id: runId },
    select: { id: true, clientId: true, startedAt: true, status: true, serpCheckId: true },
  });
  if (!run || run.status !== RunStatus.COMPLETE) return { checkId: null, answers: 0 };

  // The run's own answers: whether it's a Live Search, and each prompt's id by its text.
  const own = await prisma.rawResponse.findMany({
    where: { runId, platform: { notIn: SERP_PLATFORMS as Platform[] } },
    select: { promptId: true, modelId: true, prompt: { select: { text: true } } },
  });
  const isLive = own.some((r) => isLiveSearchModel(r.modelId));
  const check = isLive
    ? await prisma.serpCheck.findFirst({
        where: {
          clientId: run.clientId,
          status: RunStatus.COMPLETE,
          startedAt: {
            gte: new Date(run.startedAt.getTime() - PAIR_WINDOW_MS),
            lte: new Date(run.startedAt.getTime() + PAIR_WINDOW_MS),
          },
        },
        orderBy: { startedAt: "desc" },
        select: { id: true },
      })
    : null;
  const clear = prisma.rawResponse.deleteMany({ where: { runId, platform: { in: SERP_PLATFORMS as Platform[] } } });
  if (!check) {
    if (run.serpCheckId) await prisma.$transaction([clear, prisma.run.update({ where: { id: runId }, data: { serpCheckId: null } })]);
    return { checkId: null, answers: 0 };
  }

  const [answers, client, brand] = await Promise.all([
    prisma.serpAnswer.findMany({
      where: { checkId: check.id, shown: true, error: null },
      orderBy: { createdAt: "asc" },
    }),
    prisma.client.findUniqueOrThrow({
      where: { id: run.clientId },
      select: { domain: true, otherNames: true, exactNameMatch: true },
    }),
    prisma.brand.findFirst({ where: { clientId: run.clientId, isClientBrand: true }, select: { id: true, name: true } }),
  ]);

  const promptIdByKey = new Map<string, string>();
  for (const r of own) if (!promptIdByKey.has(promptKey(r.prompt.text))) promptIdByKey.set(promptKey(r.prompt.text), r.promptId);
  // One answer per prompt, platform and location (the run's unique key); prompts this run didn't ask are left out.
  const seen = new Set<string>();
  const copies = answers.filter((a) => {
    const promptId = promptIdByKey.get(a.promptKey);
    const key = `${promptId}|${a.engine}|${a.locationId ?? ""}`;
    if (!promptId || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const brandIdByName = brand
    ? await resolveExtractedBrands(
        {
          id: run.clientId,
          brandId: brand.id,
          brandName: brand.name,
          domain: client.domain,
          otherNames: client.otherNames,
          exactNameMatch: client.exactNameMatch,
        },
        copies.flatMap((a) => a.brands),
      )
    : new Map<string, string>();

  // A mention only in the sources is neutral, as for a Live Search answer (run-persistence.ts).
  const sentimentOf = (a: (typeof copies)[number]): Sentiment | null => (!a.mentioned ? null : !a.named ? "NEUTRAL" : a.sentiment);
  const rowKey = (promptId: string, platform: string, locationId: string | null) => `${promptId}|${platform}|${locationId ?? ""}`;

  // In bulk (a few statements however many answers: one at a time, MacuMira's 192 answers with
  // their sources and brands ran past the time limit), replacing the run's copies in one go.
  await prisma.$transaction(
    async (tx) => {
      await tx.rawResponse.deleteMany({ where: { runId, platform: { in: SERP_PLATFORMS as Platform[] } } });
      const created = await tx.rawResponse.createManyAndReturn({
        data: copies.map((a) => ({
          runId,
          promptId: promptIdByKey.get(a.promptKey)!,
          platform: PLATFORM_FOR[a.engine],
          locationId: a.locationId,
          modelId: MODEL_ID[a.engine],
          responseText: a.text,
        })),
        select: { id: true, promptId: true, platform: true, locationId: true },
      });
      const rawIds = new Map(created.map((r) => [rowKey(r.promptId, r.platform, r.locationId), r.id]));
      const rawIdOf = (a: (typeof copies)[number]) => rawIds.get(rowKey(promptIdByKey.get(a.promptKey)!, PLATFORM_FOR[a.engine], a.locationId))!;
      const parsed = await tx.parsedResult.createManyAndReturn({
        data: copies.map((a) => ({
          rawResponseId: rawIdOf(a),
          clientBrandMentioned: a.mentioned,
          clientBrandRank: a.mentioned ? (a.rank ?? 1) : null,
          sentiment: sentimentOf(a),
          excerpt: a.excerpt || null,
        })),
        select: { id: true, rawResponseId: true },
      });
      const parsedIds = new Map(parsed.map((r) => [r.rawResponseId, r.id]));
      await tx.mention.createMany({
        data: copies.flatMap((a) =>
          a.brands.map((name, i) => {
            const brandId = brandIdByName.get(name.toLowerCase()) ?? null;
            return {
              parsedResultId: parsedIds.get(rawIdOf(a))!,
              brandId,
              rawLabel: name,
              position: i + 1,
              sentiment: brand && brandId === brand.id ? sentimentOf(a) : null,
            };
          }),
        ),
      });
      await tx.citation.createMany({
        data: copies.flatMap((a) =>
          sourcesOf(a.sources).map((c) => ({ rawResponseId: rawIdOf(a), position: c.position, url: c.url, title: c.title, domain: c.domain })),
        ),
      });
      await tx.run.update({ where: { id: runId }, data: { serpCheckId: check.id } });
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
  return { checkId: check.id, answers: copies.length };
}

/** After a check completes: every completed run within a day of it picks up its check again. */
export async function syncCheckRuns(checkId: string): Promise<void> {
  const check = await prisma.serpCheck.findUnique({ where: { id: checkId }, select: { clientId: true, startedAt: true } });
  if (!check) return;
  const runs = await prisma.run.findMany({
    where: {
      clientId: check.clientId,
      status: RunStatus.COMPLETE,
      startedAt: {
        gte: new Date(check.startedAt.getTime() - PAIR_WINDOW_MS),
        lte: new Date(check.startedAt.getTime() + PAIR_WINDOW_MS),
      },
    },
    select: { id: true },
  });
  for (const r of runs) {
    const { checkId: used, answers } = await syncRunSerpAnswers(r.id);
    if (used) console.log(`[serp-platforms] run ${r.id}: ${answers} AI Overview and Copilot answers from check ${used}`);
  }
}
