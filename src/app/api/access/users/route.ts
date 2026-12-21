import { prisma } from "@/lib/prisma";
import { cleanTabs, sameEmail } from "@/lib/auth";
import { requireTeam } from "@/lib/viewer";
import { NOT_SAMPLE } from "@/lib/sample-client";
import { generatePassword, hashPassword } from "@/lib/password";
import { sendEmail } from "@/lib/email";
import { loginEmail, type LoginEmailInput } from "@/lib/login-email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Access page: creates a login with a generated password, which is returned once (only
 * its hash is stored).
 * - { role: "TEAM", email, name }: a team member, who must pick their own password at first sign-in.
 * - { role: "CLIENT", clientId, email, allowedTabs }: a client's one shared login.
 * With emailLogin: true (a switch on the Access page, off by default) the portal also emails
 * the new login its sign-in details (src/lib/login-email.ts). The login stands even if the
 * email fails: the reply says so, and the password is shown on screen either way.
 */
export async function POST(request: Request): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;

  const body = (await request.json().catch(() => ({}))) as {
    role?: unknown;
    email?: unknown;
    name?: unknown;
    clientId?: unknown;
    allowedTabs?: unknown;
    emailLogin?: unknown;
  };
  const emailLogin = body.emailLogin === true;
  const setUpBy = { name: viewer.name, email: viewer.email };
  // Sends the sign-in details when the switch was on; the reply tells the page how it went.
  async function created(user: { id: string; email: string }, password: string, input: Omit<LoginEmailInput, "to" | "password" | "setUpBy">) {
    if (!emailLogin) return Response.json({ user, password });
    const sent = await sendEmail({
      ...loginEmail({ ...input, to: user.email, password, setUpBy }),
      idempotencyKey: `login-email-${user.id}`,
    });
    return Response.json(sent.ok ? { user, password, emailed: true } : { user, password, emailed: false, emailError: sent.error });
  }
  const email = sameEmail(typeof body.email === "string" ? body.email : "");
  if (!EMAIL.test(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    return Response.json({ error: "That email already has a login." }, { status: 409 });
  }
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : null;
  const password = generatePassword();
  const passwordHash = await hashPassword(password);

  if (body.role === "TEAM") {
    const user = await prisma.user.create({
      data: { email, name, role: "TEAM", passwordHash, mustChangePassword: true },
      select: { id: true, email: true },
    });
    return created(user, password, { role: "TEAM" });
  }

  if (body.role === "CLIENT") {
    const clientId = typeof body.clientId === "string" ? body.clientId : "";
    // The guide's sample client never gets a login (src/lib/sample-client.ts).
    const client = await prisma.client.findFirst({
      where: { AND: [{ id: clientId }, NOT_SAMPLE] },
      select: { name: true, login: { select: { id: true } } },
    });
    if (!client) return Response.json({ error: "Client not found." }, { status: 404 });
    if (client.login) return Response.json({ error: `${client.name} already has a login.` }, { status: 409 });
    const user = await prisma.user.create({
      data: { email, name: client.name, role: "CLIENT", passwordHash, clientId, allowedTabs: cleanTabs(body.allowedTabs) },
      select: { id: true, email: true },
    });
    return created(user, password, { role: "CLIENT", clientName: client.name });
  }

  return Response.json({ error: "role must be TEAM or CLIENT." }, { status: 400 });
}
