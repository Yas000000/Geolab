import ExcelJS from "exceljs";
import { byVisibility, type CampaignSnapshot, type PerformanceData } from "@/lib/performance";

// The Performance page's Excel and CSV exports (the user's request, 2026-12-07). Same figures and
// order as the page: one row per client, highest visibility first, clients with no Live Search
// yet at the end. Excel adds a Summary sheet with the page's boxes, as formulas over the Clients
// sheet. House style: no em dashes, no Oxford commas.

interface Column {
  header: string;
  kind: "text" | "int" | "pct" | "pts" | "rank" | "date";
  width: number;
}

// Clients sheet columns A to R (the Summary formulas and the change formulas use these letters).
const COLUMNS: Column[] = [
  { header: "Client", kind: "text", width: 28 }, // A
  { header: "Prompts", kind: "int", width: 9 }, // B
  { header: "Latest Live Search", kind: "date", width: 14 }, // C
  { header: "Answers", kind: "int", width: 9 }, // D
  { header: "Visibility", kind: "pct", width: 11 }, // E
  { header: "Start From", kind: "text", width: 16 }, // F
  { header: "Start Date", kind: "date", width: 13 }, // G
  { header: "Start Visibility", kind: "pct", width: 11 }, // H
  { header: "Visibility Change (pts)", kind: "pts", width: 12 }, // I
  { header: "Top 3", kind: "pct", width: 9 }, // J
  { header: "Start Top 3", kind: "pct", width: 9 }, // K
  { header: "Top 3 Change (pts)", kind: "pts", width: 11 }, // L
  { header: "At #1 (answers)", kind: "int", width: 10 }, // M
  { header: "Avg Rank", kind: "rank", width: 9 }, // N
  { header: "Citing Your Site", kind: "pct", width: 11 }, // O
  { header: "Start Citing Your Site", kind: "pct", width: 11 }, // P
  { header: "Citing Change (pts)", kind: "pts", width: 11 }, // Q
  { header: "Own Pages Cited", kind: "int", width: 10 }, // R
];

type Cell = string | number | Date | null;

/** One client's row, in COLUMNS order. Percentages as 0-100, changes in points, dates at UTC midnight. */
function rowOf(c: CampaignSnapshot): Cell[] {
  const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const change = (now: number | null | undefined, start: number | null | undefined) =>
    now != null && start != null ? now - start : null;
  const l = c.latest;
  const cit = c.citations;
  return [
    c.name,
    c.prompts,
    l ? utcDay(l.date) : null,
    l?.checks ?? null,
    l?.visibilityPct ?? null,
    c.start?.label ?? null,
    c.start ? utcDay(c.start.date) : null,
    c.start?.visibilityPct ?? null,
    change(l?.visibilityPct, c.start?.visibilityPct),
    l?.top3Pct ?? null,
    l ? c.startTop3 : null,
    change(l?.top3Pct, c.startTop3),
    l?.rank1Count ?? null,
    l?.avgRankWhenFound ?? null,
    cit?.pct ?? null,
    cit?.startPct ?? null,
    change(cit?.pct, cit?.startPct),
    cit?.ownPages ?? null,
  ];
}

/** The per-client table as CSV (UTF-8 with a byte order mark, so Excel reads it right). */
export function performanceCsv(data: PerformanceData): string {
  const fmt = (v: Cell, kind: Column["kind"]): string => {
    if (v == null) return "";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === "number") return kind === "int" ? String(Math.round(v)) : v.toFixed(1);
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const header = COLUMNS.map((c) => fmt(c.kind === "pct" ? `${c.header} (%)` : c.header, "text")).join(",");
  const lines = byVisibility(data.campaigns).map((c) =>
    rowOf(c)
      .map((v, i) => fmt(v, COLUMNS[i].kind))
      .join(","),
  );
  return "﻿" + [header, ...lines].join("\r\n") + "\r\n";
}

const FONT = "Arial";
const RED = "FFEC1912"; // Interdependence red, for the header rows
const PCT = "0.0%";
const PTS = '+0.0;-0.0;0.0';
const DATE = "mmm d, yyyy";
const thin = { style: "thin" as const, color: { argb: "FFD4D4D8" } };
const box = { top: thin, bottom: thin, left: thin, right: thin };

function headerRow(row: ExcelJS.Row) {
  row.height = 32;
  row.eachCell((cell) => {
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: RED } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = box;
  });
}

