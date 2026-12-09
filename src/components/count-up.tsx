"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

// "Where you stand" numbers count up from 0 once (look and feel item 9, the user's request,
// 2026-12-09): the first time a client's figures appear in a browser tab's session, when the
// page arrives from inside the portal (a click from Clients or Performance). A page loaded
// fresh from the server already shows its numbers before the code that would animate them
// runs, so there they stay as they are: counting would mean blanking a number the reader can
// already see. Never when the computer is set to reduce motion, and print shows the figure.

const DURATION_MS = 700;
const noSubscribe = () => () => {};

function wantsMotion(onceKey: string): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    return window.sessionStorage.getItem(onceKey) == null;
  } catch {
    return true;
  }
}

export function CountUp({ value, decimals = 1, suffix = "", onceKey }: { value: number; decimals?: number; suffix?: string; onceKey: string }) {
  // true only when this first renders in the browser (not the server render, not hydration).
  const renderedInBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [animate] = useState(() => renderedInBrowser && wantsMotion(`count-up:${onceKey}`));
  const [shown, setShown] = useState(animate ? 0 : value);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(`count-up:${onceKey}`, "1");
    } catch {
      // private windows can refuse storage; the numbers just count again next time
    }
  }, [onceKey]);

  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / DURATION_MS);
      setShown(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animate, value]);

  return <>{`${(animate ? shown : value).toFixed(decimals)}${suffix}`}</>;
}
