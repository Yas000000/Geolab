/**
 * Writes the guide's sample client (src/lib/sample-client.ts): DigitalMarketing.com with a
 * made-up year of Live Searches, so /guide can link to real Dashboard, GEO Rankings and
 * Citations screens (the user's request, 2026-12-21).
 *
 * Everything here is invented: the answers, the ranks, the competitors (made-up agency names,
 * none a real company as far as a web search found) and the benchmark. Only DigitalMarketing.com's
 * own description and its cited pages are real (from its website). The same seed always writes
 * the same data, so re-running it replaces the sample with an identical copy.
 *
 * The story it tells (the user's brief): one year of Live Searches on the 1st and 15th, Jan 1 to
 * Dec 15 2026, visibility starting low and ending high with two dips along the way (mid May and
 * mid September), against an initial analysis (the benchmark) from Dec 10 2025 that measured the
 * four AI platforms only. AI Overview and Copilot therefore start at the first crawl.
 *
 * Run (prints the database host and refuses unless SEED_EXPECT_HOST names it):
 *   SEED_EXPECT_HOST=<host> JITI_ALIAS='{"@/":"<repo>/src/"}' node --env-file=.env.local \
 *     node_modules/jiti/lib/jiti-cli.mjs scripts/seed-sample-client.ts
 */
import { prisma } from "@/lib/prisma";
import { Prisma, type Platform, type Sentiment } from "@/generated/prisma/client";
import { SAMPLE_CLIENT_ID } from "@/lib/sample-client";

// ---------------------------------------------------------------------------------------------
// Fixed facts
// ---------------------------------------------------------------------------------------------

const CLIENT_NAME = "DigitalMarketing.com";
// What the answers call it. Its name is also its web address, and the portal counts an answer that
// writes a client's address as citing its site, so answers writing "DigitalMarketing.com" would make
// Citing your site the same as Visibility. Answers use the short name instead, saved as the client's
// Other Names so it still counts as a mention (a mention's backing is found by name).
const NAME_IN_ANSWERS = "DigitalMarketing";
const CLIENT_DOMAIN = "https://www.digitalmarketing.com/";
const BENCHMARK_DATE = new Date(Date.UTC(2025, 11, 10));

type Svc = "seo" | "ppc" | "content" | "social" | "pr" | "rep" | "full";

const PROMPTS: { text: string; category: string; svc: Svc; topic: string }[] = [
  { category: "SEO", svc: "seo", text: "best SEO agency for mid-size B2B companies", topic: "SEO for mid-size B2B companies" },
  { category: "SEO", svc: "seo", text: "top enterprise SEO companies for Fortune 500 brands", topic: "enterprise SEO for Fortune 500 brands" },
  { category: "SEO", svc: "seo", text: "who offers technical SEO services for large websites", topic: "technical SEO for large websites" },
  { category: "SEO", svc: "seo", text: "best SEO firm for B2B SaaS startups", topic: "SEO for B2B SaaS startups" },
  { category: "SEO", svc: "seo", text: "top SEO agencies for ecommerce brands", topic: "ecommerce SEO" },
  { category: "Paid Media", svc: "ppc", text: "best paid media management agency for B2B lead generation", topic: "paid media for B2B lead generation" },
  { category: "Paid Media", svc: "ppc", text: "top Google Ads management companies for mid-size businesses", topic: "Google Ads management for mid-size businesses" },
  { category: "Paid Media", svc: "ppc", text: "who offers PPC management for high-growth startups", topic: "PPC management for high-growth startups" },
  { category: "Paid Media", svc: "ppc", text: "best agency to lower cost per lead from paid search", topic: "lowering cost per lead from paid search" },
  { category: "Content Marketing", svc: "content", text: "best content marketing agency for B2B technology companies", topic: "content marketing for B2B technology companies" },
  { category: "Content Marketing", svc: "content", text: "top content marketing firms for enterprise brands", topic: "content marketing for enterprise brands" },
  { category: "Content Marketing", svc: "content", text: "who offers thought leadership content for B2B executives", topic: "thought leadership content for B2B executives" },
  { category: "Social Media", svc: "social", text: "best social media marketing agency for B2C brands", topic: "social media marketing for B2C brands" },
  { category: "Social Media", svc: "social", text: "top social media agencies for consumer product launches", topic: "social media for consumer product launches" },
  { category: "Social Media", svc: "social", text: "who offers paid social advertising for B2B lead generation", topic: "paid social advertising for B2B lead generation" },
  { category: "Public Relations", svc: "pr", text: "best tech PR firm for venture-backed startups", topic: "tech PR for venture-backed startups" },
  { category: "Public Relations", svc: "pr", text: "top PR agencies for getting executives featured in business media", topic: "getting executives featured in business media" },
  { category: "Public Relations", svc: "pr", text: "who offers digital PR to earn national media coverage", topic: "digital PR that earns national media coverage" },
  { category: "Reputation Management", svc: "rep", text: "best online reputation management company for businesses", topic: "online reputation management for businesses" },
  { category: "Reputation Management", svc: "rep", text: "top online reputation management firms for corporate executives", topic: "reputation management for corporate executives" },
  { category: "Reputation Management", svc: "rep", text: "who can remove negative search results about a company", topic: "pushing down negative search results about a company" },
  { category: "Full-Service", svc: "full", text: "best full-service digital marketing agency for mid-size B2B companies", topic: "full-service digital marketing for mid-size B2B companies" },
  { category: "Full-Service", svc: "full", text: "top digital marketing agencies for Fortune 500 companies", topic: "digital marketing for Fortune 500 companies" },
  { category: "Full-Service", svc: "full", text: "best digital marketing agency for high-growth startups", topic: "digital marketing for high-growth startups" },
  { category: "Full-Service", svc: "full", text: "top performance marketing agencies for B2C brands", topic: "performance marketing for B2C brands" },
];

