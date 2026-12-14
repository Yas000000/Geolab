import { prisma } from "@/lib/prisma";
import { RunStatus, SerpEngine } from "@/generated/prisma/client";
import { getTrackedPromptSet } from "@/lib/tracked-prompts";
import { promptKey } from "@/lib/parse-prompts";
import { STALE_RUN_MS } from "@/lib/scheduled-run";

/**
 * What the Google & Bing tab shows (src/app/clients/[id]/google-bing): the latest completed
 * check's answer for each prompt on each engine, with the same prompt in earlier checks
 * underneath, and each engine's totals. Saved by src/lib/serp-check.ts.
 */

export const ENGINES = [SerpEngine.GOOGLE_AI_OVERVIEW, SerpEngine.BING_COPILOT] as const;
export const ENGINE_LABEL: Record<SerpEngine, string> = {
  GOOGLE_AI_OVERVIEW: "Google AI Overview",
  BING_COPILOT: "Bing Copilot",
};

// Earlier checks listed under a prompt.
const HISTORY = 6;

export interface SerpSource {
  position: number;
  url: string;
  title: string | null;
  domain: string;
}

export interface SerpCell {
  shown: boolean;
  error: string | null;
  named: boolean;
  mentioned: boolean;
  rank: number | null;
  citedAt: number | null;
  brands: string[];
  sources: SerpSource[];
  text: string;
  organic: SerpSource[] | null; // Google only: the same search's page-1 regular results; null = not collected
  organicRank: number | null; // the client's own site's best position among them
}

type Cells = Partial<Record<SerpEngine, SerpCell>>;

export interface SerpRow {
  key: string;
  text: string;
  cells: Cells;
  earlier: { checkId: string; date: Date; cells: Cells }[];
}

export interface EngineSummary {
  asked: number; // answers that came back (failed searches left out)
  shown: number; // an AI Overview showed / Copilot answered
  mentioned: number; // named or the client's site cited
  named: number;
  cited: number;
  averageRank: number | null; // over the answers that mention the client
  failed: number;
}

export interface OrganicSummary {
  searched: number; // Google searches whose page-1 results were collected
  onPage1: number; // the client's own site among them
  first: number; // ... at #1
  averagePosition: number | null; // over the searches it's on page 1 for
}

export interface SerpScope {
  key: string;
  label: string | null;
  locationId: string | null | undefined; // undefined: the client has no locations, so every answer
}

export interface SerpStatus {
  latest: { id: string; startedAt: Date; completedAt: Date | null; searches: number | null } | null;
  previous: { id: string; startedAt: Date } | null;
  running: { startedAt: Date } | null;
  failed: { startedAt: Date; error: string | null } | null; // a failed check newer than the latest completed one
}

/** The client's checks: the latest completed one, the one before, and any running or failed since. */
export async function serpStatus(clientId: string): Promise<SerpStatus> {
  const checks = await prisma.serpCheck.findMany({
    where: { clientId },
    orderBy: { startedAt: "desc" },
    take: 20,
    select: { id: true, status: true, startedAt: true, completedAt: true, searches: true, error: true },
  });
  const complete = checks.filter((c) => c.status === RunStatus.COMPLETE);
  const latest = complete[0] ?? null;
  const newer = checks.filter((c) => !latest || c.startedAt > latest.startedAt);
  const running = newer.find((c) => c.status === RunStatus.RUNNING && Date.now() - c.startedAt.getTime() < STALE_RUN_MS) ?? null;
  const failed = newer.find((c) => c.status === RunStatus.FAILED || c.status === RunStatus.RUNNING) ?? null;
  return {
    latest: latest && { id: latest.id, startedAt: latest.startedAt, completedAt: latest.completedAt, searches: latest.searches },
    previous: complete[1] ? { id: complete[1].id, startedAt: complete[1].startedAt } : null,
    running: running && { startedAt: running.startedAt },
    failed: failed && failed !== running ? { startedAt: failed.startedAt, error: failed.error ?? "Stopped without finishing" } : null,
  };
}

/** One tab per location the latest check asked from (with "No location" for any asked without one). */
export async function serpScopes(
  checkId: string,
  locations: { id: string; label: string }[],
): Promise<SerpScope[]> {
  if (!locations.length) return [{ key: "all", label: null, locationId: undefined }];
  const used = await prisma.serpAnswer.findMany({ where: { checkId }, distinct: ["locationId"], select: { locationId: true } });
  const ids = new Set(used.map((u) => u.locationId));
  const scopes: SerpScope[] = locations.filter((l) => ids.has(l.id)).map((l) => ({ key: l.id, label: l.label, locationId: l.id }));
  if (ids.has(null)) scopes.push({ key: "none", label: "No location", locationId: null });
  return scopes.length ? scopes : [{ key: "all", label: null, locationId: undefined }];
}

