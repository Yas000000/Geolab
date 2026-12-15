import { requireTeamPage } from "@/lib/viewer";
import { PAGE_WIDTH } from "@/lib/page-width";
import { InfoNote } from "@/components/info-note";
import { ReadMore } from "@/components/read-more";
import { SortableTable } from "@/components/sortable-table";
import { tableBox } from "@/components/table-box";
import { SectionIcon, TileIcon, withIcon } from "@/components/ui-icons";
import { BookOpen, Eye, LayoutGrid, Link, Medal, Table2, TrendingUp, type LucideIcon } from "lucide-react";
import { formatDisplayDate } from "@/lib/date-range";
import { byVisibility, performanceData, TREND_MONTHS, type CampaignSnapshot, type SinceStart } from "@/lib/performance";
import { PerformanceExport } from "@/components/performance-export";
import { StartNowChart, TileTrend, type StartNowRow, type TileTrendPoint } from "@/components/performance-charts";
import type { Metadata } from "next";

// The browser tab's title.
export const metadata: Metadata = { title: "Performance · GEO Reporting Portal" };

export const dynamic = "force-dynamic";

// Written for people across the company who don't work with these numbers every day (the
// user's request, 2026-11-30): every figure is restated as a plain sentence and every term
// and column is defined on the page. House style: no em dashes, no Oxford commas.

const sectionTitle = "mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500";
const card = "min-w-0 card px-5 py-4";
const prose = "text-sm leading-relaxed text-zinc-700 dark:text-zinc-300";

const pct = (v: number | null | undefined, digits = 1) => (v == null ? "—" : `${v.toFixed(digits)}%`);
const day = (d: Date) => formatDisplayDate(d, true);
const per100 = (v: number) => Math.round(v);

// Save as PDF prints the page: landscape letter, the chart colors kept, rows and boxes not split
// across sheets. The account bar and the export buttons hide themselves (print:hidden).
const PRINT_CSS = `
@page { size: letter landscape; margin: 0.4in; }
@media print {
  html, body { background: #fff !important; }
  .perf { background: #fff !important; }
  .perf * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .perf .perf-keep, .perf tr { break-inside: avoid; }
}
`;

function Points({ value }: { value: number | null }) {
  if (value == null) return <span className="text-zinc-400 dark:text-zinc-600">—</span>;
  const tone = value > 0.05 ? "text-emerald-600 dark:text-emerald-400" : value < -0.05 ? "text-rose-600 dark:text-rose-400" : "text-zinc-500";
  return (
    <span className={`tabular-nums ${tone}`}>
      {value > 0.05 ? "+" : ""}
      {value.toFixed(1)} pts
    </span>
  );
}

/** "up from 16 when we started" when every client has a start; a separate sentence when only some do. */
function sinceStartWords(s: SinceStart, total: number): { clause: string; sentence: string } {
  if (s.start == null || s.now == null) return { clause: "", sentence: "" };
  if (s.n === total) {
    const dir = s.now > s.start ? "up from" : s.now < s.start ? "down from" : "unchanged from";
    return { clause: `, ${dir} ${per100(s.start)} when we started`, sentence: "" };
  }
  const who = `${s.n} client${s.n === 1 ? "" : "s"} whose first report measured this`;
  return { clause: "", sentence: ` For the ${who}, it went from ${per100(s.start)} to ${per100(s.now)} of every 100.` };
}

function Tile({
  icon,
  label,
  value,
  since,
  sub,
  trend,
  unit,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  since?: { s: SinceStart; total: number }; // the change since the start, under the figure
  sub: React.ReactNode;
  trend: TileTrendPoint[];
  unit: "%" | "pts";
}) {
  return (
    <div className={`${card} perf-keep flex flex-col`}>
      <div className={`text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 ${withIcon}`}>
        <TileIcon icon={icon} />
        {label}
      </div>
      <div className="mt-1 text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">{value}</div>
      {since && since.s.n > 0 && (
        <div className="mt-0.5 text-sm font-semibold">
          <Points value={since.s.changePts} />
          <span className="font-normal text-zinc-500 dark:text-zinc-400">
            {" "}
            since start{since.s.n < since.total ? ` (${since.s.n} of ${since.total} clients)` : ""}
          </span>
        </div>
      )}
      <div className="mt-1 flex-1 text-sm leading-snug text-zinc-600 dark:text-zinc-400">{sub}</div>
      <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
        Last {TREND_MONTHS} months
      </div>
      <TileTrend points={trend} unit={unit} />
    </div>
  );
}

/** A term and its plain-language meaning. */
function Term({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{term}</dt>
      <dd className="mt-0.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{children}</dd>
    </div>
  );
}

