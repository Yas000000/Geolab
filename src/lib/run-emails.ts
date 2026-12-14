import { prisma } from "@/lib/prisma";
import { RunStatus, type RunSchedule } from "@/generated/prisma/client";
import { nextScheduledNight } from "@/lib/due-clients";
import { PLATFORM_LABEL } from "@/lib/geo-platform-map";
import { STALE_RUN_MS, type RunReusingPromptsResult } from "@/lib/scheduled-run";
import {
  emailDay,
  emailLayout,
  emailTime,
  escapeHtml,
  portalUrl,
  sendEmail,
  teamEmails,
  type OutgoingEmail,
} from "@/lib/email";

/**
 * The team's two emails about scheduled runs (the user's pick, 2026-12-14):
 *  - an alert the moment a scheduled run fails, and
 *  - a summary once the night's scheduled runs are done (the 1st and 15th rounds, and the
 *    retry nights after them when a client didn't complete).
 * Both go to every active team login, never to a client. Runs started by hand (Run Now)
 * email nobody: the person who clicked sees the result on screen.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

type EmailContent = Omit<OutgoingEmail, "to" | "idempotencyKey">;

interface ClientForEmail {
  id: string;
  name: string;
  schedule: RunSchedule;
  lastScheduledRunAt: Date | null;
  scheduledLiveSearch: boolean;
}

const CLIENT_FOR_EMAIL = {
  id: true,
  name: true,
  schedule: true,
  lastScheduledRunAt: true,
  scheduledLiveSearch: true,
} as const;

const searchName = (live: boolean) => (live ? "Live Search" : "Training Search");

const P = 'style="margin:0 0 12px"';
const LINK = 'style="color:#ec1912;font-weight:600;text-decoration:none"';

/** When the nightly check will next try a client whose run didn't complete. */
function nextTry(client: ClientForEmail, now: Date): string {
  const next = nextScheduledNight(client.schedule, client.lastScheduledRunAt, now);
  if (!next) return "It won't run again on its own (its schedule is Manual). Run it from Settings when it's needed.";
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (next.getTime() - today <= 2 * DAY_MS) return `The portal tries it again on ${emailDay(next)}, from 9:00 UTC.`;
  return `That was its last try for now: its next scheduled run is ${emailDay(next)}. Run it from Settings if it's needed sooner.`;
}

// ---------------------------------------------------------------------------
// 1. A scheduled run failed
// ---------------------------------------------------------------------------

// What each failure means, in plain words. Reasons left out aren't failures: "already_running"
// means a run for the client is under way, "archived" and "client_not_found" mean it's gone.
const FAILURE_TEXT: Partial<Record<Exclude<RunReusingPromptsResult, { ok: true }>["reason"], string>> = {
  pipeline_failed: "It stopped with an error, and none of its answers were saved.",
  no_prompts: "It has no tracked prompts, so nothing was searched. Add them in Settings.",
  no_brand: "It has no brand set up, so nothing was searched.",
  no_domain: "It has no website in Settings, so nothing was searched.",
};

export function buildRunFailedEmail(
  client: ClientForEmail,
  reasonText: string,
  startedAt: Date,
  error: string | undefined,
  now: Date,
): EmailContent {
  const kind = searchName(client.scheduledLiveSearch);
  const subject = `${kind} failed: ${client.name}`;
  const settings = portalUrl(`/clients/${client.id}/settings`);
  const detail = error ? (error.length > 400 ? `${error.slice(0, 400)}...` : error) : null;
  const when = `${emailDay(startedAt)} at ${emailTime(startedAt)}`;
  const next = nextTry(client, now);

  const html = emailLayout(
    subject,
    `<p ${P}>The scheduled ${kind} for <strong>${escapeHtml(client.name)}</strong> (${when}) didn't complete.</p>
<p ${P}>${escapeHtml(reasonText)}</p>
${detail ? `<p ${P}><span style="color:#6b6b6b">Error:</span><br><code style="font-size:12px;word-break:break-word">${escapeHtml(detail)}</code></p>` : ""}
<p ${P}>${escapeHtml(next)}</p>
<p style="margin:16px 0 0"><a href="${settings}" ${LINK}>Open Settings for ${escapeHtml(client.name)}</a></p>`,
  );
  const text = [
    `The scheduled ${kind} for ${client.name} (${when}) didn't complete.`,
    reasonText,
    ...(detail ? [`Error: ${detail}`] : []),
    next,
    `Settings: ${settings}`,
  ].join("\n\n");
  return { subject, html, text };
}

/**
 * Emails the team when a scheduled run didn't complete. Called by the queue consumer right
 * after the run. Never throws: a throw there would make the queue run the client again.
 */
