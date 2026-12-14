import { prisma } from "@/lib/prisma";
import { RunStatus } from "@/generated/prisma/client";
import { STALE_RUN_MS } from "@/lib/scheduled-run";
import { getTrackedPromptSet } from "@/lib/tracked-prompts";
import { promptKey } from "@/lib/parse-prompts";

/**
 * Deletes prompts from a client for good (GEO Rankings > tick prompts > Delete, team
 * only; the user's request, 2026-12-14): gone from the tracked list (Settings), and
 * every answer ever recorded for them is deleted, so every page that counts answers
 * (Rankings, Dashboard, Citations, AI Searches, Competitors, Performance, Backlink
 * Targets, new reports) works its figures out without them, past Live Searches
 * included. Their rows in an imported benchmark's prompt table go too, so the
 * benchmark and later figures cover the same prompts. The benchmark's own stated
 * figures, saved reports and built outreach plans are stored documents and stay
 * as they were.
 *
 * Matched by prompt text (promptKey, the key Rankings groups rows by): each run keeps
 * its own copy of the list, so one prompt has a row per run, and it goes from every
 * location the client tracks it in.
 */

export type DeletePromptsResult =
  | { ok: true; prompts: number; answers: number; benchmarkRows: number; serpAnswers: number }
  | { ok: false; status: number; error: string };

export async function deletePrompts(clientId: string, texts: string[]): Promise<DeletePromptsResult> {
  const keys = new Set(texts.map(promptKey).filter(Boolean));
  if (keys.size === 0) return { ok: false, status: 400, error: "Pick at least one prompt." };

  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { name: true } });
  if (!client) return { ok: false, status: 404, error: "Client not found." };

  // A run still saving answers would fail on a prompt deleted under it, so wait for it.
  // One that stopped moving long ago (scheduled-run's own cutoff) doesn't count.
  const running = await prisma.run.findFirst({
    where: {
      clientId,
      status: { in: [RunStatus.PENDING, RunStatus.RUNNING] },
      startedAt: { gt: new Date(Date.now() - STALE_RUN_MS) },
    },
    select: { id: true },
  });
  if (running) {
    return { ok: false, status: 409, error: `A Live Search is running for ${client.name}. Delete prompts once it finishes.` };
  }

  // Never leave the client with nothing to ask: with an empty list the next run would
  // fall back to an older one (getTrackedPromptSet skips empty sets).
  const tracked = await getTrackedPromptSet(clientId);
  if (tracked && tracked.prompts.every((p) => keys.has(promptKey(p.text)))) {
    return {
      ok: false,
      status: 400,
      error: `That would leave ${client.name} with no prompts. Keep at least one, or replace the list in Settings.`,
    };
  }

  const [copies, benchmark] = await Promise.all([
    prisma.prompt.findMany({ where: { promptSet: { clientId } }, select: { id: true, text: true } }),
    prisma.benchmarkPromptResult.findMany({ where: { snapshot: { clientId } }, select: { id: true, promptText: true } }),
  ]);
  const gone = copies.filter((p) => keys.has(promptKey(p.text)));
  const goneBenchmark = benchmark.filter((b) => keys.has(promptKey(b.promptText)));
  const promptIds = gone.map((p) => p.id);
  const benchmarkIds = goneBenchmark.map((b) => b.id);
  const matched = new Set([...gone.map((p) => promptKey(p.text)), ...goneBenchmark.map((b) => promptKey(b.promptText))]);
  if (promptIds.length === 0 && benchmarkIds.length === 0) {
    return { ok: false, status: 404, error: `Those prompts aren't in ${client.name}'s list any more. Reload the page.` };
  }

  // Answers first: RawResponse -> Prompt is RESTRICT. Deleting an answer cascades to
  // its parsed result, mentions and citations.
  // The prompt's Google & Bing answers (src/lib/serp-check.ts) go too: they're matched by the same key.
  const [answers, , benchmarkRows, serpAnswers] = await prisma.$transaction([
    prisma.rawResponse.deleteMany({ where: { promptId: { in: promptIds } } }),
    prisma.prompt.deleteMany({ where: { id: { in: promptIds } } }),
    prisma.benchmarkPromptResult.deleteMany({ where: { id: { in: benchmarkIds } } }),
    prisma.serpAnswer.deleteMany({ where: { check: { clientId }, promptKey: { in: [...keys] } } }),
  ]);
  return {
    ok: true,
    prompts: matched.size,
    answers: answers.count,
    benchmarkRows: benchmarkRows.count,
    serpAnswers: serpAnswers.count,
  };
}
