import { redirect } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BarChart3, Link2, TrendingUp } from "lucide-react";
import { getViewer } from "@/lib/viewer";
import { homePath, safeNext } from "@/lib/auth";
import { LoginForm } from "@/components/auth-forms";
import { LoginArt } from "@/components/login-art";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in · GEO Reporting Portal" };

/**
 * The sign-in page (redesigned at the user's request, 2026-12-21: "branding and some imagery"):
 * the Interdependence red panel with the wordmark, a headline and a picture of the six AI
 * platforms (login-art.tsx) beside the form. On a phone the red panel shrinks to a band above
 * the form. The page has no account bar (nobody is signed in), so it runs edge to edge.
 * Copy rules: no em dashes, no Oxford commas.
 */
const POINTS = [
  { icon: BarChart3, text: "Your visibility and rank on six AI platforms" },
  { icon: Link2, text: "The websites AI cites when it answers" },
  { icon: TrendingUp, text: "Your progress since the campaign began" },
];

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const viewer = await getViewer();
  if (viewer) redirect(homePath(viewer));
  const { next } = await searchParams;

  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <BrandPanel />

      <main className="flex flex-1 flex-col bg-white px-6 py-10 sm:px-10 dark:bg-zinc-950">
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand">GEO Reporting Portal</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">Welcome back</h1>
            <p className="mb-8 mt-2 text-sm leading-6 text-zinc-500 dark:text-zinc-400">
              Sign in to see how AI platforms talk about your brand.
            </p>
            <LoginForm next={safeNext(typeof next === "string" ? next : null)} brand />
            <div className="mt-8 border-t border-zinc-100 pt-6 dark:border-zinc-900">
              <Link
                href="/guide"
                className="group inline-flex items-center gap-1.5 text-sm font-medium text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-zinc-50"
              >
                New to the portal? See how it works
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        </div>
        <footer className="mt-10 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-zinc-400 dark:text-zinc-500">
          <span>© {new Date().getFullYear()} Interdependence</span>
          <Link href="/privacy" className="hover:text-zinc-700 hover:underline dark:hover:text-zinc-300">
            Privacy policy
          </Link>
        </footer>
      </main>
    </div>
  );
}

function BrandPanel() {
  return (
    <section className="relative overflow-hidden bg-brand text-white lg:flex lg:w-[56%] lg:flex-col">
      {/* Depth: a soft light top left, a little shade bottom right and a faint dot grid. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgb(255_255_255/0.16),transparent_45%),radial-gradient(circle_at_90%_95%,rgb(0_0_0/0.22),transparent_55%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.16)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
      />

      <div className="relative flex flex-1 flex-col px-6 py-8 sm:px-10 lg:px-14 lg:py-12">
        {/* The wordmark cut out of the logo file (public/brand), white on transparent, so the
            panel's shading runs behind it. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed local brand image, no resizing needed */}
        <img
          src="/brand/interdependence-wordmark-white.png"
          alt="Interdependence"
          width={912}
          height={144}
          className="h-7 w-auto self-start sm:h-8"
        />

        <div className="flex w-full max-w-3xl flex-1 flex-col justify-center pt-8 lg:pt-10">
          <h2 className="max-w-2xl text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-4xl xl:text-5xl">
            See where AI recommends you.
          </h2>
          <p className="mt-4 max-w-xl text-pretty text-base leading-7 text-white/85 lg:text-lg">
            We track how ChatGPT, Claude, Gemini, Perplexity, Google AI Overviews and Bing Copilot answer the questions your
            customers ask, and whether they name you.
          </p>

          <div className="mt-10 hidden items-center gap-10 lg:grid xl:grid-cols-[minmax(0,1fr)_20rem]">
            <ul className="hidden space-y-3 xl:block">
              {POINTS.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm font-medium text-white/90">
                  <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20">
                    <Icon className="h-4 w-4" />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
            <div className="mx-auto w-full max-w-[20rem]">
              <LoginArt />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
