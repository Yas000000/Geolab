import { handleCallback } from "@vercel/queue";
import { runScheduledClient } from "@/lib/scheduled-run";
import { alertIfScheduledRunFailed, sendRoundSummary, type RoundSummaryJob } from "@/lib/run-emails";
import { runScheduledSerpCheck, type SerpCheckJob } from "@/lib/serp-check";

export const runtime = "nodejs";
export const maxDuration = 800; // Pro plan ceiling -- runs wait on the full Python pipeline call

// The jobs on "llm-pipeline-jobs" (all sent by src/app/api/cron/nightly/route.ts): one client's
// scheduled run, the team's summary email once the night's runs are done (2026-12-14), or one
// client's Google & Bing check (2026-12-14).
type PipelineJob = { clientId: string } | RoundSummaryJob | SerpCheckJob;

/**
 * Queue consumer for "llm-pipeline-jobs" -- no public URL, unreachable from
 * the internet by Vercel's design, so no auth check needed here (unlike the
 * cron producer route, which does check CRON_SECRET).
 */
export const POST = handleCallback<PipelineJob>(async (message) => {
  if ("kind" in message) {
    if (message.kind === "round-summary") await sendRoundSummary(message);
    else if (message.kind === "serp-check") await runScheduledSerpCheck(message.clientId);
    return;
  }
  const result = await runScheduledClient(message.clientId);
  // Never throws, so a failed run isn't redelivered and run again.
  await alertIfScheduledRunFailed(message.clientId, result);
});
