import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { liveAnswers } from "@/lib/backlink-targets";
import { siteDomain } from "@/lib/citations";
import { OTHER_NAMES_MIN_LENGTH } from "@/lib/client-names";

// AI Searches (team only, its own tab: the user's request, 2026-12-08): the web searches each
// AI platform ran before answering a prompt, from the most recent Live Search that recorded
// them. The pipeline saves them in RawResponse.searchQueries (python_pipeline/platforms.py);
// answers from before 2026-12-08 have none. Used by src/app/clients/[id]/searches.

const RECORDED = { searchQueries: { not: Prisma.DbNull } };

/** The most recent completed Live Search (in one location, when given) that recorded searches, and its answers. */
export async function latestSearchRun(clientId: string, locationId?: string | null) {
  const run = await prisma.run.findFirst({
    where: { clientId, status: "COMPLETE", rawResponses: { some: { ...liveAnswers(locationId), ...RECORDED } } },
    orderBy: { startedAt: "desc" },
    select: { id: true, startedAt: true },
  });
  if (!run) return null;
  const answers = await prisma.rawResponse.findMany({
    where: { runId: run.id, ...liveAnswers(locationId) },
    orderBy: { prompt: { position: "asc" } },
    select: {
      platform: true,
      searchQueries: true,
      prompt: { select: { text: true } },
      parsedResult: { select: { clientBrandMentioned: true, clientBrandRank: true } },
    },
  });
  return { date: run.startedAt, answers };
}

type RunAnswer = NonNullable<Awaited<ReturnType<typeof latestSearchRun>>>["answers"][number];

/** The saved list, or null when this answer recorded none. */
function queriesOf(value: Prisma.JsonValue | null): string[] | null {
  return Array.isArray(value) ? value.filter((q): q is string => typeof q === "string" && q.trim() !== "") : null;
}

export interface SearchCell {
  searches: string[] | null; // null: answered, but no searches recorded
  rank: number | null; // the client's rank in this answer, null when it doesn't name the client
}

export interface SearchRow {
  text: string;
  cells: Record<string, SearchCell | "none">; // "none": no answer from that platform
}

/** One row per prompt, in the run's prompt order, with each platform's searches and rank. */
export function searchRows(answers: RunAnswer[], platforms: string[]): SearchRow[] {
  const byPrompt = new Map<string, { text: string; list: RunAnswer[] }>();
  for (const a of answers) {
    const key = a.prompt.text.trim().toLowerCase();
    const p = byPrompt.get(key) ?? { text: a.prompt.text, list: [] };
    p.list.push(a);
    byPrompt.set(key, p);
  }
  return [...byPrompt.values()].map(({ text, list }) => {
    const cells: SearchRow["cells"] = {};
    for (const platform of platforms) {
      const a = list.find((x) => x.platform === platform);
      cells[platform] = !a
        ? "none"
        : {
            searches: queriesOf(a.searchQueries),
            rank: a.parsedResult?.clientBrandMentioned ? (a.parsedResult.clientBrandRank ?? 1) : null,
          };
    }
    return { text, cells };
  });
}

// --- Brand names inside the searches ------------------------------------------------------

