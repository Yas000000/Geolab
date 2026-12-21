import { prisma } from "@/lib/prisma";
import { cleanTabs, sameEmail } from "@/lib/auth";
import { requireTeam } from "@/lib/viewer";
import { generatePassword, hashPassword } from "@/lib/password";
import { sendEmail } from "@/lib/email";
import { loginEmail } from "@/lib/login-email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface PatchBody {
  email?: unknown;
  name?: unknown;
  allowedTabs?: unknown; // client logins only
  disabled?: unknown;
  resetPassword?: unknown;
  emailLogin?: unknown; // with resetPassword: email the new password (the Access page's switch, off by default)
  admin?: unknown; // team logins only; only an admin may change it
}

const ADMIN_ONLY = "Only an admin can change an admin's login.";

/**
 * Access page: changes one login. A password reset returns the new generated password
 * once; a reset or turning a login off also signs it out everywhere. A reset with
 * emailLogin: true also emails the new password (src/lib/login-email.ts); the reset stands
 * even if the email fails, and the reply says how it went.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/access/users/[userId]">): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const { userId } = await ctx.params;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, email: true, isAdmin: true, client: { select: { name: true } } },
  });
  if (!user) return Response.json({ error: "Login not found." }, { status: 404 });
  // Otherwise a team member could reset an admin's password and sign in as them.
  if (user.isAdmin && !viewer.isAdmin) return Response.json({ error: ADMIN_ONLY }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as PatchBody;
  const data: {
    email?: string;
    name?: string | null;
    allowedTabs?: string[];
    disabledAt?: Date | null;
    passwordHash?: string;
    mustChangePassword?: boolean;
    failedLogins?: number;
    lockedUntil?: null;
    isAdmin?: boolean;
  } = {};
  let signOut = false;
  let password: string | null = null;

  if (typeof body.email === "string") {
    const email = sameEmail(body.email);
    if (!EMAIL.test(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    if (email !== user.email) {
      if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
        return Response.json({ error: "That email already has a login." }, { status: 409 });
      }
      data.email = email;
    }
  }
  if (typeof body.name === "string") data.name = body.name.trim() || null;
  if (body.allowedTabs !== undefined) {
    if (user.role !== "CLIENT") return Response.json({ error: "Only client logins have tab settings." }, { status: 400 });
    data.allowedTabs = cleanTabs(body.allowedTabs);
  }
  if (typeof body.disabled === "boolean") {
    if (body.disabled && user.id === viewer.id) {
      return Response.json({ error: "You can't turn off your own login." }, { status: 400 });
    }
    data.disabledAt = body.disabled ? new Date() : null;
    if (body.disabled) signOut = true;
  }
  if (typeof body.admin === "boolean") {
    if (!viewer.isAdmin) return Response.json({ error: "Only an admin can make someone an admin." }, { status: 403 });
    if (user.role !== "TEAM") return Response.json({ error: "Only team logins can be admins." }, { status: 400 });
    if (user.id === viewer.id) return Response.json({ error: "You can't change your own admin setting." }, { status: 400 });
    data.isAdmin = body.admin;
  }
  if (body.resetPassword === true) {
    password = generatePassword();
    data.passwordHash = await hashPassword(password);
    data.mustChangePassword = user.role === "TEAM";
    data.failedLogins = 0;
    data.lockedUntil = null;
    signOut = true;
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data }),
    ...(signOut ? [prisma.session.deleteMany({ where: { userId: user.id } })] : []),
  ]);
  if (password && body.emailLogin === true) {
    const sent = await sendEmail(
      loginEmail({
        to: data.email ?? user.email,
        password,
        role: user.role,
        kind: "reset",
        clientName: user.client?.name,
        setUpBy: { name: viewer.name, email: viewer.email },
      }),
    );
    return Response.json(sent.ok ? { ok: true, password, emailed: true } : { ok: true, password, emailed: false, emailError: sent.error });
  }
  return Response.json({ ok: true, password });
}

/** Access page: removes a login for good (its sessions go with it). */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/access/users/[userId]">): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const { userId } = await ctx.params;
  if (userId === viewer.id) return Response.json({ error: "You can't remove your own login." }, { status: 400 });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, isAdmin: true } });
  if (!user) return Response.json({ error: "Login not found." }, { status: 404 });
  if (user.isAdmin && !viewer.isAdmin) return Response.json({ error: ADMIN_ONLY }, { status: 403 });
  await prisma.user.delete({ where: { id: userId } });
  return Response.json({ ok: true });
}