type Live = CampaignSnapshot & { latest: NonNullable<CampaignSnapshot["latest"]> };

export default async function PerformancePage() {
  await requireTeamPage();
  const { campaigns, averages: a, trends } = await performanceData();

  // Highest visibility first; campaigns without a Live Search yet at the end.
  const sorted = byVisibility(campaigns);
  const live = sorted.filter((c): c is Live => !!c.latest);
  const visibilityRows: StartNowRow[] = live.map((c) => ({
    id: c.id,
    name: c.name,
    start: c.start?.visibilityPct ?? null,
    startLabel: c.start ? `${c.start.label}, ${day(c.start.date)}` : null,
    now: c.latest.visibilityPct,
    nowLabel: `Live Search, ${day(c.latest.date)}`,
  }));
  const citingRows: StartNowRow[] = live
    .filter((c) => c.citations)
    .sort((x, y) => y.citations!.pct - x.citations!.pct)
    .map((c) => ({
      id: c.id,
      name: c.name,
      start: c.citations!.startPct,
      startLabel:
        c.citations!.startPct != null && c.start
          ? `${c.start.label}, ${day(c.start.date)}${c.citations!.startAssumedZero ? ": not measured, counted as 0" : ""}`
          : "no starting figure",
      now: c.citations!.pct,
      nowLabel: `${c.citations!.citing} of ${c.citations!.answers} answers, ${c.citations!.ownPages} own pages`,
    }));
  const clients = (n: number) => `${n} client${n === 1 ? "" : "s"}`;
  const ss = a.sinceStart;
  const visSince = sinceStartWords(ss.visibility, a.withLive);
  const top3Since = sinceStartWords(ss.top3, a.withLive);
  const citingSince = sinceStartWords(ss.citing, a.withCitations);

  return (
    <div className="perf flex-1 bg-canvas dark:bg-black">
      <style>{PRINT_CSS}</style>
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10 print:max-w-none print:p-0`}>
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">Performance</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              How often AI tools recommend our clients, and how that has changed since we started.
              <span className="hidden print:inline"> As of {formatDisplayDate(new Date())}.</span>
            </p>
          </div>
          <PerformanceExport />
        </header>

        <section className="mb-10">
          <h2 className={`${sectionTitle} ${withIcon}`}>
            <SectionIcon icon={BookOpen} />
            What This Page Shows
          </h2>
          <div className={`${card} mt-3`}>
            <div className={prose}>
              When someone asks an AI tool like ChatGPT which company to choose, it answers with a short list of
              companies, and this page shows how often each of our clients makes that list.
              <ReadMore>
                <div className="space-y-3">
                  <p>
                    Our job is to get our clients onto that list, and as close to the top as possible. This page shows how
                    well that is going for every client we track.
                  </p>
                  <p>For each client we keep a set of <strong>prompts</strong>: questions a potential customer might ask, such
              as &ldquo;best plant relocation companies in the US&rdquo;. Twice a month, on the 1st and 15th, we put every prompt to four AI
              tools: ChatGPT, Claude, Gemini and Perplexity. Each reply is one <strong>answer</strong>, so 25 prompts
              give 100 answers. We call this check a <strong>Live Search</strong>, because the AI tools search
              the web before they answer, just as they do for real people. The same day we also search every prompt
              on Google and Bing, and Google&apos;s AI Overview and Bing Copilot&apos;s replies count as answers too
              (since December 15, 2026), so 25 prompts now give up to 150.</p>
                  <p>The four boxes below are averages across all clients, where every client counts the same. The charts
              compare each client&apos;s starting point with today, and the table at the bottom shows every client on its
              own. Most numbers read as &ldquo;out of every 100 answers&rdquo;: 50% means the client came up in half of
              the answers.</p>
                  <dl className="grid gap-x-8 gap-y-4 border-t border-zinc-100 pt-4 sm:grid-cols-2 lg:grid-cols-3 dark:border-zinc-900">
            <Term term="Prompt">
              A question we ask the AI tools on a client&apos;s behalf, written the way a real buyer would ask it.
            </Term>
            <Term term="Answer">One AI tool&apos;s reply to one prompt, or Google&apos;s AI Overview or Bing Copilot&apos;s for it. Every number on this page is counted from answers.</Term>
            <Term term="Live Search">
              Our regular check, run on the 1st and 15th of every month: every prompt asked to all four AI tools, with web
              search on, plus Google&apos;s AI Overview and Bing Copilot for the same prompts.
            </Term>
            <Term term="Start">
              Where the client was when we began working with them. It comes from the first report we ran for them,
              usually the Initial Site Analysis (ISA).
            </Term>
            <Term term="Percentage points (pts)">
              The difference between two percentages. Going from 18% to 53% is a rise of 35 percentage points.
            </Term>
            <Term term="Cited, or used as a source">
              AI tools list the web pages they read to write an answer. When one of those pages is on the client&apos;s
              own website, the answer cited the client&apos;s site.
            </Term>
          </dl>
                </div>
              </ReadMore>
            </div>
          </div>
        </section>

        <section className="mb-10 print:break-before-page">
          <h2 className={`${sectionTitle} ${withIcon}`}>
            <SectionIcon icon={LayoutGrid} />
            All Clients at a Glance
          </h2>
          <InfoNote
            className="mt-2"
            more={
              <>
                Each box gives one average across all clients that have had a Live Search, with a sentence saying what it
                means. The small line under each number shows how that average moved over the last {TREND_MONTHS} months:
                point at a month to see its figure and how many clients it includes. Earlier months can include fewer
                clients, because some clients joined more recently. The colored figure under a number is the change since
                we started with each client, in percentage points: green is up, red is down.
              </>
            }
          >
            Each box is an average across all clients, with its change since we started with each one.
          </InfoNote>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
            <Tile
              icon={Eye}
              label="Average visibility"
              value={pct(a.visibilityNow)}
              since={{ s: ss.visibility, total: a.withLive }}
              sub={
                a.visibilityNow == null
                  ? "No client has had a Live Search yet."
                  : `On average, ${per100(a.visibilityNow)} of every 100 AI answers mention the client by name or link to its website${visSince.clause}.${visSince.sentence} Higher is better. Based on ${clients(a.withLive)}.`
              }
              trend={trends.visibility}
              unit="%"
            />
            <Tile
              icon={TrendingUp}
              label="Average change since start"
              value={<Points value={a.changePts} />}
              sub={
                a.changePts == null || a.visibilityStart == null || a.visibilityNow == null
                  ? "No client has both a starting figure and a Live Search yet."
                  : `Clients now show up in ${per100(a.changePts)} more of every 100 answers than when we started: ${per100(a.visibilityStart)} then, ${per100(a.visibilityNow)} now. ${a.up} of ${clients(a.withChange)} have improved.`
              }
              trend={trends.change}
              unit="pts"
            />
            <Tile
              icon={Medal}
              label="Average top 3"
              value={pct(a.top3Pct)}
              since={{ s: ss.top3, total: a.withLive }}
              sub={
                a.top3Pct == null
                  ? "No client has had a Live Search yet."
                  : `On average, ${per100(a.top3Pct)} of every 100 answers list the client among the first three companies named${top3Since.clause}.${top3Since.sentence} Being near the top matters more than just being on the list.`
              }
              trend={trends.top3}
              unit="%"
            />
            <Tile
              icon={Link}
              label="Average citing your site"
              value={pct(a.citingPct)}
              since={{ s: ss.citing, total: a.withCitations }}
              sub={
                a.citingPct == null
                  ? "No client has had a Live Search with sources yet."
                  : `On average, ${per100(a.citingPct)} of every 100 answers use the client's own website as a source${citingSince.clause}.${citingSince.sentence} Across all clients, the AI tools used ${a.ownPages.toLocaleString()} different client web pages.`
              }
              trend={trends.citing}
              unit="%"
            />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2 print:grid-cols-2">
            <div className={`${card} perf-keep`}>
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                Visibility: where each client started and where it is now
              </div>
              <p className="mb-3 mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Each row is one client. The gray bar is how often AI answers mentioned the client when we started; the
                blue bar is the latest Live Search. A blue bar longer than the gray one means the client now shows up in
                more answers. Point at a row for the exact figures.
              </p>
              <StartNowChart rows={visibilityRows} />
            </div>
            <div className={`${card} perf-keep`}>
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                Citing your site: where each client started and where it is now
              </div>
              <p className="mb-3 mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                The same layout for how often answers use the client&apos;s own website as a source. Some first reports
                didn&apos;t measure this, so those clients start at 0.
              </p>
              <StartNowChart rows={citingRows} />
            </div>
          </div>
        </section>

        <section className="print:break-before-page">
          <h2 className={`${sectionTitle} ${withIcon}`}>
            <SectionIcon icon={Table2} />
            Each Client
          </h2>
          <InfoNote className="mt-2">
            One row per client, with the best performer first. What each column means is explained below the table.
          </InfoNote>
          <div className={`mt-3 ${tableBox(false)}`}>
            <SortableTable
              columns={[
                { label: "Client", sort: "asc" },
                { label: "Latest Live Search", sort: "desc" },
                { label: "Visibility", sort: "desc", align: "right" },
                { label: "Start", sort: "desc" },
                { label: "Change", sort: "desc", align: "right" },
                { label: "Top 3", sort: "desc", align: "right" },
                { label: "At #1", sort: "desc", align: "right" },
                { label: "Avg Rank", sort: "asc", align: "right" },
                { label: "Citing Your Site", sort: "desc", align: "right" },
                { label: "Own Pages Cited", sort: "desc", align: "right" },
              ]}
              rows={sorted.map((c) => ({
                key: c.id,
                className: "bg-white align-top dark:bg-zinc-950",
                values: [
                  c.name,
                  c.latest ? c.latest.date.getTime() : null,
                  c.latest?.visibilityPct ?? null,
                  c.start?.visibilityPct ?? null,
                  c.changePts,
                  c.latest?.top3Pct ?? null,
                  c.latest?.rank1Count ?? null,
                  c.latest?.avgRankWhenFound ?? null,
                  c.citations?.pct ?? null,
                  c.citations?.ownPages ?? null,
                ],
                cells: (
                  <>
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100">{c.name}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {c.prompts} prompt{c.prompts === 1 ? "" : "s"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                      {c.latest ? (
                        <>
                          {day(c.latest.date)}
                          <div className="text-zinc-400 dark:text-zinc-500">{c.latest.checks} answers</div>
                        </>
                      ) : (
                        "None yet"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                      {pct(c.latest?.visibilityPct)}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                      {c.start ? (
                        <>
                          <span className="tabular-nums text-zinc-900 dark:text-zinc-100">{pct(c.start.visibilityPct)}</span>
                          <div className="text-zinc-400 dark:text-zinc-500">
                            {c.start.label}, {day(c.start.date)}
                          </div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Points value={c.changePts} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{pct(c.latest?.top3Pct)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.latest ? (
                        <>
                          {c.latest.rank1Count}
                          <span className="text-xs text-zinc-400 dark:text-zinc-500"> / {c.latest.checks}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.latest?.avgRankWhenFound != null ? c.latest.avgRankWhenFound.toFixed(1) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.citations ? (
                        <>
                          {pct(c.citations.pct)}
                          <div className="text-xs text-zinc-400 dark:text-zinc-500">
                            {c.citations.startPct != null ? (
                              <>
                                start {pct(c.citations.startPct)}{" "}
                                <Points value={c.citations.pct - c.citations.startPct} />
                              </>
                            ) : (
                              `${c.citations.citing} of ${c.citations.answers} answers`
                            )}
                          </div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.citations ? c.citations.ownPages : "—"}</td>
                  </>
                ),
              }))}
            />
          </div>

          <h3 className="mt-6 text-sm font-semibold text-zinc-800 dark:text-zinc-200">What the columns mean</h3>
          <dl className={`${card} mt-2 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3`}>
            <Term term="Client">The client and how many prompts we ask for it in each Live Search.</Term>
            <Term term="Latest Live Search">
              The date of the client&apos;s most recent check and how many answers it produced. &ldquo;None
              yet&rdquo; means its first Live Search hasn&apos;t run.
            </Term>
            <Term term="Visibility">
              Out of every 100 answers, how many mention the client by name or link to its website. The higher, the
              more often AI tools recommend the client.
            </Term>
            <Term term="Start">
              The client&apos;s visibility when we started, from its first report (usually the ISA), with the date it
              was measured.
            </Term>
            <Term term="Change">
              Visibility now minus visibility at the start, in percentage points. Green means the client has gone up,
              red means it has gone down.
            </Term>
            <Term term="Top 3">
              Out of every 100 answers, how many list the client among the first three companies named. People tend
              to pick from the top of the list, so this matters most.
            </Term>
            <Term term="At #1">
              How many answers name the client first, out of all the answers in the latest Live Search.
            </Term>
            <Term term="Avg Rank">
              When an answer mentions the client, where it appears in the list on average. 1 means first, so lower is
              better.
            </Term>
            <Term term="Citing Your Site">
              Out of every 100 answers, how many use one of the client&apos;s own web pages as a source. It shows the
              AI tools trust the client&apos;s website. The starting figure and the change are shown underneath. When
              the first report didn&apos;t measure it, the start counts as 0.
            </Term>
            <Term term="Own Pages Cited">
              How many different pages of the client&apos;s website the AI tools used as sources in the latest Live
              Search. More pages means more of the site is being read and trusted.
            </Term>
          </dl>
        </section>
      </div>
    </div>
  );
}
