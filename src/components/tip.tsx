"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// A styled hover box in place of the browser's plain title tooltip (look and feel item 10, the
// user's request, 2026-12-09). Drawn on the page body at a fixed position, so a table's scroll
// box can't cut it off; above the element, or below it near the top of the window. Shows after
// a short pause, hides on scroll. Screen readers get the same text inline (sr-only), since a
// hover box is invisible to them.

const PAUSE_MS = 120;
const GAP = 8;
const EDGE = 8;

export function Tip({ tip, children, className = "" }: { tip: React.ReactNode; children: React.ReactNode; className?: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setRect(null);
    setPlace(null);
  }, []);

  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (anchor.current) setRect(anchor.current.getBoundingClientRect());
    }, PAUSE_MS);
  };

  // Once the box is drawn (invisible), measure it and keep it inside the window.
  useLayoutEffect(() => {
    if (!rect || !box.current) return;
    const { width, height } = box.current.getBoundingClientRect();
    const below = rect.top - GAP - height < EDGE;
    const center = rect.left + rect.width / 2;
    const left = Math.min(Math.max(center - width / 2, EDGE), window.innerWidth - width - EDGE);
    const top = below ? rect.bottom + GAP : rect.top - GAP - height;
    setPlace({ left, top, below });
  }, [rect]);

  useEffect(() => {
    if (!rect) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [rect, hide]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  if (tip == null || tip === "") return <>{children}</>;

  return (
    <span
      ref={anchor}
      className={`inline-flex ${className}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {typeof tip === "string" && <span className="sr-only">{` (${tip})`}</span>}
      {rect &&
        createPortal(
          <div
            ref={box}
            role="tooltip"
            aria-hidden="true"
            style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
            className="pointer-events-none fixed z-50 max-w-[min(20rem,calc(100vw-16px))] rounded-lg bg-zinc-900 px-2.5 py-1.5 text-left text-xs leading-snug font-normal tracking-normal normal-case text-white shadow-pop pop-in dark:bg-zinc-100 dark:text-zinc-900"
          >
            {tip}
          </div>,
          document.body,
        )}
    </span>
  );
}
