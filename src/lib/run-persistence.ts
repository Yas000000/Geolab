import { prisma } from "@/lib/prisma";
import { Platform, RunStatus } from "@/generated/prisma/client";
import { PLATFORM_MAP, mapSentiment, type PipelineSentiment } from "@/lib/geo-platform-map";
import { resolveBrandNames } from "@/lib/brand-resolution";
import { isOwnSite, siteDomain } from "@/lib/citations";
import { isExactClientLabel, pipelineAliases } from "@/lib/client-names";
import { Agent, fetch as undiciFetch } from "undici";
import { internalHeaders } from "@/lib/internal-key";
import { pythonJson } from "@/lib/python-reply";
import type { ScheduleValue } from "@/lib/schedule-options";

// The Python pipeline used to reply only once the whole run was done, so no
// response headers arrived until then. Node's built-in fetch gives up after
// 300s without headers (undici's default headersTimeout/bodyTimeout) --
// that would silently cap every run at 300s even though the run routes'
// maxDuration is 800s (Pro plan). Set just above 800s so the platform's
// own duration limit, not this client, is what ends a stuck call. Since
// 2026-12-15 the reply starts at once and keeps the line busy while the run
// works (src/lib/python-reply.ts); these limits stay as a backstop.
const pipelineAgent = new Agent({ headersTimeout: 900_000, bodyTimeout: 900_000 });

interface PipelinePromptGroup {
  category: string;
  categoryLabel: string;
  // locationIds: the client's locations the prompt is tracked in, echoed back so the run's
  // prompt list keeps them (getTrackedPromptSet copies the latest list into the next run).
  prompts: { text: string; score: number | null; reason: string; position: number; locationIds?: string[] }[];
}

interface PipelineResultCell {
  promptPosition: number;
  promptText: string;
  category: string;
  platform: string;
  locationId?: string | null; // the location it was searched from (Live Search with locations), else null
  modelId: string;
  responseText: string;
  error: string | null;
  // Live Search only; absent/empty for Training Search. spans: the parts of
  // responseText the page backs (see Citation.spans in schema.prisma).
  citations?: { url: string; title: string | null; domain: string; spans?: [number, number][] }[];
  // Live Search only: the web searches the platform ran ([] = none); null/absent = not recorded.
  searches?: string[] | null;
  parsed: {
    mentioned: boolean;
    rank: number | null;
    sentiment: PipelineSentiment;
    excerpt: string;
    brandsInResponse: [string, number | null][];
    topItems: [number, string][];
    extractedBrands: string[];
  };
}

interface PipelineResponse {
  promptGroups: PipelinePromptGroup[];
  results: PipelineResultCell[];
  meta: { totalPrompts: number; platformsQueried: string[]; generationWarnings: string[] };
}

export async function findOrCreateClient(
  name: string,
  domain: string,
  extra?: { schedule?: ScheduleValue; ga4PropertyId?: string; gscSiteUrl?: string },
) {
  const existing = await prisma.client.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
  });
  // Adding an archived client again restores it, history and all, rather than
  // running against a client the list hides.
  if (existing?.archivedAt) {
    return prisma.client.update({ where: { id: existing.id }, data: { archivedAt: null } });
  }
  if (existing) return existing;
  return prisma.client.create({
    data: {
      name,
      domain,
      schedule: extra?.schedule,
      ga4PropertyId: extra?.ga4PropertyId,
      gscSiteUrl: extra?.gscSiteUrl,
    },
  });
}

export async function findOrCreateBrand(clientId: string, name: string, isClientBrand: boolean) {
  const existing = await prisma.brand.findFirst({
    where: { clientId, name: { equals: name, mode: "insensitive" } },
  });
  if (existing) return existing;
  return prisma.brand.create({ data: { clientId, name, isClientBrand } });
}

