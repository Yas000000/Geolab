"use client";

import { useState } from "react";

// A client's site icon (the user's request, 2026-12-08, item 3: icons in the client picker),
// served by /api/clients/[id]/icon from the client's own website; the first letter of its name
// on a gray tile when the site has none or won't give it out.

export function SiteIcon({ clientId, name, size = 18 }: { clientId: string; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };
  if (failed) {
    return (
      <span
        aria-hidden="true"
        style={{ ...box, fontSize: Math.round(size * 0.55) }}
        className="inline-flex flex-none items-center justify-center rounded-[5px] bg-zinc-200 font-semibold leading-none text-zinc-600 uppercase dark:bg-zinc-800 dark:text-zinc-300"
      >
        {name.trim().charAt(0) || "?"}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small same-site icon, nothing for next/image to optimize
    <img
      src={`/api/clients/${clientId}/icon`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      style={box}
      className="flex-none rounded-[5px] bg-white object-contain ring-1 ring-zinc-900/5 dark:ring-white/10"
    />
  );
}
