import { ChevronRight, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "../lib/router";
import type { SettingsResult } from "../lib/settingsSearch";

/** The box at the top of Settings' sections list. Esc or the × clears it. */
export function SettingsSearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="search" className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" aria-hidden="true" />
      <input
        ref={input}
        id="settings-search"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.preventDefault();
            event.stopPropagation();
            onChange("");
          }
        }}
        placeholder="Search settings"
        aria-label="Search settings"
        aria-controls="settings-search-results"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        className="h-12 w-full rounded-2xl border border-stone-200 bg-white pl-10 pr-12 text-base shadow-sm outline-none [&::-webkit-search-cancel-button]:appearance-none focus:border-maple-500 md:h-11 md:rounded-xl dark:border-stone-800 dark:bg-stone-900 dark:focus:border-maple-500"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          className="absolute right-0.5 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-stone-500 hover:text-stone-800 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-maple-500 dark:text-stone-400 dark:hover:text-stone-100"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** What matched the search, in place of the sections list: each a link to its section, and to the setting there. */
export function SettingsSearchResults({
  query,
  results,
  onPick,
}: {
  query: string;
  results: SettingsResult[];
  onPick: (result: SettingsResult) => void;
}) {
  return (
    <div id="settings-search-results">
      <p className="sr-only" role="status">
        {results.length === 0 ? "No settings found" : results.length === 1 ? "1 setting found" : `${results.length} settings found`}
      </p>
      {results.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 px-4 py-6 text-center text-sm dark:border-stone-700">
          <p className="font-medium">No settings match “{query.trim()}”</p>
          <p className="mt-1 text-stone-600 dark:text-stone-300">Try another word, such as dark, password or export.</p>
        </div>
      ) : (
        <ul
          aria-label="Matching settings"
          className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-stone-900"
        >
          {results.map((result) => (
            <li key={result.key} className="border-b border-stone-100 last:border-b-0 dark:border-stone-800">
              <Link
                href={`/settings/${result.section}${result.anchor ? `#${result.anchor}` : ""}`}
                onClick={(event) => {
                  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onPick(result);
                }}
                className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-maple-500 md:min-h-12 md:px-3 md:py-2 dark:hover:bg-stone-800"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] md:text-sm">{result.label}</span>
                  <span className="block text-xs text-stone-500 dark:text-stone-400">{result.path}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-stone-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A setting to scroll to once its section shows; `at` makes picking the same one again a new request. */
export interface RevealTarget {
  anchor: string;
  at: number;
}

const HIGHLIGHT_MS = 2400;

/** Scrolls a setting into view, focuses it and highlights it for a moment. */
export function revealSetting(element: HTMLElement): void {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  // Focus moves to the setting, so the next Tab reaches its control and screen readers read it out.
  if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) element.setAttribute("tabindex", "-1");
  element.focus({ preventScroll: true });
  element.classList.remove("setting-highlight");
  void element.offsetWidth; // restarts the animation when the same setting is picked again
  element.classList.add("setting-highlight");
  window.setTimeout(() => element.classList.remove("setting-highlight"), HIGHLIGHT_MS);
}

/**
 * Reveals the target setting once it is on the page. Some settings appear only after their data loads
 * (Administration, say), so it looks for a few seconds before giving up.
 */
export function useRevealSetting(target: RevealTarget | null): void {
  useEffect(() => {
    if (!target) return;
    const started = Date.now();
    let frame = 0;
    const look = () => {
      const element = document.getElementById(target.anchor);
      if (element) revealSetting(element);
      else if (Date.now() - started < 4000) frame = window.requestAnimationFrame(look);
    };
    frame = window.requestAnimationFrame(look);
    return () => window.cancelAnimationFrame(frame);
  }, [target]);
}
