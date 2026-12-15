import { Fragment } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Globe } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireTeamPage } from "@/lib/viewer";
import { isOwnSite, siteDomain } from "@/lib/citations";
import { labelNamesClient } from "@/lib/client-names";
import { serpCheckSize } from "@/lib/serp-check";
import {
  ENGINES,
  ENGINE_LABEL,
  engineSummary,
  organicSummary,
  previousOrganicSummary,
  previousSummary,
  serpRows,
  serpScopes,
  serpStatus,
  type EngineSummary,
  type OrganicSummary,
  type SerpCell,
  type SerpRow,
  type SerpSource,
} from "@/lib/serp-results";
import type { SerpEngine } from "@/generated/prisma/client";
import { ClientTitle } from "@/components/client-title";
import { LocationFilter } from "@/components/location-filter";
import { LocationTabs } from "@/components/location-tabs";
import { InfoNote } from "@/components/info-note";
import { SectionIcon, withIcon } from "@/components/ui-icons";
import { EmptyState } from "@/components/empty-state";
import { RowToggle, SortableTable } from "@/components/sortable-table";
import { tableBox } from "@/components/table-box";
import { Tip } from "@/components/tip";
import { SerpCheckButton } from "@/components/serp-check-button";

// The browser tab's title (the client layout puts the client name before it).
export const metadata: Metadata = { title: "Google & Bing" };

export const dynamic = "force-dynamic";

// Google & Bing (the user's go-ahead, 2026-12-14): each tracked prompt's Google AI Overview and
// Bing Copilot answer, fetched through SerpApi (src/lib/serp-check.ts) on the Live Search
// schedule. Team only: not one of the tabs a client login can be given. Since 2026-12-15 the AI
// Overview and Copilot answers also count on every other page, copied into the Live Search they go
// with (src/lib/serp-platforms.ts); this tab keeps the full answers, sources and Google's results.

