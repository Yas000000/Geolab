// Moz Links API anchor text for one page (the same call and math as the user's
// link-checker tool, Documents\link-checker\link_checker.py): every anchor pointing at
// that exact URL and how many linking root domains use it. An anchor's share is its
// root domains over all anchors' root domains, matched exactly (case aside).

const MOZ_ANCHOR_TEXT = "https://lsapi.seomoz.com/v2/anchor_text";
const MAX_ANCHORS = 500; // 10 pages of 50, as link-checker does

export interface PageAnchors {
  anchors: Map<string, number>; // anchor (trimmed, lowercased) -> linking root domains using it
  total: number; // all anchors' root domains together
  error?: string; // Moz didn't answer; anchors is empty
}

export function mozConfigured(): boolean {
  return !!(process.env.MOZ_ACCESS_ID && process.env.MOZ_SECRET_KEY);
}

export const anchorKey = (anchor: string) => anchor.replace(/\s+/g, " ").trim().toLowerCase();

export async function pageAnchors(url: string): Promise<PageAnchors> {
  const auth = Buffer.from(`${process.env.MOZ_ACCESS_ID}:${process.env.MOZ_SECRET_KEY}`).toString("base64");
  const anchors = new Map<string, number>();
  let total = 0;
  let fetched = 0;
  let nextToken: string | undefined;
  do {
    const res = await fetch(MOZ_ANCHOR_TEXT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
      body: JSON.stringify({ target: url, scope: "page", limit: 50, ...(nextToken ? { next_token: nextToken } : {}) }),
    });
    if (!res.ok) return { anchors, total, error: `Moz returned ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const data = (await res.json()) as {
      results?: { anchor_text?: string; external_root_domains?: number }[];
      next_token?: string;
    };
    const rows = data.results ?? [];
    for (const r of rows) {
      const n = r.external_root_domains ?? 0;
      total += n;
      const key = anchorKey(r.anchor_text ?? "");
      if (key) anchors.set(key, (anchors.get(key) ?? 0) + n);
    }
    fetched += rows.length;
    nextToken = rows.length ? data.next_token : undefined;
    if (nextToken) await new Promise((r) => setTimeout(r, 300)); // link-checker's pause between pages
  } while (nextToken && fetched < MAX_ANCHORS);
  return { anchors, total };
}
