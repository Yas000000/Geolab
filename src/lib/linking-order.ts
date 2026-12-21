import { prisma } from "@/lib/prisma";
import { NOT_SAMPLE } from "@/lib/sample-client";
import { siteDomain } from "@/lib/citations";
import { backlinkRows, latestCrawl, livePlatforms, locationScopes, pageKey } from "@/lib/backlink-targets";
import { readRange, writeCells } from "@/lib/google-sheets";
import { anchorKey, pageAnchors, type PageAnchors } from "@/lib/moz";
import { writeAnchors, type AnchorPage } from "@/lib/anchor-writer";

// The Linking Order fill (the user's request, 2026-12-01): each month the user lays out
// the "Linking Final" tab of the SEO Linking Order Sheet by hand (which clients, each
// row's Tier, how many rows per client) and leaves Keyword and Target URL blank on the
// rows to fill. Preview works out a page and an anchor for each of those rows; Write puts
// them in the sheet, only into cells that are still blank.
//
// Pages: the client's Backlink Targets (src/lib/backlink-targets.ts) from its most recent
// Live Search, rolled up by page (the places below #1 of every target prompt citing it,
// added up), Tier 1 rows first; pages the sheet already orders come after the rest.
// Anchors: short versions of the prompts citing the page (src/lib/anchor-writer.ts),
// checked against the page's anchors in Moz (src/lib/moz.ts). The user's rules: the 8% cap
// is for keyword anchors only (brand names and bare URLs are exempt), and until a page
// has enough links for real numbers, each link gets a slightly different anchor.

export const LINKING_SHEET_ID = "16mX9veytdTN1aWkHJQyGsK9QbZNTfDyVfI8U6cBC7cw";
export const LINKING_TAB = "Linking Final";
export const LINKING_SHEET_URL = `https://docs.google.com/spreadsheets/d/${LINKING_SHEET_ID}/edit#gid=10382768`;

const CAP = 0.08; // no keyword anchor above 8% of a page's linking root domains
// A brand-new anchor stays at or under 8% only once a page has 12 linking root domains
// (1 of 13 is 7.7%). Below that every keyword anchor is over 8%, so those pages get a
// new variation each time instead (the user's rule).
const ENOUGH_LINKS = 12;
const PROMPTS_PER_PAGE = 8; // prompts sent to Claude per page

type Field = "brand" | "client" | "tier" | "keyword" | "url" | "strategist" | "notes";
const FILLABLE = ["keyword", "url", "strategist", "notes"] as const;
type Fillable = (typeof FILLABLE)[number];

export interface SheetRow {
  row: number; // the sheet's row number (1 = the first row)
  cells: Record<Field, string>;
}

export interface ParsedSheet {
  cols: Record<Field, number>; // -1 when the sheet has no such column
  rows: SheetRow[];
}

export interface Proposal {
  row: number;
  client: string; // as written in the sheet, checked again before writing
  portalClient: string;
  tier: string;
  cells: { field: Fillable; value: string }[];
  keyword: string;
  url: string;
  fillUrl: boolean; // the fill chose the page (false: the Target URL was already in the sheet)
  detail: string; // why this page and anchor
}

export interface Skipped {
  row: number;
  client: string;
  reason: string;
}

