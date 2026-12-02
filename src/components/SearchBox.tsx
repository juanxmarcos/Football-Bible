"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { SearchHit } from "@/app/api/search/route";

type Labels = { placeholder: string; label: string; close: string; noResults: string; hint: string; types: Record<SearchHit["type"], string> };
const ORDER: SearchHit["type"][] = ["club", "national_team", "player", "manager", "competition"];

function SearchIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/** Input plus grouped results. Used inline in the desktop header and inside the phone overlay. */
function SearchField({ lang, labels, autoFocus, onNavigate }: { lang: string; labels: Labels; autoFocus?: boolean; onNavigate?: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&lang=${lang}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((json: { results: SearchHit[] }) => setResults(json.results))
        .catch(() => {});
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, lang]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const ready = query.trim().length >= 2 && results !== null;
  const groups = ORDER.map((type) => ({ type, hits: (ready ? results : []).filter((h) => h.type === type) })).filter((g) => g.hits.length > 0);
  const close = () => { setOpen(false); setQuery(""); setResults(null); onNavigate?.(); };

  return (
    <div ref={box} className="relative w-full">
      <label className="flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 shadow-sm focus-within:border-foreground">
        <SearchIcon className="h-4 w-4 shrink-0 text-muted" />
        <span className="sr-only">{labels.label}</span>
        <input
          type="search" value={query} autoFocus={autoFocus} placeholder={labels.placeholder} autoComplete="off" enterKeyHint="search"
          role="combobox" aria-expanded={open && ready} aria-controls={listId} aria-autocomplete="list"
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            // Enter opens the full results page, where results can be filtered by type.
            if (e.key === "Enter" && query.trim().length >= 2) { close(); router.push(`/${lang}/search?q=${encodeURIComponent(query.trim())}`); }
          }}
          className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted sm:text-sm"
        />
      </label>
      {open && query.trim().length > 0 && (
        <div id={listId} className="card absolute inset-x-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto p-2 text-sm">
          {!ready ? (
            <p className="px-2 py-1.5 text-muted">{query.trim().length < 2 ? labels.hint : "…"}</p>
          ) : groups.length === 0 ? (
            <p className="px-2 py-1.5 text-muted">{labels.noResults}</p>
          ) : (
            groups.map((group) => (
              <section key={group.type} className="mb-1 last:mb-0">
                <h3 className="px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted">{labels.types[group.type]}</h3>
                <ul>
                  {group.hits.map((hit) => {
                    const inner = (
                      <>
                        <span className="truncate font-medium">{hit.name}</span>
                        {hit.subtitle && <span className="shrink-0 text-xs text-muted">{hit.subtitle}</span>}
                      </>
                    );
                    return (
                      <li key={`${hit.type}-${hit.name}-${hit.subtitle}`}>
                        {hit.href ? (
                          <Link href={hit.href} onClick={close} className="flex items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">{inner}</Link>
                        ) : (
                          <span className="flex items-baseline justify-between gap-3 px-2 py-1.5 text-muted">{inner}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Desktop: an inline field. Phone: a single button that opens a full-screen search. */
export function SearchBox({ lang, labels }: { lang: string; labels: Labels }) {
  const [overlay, setOverlay] = useState(false);
  return (
    <>
      <div className="hidden w-72 md:block lg:w-96">
        <SearchField lang={lang} labels={labels} />
      </div>
      <button type="button" onClick={() => setOverlay(true)} aria-label={labels.label} className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface shadow-sm md:hidden">
        <SearchIcon className="h-5 w-5" />
      </button>
      {overlay && (
        <div role="dialog" aria-modal="true" aria-label={labels.label} className="fixed inset-0 z-50 bg-background p-4 md:hidden">
          <div className="flex items-center gap-2">
            <SearchField lang={lang} labels={labels} autoFocus onNavigate={() => setOverlay(false)} />
            <button type="button" onClick={() => setOverlay(false)} className="shrink-0 rounded-full px-3 py-2 text-sm font-medium text-muted">{labels.close}</button>
          </div>
        </div>
      )}
    </>
  );
}
