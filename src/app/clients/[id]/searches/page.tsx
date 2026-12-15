import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { LocationFilter } from "@/components/location-filter";
import { InfoNote } from "@/components/info-note";
import { PLATFORM_LABEL, SERP_PLATFORMS } from "@/lib/geo-platform-map";
import { siteDomain } from "@/lib/citations";
import { livePlatforms, locationScopes } from "@/lib/backlink-targets";
import {
  nameMatcher,
  searchChanges,
  searchRows,
  searchRuns,
  searchSummary,
  type Matcher,
  type SearchCell,
  type SearchRow,
  type SearchSummary,
} from "@/lib/ai-searches";
import { requireTab } from "@/lib/viewer";
import { ClientHeadline } from "@/components/client-headline";
import { RowToggle, SortableTable, type SortableColumn } from "@/components/sortable-table";
import { tableBox } from "@/components/table-box";
import { LocationTabs } from "@/components/location-tabs";
import { SectionIcon, withIcon } from "@/components/ui-icons";
import { ClientTitle } from "@/components/client-title";
import { Search } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState, EmptyAction } from "@/components/empty-state";
import { Tip } from "@/components/tip";

// The browser tab's title (the client layout puts the client name before it).
export const metadata: Metadata = { title: "AI Searches" };

export const dynamic = "force-dynamic";

// AI Searches (its own tab: the user's request, 2026-12-08): the web searches each AI platform
// ran before answering, from the most recent Live Search that recorded them, with every earlier
// one under each prompt and what changed (2026-12-14). The rules live in src/lib/ai-searches.ts. Team only at first; since 2026-12-09 a client login can be given it
// in Access (one of CLIENT_TABS, off by default).

