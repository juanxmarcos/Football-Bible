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

  const [active, setActive] = useState(-1);
  const ready = query.trim().length >= 2 && results !== null;
  // Groups keep their usual order, except that one holding a name the query matches word for word goes first:
  // "messi" is Lionel Messi before it is the start of "Messina".
  const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const asked = plain(query);
  const fit = (name: string) => { const words = plain(name); return words.join(" ") === asked.join(" ") ? 2 : asked.length > 0 && asked.every((w) => words.includes(w)) ? 1 : 0; };
  const groups = ORDER.map((type, order) => ({ type, order, hits: (ready ? results : []).filter((h) => h.type === type) })).filter((g) => g.hits.length > 0)
    .map((g) => ({ ...g, fit: Math.max(...g.hits.map((h) => fit(h.name))) })).sort((x, y) => y.fit - x.fit || x.order - y.order);
  const close = () => { setOpen(false); setQuery(""); setResults(null); setActive(-1); onNavigate?.(); };
  // Arrow keys walk the results in the order they are shown; Enter opens the highlighted one.
  const flat = groups.flatMap((g) => g.hits);

  return (
    <div ref={box} className="relative w-full">
      <label className="flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 shadow-sm focus-within:border-foreground">
        <SearchIcon className="h-4 w-4 shrink-0 text-muted" />
        <span className="sr-only">{labels.label}</span>
        <input
          type="search" value={query} autoFocus={autoFocus} placeholder={labels.placeholder} autoComplete="off" enterKeyHint="search"
          role="combobox" aria-expanded={open && ready} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(-1); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            if (e.key === "ArrowDown" && flat.length) { e.preventDefault(); setOpen(true); setActive((active + 1) % flat.length); }
            if (e.key === "ArrowUp" && flat.length) { e.preventDefault(); setActive(active <= 0 ? flat.length - 1 : active - 1); }
            if (e.key === "Enter" && query.trim().length >= 2) {
              e.preventDefault();
              // Enter on a highlighted result opens it; otherwise it opens the full results page, where results can be filtered by type.
              const target = active >= 0 && flat[active]?.href ? flat[active].href : `/${lang}/search?q=${encodeURIComponent(query.trim())}`;
              close(); router.push(target);
            }
          }}
          className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted sm:text-sm"
        />
      </label>
      {open && query.trim().length > 0 && (
        <div id={listId} role="listbox" aria-label={labels.label} className="card absolute inset-x-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto p-2 text-sm">
          {!ready ? (
            <p className="px-2 py-1.5 text-muted">{query.trim().length < 2 ? labels.hint : "…"}</p>
          ) : groups.length === 0 ? (
            <p role="status" className="px-2 py-1.5 text-muted">{labels.noResults}</p>
          ) : (
            groups.map((group) => (
              <section key={group.type} className="mb-1 last:mb-0">
                <h3 className="px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted">{labels.types[group.type]}</h3>
                <ul>
                  {group.hits.map((hit) => {
                    const index = flat.indexOf(hit);
                    // The name on its own line and what tells namesakes apart under it, so neither is cut short on a phone.
                    const inner = (
                      <>
                        <span className="block font-medium">{hit.name}</span>
                        {hit.subtitle && <span className="block text-xs text-muted">{hit.subtitle}</span>}
                      </>
                    );
                    return (
                      <li key={hit.href || `${hit.type}-${hit.name}-${hit.subtitle}`} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                        {hit.href ? (
                          <Link href={hit.href} onClick={close} className={`block rounded-lg px-2 py-1.5 hover:bg-surface-2 ${index === active ? "bg-surface-2" : ""}`}>{inner}</Link>
                        ) : (
                          <span className="block px-2 py-1.5 text-muted">{inner}</span>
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
      <div className="hidden w-72 md:block lg:w-96 xl:w-64">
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
