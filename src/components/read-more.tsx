"use client";

import { useState } from "react";

/**
 * "Read more" after an explanation's first sentence (the user's request, 2026-12-07: keep the
 * explanation boxes but cut each to one sentence). The rest stays in the page, hidden until
 * opened, and always prints, so a saved PDF keeps the full explanation.
 */
export function ReadMore({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {" "}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="font-medium underline underline-offset-2 hover:no-underline print:hidden"
      >
        {open ? "Show less" : "Read more"}
      </button>
      <div className={open ? "mt-1.5" : "mt-1.5 hidden print:block"}>{children}</div>
    </>
  );
}
