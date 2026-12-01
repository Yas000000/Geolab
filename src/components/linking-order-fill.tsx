"use client";

import { useState } from "react";
import type { PreviewResult, Skipped } from "@/lib/linking-order";

// The Linking Order page's two steps: Preview (works out every row, writes nothing),
// then Write (puts exactly what was previewed into the still-blank cells).

const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";
const button =
  "inline-flex items-center rounded-full bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200";

async function post<T>(body: object): Promise<T> {
  const res = await fetch("/api/linking-order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data: T & { error?: string };
  try {
    data = await res.json();
  } catch {
    throw new Error("The portal didn't answer in time. Try again in a minute.");
  }
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
  return data;
}

function SkippedList({ rows }: { rows: Skipped[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-4">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Rows Left Blank ({rows.length})
      </h3>
      <ul className="space-y-0.5 text-sm text-zinc-600 dark:text-zinc-400">
        {rows.map((s) => (
          <li key={`${s.row}-${s.reason}`}>
            Row {s.row} ({s.client}): {s.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LinkingOrderFill({ sheetUrl }: { sheetUrl: string }) {
  const [busy, setBusy] = useState<"preview" | "write" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [written, setWritten] = useState<{ rows: number; cells: number; skipped: Skipped[] } | null>(null);

  async function run(action: "preview" | "write") {
    setError(null);
    setBusy(action);
    try {
      if (action === "preview") {
        setWritten(null);
        setPreview(await post<PreviewResult>({ action: "preview" }));
      } else if (preview) {
        setWritten(await post({ action: "write", proposals: preview.proposals }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={button} onClick={() => run("preview")} disabled={busy !== null}>
          {busy === "preview" ? "Working it out (a minute or two)…" : preview ? "Preview Again" : "Preview Fill"}
        </button>
        {preview && preview.proposals.length > 0 && !written && (
          <button type="button" className={button} onClick={() => run("write")} disabled={busy !== null}>
            {busy === "write"
              ? "Writing…"
              : `Write ${preview.proposals.length} Row${preview.proposals.length === 1 ? "" : "s"} to the Sheet`}
          </button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {written && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          Wrote {written.rows} row{written.rows === 1 ? "" : "s"} ({written.cells} cells).{" "}
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="underline">
            Open the sheet
          </a>{" "}
          to review them.
          <SkippedList rows={written.skipped} />
        </div>
      )}

      {preview && (
        <div className="mt-6">
          <p className="mb-2 text-sm text-zinc-700 dark:text-zinc-300">
            {preview.proposals.length} of {preview.rowsToFill} row{preview.rowsToFill === 1 ? "" : "s"} can be filled.
            {written ? "" : " Nothing has been written yet."}
          </p>
          {preview.proposals.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-sm">
                <thead className={thead}>
                  <tr>
                    <th className="px-3 py-2 font-medium">Row</th>
                    <th className="px-3 py-2 font-medium">Client</th>
                    <th className="px-3 py-2 font-medium">Tier</th>
                    <th className="px-3 py-2 font-medium">Keyword (Anchor)</th>
                    <th className="min-w-[14rem] px-3 py-2 font-medium">Target URL</th>
                    <th className="min-w-[18rem] px-3 py-2 font-medium">Why</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 bg-white dark:divide-zinc-900 dark:bg-zinc-950">
                  {preview.proposals.map((p) => (
                    <tr key={p.row}>
                      <td className="px-3 py-2 align-top tabular-nums text-zinc-500">{p.row}</td>
                      <td className="px-3 py-2 align-top whitespace-nowrap text-zinc-900 dark:text-zinc-100">{p.client}</td>
                      <td className="px-3 py-2 align-top whitespace-nowrap text-zinc-600 dark:text-zinc-400">{p.tier}</td>
                      <td className="px-3 py-2 align-top font-medium text-zinc-900 dark:text-zinc-100">{p.keyword}</td>
                      <td className="px-3 py-2 align-top">
                        <a href={p.url} target="_blank" rel="noreferrer" className="break-all text-blue-700 underline dark:text-blue-400">
                          {p.url}
                        </a>
                        {!p.cells.some((c) => c.field === "url") && (
                          <span className="ml-1 text-xs text-zinc-400"> (already in the sheet)</span>
                        )}
                      </td>
                      <td className="px-3 py-2 align-top text-xs text-zinc-600 dark:text-zinc-400">{p.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SkippedList rows={preview.skipped} />
        </div>
      )}
    </section>
  );
}
