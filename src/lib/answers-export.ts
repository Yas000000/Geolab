import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { isOwnSite, siteDomain } from "@/lib/citations";
import { CATEGORY_LABEL, PLATFORM_LABEL } from "@/lib/geo-platform-map";

// "Download all answers" for one crawl (the user's request, 2026-12-07, item 3 of the GUI
// plan): every AI answer with the prompt, the client's rank, the brands named in order and
// the sources, as Excel or CSV. Team only (src/app/api/runs/[id]/answers/route.ts).

const PLATFORM_ORDER = ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"];
const EXCEL_CELL_MAX = 32000; // Excel holds 32,767 characters a cell

export interface AnswerExport {
  client: string;
  date: Date;
  location: string | null; // the one location exported, when filtered
  rows: AnswerRow[];
}

interface AnswerRow {
  location: string;
  category: string;
  prompt: string;
  platform: string;
  named: string; // "Yes" / "No"
  rank: number | null;
  sentiment: string;
  brands: string; // "A; B", in the order the answer names them
  ownPages: string; // the client's pages among the sources, one per line
  sources: string; // every source, one per line
  answer: string;
}

const COLUMNS: { key: keyof AnswerRow; header: string; width: number }[] = [
  { key: "location", header: "Location", width: 14 },
  { key: "category", header: "Category", width: 18 },
  { key: "prompt", header: "Prompt", width: 44 },
  { key: "platform", header: "AI Tool", width: 11 },
  { key: "named", header: "Names You", width: 9 },
  { key: "rank", header: "Your Rank", width: 8 },
  { key: "sentiment", header: "Tone", width: 10 },
  { key: "brands", header: "Brands Named (in the order they appear)", width: 40 },
  { key: "ownPages", header: "Your Pages Cited", width: 40 },
  { key: "sources", header: "All Sources", width: 50 },
  { key: "answer", header: "Answer", width: 90 },
];

/** location: "" = every answer, a location id, or "none" (answers with no location). null = no such crawl. */
export async function answersForExport(runId: string, location: string): Promise<AnswerExport | null> {
  const run = await prisma.run.findUnique({
    where: { id: runId },
    select: {
      startedAt: true,
      client: { select: { name: true, domain: true, brands: { where: { isClientBrand: true }, select: { name: true }, take: 1 } } },
      rawResponses: {
        where: { responseText: { not: "" }, ...(location ? { locationId: location === "none" ? null : location } : {}) },
        select: {
          platform: true,
          responseText: true,
          location: { select: { label: true, position: true } },
          prompt: { select: { text: true, category: true, position: true } },
          parsedResult: {
            select: {
              clientBrandMentioned: true,
              clientBrandRank: true,
              sentiment: true,
              mentions: { select: { position: true, rawLabel: true, brandId: true, brand: { select: { name: true, isClientBrand: true } } } },
            },
          },
          citations: { orderBy: { position: "asc" }, select: { url: true, domain: true } },
        },
      },
    },
  });
  if (!run) return null;
  const ownDomain = siteDomain(run.client.domain);
  const clientBrand = run.client.brands[0]?.name ?? run.client.name;

  const sorted = [...run.rawResponses].sort(
    (a, b) =>
      (a.location?.position ?? 999) - (b.location?.position ?? 999) ||
      a.prompt.position - b.prompt.position ||
      a.prompt.text.localeCompare(b.prompt.text) ||
      PLATFORM_ORDER.indexOf(a.platform) - PLATFORM_ORDER.indexOf(b.platform),
  );
  const rows: AnswerRow[] = sorted.map((r) => {
    const p = r.parsedResult;
    const named = !!p?.clientBrandMentioned;
    const seen = new Set<string>();
    const brands: string[] = [];
    for (const m of [...(p?.mentions ?? [])].sort((x, y) => (x.position ?? 9999) - (y.position ?? 9999))) {
      const key = m.brandId ?? m.rawLabel.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      brands.push(m.brand?.name ?? m.rawLabel);
    }
    // Counted from its site alone (the text never names it): listed last.
    if (named && !p?.mentions.some((m) => m.brand?.isClientBrand)) brands.push(`${clientBrand} (your site cited)`);
    const urls = [...new Set(r.citations.map((c) => c.url))];
    const own = [...new Set(r.citations.filter((c) => isOwnSite(c.domain, ownDomain)).map((c) => c.url))];
    return {
      location: r.location?.label ?? "",
      category: CATEGORY_LABEL[r.prompt.category ?? ""] ?? r.prompt.category ?? "",
      prompt: r.prompt.text,
      platform: PLATFORM_LABEL[r.platform] ?? r.platform,
      named: named ? "Yes" : "No",
      rank: named ? (p?.clientBrandRank ?? 1) : null,
      sentiment: named && p?.sentiment ? p.sentiment[0] + p.sentiment.slice(1).toLowerCase() : "",
      brands: brands.join("; "),
      ownPages: own.join("\n"),
      sources: urls.join("\n"),
      answer: r.responseText,
    };
  });
  const locationLabel = location ? (location === "none" ? "No location" : (sorted[0]?.location?.label ?? null)) : null;
  return { client: run.client.name, date: run.startedAt, location: locationLabel, rows };
}

/** CSV: UTF-8 with a byte order mark so Excel reads it right; sources one per line inside their cell. */
export function answersCsv(data: AnswerExport): string {
  const cell = (v: string | number | null) => {
    if (v == null) return "";
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["Date", ...COLUMNS.map((c) => c.header)].map(cell).join(","),
    ...data.rows.map((r) => [data.date.toISOString().slice(0, 10), ...COLUMNS.map((c) => r[c.key])].map(cell).join(",")),
  ];
  return "﻿" + lines.join("\r\n") + "\r\n";
}

export async function answersXlsx(data: AnswerExport): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "GEO Reporting Portal";
  const sheet = wb.addWorksheet("Answers", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }));
  const head = sheet.addRow(COLUMNS.map((c) => c.header));
  head.height = 30;
  head.eachCell((c) => {
    c.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEC1912" } }; // Interdependence red, as the Performance export
    c.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  });
  for (const r of data.rows) {
    const answer = r.answer.length > EXCEL_CELL_MAX ? `${r.answer.slice(0, EXCEL_CELL_MAX)} [cut here: the CSV download has the full answer]` : r.answer;
    const row = sheet.addRow({ ...r, answer });
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.font = { name: "Arial", size: 10 };
      // The answer stays on one line (widen the row to read it); the short columns wrap.
      c.alignment = { vertical: "top", wrapText: COLUMNS[col - 1]?.key !== "answer" };
    });
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** "MacuMira answers 2026-12-01 Canada" (no characters a file name can't hold). */
export function answersFileName(data: AnswerExport, ext: string): string {
  const base = `${data.client} answers ${data.date.toISOString().slice(0, 10)}${data.location ? ` ${data.location}` : ""}`;
  return `${base.replace(/[\\/:*?"<>|]+/g, " ").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim()}.${ext}`;
}
