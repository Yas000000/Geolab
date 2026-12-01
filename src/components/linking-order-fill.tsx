"use client";

import { useState } from "react";
import type { PreviewResult, Proposal, ReplaceRequest, Skipped } from "@/lib/linking-order";

// The Linking Order page's steps: Preview (works out every row, writes nothing), Replace on
// any row (its next best option, the user's request 2026-12-01), then Write (puts exactly
// what's shown into the still-blank cells).

const thead = "bg-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400";
const button =
  "inline-flex items-center rounded-full bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200";
const smallButton =
  "inline-flex items-center whitespace-nowrap rounded-full border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900";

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
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [written, setWritten] = useState<{ rows: number; cells: number; skipped: Skipped[] } | null>(null);
  // Replace: what's been replaced away in this preview (pages per client, anchors per row),
  // so pressing Replace again keeps moving down the list. Preview Again starts over.
  const [replacing, setReplacing] = useState<number | null>(null);
  const [rejectedPages, setRejectedPages] = useState<Record<string, string[]>>({});
  const [rejectedAnchors, setRejectedAnchors] = useState<Record<number, string[]>>({});
  const [rowNote, setRowNote] = useState<Record<number, string>>({});

  async function run(action: "preview" | "write") {
    setError(null);
    setBusy(action);
    try {
      if (action === "preview") {
        setWritten(null);
        const result = await post<PreviewResult>({ action: "preview" });
        setPreview(result);
        setProposals(result.proposals);
        setRejectedPages({});
        setRejectedAnchors({});
        setRowNote({});
      } else {
        setWritten(await post({ action: "write", proposals }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function replace(p: Proposal) {
    setReplacing(p.row);
    setRowNote((n) => ({ ...n, [p.row]: "" }));
    const pages = p.fillUrl ? [...(rejectedPages[p.client] ?? []), p.url] : (rejectedPages[p.client] ?? []);
    const anchors = p.fillUrl ? [] : [...(rejectedAnchors[p.row] ?? []), p.keyword];
    const request: ReplaceRequest = {
      row: p.row,
      client: p.client,
      url: p.url,
      keyword: p.keyword,
      fillUrl: p.fillUrl,
      rejectedPages: pages,
      rejectedAnchors: anchors,
      others: proposals.filter((o) => o.client === p.client && o.row !== p.row).map((o) => ({ url: o.url, keyword: o.keyword })),
    };
    try {
      const res = await post<{ proposal: Proposal | null; message?: string }>({ action: "replace", ...request });
      if (res.proposal) {
        const next = res.proposal;
        setProposals((list) => list.map((o) => (o.row === p.row ? next : o)));
        if (p.fillUrl) setRejectedPages((r) => ({ ...r, [p.client]: pages }));
        else setRejectedAnchors((r) => ({ ...r, [p.row]: anchors }));
      } else {
        setRowNote((n) => ({ ...n, [p.row]: res.message ?? "Nothing else to offer for this row." }));
      }
    } catch (e) {
      setRowNote((n) => ({ ...n, [p.row]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setReplacing(null);
    }
  }

  const locked = busy !== null || replacing !== null;
  return (
    <section>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={button} onClick={() => run("preview")} disabled={locked}>
          {busy === "preview" ? "Working it out (a minute or two)…" : preview ? "Preview Again" : "Preview Fill"}
        </button>
        {preview && proposals.length > 0 && !written && (
          <button type="button" className={button} onClick={() => run("write")} disabled={locked}>
            {busy === "write" ? "Writing…" : `Write ${proposals.length} Row${proposals.length === 1 ? "" : "s"} to the Sheet`}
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
            {proposals.length} of {preview.rowsToFill} row{preview.rowsToFill === 1 ? "" : "s"} can be filled.
            {written
              ? ""
              : " Nothing has been written yet. Replace swaps a row for its next best page (or its next anchor, when the Target URL was already in the sheet)."}
          </p>
          {proposals.length > 0 && (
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
                    {!written && <th className="px-3 py-2" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 bg-white dark:divide-zinc-900 dark:bg-zinc-950">
                  {proposals.map((p) => (
                    <tr key={p.row}>
                      <td className="px-3 py-2 align-top tabular-nums text-zinc-500">{p.row}</td>
                      <td className="px-3 py-2 align-top whitespace-nowrap text-zinc-900 dark:text-zinc-100">{p.client}</td>
                      <td className="px-3 py-2 align-top whitespace-nowrap text-zinc-600 dark:text-zinc-400">{p.tier}</td>
                      <td className="px-3 py-2 align-top font-medium text-zinc-900 dark:text-zinc-100">{p.keyword}</td>
                      <td className="px-3 py-2 align-top">
                        <a href={p.url} target="_blank" rel="noreferrer" className="break-all text-blue-700 underline dark:text-blue-400">
                          {p.url}
                        </a>
                        {!p.fillUrl && <span className="ml-1 text-xs text-zinc-400"> (already in the sheet)</span>}
                      </td>
                      <td className="px-3 py-2 align-top text-xs text-zinc-600 dark:text-zinc-400">
                        {p.detail}
                        {rowNote[p.row] && <div className="mt-1 text-amber-700 dark:text-amber-400">{rowNote[p.row]}</div>}
                      </td>
                      {!written && (
                        <td className="px-3 py-2 align-top">
                          <button type="button" className={smallButton} onClick={() => replace(p)} disabled={locked}>
                            {replacing === p.row ? "Replacing…" : "Replace"}
                          </button>
                        </td>
                      )}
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
