import { requireTeamPage } from "@/lib/viewer";
import { PAGE_WIDTH } from "@/lib/page-width";
import { InfoNote } from "@/components/info-note";
import { formatDisplayDate } from "@/lib/date-range";
import { performanceData, type CampaignSnapshot } from "@/lib/performance";
import { StartNowChart, TileTrend, type StartNowRow, type TileTrendPoint } from "@/components/performance-charts";

export const dynamic = "force-dynamic";

const sectionTitle = "mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500";
const card = "min-w-0 rounded-lg border border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-950";
const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";

const pct = (v: number | null | undefined, digits = 1) => (v == null ? "—" : `${v.toFixed(digits)}%`);
const day = (d: Date) => formatDisplayDate(d, true);

function Points({ value }: { value: number | null }) {
  if (value == null) return <span className="text-zinc-400 dark:text-zinc-600">—</span>;
  const tone = value > 0.05 ? "text-emerald-600 dark:text-emerald-400" : value < -0.05 ? "text-red-600 dark:text-red-400" : "text-zinc-500";
  return (
    <span className={`tabular-nums ${tone}`}>
      {value > 0.05 ? "+" : ""}
      {value.toFixed(1)} pts
    </span>
  );
}

function Tile({
  label,
  value,
  sub,
  trend,
  unit,
}: {
  label: string;
  value: React.ReactNode;
  sub: React.ReactNode;
  trend: TileTrendPoint[];
  unit: "%" | "pts";
}) {
  return (
    <div className={`${card} flex flex-col`}>
      <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">{value}</div>
      <div className="mt-1 flex-1 text-xs text-zinc-500 dark:text-zinc-400">{sub}</div>
      <TileTrend points={trend} unit={unit} />
    </div>
  );
}

type Live = CampaignSnapshot & { latest: NonNullable<CampaignSnapshot["latest"]> };

export default async function PerformancePage() {
  await requireTeamPage();
  const { campaigns, averages: a, trends } = await performanceData();

  // Highest visibility first; campaigns without a Live Search yet at the end.
  const sorted = [...campaigns].sort((x, y) => (y.latest?.visibilityPct ?? -1) - (x.latest?.visibilityPct ?? -1));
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
        c.citations!.startPct != null && c.start ? `${c.start.label}, ${day(c.start.date)}` : "not recorded in its benchmark",
      now: c.citations!.pct,
      nowLabel: `${c.citations!.citing} of ${c.citations!.answers} answers, ${c.citations!.ownPages} own pages`,
    }));

  return (
    <div className="min-h-full bg-zinc-50 dark:bg-black">
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10`}>
        <header className="mb-6">
          <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">Performance</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Every active campaign&apos;s latest Live Search against where it started.
          </p>
        </header>

        <InfoNote className="mb-8">
          Visibility is the share of answers in a campaign&apos;s latest Live Search that name the client or cite its
          site. Its start is the client&apos;s first imported benchmark (its ISA), the comparison reports use by default,
          or its first Live Search when it has no benchmark. Citing your site counts answers whose sources include a page
          on the client&apos;s site or that write its address, as on the Citations tab; own pages are the different pages
          of the client&apos;s site among those sources. Averages give every campaign the same weight. Each tile&apos;s
          line shows the last 12 months: every campaign counts with its latest figure by the end of each month, from its
          benchmarks, update points and Live Searches, so early months average fewer campaigns.
        </InfoNote>

        <section className="mb-10">
          <h2 className={sectionTitle}>All Campaigns</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Average visibility"
              value={pct(a.visibilityNow)}
              sub={`Latest Live Search of ${a.withLive} campaign${a.withLive === 1 ? "" : "s"}`}
              trend={trends.visibility}
              unit="%"
            />
            <Tile
              label="Average change since start"
              value={<Points value={a.changePts} />}
              sub={
                a.withChange
                  ? `${a.up} of ${a.withChange} campaigns above their start (average start ${pct(a.visibilityStart)})`
                  : "No campaign has a start and a Live Search yet"
              }
              trend={trends.change}
              unit="pts"
            />
            <Tile
              label="Average top 3"
              value={pct(a.top3Pct)}
              sub="Share of answers ranking the client in the top 3"
              trend={trends.top3}
              unit="%"
            />
            <Tile
              label="Average citing your site"
              value={pct(a.citingPct)}
              sub={`Share of answers citing the client's site; ${a.ownPages.toLocaleString()} client pages cited across ${a.withCitations} campaign${a.withCitations === 1 ? "" : "s"}`}
              trend={trends.citing}
              unit="%"
            />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className={card}>
              <div className="mb-3 text-sm font-semibold text-zinc-800 dark:text-zinc-200">Visibility: start vs latest</div>
              <StartNowChart rows={visibilityRows} />
            </div>
            <div className={card}>
              <div className="mb-3 text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                Citing your site: start vs latest
              </div>
              <StartNowChart rows={citingRows} />
            </div>
          </div>
        </section>

        <section>
          <h2 className={sectionTitle}>Campaigns</h2>
          <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className={thead}>
                <tr>
                  <th className="px-4 py-2 font-medium">Campaign</th>
                  <th className="px-4 py-2 font-medium">Latest Live Search</th>
                  <th className="px-4 py-2 text-right font-medium">Visibility</th>
                  <th className="px-4 py-2 font-medium">Start</th>
                  <th className="px-4 py-2 text-right font-medium">Change</th>
                  <th className="px-4 py-2 text-right font-medium">Top 3</th>
                  <th className="px-4 py-2 text-right font-medium">At #1</th>
                  <th className="px-4 py-2 text-right font-medium">Avg Rank</th>
                  <th className="px-4 py-2 text-right font-medium">Citing Your Site</th>
                  <th className="px-4 py-2 text-right font-medium">Own Pages Cited</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {sorted.map((c) => (
                  <tr key={c.id} className="bg-white align-top dark:bg-zinc-950">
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
