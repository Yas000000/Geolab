"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { loadAnswer } from "@/lib/answer-actions";
import type { AnswerDetail } from "@/lib/answer-detail";

// The answer viewer (the user's request, 2026-12-07, item 3 of the GUI plan): click a rank or a
// prompt in Prompt Rankings and a panel slides in with the full AI answer, the client's names
// and domain highlighted, the brands it names in order and the sources it cites, with a tab per
// AI tool. Answers load through a server function (src/lib/answer-actions.ts) and are kept for
// the visit. Client-facing copy: no em dashes, no Oxford commas.

export interface AnswerRef {
  platform: string;
  label: string;
  id: string | null; // null = that AI tool gave no answer to this prompt
  rank: number | null; // the client's rank in it; null = not named
}

export interface OpenRequest {
  prompt: string;
  where: string | null; // the location, when the client has several
  date: string | null; // "Dec 1"
  answers: AnswerRef[];
  platform: string; // the tab to open on
}

type Loaded = AnswerDetail | { error: string };

const Ctx = createContext<((req: OpenRequest) => void) | null>(null);

export function AnswerViewerProvider({ children }: { children: React.ReactNode }) {
  const [req, setReq] = useState<OpenRequest | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback((r: OpenRequest) => {
    opener.current = document.activeElement as HTMLElement | null;
    setReq(r);
  }, []);
  const close = useCallback(() => {
    setReq(null);
    opener.current?.focus();
  }, []);
  return (
    <Ctx.Provider value={open}>
      {children}
      {req && <AnswerDrawer req={req} onClose={close} />}
    </Ctx.Provider>
  );
}