export interface PreviewResult {
  proposals: Proposal[];
  skipped: Skipped[];
  rowsToFill: number;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function colLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** The tab's header row (the first one naming Client and Target URL) and the rows under it. */
export function parseSheet(values: string[][]): ParsedSheet {
  const headerIdx = values.findIndex((r) => r.some((c) => norm(c) === "client") && r.some((c) => norm(c) === "target url"));
  if (headerIdx < 0) throw new Error(`No header row with "Client" and "Target URL" in the ${LINKING_TAB} tab.`);
  const header = values[headerIdx].map(norm);
  const find = (test: (h: string) => boolean) => header.findIndex(test);
  const cols: Record<Field, number> = {
    brand: find((h) => h === "brand"),
    client: find((h) => h === "client"),
    tier: find((h) => h === "tier"),
    keyword: find((h) => h === "keyword"),
    url: find((h) => h === "target url"),
    strategist: find((h) => h === "strategist"),
    notes: find((h) => h.startsWith("order notes")),
  };
  if (cols.keyword < 0) throw new Error(`No "KEYWORD" column in the ${LINKING_TAB} tab.`);
  const rows = values.slice(headerIdx + 1).map((r, i) => {
    const cells = {} as Record<Field, string>;
    for (const f of Object.keys(cols) as Field[]) cells[f] = cols[f] >= 0 ? (r[cols[f]] ?? "").trim() : "";
    return { row: headerIdx + 2 + i, cells };
  });
  return { cols, rows };
}

export async function readLinkingSheet(): Promise<ParsedSheet> {
  return parseSheet(await readRange(LINKING_SHEET_ID, `'${LINKING_TAB}'!A1:Z`));
}

/** Rows with a client whose Keyword or Target URL is blank. */
export const rowsToFill = (sheet: ParsedSheet) => sheet.rows.filter((r) => r.cells.client && (!r.cells.keyword || !r.cells.url));

type PortalClient = Awaited<ReturnType<typeof portalClients>>[number];

async function portalClients() {
  return prisma.client.findMany({
    where: { archivedAt: null, ...NOT_SAMPLE },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      domain: true,
      otherNames: true,
      locations: { orderBy: { position: "asc" }, select: { id: true, label: true } },
    },
  });
}

/** The sheet names clients by name ("Vision Care Direct") or by domain ("alacoladder.com"). */
export function clientMatcher(clients: { id: string; name: string; domain: string | null; otherNames: string[] }[]) {
  const squash = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/[^a-z0-9]/g, "");
  const index = new Map<string, string>();
  for (const c of clients) {
    for (const n of [c.name, ...c.otherNames]) if (squash(n)) index.set(squash(n), c.id);
    const host = siteDomain(c.domain);
    if (host) index.set(squash(host), c.id);
  }
  return (sheetName: string) => index.get(squash(sheetName)) ?? null;
}

const mostCommon = (xs: string[]) => {
  const counts = new Map<string, number>();
  for (const x of xs) if (x) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
};

const tierNumber = (tier: string) => Number(tier.match(/\d+/)?.[0] ?? 9);

/** Run fn over items, at most `limit` at a time. */
async function inBatches<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) out.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  return out;
}

interface PageInfo {
  url: string;
  key: string;
  targetGap: number; // places below #1 of the target prompts citing it, added up
  prompts: { text: string; gap: number; target: boolean }[];
}

/** Every client page its latest Live Search cites, with the prompts citing it (all locations together). */
async function clientPages(client: PortalClient): Promise<Map<string, PageInfo>> {
  const ownDomain = siteDomain(client.domain);
  const platforms = await livePlatforms(client.id);
  const scopes = await locationScopes(client);
  const pages = new Map<string, PageInfo>();
  for (const scope of scopes.length ? scopes.map((s) => s.id) : [undefined]) {
    const crawl = await latestCrawl(client.id, scope);
    if (!crawl) continue;
    for (const r of backlinkRows(crawl.answers, platforms, ownDomain)) {
      for (const pg of r.pages) {
        const key = pageKey(pg.url);
        const info = pages.get(key) ?? { url: pg.url, key, targetGap: 0, prompts: [] };
        if (r.target) info.targetGap += r.gap;
        const same = info.prompts.find((p) => norm(p.text) === norm(r.text));
        if (same) {
          same.gap = Math.max(same.gap, r.gap);
          same.target ||= r.target;
        } else info.prompts.push({ text: r.text, gap: r.gap, target: r.target });
        pages.set(key, info);
      }
    }
  }
  for (const info of pages.values()) {
    info.prompts.sort((a, b) => Number(b.target) - Number(a.target) || b.gap - a.gap || a.text.localeCompare(b.text));
  }
  return pages;
}