export type NameKind = "client" | "competitor";
export interface QueryPart {
  text: string;
  kind?: NameKind;
  name?: string; // the brand's own name, for a part that names one
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Whole words only: "Alaco" inside "Alacorp" isn't the client.
const wordPattern = (names: string[], flags: string) =>
  names.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\p{L}\\p{N}])`, flags)
    : null;

/** Whether `found` capitalizes every word that `spelling` starts with a capital ("Coyote Logistics", "DHL"). */
function capitalizedAs(found: string, spelling: string): boolean {
  const words = found.split(/\s+/);
  const wanted = spelling.split(/\s+/);
  return words.length === wanted.length && wanted.every((w, i) => !/^\p{Lu}/u.test(w) || /^\p{Lu}/u.test(words[i]));
}

/**
 * Splits a search into plain text and the brand names in it: the client's (brand name, other
 * names, bare domain) and every competitor on its Competitors tab (names and aliases). Client
 * names follow its "Match the name exactly" setting. A competitor counts only where the search
 * writes it with the brand's own capitals: the AI capitalizes brand names ("Coyote Logistics",
 * "DHL") but not ordinary wording, and some competitors' names are ordinary wording (PEI's
 * "Recovery Logistics" isn't searched for in "emergency freight recovery logistics providers").
 * Mixed capitals inside a word don't matter ("Fedex" is FedEx), lowercase "fedex" isn't counted.
 * A name the prompt itself contains isn't marked: the AI only repeated the prompt's own words (an
 * "OSHA compliant ladders" prompt searched with "OSHA" isn't a search for a brand called OSHA).
 */
export function nameMatcher(
  client: { name: string; domain: string | null; otherNames: string[]; exactNameMatch: boolean },
  competitors: { name: string; aliases: string[] }[],
) {
  const usable = (n: string) => n.trim().length >= OTHER_NAMES_MIN_LENGTH;
  const site = siteDomain(client.domain);
  const clientNames = [...new Set([client.name, ...client.otherNames, ...(site ? [site] : [])].map((n) => n.trim()).filter(usable))];
  const clientKeys = new Set(clientNames.map((n) => n.toLowerCase()));
  const competitorName = new Map<string, string>(); // any spelling, lowercased -> the brand's name
  const spellings = new Map<string, Set<string>>(); // any spelling, lowercased -> as written on the Competitors tab
  for (const c of competitors) {
    for (const n of [c.name, ...c.aliases]) {
      const key = n.trim().toLowerCase();
      if (!usable(n) || clientKeys.has(key)) continue;
      if (!competitorName.has(key)) competitorName.set(key, c.name);
      spellings.set(key, (spellings.get(key) ?? new Set<string>()).add(n.trim()));
    }
  }
  const clientRe = wordPattern(clientNames, client.exactNameMatch ? "gu" : "giu");
  // Finds where any competitor's name starts, in any capitals; the checks below then pick the
  // longest name written there as a brand ("FedEx freight priority" is FedEx, not FedEx Freight Priority).
  const competitorRe = wordPattern([...competitorName.keys()], "giu");
  const competitorTests = [...competitorName.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => ({ key, re: new RegExp(`(?<![\\p{L}\\p{N}])${escape(key)}(?![\\p{L}\\p{N}])`, "iuy") }));
  const competitorAt = (query: string, at: number) => {
    for (const t of competitorTests) {
      t.re.lastIndex = at;
      const m = t.re.exec(query);
      if (m && [...(spellings.get(t.key) ?? [])].some((s) => capitalizedAs(m[0], s))) return { text: m[0], key: t.key };
    }
    return null;
  };

  return (query: string, prompt = ""): QueryPart[] => {
    const inPrompt = (text: string) => !!prompt && (wordPattern([text], "iu")?.test(prompt) ?? false);
    const found: { start: number; end: number; kind: NameKind; name: string }[] = [];
    for (const m of clientRe ? query.matchAll(clientRe) : []) {
      if (inPrompt(m[0])) continue;
      found.push({ start: m.index, end: m.index + m[0].length, kind: "client", name: client.name });
    }
    for (let at = 0; competitorRe && at < query.length; ) {
      competitorRe.lastIndex = at;
      const m = competitorRe.exec(query);
      if (!m) break;
      const hit = competitorAt(query, m.index);
      if (!hit) {
        at = m.index + 1; // only ordinary wording here; a later word may still be a brand
        continue;
      }
      const start = m.index;
      const end = start + hit.text.length;
      at = end;
      if (found.some((f) => start < f.end && end > f.start)) continue; // inside a client name
      if (inPrompt(hit.text)) continue;
      found.push({ start, end, kind: "competitor", name: competitorName.get(hit.key) ?? hit.text });
    }
    found.sort((a, b) => a.start - b.start);
    const parts: QueryPart[] = [];
    let at = 0;
    for (const f of found) {
      if (f.start > at) parts.push({ text: query.slice(at, f.start) });
      parts.push({ text: query.slice(f.start, f.end), kind: f.kind, name: f.name });
      at = f.end;
    }
    if (at < query.length) parts.push({ text: query.slice(at) });
    return parts;
  };
}

export type Matcher = ReturnType<typeof nameMatcher>;

// --- The summary above the table -----------------------------------------------------------

// Words left out of "Words the AI added": joining words, not wording choices.
const STOP = new Set(
  "a an the and or of for to in on at by with from as is are be vs versus that this these those what which who how why when where do does can i me my your our their its into about".split(
    " ",
  ),
);

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu;

/** Plural and singular count as the same word ("ladders" was in the prompt as "ladder"). */
function stem(word: string): string {
  if (/^\d+$/.test(word)) return word;
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export interface WordCount {
  word: string;
  searches: number;
  platforms: string[];
  olderYear: boolean; // a year before the Live Search's own
}

export interface BrandCount {
  name: string;
  kind: NameKind;
  searches: number;
  platforms: string[];
}

export interface SearchSummary {
  searches: number; // every search, across all answers
  recorded: number; // answers with their searches recorded
  withoutSearching: number; // of those, answers that ran no search
  namingClient: number; // searches with one of the client's names in them
  namingCompetitor: number; // searches with a competitor's name in them
  words: WordCount[]; // words the AI put in its searches that the prompt doesn't have, most used first
  brands: BrandCount[]; // brands the AI searched for by name, most searched first
}

/**
 * Totals for the line above the table, the words the AI added to the prompt's own wording,
 * and the brands it searched for by name. Each word or brand counts once per search.
 * `place`: the location the answers were searched from. Live Search tells the AI to put it in
 * its searches (python_pipeline/platforms.py), so its words don't count as added.
 */
export function searchSummary(
  rows: SearchRow[],
  platforms: string[],
  match: Matcher,
  runYear: number,
  place?: string | null,
): SearchSummary {
  const summary: SearchSummary = { searches: 0, recorded: 0, withoutSearching: 0, namingClient: 0, namingCompetitor: 0, words: [], brands: [] };
  const words = new Map<string, { forms: Map<string, number>; searches: number; platforms: Set<string> }>();
  const brands = new Map<string, { name: string; kind: NameKind; searches: number; platforms: Set<string> }>();
  const placeStems = (place?.toLowerCase().match(WORD) ?? []).map(stem);

  for (const row of rows) {
    const promptStems = new Set([...(row.text.toLowerCase().match(WORD) ?? []).map(stem), ...placeStems]);
    for (const platform of platforms) {
      const cell = row.cells[platform];
      if (cell === "none" || !cell.searches) continue;
      summary.recorded++;
      if (!cell.searches.length) summary.withoutSearching++;
      for (const query of cell.searches) {
        summary.searches++;
        const parts = match(query, row.text);
        if (parts.some((p) => p.kind === "client")) summary.namingClient++;
        if (parts.some((p) => p.kind === "competitor")) summary.namingCompetitor++;

        const seenBrands = new Set<string>();
        for (const p of parts) {
          if (!p.kind || !p.name) continue;
          const key = `${p.kind}:${p.name.toLowerCase()}`;
          if (seenBrands.has(key)) continue;
          seenBrands.add(key);
          const b = brands.get(key) ?? { name: p.name, kind: p.kind, searches: 0, platforms: new Set<string>() };
          b.searches++;
          b.platforms.add(platform);
          brands.set(key, b);
        }

        // Brand names are counted above, so their words don't count again here.
        const plain = parts.filter((p) => !p.kind).map((p) => p.text).join(" ");
        const seenWords = new Set<string>();
        for (const raw of plain.toLowerCase().match(WORD) ?? []) {
          const word = raw.replace(/['’]s$/, "");
          if (word.length < 2 || STOP.has(word)) continue;
          const key = stem(word);
          if (promptStems.has(key) || seenWords.has(key)) continue;
          seenWords.add(key);
          const w = words.get(key) ?? { forms: new Map<string, number>(), searches: 0, platforms: new Set<string>() };
          w.forms.set(word, (w.forms.get(word) ?? 0) + 1);
          w.searches++;
          w.platforms.add(platform);
          words.set(key, w);
        }
      }
    }
  }

  const inOrder = (set: Set<string>) => platforms.filter((p) => set.has(p));
  summary.words = [...words.values()]
    .map((w) => {
      const word = [...w.forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      const year = /^(19|20)\d\d$/.test(word) ? Number(word) : null;
      return { word, searches: w.searches, platforms: inOrder(w.platforms), olderYear: year !== null && year < runYear };
    })
    .sort((a, b) => b.searches - a.searches || a.word.localeCompare(b.word));
  summary.brands = [...brands.values()]
    .map((b) => ({ name: b.name, kind: b.kind, searches: b.searches, platforms: inOrder(b.platforms) }))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "client" ? -1 : 1) || b.searches - a.searches || a.name.localeCompare(b.name));
  return summary;
}
