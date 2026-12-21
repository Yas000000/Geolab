import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { SAMPLE_CLIENT_ID } from "@/lib/sample-client";
import dashboardHeadline from "./shots/dashboard-headline.png";
import dashboardTrend from "./shots/dashboard-trend.png";
import dashboardPlatforms from "./shots/dashboard-platforms.png";
import dashboardBrands from "./shots/dashboard-brands.png";
import dashboardGrid from "./shots/dashboard-grid.png";
import rankingsStanding from "./shots/rankings-standing.png";
import rankingsTrend from "./shots/rankings-trend.png";
import rankingsPrompts from "./shots/rankings-prompts.png";
import rankingsCompetitors from "./shots/rankings-competitors.png";
import citationsCards from "./shots/citations-cards.png";
import citationsSites from "./shots/citations-sites.png";
import citationsBacking from "./shots/citations-backing.png";
import citationsPrompts from "./shots/citations-prompts.png";

/**
 * The guide (the user's request, 2026-12-21): how the portal works and how to read its figures,
 * for anyone the user sends the link to, client or not. Public by link and kept out of search
 * engines (src/proxy.ts sends X-Robots-Tag; the robots metadata below says the same).
 *
 * The screenshots in ./shots come from the sample client (src/lib/sample-client.ts, written by
 * scripts/seed-sample-client.ts): DigitalMarketing.com with made-up figures and invented
 * competitors. Retake them after changing those screens or the sample data. The figures quoted in
 * the text (8.7% to 51.3%, the May and September dips, the headline figures, 23.4% against 44.0%,
 * the site cited most on 20 of 25 prompts) come from the same sample data, so check them after
 * re-seeding (the seed script prints most of them). Copy rules: no em dashes, no Oxford commas, and
 * never mention when the searches run (the user's request).
 */

export const metadata: Metadata = {
  title: "How it works · GEO Reporting Portal",
  description: "How to read the GEO Reporting Portal's Dashboard, GEO Rankings and Citations screens.",
  robots: { index: false, follow: false },
};

const EXAMPLE = `/clients/${SAMPLE_CLIENT_ID}`;

