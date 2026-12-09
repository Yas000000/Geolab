import { cache } from "react";
import { CalendarCheck, CalendarClock, MapPin } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { nextScheduledNight } from "@/lib/due-clients";
import { DomainIcon } from "@/components/site-icon";
import { Tip } from "@/components/tip";

// The client's name at the top of every client tab, with its site icon and a line of chips
// (look and feel item 8, the user's request, 2026-12-09): the site, when tracking started, its
// locations and when the next scheduled check runs. Client-facing copy, house style: no em
// dashes, no Oxford commas.

const getTitleData = cache(async (clientId: string) =>
  prisma.client.findUnique({
    where: { id: clientId },
    select: {
      name: true,
      domain: true,
      schedule: true,
      scheduledLiveSearch: true,
      lastScheduledRunAt: true,
      archivedAt: true,
      locations: { orderBy: { position: "asc" }, select: { label: true } },
      // The same start "Where you stand" uses (src/lib/client-headline.ts): the first benchmark with a visibility figure.
      benchmarkSnapshots: { where: { ownVisibilityPct: { not: null } }, orderBy: { snapshotDate: "asc" }, take: 1, select: { snapshotDate: true } },
      runs: { where: { status: "COMPLETE" }, orderBy: { startedAt: "asc" }, take: 1, select: { startedAt: true } },
    },
  }),
);

const fmt = (d: Date, withYear: boolean) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

const host = (domain: string) => domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");

function Chip({ icon: Icon, children }: { icon: typeof MapPin; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-xs text-zinc-600 ring-1 ring-zinc-200 ring-inset dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800">
      <Icon aria-hidden="true" className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" strokeWidth={2} />
      {children}
    </span>
  );
}

export async function ClientTitle({ clientId }: { clientId: string }) {
  const c = await getTitleData(clientId);
  if (!c) return null;
  const now = new Date();

  // The start the "since start" figures use: the first report (usually the ISA), else the first run.
  const started = c.benchmarkSnapshots[0]?.snapshotDate ?? c.runs[0]?.startedAt ?? null;
  const next = c.archivedAt ? null : nextScheduledNight(c.schedule, c.lastScheduledRunAt, now);
  const kind = c.scheduledLiveSearch ? "Live Search" : "Training Search";
  const locations = c.locations.map((l) => l.label);

  return (
    <div className="flex min-w-0 items-center gap-3.5">
      {c.domain && (
        <span className="hidden flex-none rounded-xl bg-white p-1.5 shadow-card ring-1 ring-zinc-200 sm:block dark:bg-zinc-900 dark:shadow-none dark:ring-zinc-800">
          <DomainIcon domain={c.domain} size={32} large letter={c.name} />
        </span>
      )}
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-zinc-950 dark:text-zinc-50">{c.name}</h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-zinc-500 dark:text-zinc-400">
          {c.domain && <span className="mr-1">{host(c.domain)}</span>}
          {started && <Chip icon={CalendarCheck}>Tracking since {fmt(started, true)}</Chip>}
          {locations.length > 0 && (
            <Tip tip={locations.join(", ")}>
              <Chip icon={MapPin}>
                {locations.length} location{locations.length === 1 ? "" : "s"}
              </Chip>
            </Tip>
          )}
          {c.schedule === "NIGHTLY" && !c.archivedAt ? (
            <Chip icon={CalendarClock}>{kind} every night</Chip>
          ) : (
            next && (
              <Chip icon={CalendarClock}>
                Next {kind} {fmt(next, next.getUTCFullYear() - now.getUTCFullYear() > 1)}
              </Chip>
            )
          )}
        </div>
      </div>
    </div>
  );
}
