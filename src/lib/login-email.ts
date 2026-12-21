import { emailLayout, escapeHtml, portalUrl, type OutgoingEmail } from "@/lib/email";

/**
 * The email a new login can be sent (the user's request, 2026-12-21: an option on the Access
 * page, off by default, to have the portal email someone their access). It carries the
 * sign-in address, the login email and the generated password; replies go to the team
 * member who set the login up. Client-facing copy: no em dashes, no Oxford commas.
 */
export interface LoginEmailInput {
  to: string;
  password: string;
  role: "TEAM" | "CLIENT";
  clientName?: string; // client logins
  setUpBy: { name: string | null; email: string }; // the team member creating the login
}

const SUBJECT = "Your login to the GEO Reporting Portal";
const FOOTER = "Sent by the Interdependence GEO Reporting Portal.";

export function loginEmail({ to, password, role, clientName, setUpBy }: LoginEmailInput): OutgoingEmail {
  const signIn = portalUrl("/login");
  const guide = portalUrl("/guide");
  const shown = signIn.replace(/^https?:\/\//, "");
  const who = setUpBy.name ? `${setUpBy.name} at Interdependence` : "Interdependence";
  const replyTo = setUpBy.name ?? "the Interdependence team";

  const intro =
    role === "CLIENT"
      ? `${who} has set up a login for ${clientName ?? "you"} on the Interdependence GEO Reporting Portal. It shows how AI platforms such as ChatGPT, Claude, Gemini and Perplexity answer the questions your customers ask, and whether they name you.`
      : `${who} has added you to the Interdependence GEO Reporting Portal.`;
  const after =
    role === "CLIENT"
      ? [
          `This login is shared by everyone at ${clientName ?? "your company"}. If you need a new password, reply to this email and it will reach ${replyTo}.`,
        ]
      : ["You'll choose your own password the first time you sign in."];

  const p = (t: string) => `<p style="margin:0 0 14px">${escapeHtml(t)}</p>`;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#6b6b6b;white-space:nowrap;vertical-align:top">${label}</td><td style="padding:6px 0">${value}</td></tr>`;
  const html = emailLayout(
    "Your GEO Reporting Portal login",
    [
      p(intro),
      `<table role="presentation" style="margin:4px 0 18px;border-collapse:collapse;font-size:14px">`,
      row("Sign in at", `<a href="${escapeHtml(signIn)}" style="color:#ec1912">${escapeHtml(shown)}</a>`),
      row("Email", escapeHtml(to)),
      row(
        "Password",
        `<code style="font-family:Consolas,Menlo,monospace;font-size:15px;background:#f6f6f7;border:1px solid #e4e4e7;border-radius:4px;padding:2px 8px">${escapeHtml(password)}</code>`,
      ),
      `</table>`,
      `<p style="margin:0 0 20px"><a href="${escapeHtml(signIn)}" style="display:inline-block;background:#ec1912;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:6px">Sign in to the portal</a></p>`,
      ...after.map(p),
      role === "CLIENT"
        ? `<p style="margin:0">New to the portal? <a href="${escapeHtml(guide)}" style="color:#ec1912">This short guide</a> explains what each screen shows.</p>`
        : "",
    ].join("\n"),
    FOOTER,
  );

  const text = [
    intro,
    "",
    `Sign in at: ${signIn}`,
    `Email: ${to}`,
    `Password: ${password}`,
    "",
    ...after,
    ...(role === "CLIENT" ? ["", `New to the portal? This short guide explains what each screen shows: ${guide}`] : []),
    "",
    FOOTER,
  ].join("\n");

  return { to: [to], subject: SUBJECT, html, text, replyTo: setUpBy.email };
}