const isBrandOrUrl = (anchor: string, brandKeys: string[]) => {
  const a = anchorKey(anchor);
  return /https?:|www\.|\.(com|net|org|ai|us|io|co)\b/.test(a) || brandKeys.some((b) => b && a.includes(b));
};

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** What Preview and Replace both need to know about one client. */
interface ClientContext {
  client: PortalClient;
  pages: Map<string, PageInfo>; // every page its latest Live Search cites
  queue: PageInfo[]; // backlink target pages, best first; pages the sheet doesn't order yet come first
  sheetAnchors: Map<string, string[]>; // page -> this month's anchors for it in the sheet
  strategist: string;
  notes: string;
  brandKeys: string[];
}

async function clientContext(client: PortalClient, sheet: ParsedSheet, matchClient: (name: string) => string | null): Promise<ClientContext> {
  const pages = await clientPages(client);
  const priority = [...pages.values()]
    .filter((p) => p.prompts.some((x) => x.target))
    .sort((a, b) => b.targetGap - a.targetGap || b.prompts.length - a.prompts.length || a.url.localeCompare(b.url));
  // This client's rows already in the sheet: pages it already orders and their anchors.
  const clientRows = sheet.rows.filter((r) => matchClient(r.cells.client) === client.id);
  const orderedPages = new Set(clientRows.filter((r) => r.cells.url).map((r) => pageKey(r.cells.url)));
  const sheetAnchors = new Map<string, string[]>();
  for (const r of clientRows) {
    if (r.cells.url && r.cells.keyword) {
      const k = pageKey(r.cells.url);
      sheetAnchors.set(k, [...(sheetAnchors.get(k) ?? []), r.cells.keyword]);
    }
  }
  return {
    client,
    pages,
    queue: [...priority.filter((p) => !orderedPages.has(p.key)), ...priority.filter((p) => orderedPages.has(p.key))],
    sheetAnchors,
    strategist: mostCommon(clientRows.map((r) => r.cells.strategist)) || mostCommon(sheet.rows.map((r) => r.cells.strategist)),
    notes: mostCommon(clientRows.map((r) => r.cells.notes)) || mostCommon(sheet.rows.map((r) => r.cells.notes)),
    brandKeys: [client.name, ...client.otherNames, siteDomain(client.domain)?.split(".")[0] ?? ""].map(anchorKey),
  };
}

const enoughLinks = (m: PageAnchors, extra = 0) => !m.error && m.total + extra >= ENOUGH_LINKS;

/** Claude's anchor suggestions for these pages, by page key, best first, brand and URL anchors removed. */
async function anchorOptions(ctx: ClientContext, pages: PageInfo[], moz: Map<string, PageAnchors>): Promise<Map<string, string[]>> {
  const ids = new Map(pages.map((p, i) => [p.key, `p${i + 1}`]));
  const byId = await writeAnchors(
    ctx.client,
    pages.map<AnchorPage>((p) => {
      const m = moz.get(p.key)!;
      return {
        id: ids.get(p.key)!,
        url: p.url,
        prompts: p.prompts.slice(0, PROMPTS_PER_PAGE).map((x) => x.text),
        // A page with enough links may reuse an anchor while it stays under 8%, so only the
        // anchors one more link would push over 8% are off limits; a page with few links gets
        // a new variation each time, so all of its anchors are. This month's sheet rows for
        // the page are off limits either way.
        avoid: [
          ...[...m.anchors.entries()]
            .filter(([a, n]) => !isBrandOrUrl(a, ctx.brandKeys) && (!enoughLinks(m) || (n + 1) / (m.total + 1) > CAP))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 40)
            .map(([a]) => a),
          ...(ctx.sheetAnchors.get(p.key) ?? []),
        ],
      };
    }),
  );
  return new Map(pages.map((p) => [p.key, (byId.get(ids.get(p.key)!) ?? []).filter((c) => !isBrandOrUrl(c, ctx.brandKeys))]));
}