/** A button that opens the viewer (a rank cell, a prompt). Plain text when there's no answer to open. */
export function AnswerButton({
  request,
  title,
  className = "",
  children,
}: {
  request: OpenRequest;
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  const open = useContext(Ctx);
  const target = request.answers.find((a) => a.platform === request.platform);
  if (!open || !target?.id) return <>{children}</>;
  return (
    <button
      type="button"
      title={title}
      onClick={() => open(request)}
      className={`cursor-pointer rounded decoration-dotted underline-offset-2 hover:bg-zinc-100 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 dark:hover:bg-zinc-800 ${className}`}
    >
      {children}
    </button>
  );
}

// ── Highlighting the client in the answer ──────────────────────────────────

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where the answer names the client: its names as whole words (same capitals under exact matching), its domain anywhere. */
function clientRanges(text: string, h: AnswerDetail["highlight"]): [number, number][] {
  const found: [number, number][] = [];
  const names = [...h.names].sort((a, b) => b.length - a.length);
  if (names.length) {
    const re = new RegExp(names.map((n) => `(?<![\\p{L}\\p{N}_])${escapeRegExp(n)}(?![\\p{L}\\p{N}_])`).join("|"), h.exact ? "gu" : "giu");
    for (const m of text.matchAll(re)) found.push([m.index, m.index + m[0].length]);
  }
  if (h.domain) {
    const re = new RegExp(`(?:[a-z0-9-]+\\.)*${escapeRegExp(h.domain)}(?![a-z0-9-])`, "gi");
    for (const m of text.matchAll(re)) found.push([m.index, m.index + m[0].length]);
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

// A small rehype plugin: wraps the client's names in <mark> in the rendered answer's text
// (never inside code). Minimal tree types, so it needs no extra packages.
interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function rehypeClientMarks(h: AnswerDetail["highlight"]) {
  return () => (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (!node.children || node.tagName === "code" || node.tagName === "pre") return;
      const out: HastNode[] = [];
      for (const child of node.children) {
        if (child.type !== "text" || !child.value) {
          walk(child);
          out.push(child);
          continue;
        }
        const text = child.value;
        let at = 0;
        for (const [s, e] of clientRanges(text, h)) {
          if (s > at) out.push({ type: "text", value: text.slice(at, s) });
          out.push({ type: "element", tagName: "mark", properties: { className: ["client-mark"] }, children: [{ type: "text", value: text.slice(s, e) }] });
          at = e;
        }
        if (at < text.length) out.push({ type: "text", value: text.slice(at) });
      }
      node.children = out;
    };
    walk(tree);
  };
}

// The answer's Markdown, styled to sit inside the panel (no typography plugin in this app).
const MD: Components = {
  p: ({ children }) => <p className="my-2.5 leading-relaxed">{children}</p>,
  h1: ({ children }) => <h3 className="mb-2 mt-5 text-base font-semibold text-zinc-950 dark:text-zinc-50">{children}</h3>,
  h2: ({ children }) => <h3 className="mb-2 mt-5 text-base font-semibold text-zinc-950 dark:text-zinc-50">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-1.5 mt-4 font-semibold text-zinc-950 dark:text-zinc-50">{children}</h4>,
  h4: ({ children }) => <h4 className="mb-1.5 mt-4 font-semibold text-zinc-950 dark:text-zinc-50">{children}</h4>,
  ul: ({ children }) => <ul className="my-2 ml-5 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 ml-5 list-decimal space-y-1">{children}</ol>,
  li: ({ children }) => <li className="pl-0.5 leading-relaxed">{children}</li>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-words text-blue-700 underline underline-offset-2 dark:text-blue-400">
      {children}
    </a>
  ),
  strong: ({ children }) => <strong className="font-semibold text-zinc-950 dark:text-zinc-50">{children}</strong>,
  blockquote: ({ children }) => <blockquote className="my-3 border-l-2 border-zinc-300 pl-3 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">{children}</blockquote>,
  hr: () => <hr className="my-4 border-zinc-200 dark:border-zinc-800" />,
  code: ({ children }) => <code className="rounded bg-zinc-100 px-1 py-0.5 text-[0.85em] dark:bg-zinc-800">{children}</code>,
  pre: ({ children }) => <pre className="my-3 overflow-x-auto rounded bg-zinc-100 p-3 text-xs dark:bg-zinc-900">{children}</pre>,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-zinc-200 bg-zinc-50 px-2 py-1.5 text-left font-semibold dark:border-zinc-800 dark:bg-zinc-900">{children}</th>,
  td: ({ children }) => <td className="border-b border-zinc-100 px-2 py-1.5 align-top dark:border-zinc-900">{children}</td>,
  img: () => null, // never load images an answer points at
};

const SENTIMENT: Record<string, { label: string; cls: string }> = {
  POSITIVE: { label: "Positive", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  NEUTRAL: { label: "Neutral", cls: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" },
  NEGATIVE: { label: "Negative", cls: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300" },
};

function rankLabel(a: AnswerRef) {
  if (!a.id) return "No answer";
  return a.rank != null ? `#${a.rank}` : "Not named";
}

function AnswerBody({ d }: { d: AnswerDetail }) {
  const plugins = useMemo(() => [rehypeClientMarks(d.highlight)], [d.highlight]);
  const others = d.brands.filter((b) => !b.isClient).length;
  const sentiment = d.sentiment ? SENTIMENT[d.sentiment] : null;
  return (
    <>
      <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
          {d.mentioned ? (
            <span
              className="font-semibold text-zinc-950 underline decoration-zinc-300 decoration-dotted underline-offset-4 dark:text-zinc-50 dark:decoration-zinc-600"
              title="Your rank: the item of the answer's numbered list that names you, or your place among the brands it names when it has no list. Citing your site without naming you counts as #1."
            >
              Names you at #{d.rank}
            </span>
          ) : (
            <span className="font-semibold text-zinc-950 dark:text-zinc-50">
              Doesn&apos;t name you
              <span className="font-normal text-zinc-500 dark:text-zinc-400">
                {others ? `. It names ${others} other ${others === 1 ? "brand" : "brands"}.` : "."}
              </span>
            </span>
          )}
          {sentiment && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${sentiment.cls}`} title="How the answer describes you">
              Tone: {sentiment.label}
            </span>
          )}
        </div>
        {d.brands.some((b) => b.siteOnly) && (
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            It cites your site without naming you, which counts as #1.
          </p>
        )}
        {d.brands.length > 0 && (
          <>
            <div className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">
              {d.brands.length} {d.brands.length === 1 ? "brand" : "brands"} named, in the order they appear:
            </div>
            <ol className="mt-1.5 flex flex-wrap gap-1.5">
              {d.brands.map((b, i) => (
                <li
                  key={`${b.name}-${i}`}
                  className={`rounded-full border px-2 py-0.5 text-xs ${
                    b.isClient
                      ? "border-amber-300 bg-amber-100 font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100"
                      : "border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                  }`}
                >
                  {b.name}
                  {b.siteOnly && <span className="font-normal"> (your site)</span>}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      <div className="mt-5 text-sm text-zinc-800 dark:text-zinc-200 [&_.client-mark]:rounded-sm [&_.client-mark]:bg-amber-200 [&_.client-mark]:px-0.5 [&_.client-mark]:text-zinc-950 dark:[&_.client-mark]:bg-amber-500/40 dark:[&_.client-mark]:text-amber-50">
        <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={plugins} components={MD}>
          {d.text}
        </Markdown>
      </div>

      {d.sources.length > 0 && (
        <div className="mt-6 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Sources ({d.sources.length})
          </h3>
          <ol className="space-y-2">
            {d.sources.map((s, i) => (
              <li key={s.url} className="flex gap-2 text-sm">
                <span className="w-5 flex-none text-right tabular-nums text-zinc-400 dark:text-zinc-500">{i + 1}.</span>
                <div className="min-w-0">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="break-words text-blue-700 hover:underline dark:text-blue-400">
                    {s.title || s.short}
                  </a>
                  {s.isOwn && (
                    <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                      Your site
                    </span>
                  )}
                  <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">{s.short}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

function AnswerDrawer({ req, onClose }: { req: OpenRequest; onClose: () => void }) {
  const [platform, setPlatform] = useState(req.platform);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const asked = useRef(new Set<string>()); // answers already requested, so a tab switch never asks twice
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const current = req.answers.find((a) => a.platform === platform) ?? req.answers[0];
  const id = current?.id ?? null;
  const data = id ? loaded[id] : undefined;

  useEffect(() => {
    if (!id || asked.current.has(id)) return;
    asked.current.add(id);
    loadAnswer(id)
      .then((d) => setLoaded((m) => ({ ...m, [id]: d })))
      .catch(() => {
        asked.current.delete(id); // let the next open try again
        setLoaded((m) => ({ ...m, [id]: { error: "The answer couldn't be loaded. Please close this and try again." } }));
      });
  }, [id]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [platform]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end print:hidden" role="dialog" aria-modal="true" aria-labelledby="answer-viewer-title">
      <div className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <aside className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-zinc-950">
        <div className="border-b border-zinc-200 px-5 pb-3 pt-4 dark:border-zinc-800">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                AI answer{[req.where, req.date && `Live Search of ${req.date}`].filter(Boolean).map((s) => ` · ${s}`).join("")}
              </div>
              <h2 id="answer-viewer-title" className="mt-1 text-lg font-semibold leading-snug text-zinc-950 dark:text-zinc-50">
                {req.prompt}
              </h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1 flex h-8 w-8 flex-none items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
                <path d="M3.5 3.5l9 9m0-9l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div role="tablist" aria-label="AI tool" className="mt-3 flex flex-wrap gap-1.5">
            {req.answers.map((a) => {
              const active = a.platform === current?.platform;
              return (
                <button
                  key={a.platform}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={!a.id}
                  onClick={() => setPlatform(a.platform)}
                  className={`rounded-full border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                      : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-900"
                  }`}
                >
                  {a.label}{" "}
                  <span className={`tabular-nums ${active ? "opacity-80" : "text-zinc-500 dark:text-zinc-400"}`}>{rankLabel(a)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!id ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{current?.label ?? "This AI tool"} gave no answer to this prompt.</p>
          ) : !data ? (
            <div className="animate-pulse space-y-3" aria-label="Loading the answer">
              <div className="h-16 rounded-lg bg-zinc-100 dark:bg-zinc-900" />
              {[92, 100, 85, 96, 70, 88, 60].map((w, i) => (
                <div key={i} className="h-3 rounded bg-zinc-100 dark:bg-zinc-900" style={{ width: `${w}%` }} />
              ))}
            </div>
          ) : "error" in data ? (
            <p className="text-sm text-red-700 dark:text-red-400">{data.error}</p>
          ) : (
            <AnswerBody d={data} />
          )}
        </div>
      </aside>
    </div>
  );
}