const SECTIONS = [
  { id: "what-we-track", title: "What we track" },
  { id: "live-and-training", title: "Live Search and Training Search" },
  { id: "why-numbers-move", title: "Why the numbers move" },
  { id: "comparisons", title: "What changes are compared with" },
  { id: "dashboard", title: "Dashboard" },
  { id: "geo-rankings", title: "GEO Rankings" },
  { id: "citations", title: "Citations" },
  { id: "glossary", title: "Glossary" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export default function GuidePage() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-6">
            <p className="mb-2 px-3 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">On this page</p>
            <ol className="space-y-0.5 text-sm">
              {SECTIONS.map((s, i) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="flex gap-2 rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-white hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-50"
                  >
                    <span className="w-4 shrink-0 tabular-nums text-zinc-400">{i + 1}</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
            <Link
              href={`${EXAMPLE}/dashboard`}
              className="mt-5 inline-flex w-full items-center justify-center rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Open the live example
            </Link>
          </div>
        </nav>

        <main className="min-w-0 max-w-5xl">
          <Intro />
          <WhatWeTrack />
          <LiveAndTraining />
          <WhyNumbersMove />
          <Comparisons />
          <Dashboard />
          <GeoRankings />
          <Citations />
          <Glossary />
          <Closing />
        </main>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------------

function Section({ id, children, lead }: { id: SectionId; children: ReactNode; lead?: ReactNode }) {
  const index = SECTIONS.findIndex((s) => s.id === id);
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 border-t border-zinc-200 pt-10 mt-12 dark:border-zinc-800">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand">Part {index + 1}</p>
      <h2 id={`${id}-title`} className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
        {SECTIONS[index].title}
      </h2>
      {lead && <div className="mt-3 max-w-3xl text-base leading-7 text-zinc-700 dark:text-zinc-300">{lead}</div>}
      <div className="mt-6 space-y-8">{children}</div>
    </section>
  );
}

function Prose({ children }: { children: ReactNode }) {
  return <div className="max-w-3xl space-y-3 text-[15px] leading-7 text-zinc-700 dark:text-zinc-300">{children}</div>;
}

/** A screenshot from the live example, with a link to the screen it came from. */
function Shot({ src, alt, screen, label }: { src: StaticImageData; alt: string; screen: "dashboard" | "rankings" | "citations"; label: string }) {
  return (
    <figure className="card overflow-hidden">
      <div className="bg-canvas p-2 sm:p-3 dark:bg-zinc-900">
        {/* Tap or click for the full-size picture: on a phone the screenshot is small. */}
        <a href={src.src} target="_blank" rel="noopener" aria-label={`${alt} (full size)`} className="block cursor-zoom-in">
          <Image src={src} alt={alt} sizes="(min-width: 1280px) 1000px, 100vw" className="h-auto w-full rounded-md" />
        </a>
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-zinc-100 px-4 py-2.5 text-xs text-zinc-500 dark:border-zinc-900 dark:text-zinc-400">
        <span>From the live example. The figures are made up.</span>
        <Link href={`${EXAMPLE}/${screen}`} className="font-medium text-zinc-800 underline underline-offset-2 hover:text-zinc-950 dark:text-zinc-200">
          See it on {label}
        </Link>
      </figcaption>
    </figure>
  );
}

/** Named items explained under a screenshot. */
function Terms({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid max-w-4xl gap-x-8 gap-y-4 sm:grid-cols-2">
      {items.map(([term, text]) => (
        <div key={term}>
          <dt className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">{term}</dt>
          <dd className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card p-5">
      <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">{title}</h3>
      <div className="mt-2 space-y-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{children}</div>
    </div>
  );
}

function Callout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="max-w-3xl rounded-xl border border-blue-100 bg-blue-50 px-5 py-4 text-sm leading-6 text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-100">
      <p className="font-semibold">{title}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="max-w-3xl space-y-2 text-[15px] leading-7 text-zinc-700 dark:text-zinc-300">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span aria-hidden="true" className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------
// The parts
// ---------------------------------------------------------------------------------------------

function Intro() {
  return (
    <header className="card-raised overflow-hidden">
      <div aria-hidden="true" className="h-1 bg-brand" />
      <div className="px-6 py-8 sm:px-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand">GEO Reporting Portal guide</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 sm:text-4xl dark:text-zinc-50">
          How to read your AI visibility reports
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-zinc-700 dark:text-zinc-300">
          We track how often AI platforms recommend your company when people ask the questions your customers ask. This
          guide walks through the portal&apos;s three main screens, explains what each number means and shows how to read
          the normal ups and downs.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href={`${EXAMPLE}/dashboard`}
            className="inline-flex items-center rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
          >
            Open the live example
          </Link>
          <a
            href="#glossary"
            className="inline-flex items-center rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            Go to the glossary
          </a>
        </div>
        <div className="mt-6 flex max-w-3xl gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="h-fit shrink-0 rounded bg-amber-200 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-900 dark:bg-amber-800 dark:text-amber-100">
            Sample data
          </span>
          <span>
            The screenshots and the live example use DigitalMarketing.com with made-up figures and invented competitors.
            They show how the portal works, not real results.
          </span>
        </div>
      </div>
    </header>
  );
}

function WhatWeTrack() {
  return (
    <Section
      id="what-we-track"
      lead={
        <p>
          We ask AI platforms the questions your potential customers ask when they&apos;re ready to choose a company, such
          as &ldquo;best SEO agency for mid-size B2B companies&rdquo;. We call these questions prompts. Prompts don&apos;t
          include your company&apos;s name, so you only show up when the AI recommends you on its own.
        </p>
      }
    >
      <Prose>
        <p>
          Every prompt goes to six platforms: ChatGPT, Claude, Gemini, Perplexity, Google AI Overviews and Bing Copilot.
          For every answer we record:
        </p>
      </Prose>
      <Bullets
        items={[
          "whether it names you or links to your site",
          "where you appear in its list of companies (your position)",
          "which other companies it names",
          "which websites it uses as sources",
        ]}
      />
      <Prose>
        <p>
          One full round of prompts on every platform is a Live Search. The example tracks 25 prompts, so each of its Live
          Searches collects 150 answers.
        </p>
      </Prose>
    </Section>
  );
}

function LiveAndTraining() {
  return (
    <Section
      id="live-and-training"
      lead={<p>AI platforms can answer in two ways, and we measure both. They tell you different things.</p>}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Live Search">
          <p>
            The AI searches the web before it answers, the way most people use these tools today. The answer reflects what
            the web says right now: your site, directories, review sites, forums and press coverage.
          </p>
          <p>
            Live Search answers list their sources, which is where the Citations screen gets its data. The Dashboard, GEO
            Rankings and Citations screens in this guide all show Live Search.
          </p>
        </Panel>
        <Panel title="Training Search">
          <p>
            The AI answers from what it learned when it was built, without searching. It shows what the model already
            knows about your company.
          </p>
          <p>
            It changes slowly, mostly when a new model version comes out, so it&apos;s a long-term view of your reputation
            rather than a measure of recent work. Training Search answers have no sources. Perplexity, AI Overviews and
            Copilot always search the web, so they&apos;re only part of Live Search.
          </p>
        </Panel>
      </div>
    </Section>
  );
}

function WhyNumbersMove() {
  return (
    <Section
      id="why-numbers-move"
      lead={
        <p>
          AI answers aren&apos;t fixed. Ask the same question twice, a minute apart, and you can get a different list of
          companies in a different order. Nothing about your company changed; the AI simply put the answer together
          differently. The platforms also update their models and their search results all the time.
        </p>
      }
    >
      <Prose>
        <p>So when you read the figures:</p>
      </Prose>
      <Bullets
        items={[
          "Look at the trend across several Live Searches, not at any single one.",
          "Expect a few points of movement up or down from one Live Search to the next. A single rise isn't a win and a single fall isn't a loss.",
          "A change that holds for several Live Searches in a row is a real change.",
          "One prompt's figures move the most. A prompt gets six answers in each Live Search, so a single answer changing moves that prompt's visibility by about 17 points.",
        ]}
      />
      <Callout title="In the example">
        Visibility fell from 22.0% to 18.0% in mid May and from 40.0% to 34.0% in mid September. Both times it recovered
        within a month, and the year ended at 51.3%, up from 8.7% at the first Live Search. The dips were normal
        variation inside a strong upward trend.
      </Callout>
      <Shot
        src={dashboardTrend}
        alt="Visibility over time: DigitalMarketing.com rising from under 10% to 51% over the year, with dips in May and September, next to three competitors"
        screen="dashboard"
        label="the Dashboard"
      />
    </Section>
  );
}

function Comparisons() {
  return (
    <Section
      id="comparisons"
      lead={
        <p>
          Most figures show a change, such as &ldquo;▲ 45.3 pts since start&rdquo;. The start is one of two snapshots.
        </p>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Benchmark">
          <p>
            The analysis we ran before the work began, usually your Initial Site Analysis. It shows where you stood
            before anything changed, so it&apos;s the starting point whenever it measured the figure.
          </p>
          <p>
            In the example, the benchmark is from December 10, 2025 and covered ChatGPT, Claude, Gemini and Perplexity.
          </p>
        </Panel>
        <Panel title="First crawl">
          <p>
            The first Live Search the portal ran for you. Anything the benchmark didn&apos;t measure starts here, and so
            does everything for a client without a benchmark.
          </p>
          <p>
            In the example, AI Overviews and Copilot weren&apos;t part of the benchmark, so their changes start at the
            first Live Search on January 1, 2026.
          </p>
        </Panel>
      </div>
      <Prose>
        <p>
          A benchmark or first crawl is a single set of answers, so it carries the same ups and downs as any other Live
          Search. If the AI happened to treat you unusually well or badly that day, early changes can look bigger or
          smaller than they really are. The trend over several months is the more reliable guide.
        </p>
        <p>
          Changes in percentages are shown in points (pts, or pp in tables): going from 6.0% to 51.3% is a rise of
          45.3 points. Average position changes in places: going from 6.8 to 2.3 is 4.5 places better. The date picker on GEO
          Rankings can also compare one period with another.
        </p>
      </Prose>
    </Section>
  );
}

function Dashboard() {
  return (
    <Section
      id="dashboard"
      lead={
        <p>
          The Dashboard is the one-page summary. Its figures come from the latest Live Search, and each one shows the
          change since the start.
        </p>
      }
    >
      <Shot
        src={dashboardHeadline}
        alt="The Dashboard's headline figures: Your rank #1, Visibility 51.3%, Top 3 46.0%, Citing your site 44.0% and Average position 2.3"
        screen="dashboard"
        label="the Dashboard"
      />
      <Terms
        items={[
          ["Your rank", "Where you stand among every company the answers name, ranked by how often each one is named. #1 means AI names you more often than any competitor."],
          ["Visibility", "The share of answers that name you or link to your site. This is the main measure of how often AI recommends you."],
          ["Top 3", "The share of all answers that list you among the first three companies."],
          ["Citing your site", "The share of answers that use one of your web pages as a source."],
          [
            "Average position",
            "Where you appear in an answer's list when you're named. 1 is first, so lower is better. The bar underneath places it between #1 and #10, with the top 3 in green.",
          ],
        ]}
      />
      <Terms
        items={[
          [
            "Visibility over time",
            "Your visibility at every Live Search, next to the three competitors named most right now. The diamond on the left is your start. This chart and Share of voice are in the screenshot in Part 3.",
          ],
          [
            "Share of voice",
            "Your share of all the times any company is named. If the answers name companies 200 times and 30 of those are you, your share of voice is 15%.",
          ],
        ]}
      />
      <Shot
        src={dashboardPlatforms}
        alt="By AI platform, Where you rank and What backs your mentions, platform by platform"
        screen="dashboard"
        label="the Dashboard"
      />
      <Terms
        items={[
          [
            "By AI platform",
            "Visibility, Top 3 and Citing your site on each platform. It's normal to do well on one platform and less well on another, because each one searches and chooses differently.",
          ],
          ["Where you rank", "For each platform, how many of the prompts list you #1, #2 or #3, lower down or not at all."],
          [
            "What backs your mentions",
            "When an answer names you, the source it gives for that claim: your own page, only other sites or nothing. ChatGPT, Claude and Gemini mark which source supports each claim. Perplexity, AI Overviews and Copilot don't, so they aren't counted here.",
          ],
        ]}
      />
      <Shot
        src={dashboardBrands}
        alt="Brands named most and Sites AI cites most"
        screen="dashboard"
        label="the Dashboard"
      />
      <Terms
        items={[
          ["Brands named most", "Every company the answers name, by the share of answers that name it. You're highlighted."],
          [
            "Sites AI cites most",
            "The websites the answers use as sources. Directories, review sites, forums and publications usually lead this list. They're the sites AI reads to decide who to recommend for your prompts.",
          ],
        ]}
      />
      <Shot
        src={dashboardGrid}
        alt="Every prompt, every platform: one colored square per answer"
        screen="dashboard"
        label="the Dashboard"
      />
      <Terms
        items={[
          [
            "Every prompt, every platform",
            "One square per answer in the latest Live Search: a row for each platform and a column for each prompt. Dark green is #1, green is #2 or #3, light green is lower down and gray means not named. Hover over a square to see its prompt.",
          ],
        ]}
      />
    </Section>
  );
}

function GeoRankings() {
  return (
    <Section
      id="geo-rankings"
      lead={<p>GEO Rankings shows where you rank for every prompt on every platform, and how that has changed.</p>}
    >
      <Shot
        src={rankingsStanding}
        alt="GEO Rankings: the platform and date pickers above Where you stand"
        screen="rankings"
        label="GEO Rankings"
      />
      <Terms
        items={[
          ["Platform picker", "Pick a platform to see only its answers, or All for every platform. Every figure on the page follows it."],
          ["Date picker", "Pick the period to show. All Time covers everything since tracking began."],
          [
            "Where you stand",
            "The headline figures from the latest Live Search, as on the Dashboard, plus share of voice. \"How these are worked out\" under the figures explains each one.",
          ],
        ]}
      />
      <Shot
        src={rankingsTrend}
        alt="Visibility over time for every brand, with the most named brands listed beside the chart"
        screen="rankings"
        label="GEO Rankings"
      />
      <Terms
        items={[
          [
            "Visibility over time",
            "Each brand's visibility at every Live Search. Untick Show competitors to see only your line. Hover over the chart for each Live Search's figures.",
          ],
          ["Most named brands", "The brands named most in the latest Live Search, with their visibility and share of voice."],
        ]}
      />
      <Shot
        src={rankingsPrompts}
        alt="Prompt rankings: your position for each prompt on each platform, with the change since the start"
        screen="rankings"
        label="GEO Rankings"
      />
      <Terms
        items={[
          [
            "Prompt rankings",
            "Every prompt, grouped by topic, with your position on each platform in the latest Live Search. A dash means that platform's answer didn't name you.",
          ],
          [
            "The small colored figures",
            "Changes since the start. A green ▲ means you moved up that many places and a red ▼ means you moved down. Visibility, Top-3 rate and Share of voice are for that prompt across all platforms.",
          ],
          [
            "How position is counted",
            "Your place among the companies an answer names. If an answer lists five agencies and you're third, you're #3 for that answer. An answer that links to your site without naming you counts as #1.",
          ],
        ]}
      />
      <Shot
        src={rankingsCompetitors}
        alt="Competitors: each brand's rank at every Live Search, with DigitalMarketing.com climbing from outside the top 10 to #1"
        screen="rankings"
        label="GEO Rankings"
      />
      <Terms
        items={[
          [
            "Competitors",
            "Each brand's rank at every Live Search, by how often it's named. In the example, DigitalMarketing.com climbs from outside the top 10 in January to #1 in October and holds it to the end of the year.",
          ],
          [
            "Competitor table",
            "Below the chart: each brand's average position, visibility and share of voice for the whole period, and where you and your main competitors stood in the benchmark.",
          ],
        ]}
      />
    </Section>
  );
}

function Citations() {
  return (
    <Section
      id="citations"
      lead={
        <p>
          Citations shows which websites AI answers rely on, and how often they rely on yours. Citations come from Live
          Search only, because Training Search answers have no sources.
        </p>
      }
    >
      <Shot
        src={citationsCards}
        alt="Answers citing your site, Answers with sources and Sites cited for the whole period"
        screen="citations"
        label="Citations"
      />
      <Callout title="Why these cards differ from the headline">
        These cards count every answer in the period you pick, while the headline above them counts the latest Live Search
        only. When you&apos;ve been improving, the period figure is lower. In the example, 23.4% of all answers this year
        cited DigitalMarketing.com, against 44.0% in the latest Live Search.
      </Callout>
      <Shot
        src={citationsSites}
        alt="Most cited sites, with the number of answers citing each one on every platform"
        screen="citations"
        label="Citations"
      />
      <Terms
        items={[
          ["Most cited sites", "Every website the answers use as a source, with how many answers cited it on each platform. Your own site is highlighted. In the example, DigitalMarketing.com is the site AI cites most, ahead of every directory."],
          ["Your cited pages", "Which of your pages AI uses and how often. These are the pages doing the work for you."],
        ]}
      />
      <Shot
        src={citationsBacking}
        alt="What backs your mentions: your site, third-party only or nothing linked, platform by platform"
        screen="citations"
        label="Citations"
      />
      <Terms
        items={[
          [
            "What backs your mentions",
            "When an answer names you, whether it backs that up with your own page, only third-party pages or nothing. Below the table, the pages behind your mentions are listed one by one.",
          ],
          ["Most cited pages", "The individual pages cited most, across every site."],
        ]}
      />
      <Shot
        src={citationsPrompts}
        alt="Citations by prompt: how many answers cited your site and the three sites cited most"
        screen="citations"
        label="Citations"
      />
      <Terms
        items={[
          [
            "Citations by prompt",
            "For each prompt, how many answers cited your site and the three sites cited most. It shows which sites matter most for each question. In the example, DigitalMarketing.com's own site comes first for 20 of the 25 prompts.",
          ],
        ]}
      />
    </Section>
  );
}

const GLOSSARY: [string, string][] = [
  ["Prompt", "A question we ask the AI platforms, written the way a potential customer would ask it."],
  ["Answer", "One platform's reply to one prompt."],
  ["Platform", "One of the six AI services we track: ChatGPT, Claude, Gemini, Perplexity, Google AI Overviews and Bing Copilot."],
  ["Live Search", "A full round of prompts on every platform, with the AI searching the web before it answers."],
  ["Training Search", "The same prompts answered from what the AI learned in training, with no web search."],
  ["Crawl", "Another name for one Live Search or Training Search, used on some screens."],
  ["Mention", "An answer that names you or links to your site."],
  ["Visibility", "The share of answers that mention you."],
  ["Top 3", "The share of answers that list you among the first three companies."],
  ["Position", "Your place in an answer's list of companies. 1 is first, so lower is better."],
  ["Average position", "Your average place in the answers that name you."],
  ["Share of voice", "Your share of all the times any company is named."],
  ["Citation", "A web page an answer uses as a source."],
  ["Citing your site", "The share of answers that use one of your pages as a source."],
  ["Benchmark", "The analysis we ran before the work began, used as the starting point."],
  ["First crawl", "The first Live Search, used as the starting point for anything the benchmark didn't measure."],
  ["Points (pts or pp)", "The difference between two percentages. Going from 20% to 35% is a rise of 15 points."],
];

function Glossary() {
  return (
    <Section id="glossary">
      <dl className="card divide-y divide-zinc-100 dark:divide-zinc-900">
        {GLOSSARY.map(([term, text]) => (
          <div key={term} className="grid gap-1 px-5 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">{term}</dt>
            <dd className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">{text}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Closing() {
  return (
    <div className="card-raised mt-12 flex flex-wrap items-center justify-between gap-4 px-6 py-6">
      <div className="max-w-2xl">
        <p className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">See it for yourself</p>
        <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Click around the live example: switch platforms, change the dates and hover over the charts. It&apos;s read-only,
          so nothing you do there changes anything. For questions about your own figures, ask your Interdependence team.
        </p>
      </div>
      <Link
        href={`${EXAMPLE}/dashboard`}
        className="inline-flex items-center rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
      >
        Open the live example
      </Link>
    </div>
  );
}
