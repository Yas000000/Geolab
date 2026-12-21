import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, adminOnly, clientMayOpen, homePath, sessionViewer } from "@/lib/auth";
import { SAMPLE_CLIENT_ID, SAMPLE_HEADER, sampleKey, samplePage } from "@/lib/sample-client";

/**
 * The login gate in front of every page and API route (Next.js 16 Proxy, Node.js runtime).
 *
 * - Open to anyone: the login page and its API, and /report/... links (so a report can
 *   still be sent to someone without a login).
 * - Open to anyone too, kept out of search engines: the guide (/guide) and the sample client's
 *   Dashboard, GEO Rankings and Citations (src/lib/sample-client.ts), plus the site icons those
 *   pages show. These requests carry the sample mark, so the page shows the sample's read-only
 *   view whoever is signed in. The rest of the sample client is closed to everyone.
 * - Checked by their own secret instead of a login: the cron routes (CRON_SECRET), the
 *   queue consumer (Vercel's own), the Python functions and the outreach build's next step
 *   (src/lib/internal-key.ts).
 * - Everything else needs a signed-in session. The admin-only pages (adminOnly in
 *   src/lib/auth.ts) need a team login that's an admin. A team login may open anything else. A client
 *   login may open only its own client's allowed tabs (and log out); anything else sends it
 *   back to its own first tab, or answers 403 for an API call.
 *
 * Every page and route also checks again next to its data (src/lib/viewer.ts).
 */

const OPEN = [/^\/login$/, /^\/api\/auth\/login$/, /^\/report\/[^/]+$/, /^\/privacy$/];
const OWN_SECRET = [
  /^\/api\/cron\//,
  /^\/api\/queues\//,
  /^\/api\/(run_pipeline|outreach|crawl_check|serp_check)$/,
  /^\/api\/clients\/[^/]+\/outreach\/step$/,
];
// The API calls a client login may make: logging out, and site icons (the route serves only
// sites that viewer's own pages show; see src/app/api/site-icon/route.ts).
const CLIENT_API = [/^\/api\/auth\/logout$/, /^\/api\/site-icon$/];

// The guide and the sample's pages are only for people given the link (the user's request, 2026-12-21).
const NO_INDEX = "noindex, nofollow";

/** A site icon asked for by the guide or a sample page (it serves only the sites those pages show). */
function fromSamplePage(request: NextRequest): boolean {
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    const from = new URL(referer);
    return from.host === request.nextUrl.host && (samplePage(from.pathname) || from.pathname === "/guide");
  } catch {
    return false;
  }
}

function deny(request: NextRequest, isApi: boolean, status: number, to: string, message: string) {
  if (isApi) return NextResponse.json({ error: message }, { status });
  return NextResponse.redirect(new URL(to, request.url));
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // The sample mark is only ever set here: one sent by the browser is dropped.
  const headers = new Headers(request.headers);
  headers.delete(SAMPLE_HEADER);
  const pass = () => NextResponse.next({ request: { headers } });

  const key = sampleKey();
  if (key && (samplePage(pathname) || pathname === "/guide" || (pathname === "/api/site-icon" && fromSamplePage(request)))) {
    headers.set(SAMPLE_HEADER, key);
    const res = pass();
    res.headers.set("X-Robots-Tag", NO_INDEX);
    return res;
  }
  // Nothing else about the sample client opens, for anyone: no Settings, no searches, no changes.
  if (pathname === `/api/clients/${SAMPLE_CLIENT_ID}` || pathname.startsWith(`/api/clients/${SAMPLE_CLIENT_ID}/`)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if ((pathname === `/clients/${SAMPLE_CLIENT_ID}` || pathname.startsWith(`/clients/${SAMPLE_CLIENT_ID}/`)) && !samplePage(pathname)) {
    return NextResponse.redirect(new URL(`/clients/${SAMPLE_CLIENT_ID}/dashboard`, request.url));
  }

  if (OPEN.some((r) => r.test(pathname)) || OWN_SECRET.some((r) => r.test(pathname))) return pass();

  const isApi = pathname.startsWith("/api/");

  // A changing API call from another site is refused, whoever is signed in. (The session
  // cookie is SameSite=Lax, so browsers don't send it on those anyway; this is a second lock.)
  if (isApi && request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== request.nextUrl.host) {
      return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
    }
  }

  const viewer = await sessionViewer(request.cookies.get(SESSION_COOKIE)?.value);
  if (!viewer) {
    const next = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    const res = deny(request, isApi, 401, `/login${next}`, "Sign in first.");
    // A cookie that no longer matches a session (expired, logged out elsewhere) is cleared.
    if (request.cookies.has(SESSION_COOKIE)) res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  if (adminOnly(pathname) && !viewer.isAdmin) return deny(request, isApi, 403, homePath(viewer), "Not allowed.");

  if (viewer.role === "TEAM") {
    // A generated password has to be replaced before anything else.
    const passwordPaths = pathname === "/account" || pathname.startsWith("/api/auth/");
    if (viewer.mustChangePassword && !passwordPaths) {
      return deny(request, isApi, 403, "/account", "Choose a new password first.");
    }
    return pass();
  }

  if (CLIENT_API.some((r) => r.test(pathname)) || (!isApi && clientMayOpen(viewer, pathname))) {
    return pass();
  }
  return deny(request, isApi, 403, homePath(viewer), "Not allowed.");
}

export const config = {
  // Everything except Next.js's own static files and images.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt)$).*)"],
};
