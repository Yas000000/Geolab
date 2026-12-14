import { prisma } from "@/lib/prisma";
import { isDue } from "@/lib/due-clients";
import { clientsDueForCrawlCheck, runCrawlCheck } from "@/lib/crawl-check";
import { send } from "@vercel/queue";
import {
  FIRST_SCHEDULED_RUN_DELAY_MINUTES,
  ROUND_SUMMARY_AFTER_LAST_START_MINUTES,
  SCHEDULED_RUN_SPACING_MINUTES,
} from "@/lib/schedule-options";
import type { RoundSummaryJob } from "@/lib/run-emails";
import { serpCheckStarts, serpChecksDue, type SerpCheckJob } from "@/lib/serp-check";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // the monthly AI crawler checks run here, in parallel, ~15-60s each

/**
 * Fires once daily (vercel.json). Stays thin per Vercel's own current
 * guidance for cron routes -- no pipeline logic here, just enqueues one
 * job per due client onto the "llm-pipeline-jobs" queue. The actual work
 * happens in src/app/api/queues/run-scheduled-client/route.ts, each
 * invocation getting its own fresh execution-time budget.
 */
export async function GET(request: Request): Promise<Response> {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const clients = await prisma.client.findMany({
    where: { schedule: { not: "MANUAL" }, archivedAt: null },
    select: { id: true, schedule: true, lastScheduledRunAt: true },
    orderBy: { name: "asc" },
  });

  const now = new Date();
  const due = clients.filter((c) => isDue(c.schedule, c.lastScheduledRunAt, now));

  // One client starts every SCHEDULED_RUN_SPACING_MINUTES, not all at once (2026-11-23):
  // the queue starts every job the moment it's visible, and each run already asks each
  // AI platform 15 questions at a time, pacing only itself. Fifteen clients at once
  // would be ~225 calls per platform, far past Perplexity's ~3 requests a second, and
  // the refused calls become blank answers in that month's data. A Live Search run
  // takes 3-6 minutes, so 10 minutes apart they barely overlap.
  // idempotencyKey: a second cron call the same day (Vercel can deliver one twice)
  // can't queue a second run of the same client. The first starts FIRST_SCHEDULED_RUN_DELAY_MINUTES
  // in, once this route's own AI crawler checks (below) are done, not beside them.
  const day = now.toISOString().slice(0, 10);
  for (const [i, client] of due.entries()) {
    const delaySeconds = (FIRST_SCHEDULED_RUN_DELAY_MINUTES + i * SCHEDULED_RUN_SPACING_MINUTES) * 60;
    await send(
      "llm-pipeline-jobs",
      { clientId: client.id },
      {
        delaySeconds,
        // A delay can't outlast the message (default 24h), so it's kept a day past its start.
        retentionSeconds: Math.min(7 * 24 * 3600, delaySeconds + 24 * 3600),
        idempotencyKey: `scheduled-run:${client.id}:${day}`,
      },
    );
  }

  // The team's summary email for the night (src/lib/run-emails.ts), queued for once the last
  // run has had time to end. Only on nights something ran: the 1st and 15th, and retry nights.
  let summaryDelayMinutes: number | null = null;
  if (due.length > 0) {
    summaryDelayMinutes =
      FIRST_SCHEDULED_RUN_DELAY_MINUTES + (due.length - 1) * SCHEDULED_RUN_SPACING_MINUTES + ROUND_SUMMARY_AFTER_LAST_START_MINUTES;
    const job: RoundSummaryJob = { kind: "round-summary", day, clientIds: due.map((c) => c.id) };
    // An email mustn't stop the crawler checks below, so a queue error here is only logged.
    try {
      await send("llm-pipeline-jobs", job, {
        delaySeconds: summaryDelayMinutes * 60,
        retentionSeconds: Math.min(7 * 24 * 3600, summaryDelayMinutes * 60 + 24 * 3600),
        idempotencyKey: `round-summary:${day}`,
      });
    } catch (err) {
      console.error("[cron/nightly] the summary email job wasn't queued:", err);
      summaryDelayMinutes = null;
    }
  }

  // Google & Bing checks (src/lib/serp-check.ts) on the same schedule, once the night's Live
  // Searches are done, so they don't share the AI providers with them (brand extraction).
  // Paced to stay under SerpApi's searches-an-hour limit. Like the email, a queue error here
  // is only logged.
  const serpDue = await serpChecksDue(now).catch((err) => {
    console.error("[cron/nightly] couldn't work out the Google & Bing checks due:", err);
    return [];
  });
  const serpFirstStart =
    due.length > 0
      ? FIRST_SCHEDULED_RUN_DELAY_MINUTES + (due.length - 1) * SCHEDULED_RUN_SPACING_MINUTES + ROUND_SUMMARY_AFTER_LAST_START_MINUTES + 5
      : FIRST_SCHEDULED_RUN_DELAY_MINUTES;
  const serpStarts = serpCheckStarts(serpDue.map((c) => c.searches), serpFirstStart);
  let serpQueued = 0;
  for (const [i, c] of serpDue.entries()) {
    const job: SerpCheckJob = { kind: "serp-check", clientId: c.clientId };
    try {
      await send("llm-pipeline-jobs", job, {
        delaySeconds: serpStarts[i] * 60,
        retentionSeconds: Math.min(7 * 24 * 3600, serpStarts[i] * 60 + 24 * 3600),
        idempotencyKey: `serp-check:${c.clientId}:${day}`,
      });
      serpQueued++;
    } catch (err) {
      console.error(`[cron/nightly] the Google & Bing check for ${c.clientId} wasn't queued:`, err);
    }
  }

  // Monthly AI crawler access check, same non-MANUAL gate as the runs above.
  // Short calls (three vendor requests in parallel per client), so they run
  // here directly rather than through the queue.
  const crawlDue = await clientsDueForCrawlCheck(now);
  const crawlResults = await Promise.allSettled(crawlDue.map((id) => runCrawlCheck(id, "cron")));
  const crawlChecked = crawlResults.filter((r) => r.status === "fulfilled" && r.value.ok).length;

  return Response.json({
    checked: clients.length,
    enqueued: due.length,
    firstRunDelayMinutes: FIRST_SCHEDULED_RUN_DELAY_MINUTES,
    spacingMinutes: SCHEDULED_RUN_SPACING_MINUTES,
    summaryDelayMinutes,
    serpQueued,
    serpStartMinutes: serpStarts,
    crawlDue: crawlDue.length,
    crawlChecked,
  });
}