const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const time = (d: Date) => `${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");

export default async function GoogleBingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  await requireTeamPage();
  const sp = await searchParams;

  const client = await prisma.client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      domain: true,
      otherNames: true,
      exactNameMatch: true,
      archivedAt: true,
      locations: { orderBy: { position: "asc" }, select: { id: true, label: true } },
    },
  });
  if (!client) notFound();

  const [status, size] = await Promise.all([serpStatus(id), serpCheckSize(id)]);
  const locationParam = typeof sp.location === "string" ? sp.location : "";
  const allScopes = status.latest ? await serpScopes(status.latest.id, client.locations) : [];
  const picked = allScopes.filter((s) => s.key === locationParam);
  const scopes = picked.length ? picked : allScopes;
  const views = await Promise.all(
    scopes.map(async (s) => {
      const rows = await serpRows(id, s);
      return {
        ...s,
        rows,
        summaries: ENGINES.map((engine) => ({
          engine,
          now: engineSummary(rows, engine),
          before: previousSummary(rows, engine, status.previous?.id),
        })),
        organic: { now: organicSummary(rows), before: previousOrganicSummary(rows, status.previous?.id) },
      };
    }),
  );

  const site = siteDomain(client.domain);
  const isClient = (label: string) => labelNamesClient(label, client);
  const disabledReason = !process.env.SERPAPI_KEY
    ? "Add SERPAPI_KEY on Vercel to check Google and Bing."
    : client.archivedAt
      ? "This client is archived."
      : status.running
        ? `A check started at ${time(status.running.startedAt)} is running.`
        : size.asks === 0
          ? "This client has no tracked prompts."
          : null;

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <ClientTitle clientId={id} />
        </div>
        {client.locations.length > 0 && allScopes.length > 1 && (
          <LocationFilter locations={allScopes.map((s) => ({ key: s.key, label: s.label ?? s.key }))} />
        )}
      </header>

      <h2 className={`mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500 ${withIcon}`}>
        <SectionIcon icon={Globe} />
        Google &amp; Bing
      </h2>
      <InfoNote
        className="mb-5"
        more={
          <>
            Team only: client logins can&apos;t be given this tab. The AI Overview and Copilot answers also count on every
            other page and in reports, as platforms beside ChatGPT, Claude, Gemini and Perplexity in the Live Search they
            go with (the latest check within a day of it). There a search with no AI Overview isn&apos;t counted, while the
            mention rates here are out of every search. Google organic stays on this tab and Prompt Rankings&apos; Google
            column, out of every percentage. Neither Google nor Microsoft offers an API for these answers, so they come from SerpApi, which runs
            each search like a browser would. The checks follow the client&apos;s Live Search schedule (after the night&apos;s
            Live Searches) or run when you click Check now. Each prompt is searched once per location it&apos;s tracked in,
            from the US when it has none. Google doesn&apos;t show an AI Overview for every search, so &ldquo;No AI
            Overview&rdquo; is a result in itself. An answer mentions {client.name} when it names it
            {site ? ` or writes ${site}` : ""}, or when one of its sources is {client.name}&apos;s own site, the same rule as
            the rest of the portal; a mention only in the sources ranks #1. SerpApi sometimes drops a company&apos;s name from
            an AI Overview list (shown as [name missing]), so a source can be the only sign {client.name} was recommended.
            Google organic is where {site ?? `${client.name}'s site`} ranks among the regular results on the first page of the
            same Google search (about 8 to 10 results; ads and map listings aren&apos;t among them), at no extra cost. The
            prompts are long questions, so it isn&apos;t a keyword ranking. Like any AI answer, these change from one search
            to the next.
          </>
        }
      >
        Google&apos;s AI Overviews and Bing Copilot&apos;s answers to the tracked prompts, and whether they mention {client.name}.
      </InfoNote>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="text-sm text-zinc-700 dark:text-zinc-300">
          {status.latest ? (
            <p>
              Checked <span className="font-semibold text-zinc-900 dark:text-zinc-100">{day(status.latest.startedAt)}</span>
              {status.latest.searches != null && <> using {status.latest.searches.toLocaleString()} SerpApi searches</>}
              {status.previous && <>; the check before was {day(status.previous.startedAt)}</>}.
            </p>
          ) : (
            <p>Not checked yet.</p>
          )}
          {status.running && (
            <p className="mt-1 text-blue-700 dark:text-blue-300">
              A check started at {time(status.running.startedAt)} is running. Reload in a few minutes.
            </p>
          )}
          {status.failed && (
            <p className="mt-1 text-red-700 dark:text-red-300">
              The check of {day(status.failed.startedAt)} didn&apos;t finish: {status.failed.error}
            </p>
          )}
        </div>
        <SerpCheckButton clientId={id} asks={size.asks} searches={size.searches} disabledReason={disabledReason} />
      </div>

      {!status.latest ? (
        <EmptyState icon={Globe} title="No Google & Bing check yet">
          The first one runs with the next scheduled Live Search, or click Check now.
        </EmptyState>
      ) : (
        (() => {
          const sections = views.map((v) => (
            <section key={v.key}>
              {v.label && views.length === 1 && <h3 className="mb-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">{v.label}</h3>}
              <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {/* In the table's column order: the Google search's two results, then Bing. */}
                {v.summaries.map((s) => (
                  <Fragment key={s.engine}>
                    <SummaryCard
                      engine={s.engine}
                      now={s.now}
                      before={s.before}
                      beforeDate={status.previous ? day(status.previous.startedAt) : null}
                      clientName={client.name}
                    />
                    {s.engine === "GOOGLE_AI_OVERVIEW" && (
                      <OrganicCard
                        now={v.organic.now}
                        before={v.organic.before}
                        beforeDate={status.previous ? day(status.previous.startedAt) : null}
                        siteName={site ?? `${client.name}'s site`}
                      />
                    )}
                  </Fragment>
                ))}
              </div>
              <AnswerTable rows={v.rows} clientName={client.name} isClient={isClient} site={site} />
            </section>
          ));
          return views.length > 1 ? (
            <LocationTabs tabs={views.map((v) => ({ key: v.key, label: v.label ?? v.key }))}>{sections}</LocationTabs>
          ) : (
            sections
          );
        })()
      )}
    </div>
  );
}

