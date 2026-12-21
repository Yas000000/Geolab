import { prisma } from "@/lib/prisma";

/**
 * Email out of the portal, through Resend (https://resend.com/docs/api-reference/emails/send-email).
 * It sends from geo.interdependence.com, a subdomain the company's admin set up in the
 * company's Resend account for the portal (2026-12-14). RESEND_API_KEY is a sending-only
 * key for that domain: it can send and nothing else. Plain fetch, no SDK.
 */
const RESEND_URL = "https://api.resend.com/emails";

export const EMAIL_FROM = process.env.EMAIL_FROM ?? "Interdependence GEO Portal <portal@geo.interdependence.com>";

export interface OutgoingEmail {
  to: string[];
  subject: string;
  html: string;
  text: string;
  // Where a reply goes (the login email: the team member who set the login up). Without
  // it, replies go to the portal's sending address, which nobody reads.
  replyTo?: string;
  // Resend sends one email per key within 24 hours, so a job the queue delivers twice
  // can't email twice.
  idempotencyKey?: string;
}

export type SendEmailResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Sends one email. Never throws: an email is a note about the work that triggered it,
 * and a throw from inside the queue consumer would make the queue run that client's
 * search again.
 */
export async function sendEmail(email: OutgoingEmail): Promise<SendEmailResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn(`[email] RESEND_API_KEY isn't set, so this wasn't sent: ${email.subject}`);
    return { ok: false, error: "RESEND_API_KEY isn't set" };
  }
  if (email.to.length === 0) {
    console.warn(`[email] nobody to send to, so this wasn't sent: ${email.subject}`);
    return { ok: false, error: "no recipients" };
  }
  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(email.idempotencyKey ? { "Idempotency-Key": email.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      const error = `Resend returned ${res.status}${body.message ? `: ${body.message}` : ""}`;
      console.error(`[email] not sent (${email.subject}): ${error}`);
      return { ok: false, error };
    }
    return { ok: true, id: body.id ?? "" };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[email] not sent (${email.subject}):`, err);
    return { ok: false, error };
  }
}

/** The portal's own alerts go to every active team login (the Access page). */
export async function teamEmails(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { role: "TEAM", disabledAt: null },
    select: { email: true },
    orderBy: { createdAt: "asc" },
  });
  return users.map((u) => u.email);
}

/** A full link into the portal: the production address on Vercel, localhost in dev. */
export function portalUrl(path: string): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return `${host ? `https://${host}` : "http://localhost:3000"}${path}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "Mon, Dec 15" in UTC, the portal's schedule clock. */
export function emailDay(d: Date): string {
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "9:05 UTC". */
export function emailTime(d: Date): string {
  return `${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" })} UTC`;
}

/**
 * The plain look every portal email shares: a short heading, the body, a footer line. The
 * footer defaults to the team alerts' line; an email to someone else passes its own.
 */
export function emailLayout(
  heading: string,
  bodyHtml: string,
  footer = "Sent by the GEO reporting portal to its team logins.",
): string {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f6f7;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1a1a1a;font-size:14px;line-height:1.5">
<div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;border-top:4px solid #ec1912">
<h1 style="margin:0 0 16px;font-size:18px;font-weight:600">${escapeHtml(heading)}</h1>
${bodyHtml}
<p style="margin:24px 0 0;font-size:12px;color:#6b6b6b">${escapeHtml(footer)}</p>
</div></body></html>`;
}
