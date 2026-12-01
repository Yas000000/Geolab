import Anthropic from "@anthropic-ai/sdk";

// Anchor text candidates for the Linking Order fill (src/lib/linking-order.ts): short
// versions of the GEO prompts that cite a client page, so they read naturally in a
// linking article's title (the user's rule, 2026-12-01), plus slight variations, since
// a page with few links gets a new variation each time. The fill, not Claude, decides
// which candidate a row gets (Moz shares, the 8% cap).

const MODEL = "claude-opus-5-5";
const MAX_WORDS = 6;

export interface AnchorPage {
  id: string; // "p1", "p2" ... (echoed back, so URLs never have to be)
  url: string;
  prompts: string[]; // the prompts citing the page, most room for growth first
  avoid: string[]; // anchors this page already has (Moz) or this month's sheet already orders
}

const SCHEMA = {
  type: "object",
  properties: {
    pages: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, anchors: { type: "array", items: { type: "string" } } },
        required: ["id", "anchors"],
        additionalProperties: false,
      },
    },
  },
  required: ["pages"],
  additionalProperties: false,
};

const INSTRUCTIONS = `You write anchor text for backlinks that an SEO team orders from link-building vendors. Each page below is on the client's own website, and the prompts listed under it are AI-search questions whose answers cite that page. Turn those prompts into anchor text.

Rules for every anchor:
- 2 to 5 words is best, never more than 6: the core of the prompt (the product or service plus its key qualifier), worded so it reads naturally in the title of a linking article. Leave out place names unless the page is about that place. Good examples: "aluminum ladders", "custom ships ladders", "expedited aerospace freight", "psychiatric treatment center for young adults".
- Drop the words that make it a question, a comparison or a ranking: best, top, who, which, what, compare, list, shortlist, options, near me.
- No brand names (the client's or anyone else's), no years, no question marks, no punctuation except hyphens and apostrophes.
- Lowercase, except proper nouns and acronyms (AOG, CSI, Botox).

For each page give 6 to 12 anchors, best first. Start with the prompts listed first, since they have the most room to grow. Give the first one or two prompts one or two slight variations as well (different word order, singular or plural, one word swapped), so the page can get several links without repeating an exact anchor. Every anchor for a page must differ from the others and from that page's "avoid" list.

Return every page id you were given.`;

/** Anchor candidates per page id, best first. Throws when Claude declines or returns nothing usable. */
export async function writeAnchors(client: { name: string; otherNames: string[] }, pages: AnchorPage[]): Promise<Map<string, string[]>> {
  if (!pages.length) return new Map();
  const anthropic = new Anthropic(); // ANTHROPIC_API_KEY
  const input = {
    client: client.name,
    otherNamesForTheClient: client.otherNames,
    pages: pages.map((p) => ({ id: p.id, url: p.url, prompts: p.prompts, avoid: p.avoid })),
  };
  const response = await anthropic.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // A declined request is re-run on Anthropic's recommended fallback model instead of failing.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: INSTRUCTIONS,
    messages: [{ role: "user", content: JSON.stringify(input) }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to write anchors for this client.");
  if (response.stop_reason === "max_tokens") throw new Error("Claude's anchor list was cut off.");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const parsed = JSON.parse(text) as { pages: { id: string; anchors: string[] }[] };
  const clean = (a: string) => a.replace(/\s+/g, " ").trim();
  // Never longer than 6 words, whatever comes back: long anchors look wrong in a linking article's title.
  const shortEnough = (a: string) => a.length > 0 && a.split(" ").length <= MAX_WORDS;
  return new Map(parsed.pages.map((p) => [p.id, p.anchors.map(clean).filter(shortEnough)]));
}
