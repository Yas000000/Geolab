import { prisma } from "@/lib/prisma";
import { requireTeam } from "@/lib/viewer";
import { fetchSiteIcon, iconHost, iconResponse, noIconResponse } from "@/lib/site-icon";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET: the client's site icon, for the client picker (src/components/site-icon.tsx), fetched
 * from the client's own website (src/lib/site-icon.ts): the home page's apple-touch-icon or
 * largest icon link, else /favicon.ico. The browser keeps it a week. 404 when the site has none
 * or won't give it out; the picker then shows a letter. Team only (client logins can't call
 * /api at all, apart from /api/site-icon).
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/clients/[id]/icon">): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const { id } = await ctx.params;
  const client = await prisma.client.findUnique({ where: { id }, select: { domain: true } });
  const host = iconHost(client?.domain);
  if (!host) return noIconResponse();
  const img = await fetchSiteIcon(host, "large");
  return img ? iconResponse(img) : noIconResponse();
}
