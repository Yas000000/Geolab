import { requireTeam } from "@/lib/viewer";
import { answersCsv, answersFileName, answersForExport, answersXlsx } from "@/lib/answers-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET ?format=xlsx|csv[&location=<location id>|none]: every answer in one crawl as a download
// (team only; "Download all answers" on GEO Rankings and the run page).
export async function GET(request: Request, ctx: RouteContext<"/api/runs/[id]/answers">): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const { id } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const format = params.get("format");
  if (format !== "xlsx" && format !== "csv") {
    return Response.json({ error: "Choose format=xlsx or format=csv." }, { status: 400 });
  }
  const location = params.get("location") ?? "";
  if (location.length > 40) return Response.json({ error: "Unknown location." }, { status: 400 });

  const data = await answersForExport(id, location);
  if (!data) return Response.json({ error: "That crawl doesn't exist." }, { status: 404 });
  const headers = {
    "Content-Disposition": `attachment; filename="${answersFileName(data, format)}"`,
    "Cache-Control": "no-store",
  };
  if (format === "csv") {
    return new Response(answersCsv(data), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
  }
  return new Response(await answersXlsx(data), {
    headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  });
}