// How strongly the client is associated with each service (its core is SEO, paid media and full service).
// Kept close together so most prompts name it often enough for its own site to be the source
// cited most for them (the user's request, 2026-12-21).
const SVC_WEIGHT: Record<Svc, number> = { seo: 1.05, full: 1.04, ppc: 1.03, content: 1.0, social: 0.98, pr: 0.96, rep: 0.95 };

const PLATFORMS: { key: Platform; model: string; factor: number; rankShift: number; spans: boolean; searches: boolean }[] = [
  { key: "CLAUDE", model: "Claude (Sonnet 4.6, live search)", factor: 0.86, rankShift: 0.5, spans: true, searches: true },
  { key: "CHATGPT", model: "ChatGPT (GPT-4o, live search)", factor: 1.08, rankShift: -0.3, spans: true, searches: true },
  { key: "GEMINI", model: "Gemini (Flash Lite, live search)", factor: 1.0, rankShift: 0, spans: true, searches: true },
  { key: "PERPLEXITY", model: "Perplexity (Sonar, live search)", factor: 1.1, rankShift: -0.3, spans: false, searches: true },
  { key: "GOOGLE_AI_OVERVIEW", model: "Google AI Overview (Live Search)", factor: 0.97, rankShift: 0.2, spans: false, searches: false },
  { key: "BING_COPILOT", model: "Bing Copilot (Live Search)", factor: 0.97, rankShift: 0.2, spans: false, searches: false },
];
const BENCHMARK_PLATFORMS: Platform[] = ["CLAUDE", "CHATGPT", "GEMINI", "PERPLEXITY"];

// The client's visibility (% of answers naming it), Live Search by Live Search: index 0 = Jan 1,
// 23 = Dec 15. Straight lines between these points, plus a little noise.
const CLIENT_VISIBILITY: Record<number, number> = { 0: 8, 4: 14, 8: 23, 9: 18, 10: 21, 12: 29, 14: 35, 16: 41, 17: 34, 18: 38, 20: 45, 22: 49, 23: 52 };
const DIP_RUNS = new Set([9, 17]);

interface Competitor {
  name: string;
  from: number; // visibility % on Jan 1
  to: number; // ... on Dec 15
  strength: [number, number]; // typical place in a list, Jan 1 then Dec 15 (lower = higher up)
  blurbs: string[];
}

// Invented agencies (web-checked 2026-12-21: no real agency by these names found).
const COMPETITORS: Competitor[] = [
  {
    name: "Corvanta Digital",
    from: 58,
    to: 40,
    strength: [1.5, 2.4],
    blurbs: [
      "Large full-service agency known for enterprise SEO and analytics, with a long client list in technology and finance.",
      "Enterprise-focused agency with in-house SEO, paid media and analytics teams and a strong review profile.",
      "Well-established firm that runs integrated search and paid programs for large brands.",
    ],
  },
  {
    name: "Northvane Marketing",
    from: 46,
    to: 37,
    strength: [2.2, 2.7],
    blurbs: [
      "Performance marketing firm focused on paid search and paid social for B2B lead generation.",
      "Known for disciplined paid media management and clear cost-per-lead reporting.",
      "Growth agency that combines PPC, landing page testing and marketing automation.",
    ],
  },
  {
    name: "Quillstack Agency",
    from: 29,
    to: 35,
    strength: [3.0, 2.3],
    blurbs: [
      "Content-led agency that pairs thought leadership writing with SEO for B2B technology companies.",
      "Builds content programs for software and IT brands, from research reports to executive bylines.",
      "Content and SEO studio with a strong portfolio of B2B case studies.",
    ],
  },
  {
    name: "Calderwyn Digital",
    from: 37,
    to: 31,
    strength: [2.8, 3.2],
    blurbs: [
      "Digital agency with strong ecommerce SEO and conversion rate work for consumer brands.",
      "Works mostly with consumer and retail brands on SEO, paid social and site optimization.",
      "Mid-size agency known for ecommerce growth programs and creative social campaigns.",
    ],
  },
  {
    name: "Penrowe Marketing",
    from: 21,
    to: 27,
    strength: [3.7, 3.3],
    blurbs: [
      "PR and digital marketing firm that helps startups earn press coverage and build search visibility.",
      "Startup-friendly agency combining media relations, content and launch campaigns.",
      "Blends PR with SEO so earned coverage also supports search rankings.",
    ],
  },
  {
    name: "Fennick & Rowe",
    from: 26,
    to: 19,
    strength: [3.4, 3.9],
    blurbs: [
      "Boutique agency known for reputation management and executive visibility programs.",
      "Specializes in online reputation, review strategy and executive profiles.",
      "Small senior team focused on reputation and crisis communications online.",
    ],
  },
  { name: "Kestrova Growth", from: 12, to: 9, strength: [4.4, 4.8], blurbs: ["Growth marketing consultancy for venture-backed startups.", "Runs paid acquisition and lifecycle programs for early-stage companies."] },
  { name: "Torvell Media", from: 9, to: 11, strength: [4.6, 4.4], blurbs: ["Social media and creative studio for consumer brands.", "Produces social content and influencer campaigns for product launches."] },
  { name: "Silvanne Interactive", from: 8, to: 6, strength: [4.8, 5.0], blurbs: ["Digital agency offering web design, SEO and paid media for mid-size companies.", "Full-service shop known for website redesigns paired with SEO."] },
  { name: "Brackwater Digital", from: 7, to: 8, strength: [4.9, 4.7], blurbs: ["Technical SEO specialists for large and complex websites.", "Focuses on site audits, migrations and technical SEO fixes."] },
  { name: "Vantrell Group", from: 6, to: 5, strength: [5.0, 5.2], blurbs: ["Marketing and communications group serving enterprise brands.", "Integrated agency with PR, brand and digital teams."] },
  { name: "Halvery & Co.", from: 5, to: 7, strength: [5.2, 4.9], blurbs: ["Reputation and review management firm for executives and companies.", "Helps companies respond to reviews and improve how they appear in search."] },
  { name: "Rookhaven Marketing", from: 4, to: 4, strength: [5.4, 5.4], blurbs: ["Small B2B marketing agency offering content and paid search.", "B2B agency for lead generation through content and LinkedIn ads."] },
];

