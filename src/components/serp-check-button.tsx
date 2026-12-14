"use client";

import { useState } from "react";

/**
 * The Google & Bing tab's Check now button (team only). A check costs SerpApi searches from the
 * monthly plan, so the first click says how many and asks again before starting.
 */
export function SerpCheckButton({
  clientId,
  asks,
  searches,
  disabledReason,
}: {
  clientId: string;
  asks: number;
  searches: number;
  disabledReason: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    setRunning(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/serp-check`, { method: "POST" });
      let data: { error?: string } = {};
      try {
        data = await res.json();
      } catch {
        setError("The check didn't answer in time. It may still finish: reload this page in a few minutes.");
        setRunning(false);
        return;
      }
      if (!res.ok) {
        setError(data.error ?? "The check failed.");
        setRunning(false);
        return;
      }
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setRunning(false);
    }
  }

  const button =
    "inline-flex items-center rounded-full px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {!confirming ? (
        <button
          type="button"
          disabled={!!disabledReason || asks === 0}
          title={disabledReason ?? undefined}
          onClick={() => setConfirming(true)}
          className={`${button} bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200`}
        >
          Check now
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-zinc-600 dark:text-zinc-400">
            {running
              ? `Checking ${asks} ${asks === 1 ? "prompt" : "prompts"} on Google and Bing. This usually takes 2 to 6 minutes.`
              : `Uses about ${searches.toLocaleString()} SerpApi searches of the plan's 5,000 a month.`}
          </span>
          {!running && (
            <>
              <button
                type="button"
                onClick={run}
                className={`${button} bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200`}
              >
                Check {asks} {asks === 1 ? "prompt" : "prompts"}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className={`${button} border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900`}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      )}
      {disabledReason && <p className="text-xs text-zinc-500 dark:text-zinc-400">{disabledReason}</p>}
      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
