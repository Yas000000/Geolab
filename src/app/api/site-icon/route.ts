import { prisma } from "@/lib/prisma";
import { getViewer } from "@/lib/viewer";
import { siteDomain } from "@/lib/citations";
import { fetchSiteIcon, iconHost, iconResponse, noIconResponse } from "@/lib/site-icon";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/site-icon?d=example.com[&size=large]: a website's icon, beside the cited sites on
 * Citations and Outreach Plan and in the client header (look and feel item 7 and 8, the user's
 * request, 2026-12-09). Fetched from that website itself (src/lib/site-icon.ts), never a
 * third-party icon service.
 *
 * The one API route a client login may call (src/proxy.ts), so it only serves sites the portal
 * already shows that viewer: a client's own site, or a site AI answers cited. A team login may
 * ask for any client's site or any cited site; a client login only for its own site and the
 * sites cited in its own answers. Anything else is a 404, the same as a site with no icon, so
 * the route can't be used to fetch arbitrary addresses or to learn what other clients see.
 */
export async function GET(request: Request): Promise<Response> {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const host = iconHost(params.get("d"));
  if (!host) return noIconResponse();
  const prefer = params.get("size") === "large" ? "large" : "small";

  if (!(await mayShow(viewer.role === "TEAM" ? null : viewer.clientId ?? "", host))) return noIconResponse();

  const img = await fetchSiteIcon(host, prefer);
  return img ? iconResponse(img) : noIconResponse();
}

/** Whether the portal shows this site to the viewer: clientId null = a team login (every client). */
async function mayShow(clientId: string | null, host: string): Promise<boolean> {
  if (clientId === "") return false; // a client login without a client
  const clients = await prisma.client.findMany({
    where: clientId ? { id: clientId } : {},
    select: { domain: true },
  });
  if (clients.some((c) => siteDomain(c.domain) === host)) return true;
  // Citation.domain comes from the pipeline lowercased without "www." (all 51,548 rows in prod, 2026-12-09).
  const cited = await prisma.citation.findFirst({
    where: { domain: host, ...(clientId ? { rawResponse: { run: { clientId } } } : {}) },
    select: { id: true },
  });
  return cited != null;
}