export async function alertIfScheduledRunFailed(clientId: string, result: RunReusingPromptsResult): Promise<void> {
  if (result.ok) return;
  const reasonText = FAILURE_TEXT[result.reason];
  if (!reasonText) return;
  try {
    const client = await prisma.client.findUnique({ where: { id: clientId }, select: CLIENT_FOR_EMAIL });
    if (!client) return;
    const now = new Date();
    const run =
      result.reason === "pipeline_failed"
        ? await prisma.run.findUnique({ where: { id: result.runId }, select: { startedAt: true } })
        : null;
    const email = buildRunFailedEmail(
      client,
      reasonText,
      run?.startedAt ?? now,
      result.reason === "pipeline_failed" ? result.error : undefined,
      now,
    );
    await sendEmail({
      ...email,
      to: await teamEmails(),
      idempotencyKey:
        result.reason === "pipeline_failed"
          ? `run-failed/${result.runId}`
          : `run-failed/${clientId}/${now.toISOString().slice(0, 10)}`,
    });
  } catch (err) {
    console.error(`[run-emails] the failure alert for client ${clientId} wasn't sent:`, err);
  }
}

// ---------------------------------------------------------------------------
// 2. The night's scheduled runs are done
// ---------------------------------------------------------------------------

/** The queue job the nightly check sends for after the night's last run (see the cron route). */
export interface RoundSummaryJob {
  kind: "round-summary";
  day: string; // YYYY-MM-DD, UTC
  clientIds: string[]; // the clients the nightly check started, in its order
}

type RowResult = "Complete" | "Failed" | "Stopped without finishing" | "Still running" | "Not started";

interface SummaryRow {
  client: ClientForEmail;
  result: RowResult;
  answers: number;
  blank: { platform: string; count: number }[];
  minutes: number | null;
}

