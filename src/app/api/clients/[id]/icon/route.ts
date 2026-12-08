import { prisma } from "@/lib/prisma";
import { requireTeam } from "@/lib/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET: the client's site icon, for the client picker (src/components/site-icon.tsx), fetched
 * from the client's own website so nothing about our client list goes to a third party: the
 * home page's apple-touch-icon or largest icon link, else /favicon.ico. The browser keeps it a
 * week. 404 when the site has none or won't give it out; the picker then shows a letter.
 * Team only (client logins can't call /api at all).
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAX_BYTES = 300_000;
const KEEP = "private, max-age=604800";

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? null) : null;
}

/** Icon links on the home page, best first: apple-touch-icon, then the largest declared size. */
function iconLinks(html: string, base: URL): URL[] {
  const found: { url: URL; score: number }[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
    const href = attr(tag, "href");
    if (!href || !rel.some((r) => r === "icon" || r === "apple-touch-icon" || r === "apple-touch-icon-precomposed")) continue;
    let url: URL;
    try {
      url = new URL(href.replace(/&amp;/g, "&"), base);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    const size = Number((attr(tag, "sizes") ?? "").match(/(\d+)x\d+/i)?.[1] ?? 0);
    const apple = rel.some((r) => r.startsWith("apple-touch-icon"));
    found.push({ url, score: (apple ? 1000 : 0) + (size || (url.pathname.endsWith(".svg") ? 500 : 32)) });
  }
  return found.sort((a, b) => b.score - a.score).map((f) => f.url);
}

async function grab(url: URL, timeoutMs = 6000): Promise<Response | null> {
  try {
    return await fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return null;
  }
}

async function imageFrom(url: URL): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  const res = await grab(url);
  if (!res?.ok) return null;
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const looksIcon = url.pathname.toLowerCase().endsWith(".ico");
  if (!type.startsWith("image/") && !(looksIcon && (type === "" || type === "application/octet-stream"))) return null;
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return null;
  return { bytes, type: type.startsWith("image/") ? type : "image/x-icon" };
}

export async function GET(_request: Request, ctx: RouteContext<"/api/clients/[id]/icon">): Promise<Response> {
  const viewer = await requireTeam();
  if (viewer instanceof Response) return viewer;
  const { id } = await ctx.params;
  const client = await prisma.client.findUnique({ where: { id }, select: { domain: true } });
  const none = () => new Response(null, { status: 404, headers: { "cache-control": "private, max-age=86400" } });
  if (!client?.domain) return none();

  let home: URL;
  try {
    home = new URL(/^https?:\/\//i.test(client.domain) ? client.domain : `https://${client.domain}`);
  } catch {
    return none();
  }

  const page = await grab(home);
  const base = page?.url ? new URL(page.url) : home;
  const html = page?.ok && (page.headers.get("content-type") ?? "").includes("html") ? (await page.text()).slice(0, 400_000) : "";
  const candidates = [...iconLinks(html, base), new URL("/favicon.ico", base)];

  for (const url of candidates.slice(0, 5)) {
    const img = await imageFrom(url);
    if (!img) continue;
    return new Response(img.bytes, {
      headers: {
        "content-type": img.type,
        "cache-control": KEEP,
        "x-content-type-options": "nosniff",
        // An SVG opened on its own can't run anything from our site.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  }
  return none();
}
