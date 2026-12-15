import { requireAdmin } from "@/lib/viewer";
import { sheetsConfigured } from "@/lib/google-sheets";
import { mozConfigured } from "@/lib/moz";
import { parseProposals, parseReplace, previewLinkingOrder, replaceProposal, writeLinkingOrder } from "@/lib/linking-order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800; // Moz and Claude for every client with rows to fill

/**
 * Linking Order page (team only):
 * - { action: "preview" }: works out a page and an anchor for each row of the sheet's
 *   Linking Final tab that needs one (Moz and Claude calls; writes nothing).
 * - { action: "replace", ...ReplaceRequest }: one previewed row's next best option (the
 *   next page, or the next anchor when the Target URL was already in the sheet); writes nothing.
 * - { action: "write", proposals }: writes previewed proposals, only into cells that are
 *   still blank (src/lib/linking-order.ts writeLinkingOrder).
 */
export async function POST(request: Request): Promise<Response> {
  const viewer = await requireAdmin(); // admin only, like its page
  if (viewer instanceof Response) return viewer;
  if (!sheetsConfigured()) return Response.json({ error: "The Google Sheets service account isn't set up." }, { status: 500 });

  const body = (await request.json().catch(() => ({}))) as { action?: unknown };
  try {
    if (body.action === "preview") {
      if (!mozConfigured()) return Response.json({ error: "The Moz API keys aren't set up." }, { status: 500 });
      return Response.json(await previewLinkingOrder());
    }
    if (body.action === "replace") {
      if (!mozConfigured()) return Response.json({ error: "The Moz API keys aren't set up." }, { status: 500 });
      let req;
      try {
        req = parseReplace(body);
      } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : "Malformed request." }, { status: 400 });
      }
      return Response.json(await replaceProposal(req));
    }
    if (body.action === "write") {
      let proposals;
      try {
        proposals = parseProposals(body);
      } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : "Malformed request." }, { status: 400 });
      }
      return Response.json(await writeLinkingOrder(proposals));
    }
    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    console.error("[linking-order]", e);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
