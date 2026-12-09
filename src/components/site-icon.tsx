"use client";

import { useState } from "react";

// Small icons beside names (look and feel, the user's requests of 2026-12-08 and 2026-12-09):
// - SiteIcon: a client's site icon in the client picker (/api/clients/[id]/icon, team only).
// - DomainIcon: any site the page shows, a cited site or the client's own (/api/site-icon,
//   which client logins may call too). Both are fetched from the site itself, and fall back
//   to the first letter on a gray tile when the site has none or won't give it out.
// - BrandInitial: a competitor brand's initials in a colored circle. Brands are stored by name
//   only, so a guessed icon could put the wrong company's logo in front of a client.

function Letter({ text, size }: { text: string; size: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
      className="inline-flex flex-none items-center justify-center rounded-[5px] bg-zinc-200 font-semibold leading-none text-zinc-600 uppercase dark:bg-zinc-800 dark:text-zinc-300"
    >
      {text.trim().charAt(0) || "?"}
    </span>
  );
}

// An icon that already failed before the page's code started (a page loaded fresh from the
// server: its <img> errors before React is listening) never fires onError, and would show the
// browser's broken-image mark; the ref spots it as soon as React attaches.
function IconImage({ src, size, onError }: { src: string; size: number; onError: () => void }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small same-site icon, nothing for next/image to optimize
    <img
      ref={(el) => {
        if (el && el.complete && el.naturalWidth === 0) onError();
      }}
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={onError}
      style={{ width: size, height: size }}
      className="flex-none rounded-[4px] bg-white object-contain ring-1 ring-zinc-900/5 dark:ring-white/10"
    />
  );
}

export function SiteIcon({ clientId, name, size = 18 }: { clientId: string; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Letter text={name} size={size} />;
  return <IconImage src={`/api/clients/${clientId}/icon`} size={size} onError={() => setFailed(true)} />;
}

/** A site's icon by its domain ("example.com"); large = the home page's best icon (the client header). */
export function DomainIcon({
  domain,
  size = 16,
  large = false,
  letter,
}: {
  domain: string;
  size?: number;
  large?: boolean;
  letter?: string; // the fallback letter's source when not the site's own (a client's name)
}) {
  const [failed, setFailed] = useState(false);
  const host = domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0];
  if (failed || !host) return <Letter text={letter || host || domain} size={size} />;
  return (
    <IconImage
      src={`/api/site-icon?d=${encodeURIComponent(host)}${large ? "&size=large" : ""}`}
      size={size}
      onError={() => setFailed(true)}
    />
  );
}

// Soft tints, none of them the brand red or the green/rose the change chips use.
const TINTS = [
  "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  "bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300",
  "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300",
  "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-500/15 dark:text-fuchsia-300",
  "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300",
  "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-300",
  "bg-stone-200 text-stone-700 dark:bg-stone-500/20 dark:text-stone-300",
];

/** Up to two initials: "Louisville Ladder" -> "LL", "Werner" -> "W", "3M" -> "3". */
function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

/** The same brand always gets the same tint, on every page. */
function tintOf(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return TINTS[h % TINTS.length];
}

export function BrandInitial({ name, size = 20 }: { name: string; size?: number }) {
  const text = initials(name) || "?";
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * (text.length > 1 ? 0.42 : 0.5)) }}
      className={`inline-flex flex-none items-center justify-center rounded-full font-semibold leading-none tracking-tight ${tintOf(name)}`}
    >
      {text}
    </span>
  );
}

/** A site's name with its icon in front (Citations, Outreach Plan). */
export function SiteName({ domain, className = "" }: { domain: string; className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-2 align-middle ${className}`}>
      <DomainIcon domain={domain} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{domain}</span>
    </span>
  );
}

/**
 * A brand's name with its initials in front (GEO Rankings, Competitors), or with the site's icon
 * when the domain is one we know is right (the client's own row).
 */
export function BrandName({ name, domain, className = "" }: { name: string; domain?: string | null; className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-2 align-middle ${className}`}>
      {domain ? <DomainIcon domain={domain} size={18} large /> : <BrandInitial name={name} />}
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}
