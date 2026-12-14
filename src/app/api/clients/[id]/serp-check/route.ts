import { runSerpCheck } from "@/lib/serp-check";
import { requireTeam } from "@/lib/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800; // waits on the whole check (api/serp_check.py)

/** The Google & Bing tab's Check now button (team only). */
export async function POST(_request: Request, ctx: RouteContext<"/api/clients/[id]/serp-check">): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const { id } = await ctx.params;

  const result = await runSerpCheck(id, viewer.email);
  if (result.ok) return Response.json(result);
  const status = result.reason === "not_found" ? 404 : result.reason === "already_running" ? 409 : result.reason === "failed" ? 502 : 400;
  return Response.json({ error: result.message }, { status });
}
