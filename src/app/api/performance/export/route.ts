import { requireTeam } from "@/lib/viewer";
import { performanceData } from "@/lib/performance";
import { performanceCsv, performanceXlsx } from "@/lib/performance-export";
import { formatDisplayDate } from "@/lib/date-range";

// GET ?format=xlsx|csv: the Performance page as a download (team only).
export async function GET(request: Request) {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const format = new URL(request.url).searchParams.get("format");
  if (format !== "xlsx" && format !== "csv") {
    return Response.json({ error: "Choose format=xlsx or format=csv." }, { status: 400 });
  }
  const data = await performanceData();
  const now = new Date();
  const file = `GEO Performance ${now.toISOString().slice(0, 10)}.${format}`;
  const headers = {
    "Content-Disposition": `attachment; filename="${file}"`,
    "Cache-Control": "no-store",
  };
  if (format === "csv") {
    return new Response(performanceCsv(data), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
  }
  const body = await performanceXlsx(data, formatDisplayDate(now));
  return new Response(body, {
    headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  });
}