/** The Excel workbook: a Summary sheet (the page's boxes, as formulas) and a Clients sheet. */
export async function performanceXlsx(data: PerformanceData, asOf: string): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "GEO Reporting Portal";
  wb.calcProperties.fullCalcOnLoad = true;
  const summary = wb.addWorksheet("Summary");
  const sheet = wb.addWorksheet("Clients", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });

  // Clients: one row per client. Percentages are stored as fractions (0.511 shows as 51.1%); each
  // change is a formula, (now - start) x 100 percentage points, written only when both are known.
  sheet.columns = COLUMNS.map((c) => ({ width: c.width }));
  headerRow(sheet.addRow(COLUMNS.map((c) => c.header)));
  sheet.getRow(1).getCell(1).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  const changeOf: Record<number, [string, string]> = { 9: ["E", "H"], 12: ["J", "K"], 17: ["O", "P"] };
  const rows = byVisibility(data.campaigns).map(rowOf);
  rows.forEach((values, i) => {
    const r = i + 2;
    const row = sheet.getRow(r);
    values.forEach((v, j) => {
      const col = COLUMNS[j];
      const cell = row.getCell(j + 1);
      if (col.kind === "pts") {
        const [now, start] = changeOf[j + 1];
        if (v != null) cell.value = { formula: `(${now}${r}-${start}${r})*100`, result: v as number };
      } else if (v != null) {
        cell.value = col.kind === "pct" ? (v as number) / 100 : v;
      }
      cell.font = { name: FONT, size: 10 };
      cell.border = box;
      cell.numFmt =
        col.kind === "pct" ? PCT : col.kind === "pts" ? PTS : col.kind === "rank" ? "0.0" : col.kind === "date" ? DATE : col.kind === "int" ? "0" : "@";
      if (col.kind !== "text") cell.alignment = { horizontal: "right" };
    });
  });
  const last = rows.length + 1;
  const notesAt = last + 2;
  const notes = [
    "Visibility: out of every 100 AI answers in the latest Live Search, how many mention the client by name or link to its website.",
    "Start: where the client was when we began, from its first report (usually the ISA), with the date it was measured.",
    "Change (pts): now minus the start, in percentage points. Going from 18% to 53% is a rise of 35 points.",
    "Top 3: out of every 100 answers, how many list the client among the first three companies named.",
    "At #1: how many answers name the client first. Avg Rank: where the client appears in the list on average when mentioned (lower is better).",
    "Citing Your Site: out of every 100 answers, how many use one of the client's own web pages as a source. When the first report didn't measure it, the start counts as 0.",
    "Own Pages Cited: how many different pages of the client's website the AI tools used as sources in the latest Live Search.",
  ];
  notes.forEach((text, i) => {
    const cell = sheet.getCell(`A${notesAt + i}`);
    cell.value = text;
    cell.font = { name: FONT, size: 9, italic: true, color: { argb: "FF52525B" } };
  });

  // Summary: the page's four boxes, as formulas over the Clients sheet (cached with the page's
  // own figures). Change = the average of the clients' own changes, which equals their average
  // now minus their average start.
  const a = data.averages;
  const rng = (col: string) => `Clients!${col}2:${col}${last}`;
  summary.columns = [{ width: 30 }, { width: 12 }, { width: 12 }, { width: 16 }, { width: 14 }];
  summary.getCell("A1").value = "Performance: All Clients at a Glance";
  summary.getCell("A1").font = { name: FONT, size: 14, bold: true };
  summary.getCell("A2").value =
    `As of ${asOf}. Averages across all clients with a Live Search, where every client counts the same. Changes are since the start of each campaign.`;
  summary.getCell("A2").font = { name: FONT, size: 10, italic: true, color: { argb: "FF52525B" } };
  const head = summary.getRow(4);
  ["Measure", "Now", "At Start", "Change Since Start (pts)", "Clients Compared"].forEach((h, i) => (head.getCell(i + 1).value = h));
  headerRow(head);
  head.getCell(1).alignment = { vertical: "middle", horizontal: "left" };
  const fraction = (v: number | null) => (v == null ? undefined : v / 100);
  const lines: [string, string, string, string, number | null, number | null, number | null, number][] = [
    ["Average visibility", "E", "H", "I", a.visibilityNow, a.sinceStart.visibility.start, a.sinceStart.visibility.changePts, a.sinceStart.visibility.n],
    ["Average top 3", "J", "K", "L", a.top3Pct, a.sinceStart.top3.start, a.sinceStart.top3.changePts, a.sinceStart.top3.n],
    ["Average citing your site", "O", "P", "Q", a.citingPct, a.sinceStart.citing.start, a.sinceStart.citing.changePts, a.sinceStart.citing.n],
  ];
  lines.forEach(([label, now, start, chg, nowV, startV, chgV, n], i) => {
    const row = summary.getRow(5 + i);
    row.getCell(1).value = label;
    row.getCell(2).value = { formula: `AVERAGE(${rng(now)})`, result: fraction(nowV) };
    row.getCell(3).value = { formula: `AVERAGEIFS(${rng(start)},${rng(now)},"<>",${rng(start)},"<>")`, result: fraction(startV) };
    row.getCell(4).value = { formula: `AVERAGE(${rng(chg)})`, result: chgV ?? undefined };
    row.getCell(5).value = { formula: `COUNT(${rng(chg)})`, result: n };
    [PCT, PCT, PCT, PTS, "0"].forEach((fmt, j) => {
      const cell = row.getCell(j + 1);
      cell.font = { name: FONT, size: 10, bold: j === 0 };
      cell.border = box;
      if (j > 0) {
        cell.numFmt = fmt;
        cell.alignment = { horizontal: "right" };
      }
    });
  });
  const extra: [string, string, number][] = [
    ["Clients with a Live Search", `COUNT(${rng("E")})`, a.withLive],
    ["Client web pages cited, all clients", `SUM(${rng("R")})`, a.ownPages],
  ];
  extra.forEach(([label, formula, result], i) => {
    const row = summary.getRow(9 + i);
    row.getCell(1).value = label;
    row.getCell(2).value = { formula, result };
    row.getCell(1).font = { name: FONT, size: 10 };
    row.getCell(2).font = { name: FONT, size: 10 };
    row.getCell(2).numFmt = "0";
  });
  summary.getCell("A12").value = "Each client's figures, starting points and changes are on the Clients sheet.";
  summary.getCell("A12").font = { name: FONT, size: 9, italic: true, color: { argb: "FF52525B" } };

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
