/**
 * A website's own icon, fetched from that website and nowhere else, so no list of our clients or
 * of the sites AI answers cite goes to a third-party icon service. Shared by the client picker's
 * icon (src/app/api/clients/[id]/icon) and the cited-site / client-header icons
 * (src/app/api/site-icon). "large" prefers the home page's apple-touch-icon or largest icon
 * (the picker and the client header); "small" tries /favicon.ico first, one request instead of
 * two, which is all a 16px icon beside a cited site needs.
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAX_BYTES = 300_000;

export interface SiteIcon {
  bytes: ArrayBuffer;
  type: string;
}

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

async function imageFrom(url: URL): Promise<SiteIcon | null> {
  const res = await grab(url);
  if (!res?.ok) return null;
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const looksIcon = url.pathname.toLowerCase().endsWith(".ico");
  if (!type.startsWith("image/") && !(looksIcon && (type === "" || type === "application/octet-stream"))) return null;
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return null;
  return { bytes, type: type.startsWith("image/") ? type : "image/x-icon" };
}

/**
 * A plain public host name ("example.com", "blog.example.co.uk"), lowercased, "www." kept off;
 * null for anything else (an IP address, a port, a path, "localhost"), so the icon routes never
 * fetch from somewhere that isn't an ordinary website.
 */
export function iconHost(input: string | null | undefined): string | null {
  if (!input) return null;
  let host = input.trim().toLowerCase();
  if (host.includes("://")) {
    try {
      host = new URL(host).hostname;
    } catch {
      return null;
    }
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  if (host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
  return host;
}

/** The site's icon, or null when it has none or won't give it out. */
export async function fetchSiteIcon(host: string, prefer: "large" | "small"): Promise<SiteIcon | null> {
  const home = new URL(`https://${host}`);
  if (prefer === "small") {
    const ico = await imageFrom(new URL("/favicon.ico", home));
    if (ico) return ico;
  }
  const page = await grab(home);
  const base = page?.url ? new URL(page.url) : home;
  const html = page?.ok && (page.headers.get("content-type") ?? "").includes("html") ? (await page.text()).slice(0, 400_000) : "";
  const candidates = iconLinks(html, base);
  if (prefer === "large" || base.host !== home.host) candidates.push(new URL("/favicon.ico", base));
  for (const url of candidates.slice(0, 5)) {
    const img = await imageFrom(url);
    if (img) return img;
  }
  return null;
}

/** The icon as a reply the browser keeps for a week; an SVG opened on its own can't run anything from our site. */
export function iconResponse(img: SiteIcon): Response {
  return new Response(img.bytes, {
    headers: {
      "content-type": img.type,
      "cache-control": "private, max-age=604800",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

/** No icon: the browser asks again after a day; the page shows a letter instead. */
export function noIconResponse(): Response {
  return new Response(null, { status: 404, headers: { "cache-control": "private, max-age=86400" } });
}