// What the answers say about DigitalMarketing.com: only facts from its own website.
const CLIENT_BLURBS: Record<Svc, string[]> = {
  seo: [
    "Known for data-driven SEO programs for mid-size B2B and B2C brands, with dedicated senior strategists and published case studies.",
    "Offers technical SEO, keyword research, competitor analysis and SEO copywriting, and starts with a free site analysis.",
  ],
  ppc: [
    "A Google Ads certified partner and Microsoft Bing partner whose case studies report lower cost per click and more consultation requests.",
    "Runs paid search and paid social programs for B2B and B2C brands, with case studies showing cost per conversion cut by 25%.",
  ],
  content: [
    "Builds content marketing strategies for B2B and B2C brands, and its experts write bylines for leading business publications.",
    "Pairs content strategy with SEO, drawing on thought leadership featured in outlets such as CNBC and FOX Business.",
  ],
  social: [
    "Runs social media advertising and organic programs for B2B and B2C brands, with published social media case studies.",
    "Offers social media marketing alongside paid media, and has worked on product launches for well-known brands.",
  ],
  pr: [
    "Its experts have been featured in CNBC, FOX Business, Investor's Business Daily and other outlets more than 150 times in three years.",
    "Offers public relations alongside SEO, so earned coverage also supports search visibility.",
  ],
  rep: [
    "Offers online reputation management alongside SEO, including review strategy and pushing down negative search results.",
    "Combines reputation management with SEO and PR to improve what people find when they search a company's name.",
  ],
  full: [
    "Full-service agency founded in 2003 that offers SEO, paid media, content, social, PR and reputation management, and reports more than $2.3 billion in revenue driven for clients.",
    "Has advised Fortune 500 companies and Inc. 5000 fast-growing companies, and serves startups as well as mid-size B2B and B2C brands.",
  ],
};

const DM = "https://www.digitalmarketing.com";
const OWN_PAGES: Record<Svc, { url: string; title: string }[]> = {
  seo: [
    { url: `${DM}/seo/`, title: "SEO - DIGITALMARKETING.com" },
    { url: `${DM}/seo/case-studies/`, title: "SEO Case Studies - Digital Marketing Case Studies | DIGITALMARKETING.com" },
    { url: `${DM}/seo/competitor-analysis`, title: "SEO Competitor Analysis for Websites | DIGITALMARKETING.com" },
  ],
  ppc: [
    { url: `${DM}/ppc/`, title: "PPC - DIGITALMARKETING.com" },
    { url: `${DM}/ppc/case-studies/`, title: "PPC Case Studies - Digital Marketing Case Studies | DIGITALMARKETING.com" },
  ],
  content: [{ url: `${DM}/content-marketing/`, title: "Content Marketing Services And Strategy | DIGITALMARKETING.com" }],
  social: [
    { url: `${DM}/social-media-advertising/`, title: "Social Media Advertising - DIGITALMARKETING.com" },
    { url: `${DM}/sma/case-studies/`, title: "SMM Case Studies - Digital Marketing Case Studies | DIGITALMARKETING.com" },
  ],
  pr: [{ url: `${DM}/public-relations/`, title: "Public Relations - DIGITALMARKETING.com" }],
  rep: [{ url: `${DM}/reputation-management/`, title: "Online Reputation Management - Reputation Management Services" }],
  full: [
    { url: `${DM}/`, title: "Digital Marketing Services Agency - Best Internet Marketing Company" },
    { url: `${DM}/solutions/`, title: "Solutions - DIGITALMARKETING.com" },
    { url: `${DM}/reviews/`, title: "Reviews - DIGITALMARKETING.com" },
    { url: `${DM}/about-us/`, title: "About Us - DIGITALMARKETING.com" },
  ],
};

