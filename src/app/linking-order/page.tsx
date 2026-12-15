import { requireAdminPage } from "@/lib/viewer";
import { PAGE_WIDTH } from "@/lib/page-width";
import { InfoNote } from "@/components/info-note";
import { sheetsConfigured } from "@/lib/google-sheets";
import { mozConfigured } from "@/lib/moz";
import { LINKING_SHEET_URL, LINKING_TAB, sheetSummary } from "@/lib/linking-order";
import { LinkingOrderFill } from "@/components/linking-order-fill";
import { SectionIcon, withIcon } from "@/components/ui-icons";
import { Rows3 } from "lucide-react";
import type { Metadata } from "next";

// The browser tab's title.
export const metadata: Metadata = { title: "Linking Order · GEO Reporting Portal" };

export const dynamic = "force-dynamic";

// Linking Order (team only, the user's request, 2026-12-01): fills the blank Keyword and
// Target URL cells of the SEO Linking Order Sheet's Linking Final tab from each client's
// Backlink Targets. The rules are in src/lib/linking-order.ts.

const sectionTitle = "mb-1 text-sm font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-500";
const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";

export default async function LinkingOrderPage() {
  await requireAdminPage(); // admin only (ADMIN_PAGES in src/lib/auth.ts)
  const ready = sheetsConfigured() && mozConfigured();
  let summary: Awaited<ReturnType<typeof sheetSummary>> | null = null;
  let readError: string | null = null;
  if (ready) {
    try {
      summary = await sheetSummary();
    } catch (e) {
      readError = e instanceof Error ? e.message : String(e);
    }
  }

  return (
    <div className="flex-1 bg-canvas dark:bg-black">
      <div className={`mx-auto ${PAGE_WIDTH} px-4 py-6 sm:px-6 md:py-10`}>
        <header className="mb-6">
          <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">Linking Order</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Fills the{" "}
            <a href={LINKING_SHEET_URL} target="_blank" rel="noreferrer" className="underline">
              SEO Linking Order Sheet
            </a>{" "}
            from each client&apos;s Backlink Targets.
          </p>
        </header>

        <InfoNote
          className="mb-6"
          more={
            <>
              Lay out the {LINKING_TAB} tab as usual: the clients, each row&apos;s Tier and how many rows each client gets.
              Preview picks a page for each row from that client&apos;s Backlink Targets (most room for growth first, Tier 1
              rows first) and an anchor shortened from the GEO prompts that cite the page. Pages with fewer than 12 linking
              sites in Moz get a new variation each time; after that no keyword anchor goes over 8%. Write only fills cells
              that are still blank. Strategist and Order Notes are filled too when blank, copied from that client&apos;s
              other rows.
            </>
          }
        >
          Leave Keyword and Target URL blank on the rows to fill, then Preview. Nothing is written until you click Write.
        </InfoNote>

        {!ready ? (
          <div className="card px-4 py-6 text-sm text-zinc-600 dark:text-zinc-400">
            {!sheetsConfigured() && "The Google Sheets service account key (GOOGLE_SERVICE_ACCOUNT_KEY) isn't set. "}
            {!mozConfigured() && "The Moz API keys (MOZ_ACCESS_ID, MOZ_SECRET_KEY) aren't set."}
          </div>
        ) : readError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-6 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            Couldn&apos;t read the sheet: {readError}. Check that it&apos;s shared with
            geo-portal-sheets@geo-reporting-portal.iam.gserviceaccount.com as an Editor.
          </div>
        ) : (
          <>
            <section className="mb-8">
              <h2 className={`${sectionTitle} ${withIcon}`}>
            <SectionIcon icon={Rows3} />
            Rows Waiting to Be Filled
          </h2>
              {summary!.toFill.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  None of the {summary!.orderRows} rows in {LINKING_TAB} has a blank Keyword or Target URL. Add rows with
                  those two cells blank, then reload this page.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto card">
                  <table className="w-full text-sm">
                    <thead className={thead}>
                      <tr>
                        <th className="px-4 py-2 font-medium">Client in the Sheet</th>
                        <th className="px-4 py-2 font-medium">Portal Client</th>
                        <th className="px-4 py-2 text-right font-medium">Rows to Fill</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 bg-white dark:divide-zinc-900 dark:bg-zinc-950">
                      {summary!.toFill.map((g) => (
                        <tr key={g.client}>
                          <td className="px-4 py-2 text-zinc-900 dark:text-zinc-100">{g.client}</td>
                          <td className="px-4 py-2 text-zinc-600 dark:text-zinc-400">
                            {g.portalClient ?? <span className="text-red-600 dark:text-red-400">No match, so these rows are skipped</span>}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums">{g.rows}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {summary!.toFill.length > 0 && <LinkingOrderFill sheetUrl={LINKING_SHEET_URL} />}
          </>
        )}
      </div>
    </div>
  );
}
