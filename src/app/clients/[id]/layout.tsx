import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ClientSwitcher } from "@/components/client-switcher";
import { ClientNav } from "@/components/client-nav";
import { ArchivedBanner } from "@/components/client-lifecycle";
import { PAGE_WIDTH } from "@/lib/page-width";
import { getViewer } from "@/lib/viewer";
import { ADMIN_TABS, homePath } from "@/lib/auth";
import { SAMPLE_CLIENT_ID } from "@/lib/sample-client";

export const dynamic = "force-dynamic";

// Once per request: the layout and its browser-tab title both use it.
const getClientList = cache(async function getClientList() {
  return prisma.client.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, domain: true, archivedAt: true },
  });
});

/** Browser tab titles "Alaco Ladder · GEO Rankings" (2026-12-08, item 6): each tab page gives its own name. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const name = (await getClientList()).find((c) => c.id === id)?.name ?? "Client";
  return {
    title: { template: `${name} · %s`, default: name },
    // The sample client's pages are public by link only (src/lib/sample-client.ts).
    ...(id === SAMPLE_CLIENT_ID ? { robots: { index: false, follow: false } } : {}),
  };
}

/** Above every page of the public sample client: its figures are made up (the user's request, 2026-12-21). */
function SampleBanner({ name }: { name: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
      <p>
        <span className="mr-2 rounded bg-amber-200 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-900 dark:bg-amber-800 dark:text-amber-100">
          Sample data
        </span>
        The figures for {name} and its competitors are made up, to show how the portal works.
      </p>
      <Link href="/guide" className="font-medium underline">
        How to read these screens
      </Link>
    </div>
  );
}

export default async function ClientLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  // A client login only ever sees its own client (each tab page checks the tab too).
  if (viewer.role === "CLIENT" && viewer.clientId !== id) redirect(homePath(viewer));
  const isTeam = viewer.role === "TEAM";

  const clients = await getClientList();
  const current = clients.find((c) => c.id === id);
  if (!current) notFound();
  // The switcher lists active clients only, plus this one when it's archived. Never the sample.
  const switcherClients = clients
    .filter((c) => (!c.archivedAt || c.id === id) && c.id !== SAMPLE_CLIENT_ID)
    .map((c) => ({
      id: c.id,
      name: c.archivedAt ? `${c.name} (archived)` : c.name,
      // The site without "https://", "www." or a trailing slash, under the name in the picker.
      site: c.domain ? c.domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "") : null,
    }));

  return (
    <div className="flex-1 bg-canvas dark:bg-black">
      <div className="border-b border-zinc-200 bg-white px-4 py-2.5 sm:px-6 dark:border-zinc-800 dark:bg-zinc-950">
        <div className={`mx-auto flex ${PAGE_WIDTH} items-center gap-4`}>
          {isTeam ? (
            <>
              <ClientSwitcher clients={switcherClients} currentId={id} />
              <Link
                href="/clients"
                className="shrink-0 whitespace-nowrap text-xs text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                All clients
              </Link>
            </>
          ) : (
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{current.name}</span>
          )}
        </div>
      </div>
      {/* Below md the sidebar becomes a swipeable tab row above the content,
          so a phone gets the full width instead of ~120px beside a 176px menu. */}
      <div className={`mx-auto flex ${PAGE_WIDTH} flex-col gap-6 px-4 py-6 sm:px-6 md:flex-row md:gap-8 md:py-10`}>
        <ClientNav clientId={id} tabs={isTeam ? null : viewer.allowedTabs} hidden={viewer.isAdmin ? [] : ADMIN_TABS} />
        <div className="min-w-0 flex-1">
          {isTeam && current.archivedAt && (
            <ArchivedBanner clientId={id} name={current.name} archivedAt={current.archivedAt.toISOString()} />
          )}
          {viewer.sample && <SampleBanner name={current.name} />}
          {children}
        </div>
      </div>
    </div>
  );
}