/**
 * The first suggestion that fits the rules for this page, counting the links this preview
 * already gives it (`picked`: anchor -> links).
 */
function chooseAnchor(ctx: ClientContext, page: PageInfo, m: PageAnchors, options: string[], picked: Map<string, number>) {
  const pickedTotal = [...picked.values()].reduce((s, n) => s + n, 0);
  const total = m.total + pickedTotal;
  const inSheet = new Set((ctx.sheetAnchors.get(page.key) ?? []).map(anchorKey));
  const usable = options.filter((c) => !inSheet.has(anchorKey(c)));
  const uses = (c: string) => (m.anchors.get(anchorKey(c)) ?? 0) + (picked.get(anchorKey(c)) ?? 0);
  if (enoughLinks(m, pickedTotal)) {
    const anchor = usable.find((c) => (uses(c) + 1) / (total + 1) <= CAP);
    return anchor
      ? {
          anchor,
          detail: `Moz: ${m.total} linking sites. "${anchor}" is on ${m.anchors.get(anchorKey(anchor)) ?? 0}, so ${pct((uses(anchor) + 1) / (total + 1))} after this link (cap 8%).`,
        }
      : null;
  }
  const anchor = usable.find((c) => uses(c) === 0);
  return anchor
    ? {
        anchor,
        detail: m.error
          ? `Moz didn't answer (${m.error}), so this is an anchor the sheet doesn't already order for this page.`
          : `Few links yet (Moz: ${m.total} linking site${m.total === 1 ? "" : "s"}), so a new variation this page doesn't have.`,
      }
    : null;
}

