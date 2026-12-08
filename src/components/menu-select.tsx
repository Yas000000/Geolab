"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

// The portal's dropdown (the user's request, 2026-12-08, item 3: menus in place of the browser's
// plain form dropdowns): a button that opens a list, with an optional search box, an icon per
// option and a check on the current one. Keyboard: arrows move, Enter picks, Escape closes.

export interface MenuOption {
  value: string;
  label: string;
  sublabel?: string;
  icon?: ReactNode;
}

/** The look every filter button shares (menus, the date picker, the platform buttons' frame). */
export const TRIGGER =
  "inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 shadow-card transition-colors hover:border-zinc-300 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:focus-visible:ring-zinc-100/20";

export function MenuSelect({
  options,
  value,
  onSelect,
  ariaLabel,
  icon,
  searchable = false,
  searchPlaceholder = "Search",
  align = "left",
  triggerClassName = "",
}: {
  options: MenuOption[];
  value: string;
  onSelect: (value: string) => void;
  ariaLabel: string;
  /** Before the current option's label on the button (the option's own icon wins when it has one). */
  icon?: ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  align?: "left" | "right";
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const current = options.find((o) => o.value === value) ?? options[0];
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || o.sublabel?.toLowerCase().includes(q));
  }, [options, query]);

  function openMenu() {
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }
  function close(focusButton = true) {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }
  function pick(o: MenuOption | undefined) {
    if (!o) return;
    close();
    if (o.value !== value) onSelect(o.value);
  }

  // Focus the search box (or the list) on open; close on a click outside.
  useEffect(() => {
    if (!open) return;
    (searchable ? searchRef.current : listRef.current)?.focus();
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, searchable]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(shown.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      close(false);
    }
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${ariaLabel}: ${current?.label ?? ""}`}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={`${TRIGGER} max-w-full ${triggerClassName}`}
      >
        {current?.icon ?? icon}
        <span className="min-w-0 flex-1 truncate text-left">{current?.label}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 flex-none text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className={`pop-in absolute z-40 mt-1.5 w-max min-w-full max-w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-zinc-200 bg-white p-1 shadow-pop dark:border-zinc-800 dark:bg-zinc-950 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {searchable && (
            <div className="relative mb-1 border-b border-zinc-100 p-1 pb-2 dark:border-zinc-900">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-[calc(50%+2px)] text-zinc-400" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                aria-controls={listId}
                aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
                className="w-full rounded-md bg-zinc-50 py-1.5 pr-2 pl-8 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/10 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={searchable ? -1 : 0}
            aria-activedescendant={!searchable && shown[active] ? `${listId}-${active}` : undefined}
            onKeyDown={searchable ? undefined : onKeyDown}
            className="max-h-72 overflow-y-auto focus:outline-none"
          >
            {shown.length === 0 && <li className="px-3 py-2 text-sm text-zinc-500 dark:text-zinc-400">No matches</li>}
            {shown.map((o, i) => {
              const selected = o.value === value;
              return (
                <li
                  key={o.value}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${
                    i === active ? "bg-zinc-100 dark:bg-zinc-900" : ""
                  } ${selected ? "font-semibold text-zinc-950 dark:text-zinc-50" : "text-zinc-700 dark:text-zinc-300"}`}
                >
                  {o.icon}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{o.label}</span>
                    {o.sublabel && <span className="block truncate text-xs font-normal text-zinc-500 dark:text-zinc-400">{o.sublabel}</span>}
                  </span>
                  <Check aria-hidden="true" className={`h-4 w-4 flex-none ${selected ? "text-zinc-900 dark:text-zinc-100" : "invisible"}`} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