function SummaryCard({
  engine,
  now: s,
  before,
  beforeDate,
  clientName,
}: {
  engine: SerpEngine;
  now: EngineSummary;
  before: EngineSummary | null;
  beforeDate: string | null;
  clientName: string;
}) {
  const google = engine === "GOOGLE_AI_OVERVIEW";
  return (
    <div className="card px-5 py-4">
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{ENGINE_LABEL[engine]}</h3>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">{pct(s.mentioned, s.asked)}</span>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          of {google ? "searches" : "answers"} mention {clientName} ({s.mentioned} of {s.asked})
        </span>
      </p>
      <ul className="mt-2 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
        {google && (
          <li>
            AI Overview shown for {s.shown} of {s.asked} {s.asked === 1 ? "search" : "searches"} ({pct(s.shown, s.asked)})
          </li>
        )}
        <li>
          Named in {s.named}, own site cited in {s.cited}
          {s.averageRank != null && <>, average position #{s.averageRank.toFixed(1).replace(/\.0$/, "")}</>}
        </li>
        {s.failed > 0 && <li className="text-amber-700 dark:text-amber-300">{s.failed} failed and left out</li>}
        {before && beforeDate && (
          <li className="text-zinc-500 dark:text-zinc-500">
            Check of {beforeDate}: {pct(before.mentioned, before.asked)} ({before.mentioned} of {before.asked})
          </li>
        )}
      </ul>
    </div>
  );
}

/** Where the client's own site sits in the same Google searches' page-1 regular results. */
function OrganicCard({
  now: s,
  before,
  beforeDate,
  siteName,
}: {
  now: OrganicSummary;
  before: OrganicSummary | null;
  beforeDate: string | null;
  siteName: string;
}) {
  return (
    <div className="card px-5 py-4">
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Google organic</h3>
      {s.searched === 0 ? (
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Not collected in this check. The next check adds Google&apos;s page-1 results.
        </p>
      ) : (
        <>
          <p className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">{pct(s.onPage1, s.searched)}</span>
            <span className="text-sm text-zinc-600 dark:text-zinc-400">
              of searches show {siteName} on page 1 ({s.onPage1} of {s.searched})
            </span>
          </p>
          <ul className="mt-2 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
            <li>
              #1 in {s.first}
              {s.averagePosition != null && <>, average position #{s.averagePosition.toFixed(1).replace(/\.0$/, "")}</>}
            </li>
            <li>Google&apos;s regular results, from the same search as the AI Overview</li>
            {before && beforeDate && (
              <li className="text-zinc-500 dark:text-zinc-500">
                Check of {beforeDate}: {pct(before.onPage1, before.searched)} ({before.onPage1} of {before.searched})
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}

function AnswerTable({
  rows,
  clientName,
  isClient,
  site,
}: {
  rows: SerpRow[];
  clientName: string;
  isClient: (label: string) => boolean;
  site: string | null;
}) {
  // Sorts by where the answer ranks the client, best first; not mentioned, no overview and failed last.
  const sortValue = (c: SerpCell | undefined) => (c && !c.error && c.mentioned ? (c.rank ?? 1) : null);
  const engineColumn = (e: SerpEngine) => ({
    label: ENGINE_LABEL[e],
    className: "min-w-[16rem] px-3 py-2",
    sort: "asc" as const,
    title: `Sort by where ${ENGINE_LABEL[e]} ranks ${clientName}`,
  });
  const cellsFor = (cells: SerpRow["cells"]) => (
    <>
      <CellView engine="GOOGLE_AI_OVERVIEW" cell={cells.GOOGLE_AI_OVERVIEW} clientName={clientName} isClient={isClient} site={site} />
      <OrganicCellView cell={cells.GOOGLE_AI_OVERVIEW} site={site} clientName={clientName} />
      <CellView engine="BING_COPILOT" cell={cells.BING_COPILOT} clientName={clientName} isClient={isClient} site={site} />
    </>
  );
  return (
    <div className={tableBox(true)}>
      <SortableTable
        sticky
        columns={[
          { label: "Prompt", className: "min-w-[14rem] px-4 py-2", sort: "asc" },
          engineColumn("GOOGLE_AI_OVERVIEW"),
          {
            label: "Google organic",
            className: "min-w-[9rem] px-3 py-2",
            sort: "asc" as const,
            title: `Sort by where ${site ?? clientName} ranks on Google's page 1`,
          },
          engineColumn("BING_COPILOT"),
        ]}
        rows={rows.map((r) => ({
          key: r.key,
          className: "bg-white dark:bg-zinc-950",
          values: [
            r.text,
            sortValue(r.cells.GOOGLE_AI_OVERVIEW),
            r.cells.GOOGLE_AI_OVERVIEW?.organicRank ?? null,
            sortValue(r.cells.BING_COPILOT),
          ],
          cells: (
            <>
              <td className="px-4 py-3 align-top text-zinc-700 dark:text-zinc-300">
                {r.text}
                {r.earlier.length > 0 && (
                  <div>
                    <RowToggle rowKey={r.key} show={`Earlier checks (${r.earlier.length})`} hide="Hide earlier checks" />
                  </div>
                )}
              </td>
              {cellsFor(r.cells)}
            </>
          ),
          sub: r.earlier.map((x) => ({
            key: x.checkId,
            className: "bg-zinc-50 dark:bg-zinc-900/50",
            cells: (
              <>
                <td className="px-4 py-3 pl-9 align-top text-xs text-zinc-500 dark:text-zinc-400">
                  Check of <span className="font-medium text-zinc-700 dark:text-zinc-300">{day(x.date)}</span>
                </td>
                {cellsFor(x.cells)}
              </>
            ),
          })),
        }))}
      />
    </div>
  );
}

const BRANDS_SHOWN = 6;

/** One engine's answer to one prompt: where it ranks the client, the names it gives, and the answer itself. */
function CellView({
  engine,
  cell,
  clientName,
  isClient,
  site,
}: {
  engine: SerpEngine;
  cell: SerpCell | undefined;
  clientName: string;
  isClient: (label: string) => boolean;
  site: string | null;
}) {
  if (!cell) {
    return (
      <td className="px-3 py-3 align-top">
        <span className="text-zinc-400 dark:text-zinc-600">n/a</span>
      </td>
    );
  }
  if (cell.error) {
    return (
      <td className="px-3 py-3 align-top">
        <Tip tip={cell.error}>
          <span className="text-xs text-zinc-400 dark:text-zinc-500">Search failed</span>
        </Tip>
      </td>
    );
  }
  if (!cell.shown) {
    return (
      <td className="px-3 py-3 align-top">
        <span className="text-xs text-zinc-400 dark:text-zinc-500">
          {engine === "GOOGLE_AI_OVERVIEW" ? "No AI Overview" : "No answer"}
        </span>
      </td>
    );
  }
  const others = cell.brands.filter((b) => !isClient(b));
  return (
    <td className="px-3 py-3 align-top">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <MentionTag cell={cell} clientName={clientName} />
        {cell.citedAt != null && (
          <Tip tip={`${clientName}'s own site is source #${cell.citedAt} of ${cell.sources.length}`}>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Source #{cell.citedAt}</span>
          </Tip>
        )}
      </div>
      {others.length > 0 && (
        <p className="mt-1.5 text-xs leading-snug text-zinc-500 dark:text-zinc-400">
          Names {others.slice(0, BRANDS_SHOWN).join(", ")}
          {others.length > BRANDS_SHOWN && ` and ${others.length - BRANDS_SHOWN} more`}
        </p>
      )}
      <details className="mt-1.5 text-xs">
        <summary className="cursor-pointer select-none text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200">
          Answer and {cell.sources.length} {cell.sources.length === 1 ? "source" : "sources"}
        </summary>
        <div className="mt-2 max-h-96 overflow-y-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
          <AnswerText text={cell.text} />
          {cell.sources.length > 0 && (
            <SourceList sources={cell.sources} site={site} className="mt-3 border-t border-zinc-200 pt-2 dark:border-zinc-800" />
          )}
        </div>
      </details>
    </td>
  );
}

/** Google's page-1 regular results for the same search: where the client's own site ranks, and the list. */
function OrganicCellView({ cell, site, clientName }: { cell: SerpCell | undefined; site: string | null; clientName: string }) {
  if (!cell || cell.organic === null) {
    return (
      <td className="px-3 py-3 align-top">
        <Tip tip={cell?.error ? `The search failed: ${cell.error}` : "Not collected in this check"}>
          <span className="text-xs text-zinc-400 dark:text-zinc-600">n/a</span>
        </Tip>
      </td>
    );
  }
  const n = cell.organic.length;
  const siteName = site ?? `${clientName}'s site`;
  return (
    <td className="px-3 py-3 align-top">
      {cell.organicRank != null ? (
        <Tip tip={`${siteName}'s best position among Google's ${n} regular results on page 1`}>
          <span
            className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
              cell.organicRank === 1
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                : "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            }`}
          >
            #{cell.organicRank}
          </span>
        </Tip>
      ) : (
        <span className="text-xs text-zinc-500 dark:text-zinc-400">{n ? "Not on page 1" : "No results"}</span>
      )}
      {n > 0 && (
        <details className="mt-1.5 text-xs">
          <summary className="cursor-pointer select-none text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200">
            Page 1 ({n} {n === 1 ? "result" : "results"})
          </summary>
          <div className="mt-2 max-h-96 overflow-y-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
            <SourceList sources={cell.organic} site={site} />
          </div>
        </details>
      )}
    </td>
  );
}

/** A numbered list of pages (an answer's sources or Google's results), the client's own site in bold blue. */
function SourceList({ sources, site, className = "" }: { sources: SerpSource[]; site: string | null; className?: string }) {
  return (
    <ol className={`space-y-1 ${className}`}>
      {sources.map((s) => {
        const own = isOwnSite(s.domain, site);
        return (
          <li key={`${s.position}-${s.url}`} className="flex gap-1.5 leading-snug">
            <span className="w-5 flex-none text-right tabular-nums text-zinc-400">{s.position}.</span>
            <a
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className={`min-w-0 break-words hover:underline ${
                own ? "font-semibold text-blue-700 dark:text-blue-300" : "text-zinc-700 dark:text-zinc-300"
              }`}
            >
              {s.title || s.domain}
              <span className="ml-1 font-normal text-zinc-400">{s.domain}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/** Where the answer ranks the client: #N when it names it, "Cited" when only its site is a source, a dash otherwise. */
function MentionTag({ cell, clientName }: { cell: SerpCell; clientName: string }) {
  if (!cell.mentioned) {
    return (
      <Tip tip={`This answer doesn't mention ${clientName}`}>
        <span className="text-xs text-zinc-400 dark:text-zinc-500">—</span>
      </Tip>
    );
  }
  const label = cell.named ? `#${cell.rank ?? 1}` : "Cited";
  const tip = cell.named
    ? `This answer ranks ${clientName} #${cell.rank ?? 1}`
    : `This answer doesn't name ${clientName}, but cites its site, which counts as a mention ranked #1`;
  return (
    <Tip tip={tip}>
      <span
        className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
          cell.named && cell.rank === 1
            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
            : cell.named
              ? "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              : "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
        }`}
      >
        {label}
      </span>
    </Tip>
  );
}

/** The answer's markdown as plain text with its structure kept: headings bold, list items indented. */
function AnswerText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1 text-zinc-700 dark:text-zinc-300">
      {lines.map((line, i) => {
        if (!line.trim()) return null;
        const heading = line.match(/^#{1,6}\s+(.*)$/);
        if (heading) return <p key={i} className="pt-1 font-semibold text-zinc-900 dark:text-zinc-100">{heading[1]}</p>;
        const item = line.match(/^(\s*)-\s+(.*)$/);
        if (item) {
          return (
            <p key={i} className="flex gap-1.5" style={{ paddingLeft: `${item[1].length * 0.5}rem` }}>
              <span aria-hidden="true" className="text-zinc-400">•</span>
              <span>{item[2]}</span>
            </p>
          );
        }
        if (/^\|\s*-/.test(line)) return null; // a table's header rule
        if (line.startsWith("|")) {
          return (
            <p key={i} className="font-mono text-[11px]">
              {line.replace(/^\|\s*|\s*\|$/g, "").split(/\s*\|\s*/).join("  ·  ")}
            </p>
          );
        }
        return <p key={i}>{line}</p>;
      })}
    </div>
  );
}