export async function buildRoundSummary(day: string, clientIds: string[], now = new Date()): Promise<EmailContent | null> {
  const dayStart = new Date(`${day}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + DAY_MS);

  const found = await prisma.client.findMany({ where: { id: { in: clientIds } }, select: CLIENT_FOR_EMAIL });
  const byId = new Map(found.map((c) => [c.id, c]));
  const clients = clientIds.map((id) => byId.get(id)).filter((c): c is ClientForEmail => !!c);
  if (clients.length === 0) return null;

  // The night's scheduled run for each client: the latest one the nightly check started that day.
  const runs = await prisma.run.findMany({
    where: { clientId: { in: clientIds }, triggeredBy: "cron", startedAt: { gte: dayStart, lt: dayEnd } },
    orderBy: { startedAt: "desc" },
    select: { id: true, clientId: true, status: true, startedAt: true, completedAt: true },
  });
  const runByClient = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!runByClient.has(r.clientId)) runByClient.set(r.clientId, r);
  const runIds = [...runByClient.values()].map((r) => r.id);

  const [answerCounts, blankCounts] = await Promise.all([
    prisma.rawResponse.groupBy({ by: ["runId"], where: { runId: { in: runIds } }, _count: { _all: true } }),
    // A blank answer: the AI platform sent nothing back for that question (saved as "").
    prisma.rawResponse.groupBy({
      by: ["runId", "platform"],
      where: { runId: { in: runIds }, responseText: "" },
      _count: { _all: true },
    }),
  ]);
  const answersByRun = new Map(answerCounts.map((a) => [a.runId, a._count._all]));

  const rows: SummaryRow[] = clients.map((client) => {
    const run = runByClient.get(client.id);
    if (!run) return { client, result: "Not started", answers: 0, blank: [], minutes: null };
    let result: RowResult;
    if (run.status === RunStatus.COMPLETE) result = "Complete";
    else if (run.status === RunStatus.FAILED) result = "Failed";
    else result = now.getTime() - run.startedAt.getTime() < STALE_RUN_MS ? "Still running" : "Stopped without finishing";
    return {
      client,
      result,
      answers: answersByRun.get(run.id) ?? 0,
      blank: blankCounts
        .filter((b) => b.runId === run.id)
        .map((b) => ({ platform: PLATFORM_LABEL[b.platform] ?? b.platform, count: b._count._all }))
        .sort((a, b) => b.count - a.count),
      minutes: run.completedAt
        ? Math.max(1, Math.round((run.completedAt.getTime() - run.startedAt.getTime()) / 60_000))
        : null,
    };
  });

  const n = rows.length;
  const done = rows.filter((r) => r.result === "Complete").length;
  const answers = rows.reduce((s, r) => s + r.answers, 0);
  const blank = rows.reduce((s, r) => s + r.blank.reduce((t, b) => t + b.count, 0), 0);
  const notDone = rows.filter((r) => r.result !== "Complete");
  const live = clients.filter((c) => c.scheduledLiveSearch).length;
  const day1 = emailDay(dayStart);
  const fmt = (x: number) => x.toLocaleString("en-US");

  let subject: string;
  let intro: string;
  if (n === 1) {
    // A retry night is often one client: "Live Search on Wed, Dec 2: AKIC complete".
    const kind = searchName(clients[0].scheduledLiveSearch);
    const name = rows[0].client.name;
    subject = `${kind} on ${day1}: ${name} ${done === 1 ? "complete" : "didn't complete"}`;
    intro =
      done === 1
        ? `The scheduled ${kind} for ${name} ran on ${day1} and completed, with ${fmt(answers)} answers recorded.`
        : `The scheduled ${kind} for ${name} on ${day1} didn't complete.`;
  } else {
    const kind = live === n ? "Live Searches" : live === 0 ? "Training Searches" : "Scheduled searches";
    const kindLower = live === n || live === 0 ? kind : "searches";
    subject = `${kind} on ${day1}: ${done === n ? `all ${n} complete` : `${done} of ${n} complete`}`;
    intro =
      `The scheduled ${kindLower} for ${n} clients ran on ${day1}. ` +
      `${done === n ? "All of them" : `${done} of ${n}`} completed, with ${fmt(answers)} answers recorded.`;
  }
  if (blank > 0) {
    intro += ` ${fmt(blank)} ${blank === 1 ? "answer came" : "answers came"} back blank (the AI platform sent nothing back).`;
  }

  // Blank answers only mean something for a run that completed: a failed run saved none.
  const blankCount = (r: SummaryRow) => r.blank.reduce((t, b) => t + b.count, 0);
  const blankDetail = (r: SummaryRow) => (r.blank.length ? ` (${r.blank.map((b) => `${b.platform} ${b.count}`).join(", ")})` : "");
  const blankText = (r: SummaryRow) => (r.result === "Complete" ? `${blankCount(r)}${blankDetail(r)}` : "");

  const TH = 'style="text-align:left;padding:6px 8px;border-bottom:2px solid #e5e5e5;font-size:12px;color:#6b6b6b;font-weight:600"';
  const TD = 'style="padding:6px 8px;border-bottom:1px solid #eeeeee;vertical-align:top"';
  const TDN = 'style="padding:6px 8px;border-bottom:1px solid #eeeeee;vertical-align:top;text-align:right;white-space:nowrap"';
  const table = `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:13px;margin:0 0 16px">
<thead><tr><th ${TH}>Client</th><th ${TH}>Result</th><th ${TH.replace("text-align:left", "text-align:right")}>Answers</th><th ${TH}>Blank</th><th ${TH.replace("text-align:left", "text-align:right")}>Took</th></tr></thead>
<tbody>
${rows
  .map(
    (r) => `<tr><td ${TD}><a href="${portalUrl(`/clients/${r.client.id}/dashboard`)}" style="color:#1a1a1a;text-decoration:none">${escapeHtml(r.client.name)}</a></td>
<td ${TD}><span style="color:${r.result === "Complete" ? "#15803d" : "#b91c1c"};font-weight:600">${r.result}</span></td>
<td ${TDN}>${r.result === "Complete" ? fmt(r.answers) : ""}</td>
<td ${TD}>${escapeHtml(blankText(r))}</td>
<td ${TDN}>${r.minutes === null ? "" : `${r.minutes} min`}</td></tr>`,
  )
  .join("\n")}
</tbody></table>`;

  const retries = notDone.map((r) => ({ name: r.client.name, result: r.result, next: nextTry(r.client, now) }));
  const retryHtml = retries.length
    ? `<p style="margin:0 0 6px;font-weight:600">Didn't complete</p>
<ul style="margin:0 0 12px;padding-left:20px">${retries
        .map((r) => `<li style="margin:0 0 4px"><strong>${escapeHtml(r.name)}</strong> (${r.result.toLowerCase()}). ${escapeHtml(r.next)}</li>`)
        .join("")}</ul>`
    : "";

  const html = emailLayout(
    subject,
    `<p ${P}>${escapeHtml(intro)}</p>
${table}
${retryHtml}
<p style="margin:16px 0 0"><a href="${portalUrl("/clients")}" ${LINK}>Open the portal</a></p>`,
  );

  const text = [
    intro,
    rows
      .map(
        (r) =>
          `${r.client.name}: ${r.result}` +
          (r.result === "Complete" ? `, ${fmt(r.answers)} answers, ${blankCount(r)} blank${blankDetail(r)}` : "") +
          (r.minutes === null ? "" : `, ${r.minutes} min`),
      )
      .join("\n"),
    ...(retries.length ? ["Didn't complete:\n" + retries.map((r) => `${r.name} (${r.result.toLowerCase()}). ${r.next}`).join("\n")] : []),
    `Portal: ${portalUrl("/clients")}`,
  ].join("\n\n");

  return { subject, html, text };
}

/** Emails the team the night's summary. The queue consumer calls it once the night's runs are done. */
export async function sendRoundSummary(job: RoundSummaryJob): Promise<void> {
  const email = await buildRoundSummary(job.day, job.clientIds);
  if (!email) return;
  await sendEmail({ ...email, to: await teamEmails(), idempotencyKey: `round-summary/${job.day}` });
}