/**
 * Calls the Python run_pipeline function and persists everything it returns:
 * Prompt rows (from promptGroups), then RawResponse/ParsedResult/Mention
 * rows (from results), then marks the Run COMPLETE or FAILED. Shared by
 * every route that triggers a run (auto-generated services or manually
 * pasted prompts) -- the pipeline's response contract is identical either
 * way, so this function doesn't need to know or care which path produced it.
 */
export async function callPipelineAndPersist(params: {
  runId: string;
  promptSetId: string;
  clientId: string;
  brandId: string;
  brandName: string;
  pipelineUrl: string;
  pipelineBody: object;
}): Promise<{ status: "COMPLETE" | "FAILED"; error?: string }> {
  const { runId, promptSetId, clientId, brandId, brandName, pipelineUrl, pipelineBody } = params;

  // Every run path comes through here, so the client's other names (Settings / Add
  // Client) and its bare domain reach the parser as aliases on all of them: an answer
  // that names only "Alaco", or writes "alacoladder.com", counts as a mention.
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { domain: true, otherNames: true, exactNameMatch: true },
  });
  const names = {
    name: brandName,
    domain: client?.domain ?? null,
    otherNames: client?.otherNames ?? [],
    exactNameMatch: client?.exactNameMatch ?? false,
  };
  const otherNames = names.otherNames;
  // "Match the name exactly" (Settings): the parser counts the names only as whole words
  // with the same capitals (python_pipeline/parser.py exact_name_pattern).
  const body = { ...pipelineBody, aliases: pipelineAliases(names), exact_match: names.exactNameMatch };

  let pipeline: PipelineResponse;
  try {
    const res = await undiciFetch(pipelineUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...internalHeaders() },
      body: JSON.stringify(body),
      dispatcher: pipelineAgent,
    });
    if (!res.ok) {
      throw new Error(`run_pipeline returned ${res.status}: ${await res.text()}`);
    }
    pipeline = await pythonJson<PipelineResponse>(res, "run_pipeline");
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    // Logged here, not only returned: the scheduled path has no screen to show it on
    // (2026-12-01: AKIC's Dec 1 run failed and the logs said only "pipeline_failed").
    console.error(`[run-persistence] run ${runId} failed calling the pipeline:`, err);
    await prisma.run.update({
      where: { id: runId },
      data: { status: RunStatus.FAILED, completedAt: new Date() },
    });
    return { status: "FAILED", error };
  }

  try {
    // Prompt rows -- created individually (not createMany) so we get back
    // generated ids to link RawResponse.promptId. $transaction's batch form
    // requires each array element to be an un-awaited PrismaPromise (no
    // .then() chained on it), so positions are zipped back in afterward
    // using the same order the create calls were built in.
    const flatPromptSpecs = pipeline.promptGroups.flatMap((group) =>
      group.prompts.map((p) => ({ group, p })),
    );
    const createdPrompts = await prisma.$transaction(
      flatPromptSpecs.map(({ group, p }) =>
        prisma.prompt.create({
          data: {
            promptSetId,
            category: group.category,
            text: p.text,
            position: p.position,
            locationIds: p.locationIds ?? [],
          },
        }),
      ),
    );
    const promptIdByPosition = new Map<number, string>(
      createdPrompts.map((row, i) => [flatPromptSpecs[i].p.position, row.id]),
    );

    // Brand resolution pre-pass: every distinct extracted name across this
    // run's result cells, resolved against the client's full cross-run
    // Brand/BrandAlias history (see resolveBrandNames for the whole-word
    // substring-alias merge algorithm, e.g. "Polarion ALM" / "Siemens
    // Polarion ALM" resolving to one Brand). Runs sequentially, before the
    // big write transaction, so two cells introducing the same brand-new
    // name in one run can't race-create it twice.
    const uniqueExtractedNames = new Set<string>();
    for (const r of pipeline.results) {
      for (const name of r.parsed.extractedBrands) uniqueExtractedNames.add(name);
    }
    // The client's own names go straight to its brand, so an extracted "Alaco" never
    // becomes a competitor Brand row. Under exact matching that includes "SignUp.com"
    // style spellings, and nothing else may merge into the client's brand: "SignUp Genius"
    // contains "SignUp" as a whole word but is a competitor.
    const clientNames = new Set([brandName, ...otherNames].map((n) => n.toLowerCase()));
    const isClientLabel = (n: string) =>
      clientNames.has(n.toLowerCase()) || (names.exactNameMatch && isExactClientLabel(n, names));
    const extracted = Array.from(uniqueExtractedNames);
    const brandIdByName = await resolveBrandNames(
      clientId,
      extracted.filter((n) => !isClientLabel(n)),
      brandId,
      { keepOutOfClientBrand: names.exactNameMatch },
    );
    for (const n of clientNames) brandIdByName.set(n, brandId);
    for (const n of extracted) if (isClientLabel(n)) brandIdByName.set(n.toLowerCase(), brandId);

    // A page of the client's own site cited as a source is a mention too,
    // even when the answer's text never names them (user's rule, 2026-11-12:
    // the client's domain counts as a mention however it's referenced).
    // Claude, Gemini and Perplexity list sources outside the answer text, so
    // the parser can't see these. Such a mention ranks #1, the same as a name
    // outside the AI's list (user's rule, 2026-11-13), with a neutral tone.
    const ownDomain = siteDomain(client?.domain);
    const sourceOnly = (r: PipelineResultCell) =>
      !r.parsed.mentioned && (r.citations ?? []).some((c) => isOwnSite(c.domain, ownDomain));

    const writeOps = pipeline.results.map((r) =>
      prisma.rawResponse.create({
        data: {
          runId,
          promptId: promptIdByPosition.get(r.promptPosition)!,
          platform: PLATFORM_MAP[r.platform as keyof typeof PLATFORM_MAP] as Platform,
          locationId: r.locationId ?? null,
          modelId: r.modelId,
          responseText: r.responseText,
          // Left out (null, "not recorded") unless the pipeline sent a list.
          ...(Array.isArray(r.searches) ? { searchQueries: r.searches.filter((q) => typeof q === "string") } : {}),
          citations: {
            create: (r.citations ?? []).map((c, i) => ({
              position: i + 1,
              url: c.url,
              title: c.title,
              domain: c.domain,
              ...(c.spans?.length ? { spans: c.spans } : {}),
            })),
          },
          parsedResult: {
            create: {
              clientBrandMentioned: r.parsed.mentioned || sourceOnly(r),
              clientBrandRank: sourceOnly(r) ? 1 : r.parsed.rank,
              sentiment: sourceOnly(r) ? "NEUTRAL" : mapSentiment(r.parsed.sentiment),
              excerpt: r.parsed.excerpt || null,
              mentions: {
                create: r.parsed.extractedBrands.map((name, i) => ({
                  brandId: brandIdByName.get(name.toLowerCase()) ?? null,
                  rawLabel: name,
                  position: i + 1,
                  sentiment:
                    brandIdByName.get(name.toLowerCase()) === brandId
                      ? mapSentiment(r.parsed.sentiment)
                      : null,
                })),
              },
            },
          },
        },
      }),
    );
    await prisma.$transaction(writeOps, { timeout: 30_000 });

    await prisma.run.update({
      where: { id: runId },
      data: { status: RunStatus.COMPLETE, completedAt: new Date() },
    });

    return { status: "COMPLETE" };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    // The pipeline answered (and was paid for) but its answers weren't saved: say which run and why.
    // (results may be missing if the reply was malformed: this line must not throw.)
    console.error(`[run-persistence] run ${runId} failed saving the pipeline's ${pipeline?.results?.length ?? "?"} answers:`, err);
    await prisma.run.update({
      where: { id: runId },
      data: { status: RunStatus.FAILED, completedAt: new Date() },
    });
    return { status: "FAILED", error };
  }
}
