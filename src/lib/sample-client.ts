import { createHash } from "node:crypto";
import type { ClientTab, Viewer } from "@/lib/auth";

/**
 * The sample client (the user's request, 2026-12-21): DigitalMarketing.com with made-up
 * figures, so the public guide (/guide) can show the real Dashboard, GEO Rankings and
 * Citations screens to anyone with the link. Its data is written by
 * scripts/seed-sample-client.ts and never comes from a real search.
 *
 * - Its id is fixed, so its pages have a stable address: /clients/example/dashboard etc.
 * - Those three pages are open without a login (src/proxy.ts). The proxy marks such a request
 *   with SAMPLE_HEADER holding sampleKey(), and getViewer (src/lib/viewer.ts) then answers with
 *   sampleViewer(): a read-only client login that can open only these tabs.
 * - Everything else about it is closed to everyone, the team included: its other tabs send
 *   you to its Dashboard and its API routes answer 404, so nobody can run a search on it or
 *   change it from the portal.
 * - It's left out of the client list, the client picker, Access, Performance, Linking Order
 *   and adding a client by name (NOT_SAMPLE). Its schedule is Manual with no Google
 *   Analytics or Search Console, so no cron job ever picks it up.
 */

export const SAMPLE_CLIENT_ID = "example";

/** The tabs the sample shows, in the side menu's order. */
export const SAMPLE_TABS: ClientTab[] = ["dashboard", "rankings", "citations"];

/** Prisma `where` for every list of clients the sample must stay out of. */
export const NOT_SAMPLE = { id: { not: SAMPLE_CLIENT_ID } };

export const SAMPLE_HEADER = "x-geo-sample";

/**
 * The value the proxy puts in SAMPLE_HEADER. Derived from CRON_SECRET, so a visitor can't
 * set the header themselves to be treated as the sample (the proxy also strips it from every
 * incoming request). Local development without the secret uses a fixed value.
 */
export function sampleKey(): string | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.VERCEL ? null : "local-sample";
  return createHash("sha256").update(`geo-sample:${secret}`).digest("hex");
}

/** The sample's own pages (the only ones open without a login): /clients/example/<tab>. */
export function samplePage(pathname: string): boolean {
  const tab = pathname.match(/^\/clients\/example\/([^/]+)$/)?.[1];
  return tab !== undefined && (SAMPLE_TABS as string[]).includes(tab);
}

/** Who a visitor to the sample's pages and the guide is: a client login limited to the sample. */
export function sampleViewer(): Viewer {
  return {
    id: "sample",
    email: "",
    name: null,
    role: "CLIENT",
    clientId: SAMPLE_CLIENT_ID,
    allowedTabs: SAMPLE_TABS,
    mustChangePassword: false,
    isAdmin: false,
    sample: true,
  };
}