const runDay = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function AiSearchesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const viewer = await requireTab(id, "searches");
  const sp = await searchParams;

  const client = await prisma.client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      domain: true,
      otherNames: true,
      exactNameMatch: true,
      locations: { orderBy: { position: "asc" }, select: { id: true, label: true } },
      brands: { where: { isClientBrand: false }, select: { name: true, aliases: { select: { alias: true } } } },
    },
  });
  if (!client) notFound();

  // AI Overview and Copilot record no searches of their own (they come from a Google or Bing search).
  const platforms = (await livePlatforms(id)).filter((p) => !SERP_PLATFORMS.includes(p));
  const match = nameMatcher(
    client,
    client.brands.map((b) => ({ name: b.name, aliases: b.aliases.map((a) => a.alias) })),
  );

  // Location dropdown (clients tracked in several places): "All locations" shows a tab per
  // location; one location shows just that one. Same entries as Backlink Targets.
  const locationParam = typeof sp.location === "string" ? sp.location : "";
  const locations = await locationScopes(client);
  const selected = locations.find((l) => l.key === locationParam) ?? null;
  const scopes = !locations.length
    ? [{ key: "all", label: null as string | null, locationId: undefined as string | null | undefined }]
    : (selected ? [selected] : locations).map((l) => ({ key: l.key, label: l.label, locationId: l.id }));

  const views = await Promise.all(
    scopes.map(async (s) => {
      const runs = await searchRuns(id, s.locationId);
      const run = runs[0] ?? null;
      const rows = searchRows(runs, platforms);
      const summary = run ? searchSummary(rows, platforms, match, run.date.getUTCFullYear(), s.locationId ? s.label : null) : null;
      return { ...s, run, previous: runs[1]?.date ?? null, rows, summary, changes: searchChanges(rows, platforms) };
    }),
  );

  const site = siteDomain(client.domain);
  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <ClientTitle clientId={id} />
        </div>
        {locations.length > 0 && <LocationFilter locations={locations.map((l) => ({ key: l.key, label: l.label }))} />}
      </header>

      <ClientHeadline clientId={id} location={locationParam} />

      <h2 className={`mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
        <SectionIcon icon={Search} />
        AI Searches
      </h2>
      <InfoNote
        className="mb-5"
        more={
          <>
            {viewer.role === "TEAM" ? "A client login sees this tab only if it's turned on for them in Access. " : ""}From the most recent Live Search that recorded searches. Live Searches record them
            from December 8, 2026 on, so earlier runs have none. &ldquo;Earlier runs&rdquo; under a prompt opens the same
            prompt in every Live Search before that, newest first. Each platform&apos;s searches are compared with the
            prompt&apos;s Live Search before: &ldquo;Same&rdquo; means the same searches in any order (capitals and spacing
            aside), &ldquo;Changed&rdquo; means at least one is new or gone, and each new search is tagged. A reworded prompt
            starts its own history. An AI can search differently each time it&apos;s asked, so read these as examples of
            how it looks things up, not as fixed keywords. Words the AI added are words in its
            searches that the prompt doesn&apos;t have (leaving out the location&apos;s name, which Live Search asks the AI to
            search with); a year before the Live Search&apos;s own is marked in amber. Your names
            {site ? ` (including ${site})` : ""} are marked in blue and names from the Competitors tab are in bold, unless
            the prompt already has them. A competitor&apos;s name counts only when the search writes it with the
            brand&apos;s capitals, since some brand names are also everyday words. The tag
            above each platform&apos;s searches is where that answer ranked you: a dash means it didn&apos;t name you and n/a
            means that platform gave no answer. Click a column heading to sort by rank.
          </>
        }
      >
        The web searches each AI platform ran before answering: the wording it looks for and the brands it looks up.
      </InfoNote>

      {(() => {
        const sections = views.map((v) => (
          <section key={v.key}>
            {v.label && views.length === 1 && <h3 className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</h3>}
            {!v.run || !v.summary ? (
              <EmptyState
                icon={Search}
                title="No searches recorded yet"
                action={viewer.role === "TEAM" ? <EmptyAction href={`/clients/${id}/settings`}>Run one from Settings</EmptyAction> : undefined}
              >
                Live Searches save them from December 8, 2026 on, so the next one fills this tab, whether you run it or it runs on
                schedule.
              </EmptyState>
            ) : (
              <>
                <SummaryLine
                  summary={v.summary}
                  clientName={client.name}
                  date={runDay(v.run.date)}
                  previous={v.previous ? runDay(v.previous) : null}
                  changes={v.changes}
                />
                <SummaryCard summary={v.summary} runYear={v.run.date.getUTCFullYear()} />
                <SearchTable rows={v.rows} platforms={platforms} match={match} clientName={client.name} />
              </>
            )}
          </section>
        ));
        return views.length > 1 ? (
          <LocationTabs tabs={views.map((v) => ({ key: v.key, label: v.label ?? v.key }))}>{sections}</LocationTabs>
        ) : (
          sections
        );
      })()}
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const Num = ({ children }: { children: React.ReactNode }) => (
  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{children}</span>
);

function SummaryLine({
  summary: s,
  clientName,
  date,
  previous,
  changes,
}: {
  summary: SearchSummary;
  clientName: string;
  date: string;
  previous: string | null;
  changes: { compared: number; changed: number };
}) {
  return (
    <p className="mb-3 text-sm text-zinc-700 dark:text-zinc-300">
      <Num>{s.searches.toLocaleString()}</Num> {s.searches === 1 ? "search" : "searches"} behind{" "}
      <Num>{s.recorded.toLocaleString()}</Num> {s.recorded === 1 ? "answer" : "answers"}
      {s.withoutSearching > 0 && <> ({plural(s.withoutSearching, "answer")} without searching)</>}.{" "}
      <Num>{s.namingClient.toLocaleString()}</Num> {s.namingClient === 1 ? "names" : "name"} {clientName} and{" "}
      <Num>{s.namingCompetitor.toLocaleString()}</Num> {s.namingCompetitor === 1 ? "names" : "name"} a competitor. Live Search
      of {date}.{" "}
      {!previous ? (
        <>The first one with searches recorded, so the next Live Search will show what changes.</>
      ) : changes.compared > 0 ? (
        <>
          Against the one before ({previous}), <Num>{changes.changed.toLocaleString()}</Num> of{" "}
          <Num>{changes.compared.toLocaleString()}</Num> {changes.compared === 1 ? "answer" : "answers"} searched differently.
        </>
      ) : null}
    </p>
  );
}

const WORDS_SHOWN = 24;
const BRANDS_SHOWN = 16;

/** The words the AI added most and the brands it searched for by name. */
function SummaryCard({ summary: s, runYear }: { summary: SearchSummary; runYear: number }) {
  // Words used in at least 2 searches; with too few of those, the top ones anyway.
  const repeated = s.words.filter((w) => w.searches >= 2);
  const words = (repeated.length >= 6 ? repeated : s.words).slice(0, WORDS_SHOWN);
  const brands = s.brands.slice(0, BRANDS_SHOWN);
  const where = (platforms: string[]) => platforms.map((p) => PLATFORM_LABEL[p] ?? p).join(", ");
  if (!words.length && !brands.length) return null;
  return (
    <div className="card mb-6 grid gap-x-8 gap-y-5 px-5 py-4 lg:grid-cols-[3fr_2fr]">
      <div>
        <h3 className="mb-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Words the AI added</h3>
        <p className="mb-2.5 text-xs text-zinc-500 dark:text-zinc-400">In its searches but not in the prompt, most used first.</p>
        {words.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {words.map((w) => (
              <li key={w.word} className="inline-flex">
                <Tip
                tip={`In ${plural(w.searches, "search", "searches")}: ${where(w.platforms)}${
                  w.olderYear ? `. An earlier year than this Live Search (${runYear})` : ""
                }`}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${
                  w.olderYear
                    ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                    : "border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                }`}
              >
                {w.word}
                <span className="tabular-nums text-zinc-400 dark:text-zinc-500">{w.searches}</span>
                </Tip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-400 dark:text-zinc-500">None: the searches kept to the prompts&apos; own words.</p>
        )}
      </div>
      <div className="lg:border-l lg:border-zinc-100 lg:pl-8 lg:dark:border-zinc-900">
        <h3 className="mb-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Brands it searched for</h3>
        <p className="mb-2.5 text-xs text-zinc-500 dark:text-zinc-400">Searches that name a brand, most searched first.</p>
        {brands.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {brands.map((b) => (
              <li key={`${b.kind}:${b.name}`} className="inline-flex">
                <Tip
                tip={`In ${plural(b.searches, "search", "searches")}: ${where(b.platforms)}`}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${
                  b.kind === "client"
                    ? "border-blue-200 bg-blue-50 font-semibold text-blue-900 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200"
                    : "border-zinc-200 bg-zinc-50 font-medium text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                }`}
              >
                {b.name}
                <span className="tabular-nums font-normal text-zinc-400 dark:text-zinc-500">{b.searches}</span>
                </Tip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-400 dark:text-zinc-500">None of the searches named a brand.</p>
        )}
      </div>
    </div>
  );
}

/** A search with the brand names in it marked. */
function Query({ text, prompt, match }: { text: string; prompt: string; match: Matcher }) {
  return (
    <>
      {match(text, prompt).map((p, i) =>
        p.kind === "client" ? (
          <mark key={i} className="rounded bg-blue-100 px-0.5 font-semibold text-blue-900 dark:bg-blue-950 dark:text-blue-200">
            {p.text}
          </mark>
        ) : p.kind === "competitor" ? (
          <Tip key={i} tip={p.name && p.name.toLowerCase() !== p.text.toLowerCase() ? `Competitor: ${p.name}` : "Competitor"}>
            <span className="font-semibold text-zinc-950 dark:text-zinc-50">{p.text}</span>
          </Tip>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function SearchTable({ rows, platforms, match, clientName }: { rows: SearchRow[]; platforms: string[]; match: Matcher; clientName: string }) {
  return (
    <div className={tableBox(true)}>
      <SortableTable
        sticky
        columns={[
          { label: "Prompt", className: "min-w-[14rem] px-4 py-2", sort: "asc" },
          ...platforms.map(
            (p): SortableColumn => ({
              label: PLATFORM_LABEL[p] ?? p,
              className: "min-w-[13rem] px-3 py-2",
              sort: "asc",
              title: `Sort by where ${PLATFORM_LABEL[p] ?? p} ranked ${clientName}`,
            }),
          ),
        ]}
        rows={rows.map((r) => ({
          key: r.text,
          className: "bg-white dark:bg-zinc-950",
          // Ranks sort best first; not named and no answer last.
          values: [
            r.text,
            ...platforms.map((p) => {
              const c = r.cells[p];
              return c === "none" ? null : c.rank;
            }),
          ],
          cells: (
            <>
              <td className="px-4 py-3 align-top text-zinc-700 dark:text-zinc-300">
                {r.text}
                {r.earlier.length > 0 && (
                  <div>
                    <RowToggle
                      rowKey={r.text}
                      show={`Earlier runs (${r.earlier.length})`}
                      hide={`Hide earlier runs`}
                    />
                  </div>
                )}
              </td>
              {platforms.map((p) => (
                <SearchCellView key={p} cell={r.cells[p]} prompt={r.text} match={match} clientName={clientName} />
              ))}
            </>
          ),
          // The same prompt in each earlier Live Search, newest first, under the same columns.
          sub: r.earlier.map((e) => ({
            key: e.date.toISOString(),
            className: "bg-zinc-50 dark:bg-zinc-900/50",
            cells: (
              <>
                <td className="px-4 py-3 pl-9 align-top text-xs text-zinc-500 dark:text-zinc-400">
                  Live Search of <span className="font-medium text-zinc-700 dark:text-zinc-300">{runDay(e.date)}</span>
                </td>
                {platforms.map((p) => (
                  <SearchCellView key={p} cell={e.cells[p]} prompt={r.text} match={match} clientName={clientName} />
                ))}
              </>
            ),
          })),
        }))}
      />
    </div>
  );
}

/** One platform's answer to one prompt in one Live Search: its rank, what changed since the run before, its searches. */
function SearchCellView({
  cell,
  prompt,
  match,
  clientName,
}: {
  cell: SearchCell | "none";
  prompt: string;
  match: Matcher;
  clientName: string;
}) {
  return (
    <td className="px-3 py-3 align-top">
      {cell === "none" ? (
        <Tip tip="No answer from this platform in this Live Search">
          <span className="text-zinc-400 dark:text-zinc-600">n/a</span>
        </Tip>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <RankTag rank={cell.rank} clientName={clientName} />
            <ChangeTag change={cell.change} />
          </div>
          {cell.searches === null ? (
            <p className="mt-1.5 text-xs text-zinc-400 dark:text-zinc-500">Not recorded</p>
          ) : !cell.searches.length ? (
            <p className="mt-1.5 text-xs text-zinc-400 italic dark:text-zinc-500">Answered without searching</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {cell.searches.map((q, i) => (
                <li key={i} className="flex gap-1.5 leading-snug text-zinc-700 dark:text-zinc-300">
                  <Search aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 flex-none text-zinc-300 dark:text-zinc-600" />
                  <span>
                    <Query text={q} prompt={prompt} match={match} />
                    {cell.change?.added[i] && (
                      <Tip tip={`Not searched in the Live Search of ${runDay(cell.change.since)}`}>
                        <span className="ml-1.5 inline-block rounded bg-violet-50 px-1 text-[10px] font-semibold uppercase tracking-wide text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                          new
                        </span>
                      </Tip>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </td>
  );
}

const DROPPED_LISTED = 5;

/** Whether this platform searched the same way as in the prompt's Live Search before. */
function ChangeTag({ change }: { change: SearchCell["change"] }) {
  if (!change) return null;
  const since = runDay(change.since);
  if (change.same) {
    return (
      <Tip tip={`The same searches as the Live Search of ${since}`}>
        <span className="text-xs text-zinc-400 dark:text-zinc-500">Same as {since.replace(/, \d{4}$/, "")}</span>
      </Tip>
    );
  }
  const added = change.added.filter(Boolean).length;
  const gone = change.dropped.length;
  const listed = change.dropped.slice(0, DROPPED_LISTED).map((q) => `"${q}"`).join("; ");
  const more = gone > DROPPED_LISTED ? ` and ${gone - DROPPED_LISTED} more` : "";
  return (
    <Tip
      tip={`Against the Live Search of ${since}: ${plural(added, "new search", "new searches")}, ${plural(gone, "search", "searches")} gone${
        gone ? ` (${listed}${more})` : ""
      }`}
    >
      <span className="text-xs font-medium text-violet-700 dark:text-violet-300">Changed</span>
    </Tip>
  );
}

/** Where the answer ranked the client, above its searches. */
function RankTag({ rank, clientName }: { rank: number | null; clientName: string }) {
  return rank == null ? (
    <Tip tip={`This answer doesn't name ${clientName}`}>
      <span className="text-xs text-zinc-400 dark:text-zinc-500">—</span>
    </Tip>
  ) : (
    <Tip tip={`This answer ranks ${clientName} #${rank}`}>
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
        rank === 1
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
          : "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
      }`}
    >
      #{rank}
    </span>
    </Tip>
  );
}