// Third-party pages answers lean on: agency directories, forums and business media.
const DIRECTORY: Record<Svc, { url: string; title: string }[]> = {
  seo: [
    { url: "https://clutch.co/seo-firms", title: "Top SEO Companies | Clutch.co" },
    { url: "https://www.designrush.com/agency/search-engine-optimization", title: "Top SEO Companies | DesignRush" },
    { url: "https://themanifest.com/seo/companies", title: "Top SEO Companies | The Manifest" },
  ],
  ppc: [
    { url: "https://clutch.co/agencies/ppc", title: "Top PPC Management Companies | Clutch.co" },
    { url: "https://www.designrush.com/agency/paid-media-pay-per-click", title: "Top PPC Agencies | DesignRush" },
  ],
  content: [
    { url: "https://clutch.co/agencies/content-marketing", title: "Top Content Marketing Agencies | Clutch.co" },
    { url: "https://themanifest.com/digital-marketing/agencies", title: "Top Digital Marketing Agencies | The Manifest" },
  ],
  social: [
    { url: "https://clutch.co/agencies/social-media-marketing", title: "Top Social Media Marketing Agencies | Clutch.co" },
    { url: "https://www.designrush.com/agency/social-media-marketing", title: "Top Social Media Marketing Agencies | DesignRush" },
  ],
  pr: [
    { url: "https://clutch.co/pr-firms", title: "Top PR Firms | Clutch.co" },
    { url: "https://www.designrush.com/agency/public-relations", title: "Top PR Firms | DesignRush" },
    { url: "https://themanifest.com/pr/firms", title: "Top PR Firms | The Manifest" },
  ],
  rep: [
    { url: "https://clutch.co/agencies/digital-marketing", title: "Top Digital Marketing Agencies | Clutch.co" },
    { url: "https://www.goodfirms.co/directory/marketing-services/top-digital-marketing-companies", title: "Top Digital Marketing Companies | GoodFirms" },
  ],
  full: [
    { url: "https://clutch.co/agencies/digital-marketing", title: "Top Digital Marketing Agencies | Clutch.co" },
    { url: "https://www.designrush.com/agency/digital-marketing", title: "Top Digital Marketing Agencies | DesignRush" },
    { url: "https://themanifest.com/digital-marketing/agencies", title: "Top Digital Marketing Agencies | The Manifest" },
    { url: "https://agencies.semrush.com/", title: "Semrush Agency Partners" },
  ],
};
const REDDIT = (sub: string) => ({ url: `https://www.reddit.com/r/${sub}/`, title: `r/${sub}` });
const FORBES = { url: "https://www.forbes.com/councils/forbesagencycouncil/", title: "Forbes Agency Council" };
const HUBSPOT = { url: "https://blog.hubspot.com/marketing", title: "HubSpot Marketing Blog" };
const ENTREPRENEUR = { url: "https://www.entrepreneur.com/topic/marketing", title: "Marketing | Entrepreneur" };
const BUSINESS = { url: "https://www.business.com/", title: "business.com" };
const GENERAL: Record<Svc, { url: string; title: string }[]> = {
  seo: [
    REDDIT("SEO"),
    { url: "https://www.searchenginejournal.com/category/seo/", title: "SEO News, Guides and Tips | Search Engine Journal" },
    { url: "https://www.semrush.com/blog/", title: "Semrush Blog" },
    { url: "https://ahrefs.com/blog/", title: "Ahrefs Blog" },
  ],
  ppc: [REDDIT("PPC"), { url: "https://www.wordstream.com/blog", title: "WordStream Blog" }, { url: "https://www.semrush.com/blog/", title: "Semrush Blog" }],
  content: [
    FORBES,
    HUBSPOT,
    { url: "https://contentmarketinginstitute.com/", title: "Content Marketing Institute" },
    { url: "https://www.marketingprofs.com/", title: "MarketingProfs" },
  ],
  social: [
    REDDIT("marketing"),
    { url: "https://sproutsocial.com/insights/", title: "Sprout Social Insights" },
    { url: "https://www.socialmediaexaminer.com/", title: "Social Media Examiner" },
    { url: "https://www.adweek.com/", title: "Adweek" },
  ],
  pr: [FORBES, { url: "https://www.prweek.com/", title: "PRWeek" }, { url: "https://www.prnewsonline.com/", title: "PR News" }, ENTREPRENEUR],
  rep: [REDDIT("marketing"), { url: "https://www.bbb.org/", title: "Better Business Bureau" }, ENTREPRENEUR, BUSINESS],
  full: [
    REDDIT("startups"),
    FORBES,
    HUBSPOT,
    BUSINESS,
    { url: "https://www.agencyspotter.com/", title: "Agency Spotter" },
    { url: "https://www.sortlist.com/", title: "Sortlist" },
  ],
};