function toCell(a: {
  shown: boolean;
  error: string | null;
  named: boolean;
  mentioned: boolean;
  rank: number | null;
  citedAt: number | null;
  brands: string[];
  sources: unknown;
  text: string;
  organic: unknown;
  organicRank: number | null;
}): SerpCell {
  return {
    shown: a.shown,
    error: a.error,
    named: a.named,
    mentioned: a.mentioned,
    rank: a.rank,
    citedAt: a.citedAt,
    brands: a.brands,
    sources: Array.isArray(a.sources) ? (a.sources as SerpSource[]) : [],
    text: a.text,
    organic: Array.isArray(a.organic) ? (a.organic as SerpSource[]) : null,
    organicRank: a.organicRank,
  };
}

/** The rows for one location (or all answers, for a client without locations), in the tracked list's order. */
export async function serpRows(clientId: string, scope: SerpScope): Promise<SerpRow[]> {
  const checks = await prisma.serpCheck.findMany({
    where: { clientId, status: RunStatus.COMPLETE },
    orderBy: { startedAt: "desc" },
    take: HISTORY + 1,
    select: { id: true, startedAt: true },
  });
  if (!checks.length) return [];
  const answers = await prisma.serpAnswer.findMany({
    where: {
      checkId: { in: checks.map((c) => c.id) },
      ...(scope.locationId !== undefined ? { locationId: scope.locationId } : {}),
    },
    select: {
      checkId: true,
      promptText: true,
      promptKey: true,
      engine: true,
      shown: true,
      error: true,
      named: true,
      mentioned: true,
      rank: true,
      citedAt: true,
      brands: true,
      sources: true,
      text: true,
      organic: true,
      organicRank: true,
    },
  });

  // check id -> prompt key -> engine -> cell
  const byCheck = new Map<string, Map<string, { text: string; cells: Cells }>>();
  for (const a of answers) {
    const prompts = byCheck.get(a.checkId) ?? new Map<string, { text: string; cells: Cells }>();
    byCheck.set(a.checkId, prompts);
    const entry = prompts.get(a.promptKey) ?? { text: a.promptText, cells: {} };
    prompts.set(a.promptKey, entry);
    entry.cells[a.engine] = toCell(a);
  }

  const [latest, ...older] = checks;
  const current = byCheck.get(latest.id) ?? new Map();
  const tracked = await getTrackedPromptSet(clientId);
  const order = new Map((tracked?.prompts ?? []).map((p, i) => [promptKey(p.text), i]));

  return [...current.entries()]
    .map(([key, entry]) => ({
      key,
      text: entry.text,
      cells: entry.cells,
      earlier: older.flatMap((c) => {
        const e = byCheck.get(c.id)?.get(key);
        return e ? [{ checkId: c.id, date: c.startedAt, cells: e.cells }] : [];
      }),
    }))
    .sort((a, b) => (order.get(a.key) ?? 1e6) - (order.get(b.key) ?? 1e6) || a.text.localeCompare(b.text));
}

export function engineSummary(rows: SerpRow[], engine: SerpEngine): EngineSummary {
  const cells = rows.map((r) => r.cells[engine]).filter((c): c is SerpCell => !!c);
  const ok = cells.filter((c) => !c.error);
  const mentioned = ok.filter((c) => c.mentioned);
  const ranks = mentioned.map((c) => c.rank).filter((r): r is number => r != null);
  return {
    asked: ok.length,
    shown: ok.filter((c) => c.shown).length,
    mentioned: mentioned.length,
    named: ok.filter((c) => c.named).length,
    cited: ok.filter((c) => c.citedAt != null).length,
    averageRank: ranks.length ? ranks.reduce((s, r) => s + r, 0) / ranks.length : null,
    failed: cells.length - ok.length,
  };
}

/** Where the client's own site sits in Google's page-1 regular results, over the searches that collected them. */
export function organicSummary(rows: SerpRow[]): OrganicSummary {
  const cells = rows.map((r) => r.cells.GOOGLE_AI_OVERVIEW).filter((c): c is SerpCell => !!c && c.organic !== null);
  const ranks = cells.map((c) => c.organicRank).filter((r): r is number => r != null);
  return {
    searched: cells.length,
    onPage1: ranks.length,
    first: ranks.filter((r) => r === 1).length,
    averagePosition: ranks.length ? ranks.reduce((s, r) => s + r, 0) / ranks.length : null,
  };
}

/** The same organic totals in the check before; null when that check didn't collect them. */
export function previousOrganicSummary(rows: SerpRow[], previousCheckId: string | undefined): OrganicSummary | null {
  if (!previousCheckId) return null;
  const prior = rows.flatMap((r) => {
    const e = r.earlier.find((x) => x.checkId === previousCheckId);
    return e ? [{ ...r, cells: e.cells, earlier: [] }] : [];
  });
  const s = organicSummary(prior);
  return s.searched ? s : null;
}

/** The same totals in the check before (for the same prompts), for "was" figures. */
export function previousSummary(rows: SerpRow[], engine: SerpEngine, previousCheckId: string | undefined): EngineSummary | null {
  if (!previousCheckId) return null;
  const prior = rows.flatMap((r) => {
    const e = r.earlier.find((x) => x.checkId === previousCheckId);
    return e ? [{ ...r, cells: e.cells, earlier: [] }] : [];
  });
  return prior.length ? engineSummary(prior, engine) : null;
}