function proposalFor(ctx: ClientContext, sheet: ParsedSheet, row: SheetRow, page: PageInfo, fillUrl: boolean, anchor: string, detail: string): Proposal {
  const top = page.prompts.find((x) => x.target) ?? page.prompts[0];
  const cells: Proposal["cells"] = [{ field: "keyword", value: anchor }];
  if (fillUrl) cells.push({ field: "url", value: page.url });
  if (!row.cells.strategist && sheet.cols.strategist >= 0 && ctx.strategist) cells.push({ field: "strategist", value: ctx.strategist });
  if (!row.cells.notes && sheet.cols.notes >= 0 && ctx.notes) cells.push({ field: "notes", value: ctx.notes });
  return {
    row: row.row,
    client: row.cells.client,
    portalClient: ctx.client.name,
    tier: row.cells.tier,
    cells,
    keyword: anchor,
    url: fillUrl ? page.url : row.cells.url,
    fillUrl,
    detail: `${fillUrl ? `Cited for ${page.prompts.filter((x) => x.target).length} backlink target prompt(s), e.g. "${top.text}". ` : ""}${detail}`,
  };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Works out what to write in each row that needs it. Reads the database, Moz and Claude;
 * writes nothing. `sheet` is the tab as read (the preview reads it fresh).
 */
export async function proposeFills(sheet: ParsedSheet): Promise<PreviewResult> {
  const clients = await portalClients();
  const matchClient = clientMatcher(clients);
  const needing = rowsToFill(sheet);
  const skipped: Skipped[] = [];
  const byClient = new Map<string, SheetRow[]>();
  for (const r of needing) {
    const id = matchClient(r.cells.client);
    if (!id) {
      skipped.push({ row: r.row, client: r.cells.client, reason: `No client in the portal matches "${r.cells.client}".` });
      continue;
    }
    byClient.set(id, [...(byClient.get(id) ?? []), r]);
  }

  const results = await inBatches([...byClient.entries()], 3, async ([clientId, rows]) => {
    const ctx = await clientContext(clients.find((c) => c.id === clientId)!, sheet, matchClient);
    const proposals: Proposal[] = [];
    const skips: Skipped[] = [];
    const skip = (r: SheetRow, reason: string) => skips.push({ row: r.row, client: r.cells.client, reason });

    // Each row's page: Tier 1 rows first, down the queue, round again when there are more rows than pages.
    let next = 0;
    const assigned: { row: SheetRow; page: PageInfo; fillUrl: boolean }[] = [];
    for (const r of [...rows].sort((a, b) => tierNumber(a.cells.tier) - tierNumber(b.cells.tier) || a.row - b.row)) {
      if (r.cells.keyword && !r.cells.url) {
        skip(r, "The Keyword is already set; add its Target URL by hand.");
      } else if (r.cells.url) {
        const page = ctx.pages.get(pageKey(r.cells.url));
        if (page) assigned.push({ row: r, page, fillUrl: false });
        else skip(r, "No GEO prompt in the latest Live Search cites this Target URL, so there's no prompt to take an anchor from.");
      } else if (!ctx.queue.length) {
        skip(r, `${ctx.client.name} has no backlink targets in its latest Live Search.`);
      } else {
        assigned.push({ row: r, page: ctx.queue[next % ctx.queue.length], fillUrl: true });
        next += 1;
      }
    }
    if (!assigned.length) return { proposals, skips };

    // Moz and Claude once per page.
    const usedPages = [...new Map(assigned.map((a) => [a.page.key, a.page])).values()];
    const moz = new Map<string, PageAnchors>();
    for (const p of usedPages) moz.set(p.key, await pageAnchors(p.url));
    let options: Map<string, string[]>;
    try {
      options = await anchorOptions(ctx, usedPages, moz);
    } catch (e) {
      for (const a of assigned) skip(a.row, `Couldn't write anchors: ${errorText(e)}`);
      return { proposals, skips };
    }

    // Each row's anchor, in the same order (Tier 1 first), counting this preview's own picks.
    const chosen = new Map<string, Map<string, number>>(); // page -> anchor -> links picked this preview
    for (const a of assigned) {
      const picked = chosen.get(a.page.key) ?? new Map<string, number>();
      const pick = chooseAnchor(ctx, a.page, moz.get(a.page.key)!, options.get(a.page.key) ?? [], picked);
      if (!pick) {
        skip(a.row, `No anchor for ${a.page.url} fits the rules (every suggestion is already used or over 8%).`);
        continue;
      }
      picked.set(anchorKey(pick.anchor), (picked.get(anchorKey(pick.anchor)) ?? 0) + 1);
      chosen.set(a.page.key, picked);
      proposals.push(proposalFor(ctx, sheet, a.row, a.page, a.fillUrl, pick.anchor, pick.detail));
    }
    return { proposals, skips };
  });

  return {
    proposals: results.flatMap((r) => r.proposals).sort((a, b) => a.row - b.row),
    skipped: [...skipped, ...results.flatMap((r) => r.skips)].sort((a, b) => a.row - b.row),
    rowsToFill: needing.length,
  };
}

export interface ReplaceRequest {
  row: number;
  client: string; // as written in the sheet
  url: string; // the row's current page
  keyword: string; // the row's current anchor
  fillUrl: boolean; // the fill chose the page (false: the Target URL was already in the sheet)
  rejectedPages: string[]; // pages replaced away for this client in this preview, this row's included
  rejectedAnchors: string[]; // anchors replaced away for this row (a Target URL already in the sheet)
  others: { url: string; keyword: string }[]; // the preview's other rows for this client
}

/**
 * Replace (the user's request, 2026-12-01, e.g. Alaco not focusing on marine ladders this
 * quarter): the row's next best option. When the fill chose the page, the next backlink
 * target page this preview hasn't used or replaced away (then one it already uses, as a
 * second link), with its own anchor; when the Target URL was already in the sheet, the
 * page's next anchor. Same rules as Preview; writes nothing.
 */
export async function replaceProposal(
  req: ReplaceRequest,
  sheetNow?: ParsedSheet, // the tab as it is (read fresh when not given)
): Promise<{ proposal: Proposal | null; message?: string }> {
  const sheet = sheetNow ?? (await readLinkingSheet());
  const row = sheet.rows.find((r) => r.row === req.row);
  if (!row || norm(row.cells.client) !== norm(req.client) || (row.cells.keyword && row.cells.url)) {
    return { proposal: null, message: "This row changed in the sheet since the preview. Preview again." };
  }
  const clients = await portalClients();
  const matchClient = clientMatcher(clients);
  const id = matchClient(req.client);
  if (!id) return { proposal: null, message: `No client in the portal matches "${req.client}".` };
  const ctx = await clientContext(clients.find((c) => c.id === id)!, sheet, matchClient);

  const rejected = new Set(req.rejectedPages.map(pageKey));
  const usedByOthers = new Set(req.others.map((o) => pageKey(o.url)));
  let page: PageInfo | undefined;
  if (req.fillUrl) {
    const open = ctx.queue.filter((p) => !rejected.has(p.key));
    page = open.find((p) => !usedByOthers.has(p.key)) ?? open[0];
    if (!page) return { proposal: null, message: `${ctx.client.name} has no other backlink target page to offer.` };
  } else {
    page = ctx.pages.get(pageKey(req.url));
    if (!page) return { proposal: null, message: "No GEO prompt in the latest Live Search cites this Target URL." };
  }

  const m = await pageAnchors(page.url);
  let options: string[];
  try {
    options = (await anchorOptions(ctx, [page], new Map([[page.key, m]]))).get(page.key) ?? [];
  } catch (e) {
    return { proposal: null, message: `Couldn't write anchors: ${errorText(e)}` };
  }
  const refused = new Set([...req.rejectedAnchors, ...(req.fillUrl ? [] : [req.keyword])].map(anchorKey));
  options = options.filter((c) => !refused.has(anchorKey(c)));
  // The links this preview's other rows already give this page.
  const picked = new Map<string, number>();
  for (const o of req.others) {
    if (pageKey(o.url) === page.key) picked.set(anchorKey(o.keyword), (picked.get(anchorKey(o.keyword)) ?? 0) + 1);
  }
  const pick = chooseAnchor(ctx, page, m, options, picked);
  if (!pick) return { proposal: null, message: `No other anchor for ${page.url} fits the rules.` };
  return { proposal: proposalFor(ctx, sheet, row, page, req.fillUrl, pick.anchor, pick.detail) };
}

/** Checks a replace request (it comes from the browser). */
export function parseReplace(body: unknown): ReplaceRequest {
  const b = body as Partial<Record<keyof ReplaceRequest, unknown>>;
  const str = (v: unknown, max = 2000) => (typeof v === "string" && v.length <= max ? v : null);
  const strs = (v: unknown) => (Array.isArray(v) && v.length <= 1000 && v.every((x) => str(x) != null) ? (v as string[]) : null);
  const others = Array.isArray(b.others) && b.others.length <= 1000 ? (b.others as unknown[]) : null;
  const row = b.row;
  const client = str(b.client, 300);
  const url = str(b.url);
  const keyword = str(b.keyword);
  const rejectedPages = strs(b.rejectedPages);
  const rejectedAnchors = strs(b.rejectedAnchors);
  const pair = (o: unknown) => {
    const x = o as { url?: unknown; keyword?: unknown };
    const u = str(x?.url);
    const k = str(x?.keyword);
    return u != null && k != null ? { url: u, keyword: k } : null;
  };
  const otherPairs = others?.map(pair) ?? null;
  if (
    typeof row !== "number" ||
    !Number.isInteger(row) ||
    row < 2 ||
    client == null ||
    url == null ||
    keyword == null ||
    typeof b.fillUrl !== "boolean" ||
    !rejectedPages ||
    !rejectedAnchors ||
    !otherPairs ||
    otherPairs.some((o) => o == null)
  ) {
    throw new Error("Malformed replace request.");
  }
  return {
    row,
    client,
    url,
    keyword,
    fillUrl: b.fillUrl,
    rejectedPages,
    rejectedAnchors,
    others: otherPairs as { url: string; keyword: string }[],
  };
}

/** For the page: how many rows each client has waiting to be filled, and whether the portal knows the client. */
export async function sheetSummary() {
  const sheet = await readLinkingSheet();
  const clients = await portalClients();
  const match = clientMatcher(clients);
  const groups = new Map<string, { client: string; portalClient: string | null; rows: number }>();
  for (const r of rowsToFill(sheet)) {
    const id = match(r.cells.client);
    const key = id ?? `?${norm(r.cells.client)}`;
    const g = groups.get(key) ?? { client: r.cells.client, portalClient: clients.find((c) => c.id === id)?.name ?? null, rows: 0 };
    g.rows += 1;
    groups.set(key, g);
  }
  return {
    orderRows: sheet.rows.filter((r) => r.cells.client).length,
    toFill: [...groups.values()].sort((a, b) => a.client.localeCompare(b.client)),
  };
}

export async function previewLinkingOrder(): Promise<PreviewResult> {
  return proposeFills(await readLinkingSheet());
}

/**
 * Writes previewed proposals into the sheet, re-reading it first: a cell is written only
 * when its row still names the same client and the cell is still blank, so nothing the
 * user typed since the preview is ever overwritten.
 */
export async function writeLinkingOrder(proposals: Proposal[]): Promise<{ rows: number; cells: number; skipped: Skipped[] }> {
  const plan = planWrite(await readLinkingSheet(), proposals);
  const written = await writeCells(LINKING_SHEET_ID, plan.cells);
  return { rows: plan.rows, cells: written, skipped: plan.skipped };
}

/** The cells to write (A1 ranges) for these proposals against the sheet as it is now. Pure. */
export function planWrite(sheet: ParsedSheet, proposals: Proposal[]) {
  const byRow = new Map(sheet.rows.map((r) => [r.row, r]));
  const cells: { range: string; value: string }[] = [];
  const skipped: Skipped[] = [];
  let rows = 0;
  for (const p of proposals) {
    const r = byRow.get(p.row);
    if (!r || norm(r.cells.client) !== norm(p.client)) {
      skipped.push({ row: p.row, client: p.client, reason: "This row changed since the preview, so it was left alone." });
      continue;
    }
    const blank = p.cells.filter((c) => sheet.cols[c.field] >= 0 && !r.cells[c.field]);
    if (!blank.some((c) => c.field === "keyword")) {
      skipped.push({ row: p.row, client: p.client, reason: "Its Keyword was filled in since the preview, so it was left alone." });
      continue;
    }
    for (const c of blank) cells.push({ range: `'${LINKING_TAB}'!${colLetter(sheet.cols[c.field])}${p.row}`, value: c.value });
    rows += 1;
  }
  return { rows, cells, skipped };
}

/** Checks a write request's proposals (they come back from the browser). */
export function parseProposals(body: unknown): Proposal[] {
  const list = (body as { proposals?: unknown })?.proposals;
  if (!Array.isArray(list) || list.length > 1000) throw new Error("No proposals to write.");
  const str = (v: unknown, max = 2000) => (typeof v === "string" && v.length <= max ? v : null);
  return list.map((p) => {
    const row = (p as Proposal)?.row;
    const client = str((p as Proposal)?.client, 300);
    const cells = (p as Proposal)?.cells;
    if (!Number.isInteger(row) || row < 2 || client == null || !Array.isArray(cells)) throw new Error("A proposal is malformed.");
    return {
      ...(p as Proposal),
      row,
      client,
      cells: cells.map((c) => {
        const value = str(c?.value);
        if (!FILLABLE.includes(c?.field) || value == null || !value.trim()) throw new Error("A proposal's cell is malformed.");
        return { field: c.field, value: value.trim() };
      }),
    };
  });
}