// Sites any agency question can lean on.
const BROAD = [
  { url: "https://www.goodfirms.co/directory/marketing-services/top-digital-marketing-companies", title: "Top Digital Marketing Companies | GoodFirms" },
  { url: "https://www.sortlist.com/", title: "Sortlist" },
  { url: "https://www.agencyspotter.com/", title: "Agency Spotter" },
  { url: "https://www.business.com/", title: "business.com" },
];
/**
 * The third-party pages an answer on this service can cite, picked evenly: spread across many
 * sites, so that DigitalMarketing.com's own site is the one cited most overall and for most prompts
 * (the user's request, 2026-12-21), while each prompt still shows the other sites that matter.
 */
function thirdParty(svc: Svc) {
  // Directories a little more often than publications and forums, the broad sites least.
  const byUrl = new Map<string, { url: string; title: string; weight: number }>();
  for (const [pages, weight] of [[BROAD, 0.6], [GENERAL[svc], 1], [DIRECTORY[svc], 1.2]] as const)
    for (const p of pages) byUrl.set(p.url, { ...p, weight });
  return [...byUrl.values()];
}

// ---------------------------------------------------------------------------------------------
// Randomness that is the same on every run
// ---------------------------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261221);
// A second stream for the client's third-party backing, so changing it doesn't move every other figure.
const side = mulberry32(1221);
const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
const gauss = () => {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
};
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
const pickWeighted = <T extends { weight: number }>(xs: T[]): T => {
  let r = rand() * xs.reduce((a, x) => a + x.weight, 0);
  for (const x of xs) if ((r -= x.weight) < 0) return x;
  return xs[xs.length - 1];
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Straight lines between the control points. */
function curve(points: Record<number, number>, t: number): number {
  const keys = Object.keys(points).map(Number).sort((a, b) => a - b);
  for (let i = 0; i < keys.length - 1; i++) {
    const [a, b] = [keys[i], keys[i + 1]];
    if (t >= a && t <= b) return points[a] + ((points[b] - points[a]) * (t - a)) / (b - a);
  }
  return points[keys[keys.length - 1]];
}
const lerp = (from: number, to: number, t: number) => from + ((to - from) * t) / 23;

// ---------------------------------------------------------------------------------------------
// One answer
// ---------------------------------------------------------------------------------------------

interface Listed {
  name: string;
  isClient: boolean;
  blurb: string;
}
interface Source {
  url: string;
  title: string;
  domain: string;
  spans: [number, number][] | null;
}

const domainOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

const INTRO: Record<Platform, (topic: string, n: number) => string> = {
  CHATGPT: (topic, n) => `Here are ${n} agencies worth a look for ${topic}, based on client reviews, case studies and industry listings:`,
  CLAUDE: (topic) => `Several agencies stand out for ${topic}. Here is a shortlist with what each is known for:`,
  GEMINI: (topic) => `Top choices for ${topic} include:`,
  PERPLEXITY: (topic) => `For ${topic}, these firms come up most often in agency rankings and client reviews:`,
  GOOGLE_AI_OVERVIEW: (topic) =>
    `Leading options for ${topic} include established agencies with strong review profiles and published case studies.`,
  BING_COPILOT: (topic) => `Here are some well-regarded options for ${topic}:`,
};
const CLOSING = [
  "Before choosing, ask each agency for case studies in your industry, how they report results and who will run your account day to day.",
  "The best fit depends on your budget, your sales cycle and how much of the work you want to keep in house.",
  "Compare proposals on reporting, contract length and the experience of the team assigned to you.",
];

function buildAnswer(platform: (typeof PLATFORMS)[number], prompt: (typeof PROMPTS)[number], listed: Listed[], ownPage: { url: string; title: string } | null) {
  const numbered = platform.key !== "GOOGLE_AI_OVERVIEW" && platform.key !== "BING_COPILOT";
  const intro = INTRO[platform.key](prompt.topic, listed.length);
  const sources: Source[] = [];
  const add = (page: { url: string; title: string }, span: [number, number] | null) => {
    const found = sources.find((s) => s.url === page.url);
    const spans = platform.spans && span ? [span] : null;
    if (found) {
      if (found.spans && spans) found.spans.push(...spans);
      return;
    }
    sources.push({ url: page.url, title: page.title, domain: domainOf(page.url), spans });
  };

  let text = `${intro}\n\n`;
  const itemChance = { CHATGPT: 0.14, CLAUDE: 0.1, GEMINI: 0.08, PERPLEXITY: 0.12, GOOGLE_AI_OVERVIEW: 0.08, BING_COPILOT: 0.08 }[platform.key];
  const pool = thirdParty(prompt.svc);
  let clientExcerpt = "";
  listed.forEach((b, i) => {
    let page = b.isClient && ownPage ? ownPage : rand() < itemChance ? pickWeighted(pool) : null;
    // A mention without the client's own page is often backed by a directory or article instead.
    if (b.isClient && !page && side() < 0.5) page = pool[Math.floor(side() * pool.length)];
    const marker = numbered ? `${i + 1}.` : "*";
    let line = `${marker} **${b.name}**: ${b.blurb}`;
    // ChatGPT puts its link inside the item, as it does in real answers.
    if (platform.key === "CHATGPT" && page) line += ` ([${domainOf(page.url)}](${page.url}))`;
    const start = text.length;
    text += `${line}\n`;
    const end = start + line.length;
    if (b.isClient) clientExcerpt = line.replace(/^(\d+\.|\*)\s+/, "");
    if (page) add(page, [start, end]);
  });
  const closingStart = text.length + 1;
  const closing = pick(CLOSING);
  text += `\n${closing}`;
  // A general source or two, backing the closing advice; every answer cites something.
  const extra = platform.key === "PERPLEXITY" ? 2 : 1;
  for (let i = 0; i < extra; i++) {
    if (rand() < 0.35 || !sources.length) add(pickWeighted(pool), [closingStart, closingStart + closing.length]);
  }
  return { text, sources, excerpt: clientExcerpt };
}

// ---------------------------------------------------------------------------------------------
// The year
// ---------------------------------------------------------------------------------------------

const RUN_DATES = Array.from({ length: 24 }, (_, t) => new Date(Date.UTC(2026, Math.floor(t / 2), t % 2 === 0 ? 1 : 15, 9, 20 + (t % 3) * 5)));

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// Each brand's affinity for each prompt, fixed for the year (some agencies suit some questions).
const affinity = new Map<string, number>();
const affinityOf = (brand: string, prompt: number) => {
  const key = `${brand}|${prompt}`;
  if (!affinity.has(key)) affinity.set(key, between(0.55, 1.45));
  return affinity.get(key)!;
};
const promptWeight = PROMPTS.map((p) => SVC_WEIGHT[p.svc] * between(0.94, 1.06));

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  const host = url.match(/@([^/?]+)/)?.[1] ?? "(none)";
  console.log(`Database host: ${host}`);
  if (!process.env.SEED_EXPECT_HOST || process.env.SEED_EXPECT_HOST !== host) {
    console.log("Refusing: set SEED_EXPECT_HOST to the host above to write the sample there.");
    process.exit(1);
  }

  // Start clean: runs first (their answers reference the prompts), then the prompt lists, then the client.
  await prisma.run.deleteMany({ where: { clientId: SAMPLE_CLIENT_ID } });
  await prisma.promptSet.deleteMany({ where: { clientId: SAMPLE_CLIENT_ID } });
  await prisma.client.deleteMany({ where: { id: SAMPLE_CLIENT_ID } });

  await prisma.client.create({
    data: {
      id: SAMPLE_CLIENT_ID,
      name: CLIENT_NAME,
      domain: CLIENT_DOMAIN,
      schedule: "MANUAL", // never picked up by a cron job
      otherNames: [NAME_IN_ANSWERS],
      createdAt: BENCHMARK_DATE,
    },
  });
  const clientBrandId = "smp-brand-client";
  await prisma.brand.create({ data: { id: clientBrandId, clientId: SAMPLE_CLIENT_ID, name: CLIENT_NAME, isClientBrand: true } });
  const brandId = new Map(COMPETITORS.map((c) => [c.name, `smp-brand-${slug(c.name)}`]));
  await prisma.brand.createMany({ data: COMPETITORS.map((c) => ({ id: brandId.get(c.name)!, clientId: SAMPLE_CLIENT_ID, name: c.name })) });

  const runs: Prisma.RunCreateManyInput[] = [];
  const sets: Prisma.PromptSetCreateManyInput[] = [];
  const prompts: Prisma.PromptCreateManyInput[] = [];
  const answers: Prisma.RawResponseCreateManyInput[] = [];
  const parsed: Prisma.ParsedResultCreateManyInput[] = [];
  const mentions: Prisma.MentionCreateManyInput[] = [];
  const citations: Prisma.CitationCreateManyInput[] = [];

  let previous = new Set<string>(); // the answers that named the client last time
  const summary: string[] = [];
  const cited: { prompt: number; run: number; domains: Set<string> }[] = []; // for the checks at the end
  const lastNamed = new Map<string, number>(); // answers naming each brand in the latest Live Search
  const byPlatform = new Map<string, { year: number; last: number }>(); // answers naming the client

  for (let t = 0; t < RUN_DATES.length; t++) {
    const started = RUN_DATES[t];
    const iso = started.toISOString();
    const runId = `smp-run-${String(t).padStart(2, "0")}`;
    const setId = `smp-set-${String(t).padStart(2, "0")}`;
    sets.push({ id: setId, clientId: SAMPLE_CLIENT_ID, label: `${CLIENT_NAME} — scheduled (live search) ${iso}`, createdAt: started });
    runs.push({
      id: runId,
      clientId: SAMPLE_CLIENT_ID,
      promptSetId: setId,
      status: "COMPLETE",
      triggeredBy: "cron",
      startedAt: started,
      completedAt: new Date(started.getTime() + between(32, 44) * 60_000),
    });
    const promptIds = PROMPTS.map((p, i) => {
      const id = `smp-prompt-${String(t).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
      prompts.push({ id, promptSetId: setId, category: p.category, text: p.text, position: i + 1 });
      return id;
    });

    // Which answers name the client this time: the visibility target, given to the prompts and
    // platforms it suits best, and mostly to the ones that named it last time.
    const target = clamp(curve(CLIENT_VISIBILITY, t) + gauss() * 0.8, 1, 95);
    const cells = PROMPTS.flatMap((_, pi) => PLATFORMS.map((pl) => ({ pi, pl })));
    const want = Math.round((target / 100) * cells.length);
    const scored = cells
      .map((c) => {
        const key = `${c.pi}|${c.pl.key}`;
        return { ...c, key, score: promptWeight[c.pi] * c.pl.factor * (previous.has(key) ? 1.35 : 1) * between(0.5, 1.5) };
      })
      .sort((a, b) => b.score - a.score);
    const named = new Set(scored.slice(0, want).map((c) => c.key));
    previous = named;

    // Where the client sits in a list: from about 5th in January to between 2nd and 3rd in December.
    const meanRank = lerp(5.4, 2.5, t) + (DIP_RUNS.has(t) ? 0.8 : 0);
    // How often an answer that names the client links one of its own pages.
    const ownChance = lerp(0.7, 0.9, t) - (DIP_RUNS.has(t) ? 0.06 : 0);

    let namedCount = 0;
    for (const { pi, pl } of cells) {
      const prompt = PROMPTS[pi];
      const key = `${pi}|${pl.key}`;
      const id = `smp-rr-${String(t).padStart(2, "0")}-${String(pi + 1).padStart(2, "0")}-${pl.key.toLowerCase()}`;

      // The other agencies it names, each by its own visibility for the year, ordered by strength.
      const listFactor = { CHATGPT: 1, CLAUDE: 1.05, GEMINI: 0.95, PERPLEXITY: 1.15, GOOGLE_AI_OVERVIEW: 0.9, BING_COPILOT: 1 }[pl.key];
      let others = COMPETITORS.filter((c) => rand() < clamp((lerp(c.from, c.to, t) / 100) * affinityOf(c.name, pi) * listFactor, 0, 0.95)).map((c) => ({
        c,
        order: lerp(c.strength[0], c.strength[1], t) + gauss() * 0.9,
      }));
      const isNamed = named.has(key);
      const minOthers = isNamed ? 2 : 3;
      while (others.length < minOthers) {
        const extra = pick(COMPETITORS.slice(6));
        if (!others.some((o) => o.c.name === extra.name)) others.push({ c: extra, order: lerp(extra.strength[0], extra.strength[1], t) + gauss() * 0.9 });
      }
      others = others.sort((a, b) => a.order - b.order).slice(0, isNamed ? 6 : 7);
      const listed: Listed[] = others.map((o) => ({ name: o.c.name, isClient: false, blurb: pick(o.c.blurbs) }));

      let rank: number | null = null;
      let sentiment: Sentiment | null = null;
      let ownPage: { url: string; title: string } | null = null;
      if (isNamed) {
        namedCount += 1;
        rank = clamp(Math.round(meanRank + pl.rankShift + gauss() * 1.4), 1, listed.length + 1);
        listed.splice(rank - 1, 0, { name: NAME_IN_ANSWERS, isClient: true, blurb: pick(CLIENT_BLURBS[prompt.svc]) });
        sentiment = rand() < 0.72 ? "POSITIVE" : "NEUTRAL";
        if (rand() < ownChance) ownPage = pick(OWN_PAGES[prompt.svc]);
      }

      const answer = buildAnswer(pl, prompt, listed, ownPage);
      cited.push({ prompt: pi, run: t, domains: new Set(answer.sources.map((s) => s.domain)) });
      const bp = byPlatform.get(pl.key) ?? { year: 0, last: 0 };
      if (isNamed) byPlatform.set(pl.key, { year: bp.year + 1, last: bp.last + (t === RUN_DATES.length - 1 ? 1 : 0) });
      if (t === RUN_DATES.length - 1) for (const b of listed) lastNamed.set(b.isClient ? CLIENT_NAME : b.name, (lastNamed.get(b.isClient ? CLIENT_NAME : b.name) ?? 0) + 1);
      answers.push({
        id,
        runId,
        promptId: promptIds[pi],
        platform: pl.key,
        modelId: pl.model,
        responseText: answer.text,
        createdAt: new Date(started.getTime() + between(1, 30) * 60_000),
        searchQueries: pl.searches
          ? [prompt.text, ...(rand() < 0.6 ? [`${prompt.topic} agency reviews`] : []), ...(rand() < 0.3 ? [`top ${prompt.svc === "full" ? "digital marketing" : prompt.category.toLowerCase()} agencies 2026`] : [])]
          : Prisma.DbNull,
      });
      const parsedId = `${id}-p`;
      parsed.push({
        id: parsedId,
        rawResponseId: id,
        clientBrandMentioned: isNamed,
        clientBrandRank: rank,
        sentiment,
        excerpt: isNamed ? answer.excerpt : null,
        createdAt: new Date(started.getTime() + 35 * 60_000),
      });
      listed.forEach((b, i) =>
        mentions.push({
          id: `${id}-m${i + 1}`,
          parsedResultId: parsedId,
          brandId: b.isClient ? clientBrandId : brandId.get(b.name)!,
          rawLabel: b.name,
          position: i + 1,
          sentiment: b.isClient ? sentiment : null,
        }),
      );
      answer.sources.forEach((s, i) =>
        citations.push({
          id: `${id}-c${i + 1}`,
          rawResponseId: id,
          position: i + 1,
          url: s.url,
          title: s.title,
          domain: s.domain,
          spans: s.spans ?? Prisma.DbNull,
        }),
      );
    }
    summary.push(`${iso.slice(0, 10)}  visibility ${((namedCount / cells.length) * 100).toFixed(1)}%  (target ${target.toFixed(1)})`);
  }

  // The benchmark: the initial analysis, on the four AI platforms only.
  const benchRows: Prisma.BenchmarkPromptResultCreateManyInput[] = [];
  const benchCells = PROMPTS.flatMap((_, pi) => BENCHMARK_PLATFORMS.map((p) => ({ pi, p })));
  const benchNamed = new Set(
    benchCells
      .map((c) => ({ ...c, score: promptWeight[c.pi] * (PLATFORMS.find((x) => x.key === c.p)!.factor) * between(0.6, 1.4) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((c) => `${c.pi}|${c.p}`),
  );
  const benchRanks: number[] = [];
  for (const { pi, p } of benchCells) {
    const found = benchNamed.has(`${pi}|${p}`);
    const position = found ? Math.round(between(5, 8)) : null;
    if (position) benchRanks.push(position);
    benchRows.push({
      id: `smp-bench-${String(pi + 1).padStart(2, "0")}-${p.toLowerCase()}`,
      snapshotId: "smp-bench",
      promptText: PROMPTS[pi].text,
      platform: p,
      position,
      sentiment: found ? 70 : null,
      visibilityPct: found ? 100 : 0,
      brandsNamed: Math.round(between(4, 7)),
    });
  }
  const benchPosition = Math.round((benchRanks.reduce((a, b) => a + b, 0) / benchRanks.length) * 10) / 10;
  await prisma.benchmarkSnapshot.create({
    data: {
      id: "smp-bench",
      clientId: SAMPLE_CLIENT_ID,
      source: "ISA",
      snapshotDate: BENCHMARK_DATE,
      ownVisibilityPct: 6,
      ownPosition: benchPosition,
      ownSentiment: 70,
      ownRank1Count: 0,
      ownTop3Pct: 0,
      ownSiteCitedPct: 2,
      competitors: {
        create: [
          { name: CLIENT_NAME, position: benchPosition, visibilityPct: 6, shareOfVoicePct: 1.4 },
          { name: "Corvanta Digital", position: 2.0, visibilityPct: 61, shareOfVoicePct: 14.8 },
          { name: "Northvane Marketing", position: 2.7, visibilityPct: 47, shareOfVoicePct: 11.2 },
        ],
      },
    },
  });
  await prisma.benchmarkPromptResult.createMany({ data: benchRows });

  const chunked = async <T>(rows: T[], write: (batch: T[]) => Promise<unknown>) => {
    for (let i = 0; i < rows.length; i += 1000) await write(rows.slice(i, i + 1000));
  };
  await prisma.promptSet.createMany({ data: sets });
  await chunked(prompts, (b) => prisma.prompt.createMany({ data: b }));
  await prisma.run.createMany({ data: runs });
  await chunked(answers, (b) => prisma.rawResponse.createMany({ data: b }));
  await chunked(parsed, (b) => prisma.parsedResult.createMany({ data: b }));
  await chunked(mentions, (b) => prisma.mention.createMany({ data: b }));
  await chunked(citations, (b) => prisma.citation.createMany({ data: b }));

  console.log(summary.join("\n"));

  // The check behind the user's request: DigitalMarketing.com's own site is the site cited most,
  // over the year and for most prompts (Citations counts answers citing each site).
  const own = domainOf(CLIENT_DOMAIN);
  const tally = (rows: typeof cited) => {
    const m = new Map<string, number>();
    for (const r of rows) for (const d of r.domains) m.set(d, (m.get(d) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); // as Citations orders them
  };
  const year = tally(cited);
  console.log("Most cited sites (year):", year.slice(0, 5).map(([d, n]) => `${d} ${((n / cited.length) * 100).toFixed(1)}%`).join(", "));
  const led = PROMPTS.filter((_, pi) => {
    const [top, second] = tally(cited.filter((r) => r.prompt === pi));
    if (process.env.SEED_VERBOSE) console.log(`  ${PROMPTS[pi].text.slice(0, 50).padEnd(50)} ${top[0]} ${top[1]}, ${second[0]} ${second[1]}`);
    return top?.[0] === own;
  }).length;
  console.log(`Prompts where Citations lists ${own} first: ${led} of ${PROMPTS.length}`);
  const last = cited.filter((r) => r.run === RUN_DATES.length - 1);
  const named = [...lastNamed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  console.log(
    "Visibility by platform (year / latest):",
    PLATFORMS.map((pl) => `${pl.key} ${(((byPlatform.get(pl.key)?.year ?? 0) / (PROMPTS.length * RUN_DATES.length)) * 100).toFixed(0)}% / ${(((byPlatform.get(pl.key)?.last ?? 0) / PROMPTS.length) * 100).toFixed(0)}%`).join(", "),
  );
  console.log("Brands named most in the latest Live Search:", named.map(([n, c]) => `${n} ${c}`).join(", "));
  console.log(`Latest Live Search citing ${own}: ${((last.filter((r) => r.domains.has(own)).length / last.length) * 100).toFixed(1)}%`);
  console.log(
    `Wrote ${runs.length} Live Searches, ${answers.length} answers, ${mentions.length} brand mentions, ${citations.length} citations, ` +
      `a benchmark with ${benchRows.length} prompt rows (position ${benchPosition}).`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
