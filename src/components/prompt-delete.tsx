"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";

/**
 * GEO Rankings > delete prompts (team only, 2026-12-14). Wrap the Prompt Rankings
 * tables in <PromptDeleteProvider>; each <PromptPick> is a checkbox beside its prompt.
 * Without the provider (a client login) PromptPick renders nothing. Ticked prompts are
 * keyed like Rankings groups them (trimmed, lower case), so ticking one in a location's
 * tab ticks it in the others too. Deleting removes them for good: see deletePrompts.
 */

const key = (text: string) => text.trim().toLowerCase();

const PromptPicks = createContext<{ picked: Map<string, string>; toggle: (text: string) => void } | null>(null);

const BTN_SECONDARY =
  "inline-flex items-center rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900";
const BTN_DANGER =
  "inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-red-700 dark:hover:bg-red-600";

export function PromptPick({ text }: { text: string }) {
  const ctx = useContext(PromptPicks);
  if (!ctx) return null;
  return (
    <input
      type="checkbox"
      checked={ctx.picked.has(key(text))}
      onChange={() => ctx.toggle(text)}
      aria-label={`Select to delete: ${text}`}
      title="Select to delete"
      className="mt-0.5 size-4 shrink-0 cursor-pointer accent-red-600"
    />
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function PromptDeleteProvider({
  clientId,
  clientName,
  hasLocations,
  children,
}: {
  clientId: string;
  clientName: string;
  hasLocations: boolean;
  children: ReactNode;
}) {
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (text: string) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(key(text))) next.delete(key(text));
      else next.set(key(text), text);
      return next;
    });

  useEffect(() => {
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setConfirming(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, busy]);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/clients/${clientId}/prompts`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: [...picked.values()] }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? `Couldn't delete them (error ${res.status}).`);
        setBusy(false);
        return;
      }
      window.location.reload();
    } catch {
      setError("Couldn't reach the server. Try again.");
      setBusy(false);
    }
  }

  const count = picked.size;
  return (
    <PromptPicks.Provider value={{ picked, toggle }}>
      {children}

      {count > 0 && !confirming && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-full border border-zinc-200 bg-white py-2 pr-2 pl-5 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
            <span className="text-sm text-zinc-700 dark:text-zinc-300">{plural(count, "prompt")} selected</span>
            <button type="button" onClick={() => setPicked(new Map())} className={`${BTN_SECONDARY} px-3 py-1.5`}>
              Clear
            </button>
            <button type="button" onClick={() => setConfirming(true)} className={`${BTN_DANGER} px-3 py-1.5`}>
              <Trash2 className="size-4" aria-hidden="true" />
              Delete {count === 1 ? "prompt" : "prompts"}
            </button>
          </div>
        </div>
      )}

      {confirming && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !busy && setConfirming(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="prompt-delete-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
          >
            <h2 id="prompt-delete-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Delete {plural(count, "prompt")} from {clientName}?
            </h2>
            <ul className="mt-3 max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-zinc-700 dark:text-zinc-300">
              {[...picked.values()].map((t) => (
                <li key={key(t)}>{t}</li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
              {count === 1 ? "It comes" : "They come"} off the tracked list in Settings{hasLocations ? " for every location" : ""}, and
              every answer recorded for {count === 1 ? "it" : "them"} in past Live Searches and Google &amp; Bing checks is deleted, so every page works out its
              figures again without {count === 1 ? "it" : "them"}, past ones included. Saved reports stay as they were. This
              can&apos;t be undone.
            </p>
            {error && (
              <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
                {error}
              </p>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={BTN_SECONDARY}>
                Cancel
              </button>
              <button type="button" onClick={remove} disabled={busy} className={BTN_DANGER}>
                <Trash2 className="size-4" aria-hidden="true" />
                {busy ? "Deleting…" : `Delete ${count === 1 ? "it" : plural(count, "prompt")} for good`}
              </button>
            </div>
          </div>
        </div>
      )}
    </PromptPicks.Provider>
  );
}
