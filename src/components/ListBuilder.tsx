"use client";

import { track } from "@vercel/analytics";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SearchHit } from "@/app/api/search/route";

type Item = { name: string; slug: string };
export type ListLabels = { add: string; noResults: string; remove: string; up: string; down: string; share: string; needThree: string; full: string; startFromOurs: string; clear: string; empty: string; position: string; startTitle: string; oursHint: string; startScratch: string; scratchHint: string; yourOrder: string };

const MAX = 10;
const DRAFT = "fb:list-draft";

/** Builds a personal top ten: search to add, arrows to reorder. The list lives in the address it is shared at, and nowhere else. */
export function ListBuilder({ lang, type, segment, ours, labels }: { lang: string; type: SearchHit["type"]; segment: string; ours: Item[]; labels: ListLabels }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  // Counted once per visit: how the list was begun (our ranking, a blank list, someone else's list, an earlier draft).
  const started = useRef(false);
  const begin = (from: "ours" | "scratch" | "shared") => { if (!started.current) { started.current = true; track("list_started", { type: segment, from }); } };

  // Start from a list passed in the address (someone else's, to rework), otherwise from this browser's draft.
  useEffect(() => {
    const passed = new URLSearchParams(window.location.search).get("items");
    const draft = () => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(`${DRAFT}:${segment}`) ?? "[]");
        const kept = Array.isArray(saved) ? saved.filter((x) => x && typeof x.name === "string" && typeof x.slug === "string").slice(0, MAX) : [];
        setItems(kept);
        // A draft picked up again is not a new start.
        if (kept.length > 0) started.current = true;
      } catch { /* no draft */ }
      setReady(true);
    };
    if (!passed) { draft(); return; }
    fetch(`/api/list?type=${segment}&items=${encodeURIComponent(passed)}&lang=${lang}`)
      .then((r) => r.json())
      .then((json: { entries: Item[] }) => { setItems(json.entries.slice(0, MAX)); setReady(true); if (json.entries.length > 0 && !started.current) { started.current = true; track("list_started", { type: segment, from: "shared" }); } })
      .catch(draft);
  }, [lang, segment]);

  useEffect(() => {
    if (!ready) return;
    try { window.localStorage.setItem(`${DRAFT}:${segment}`, JSON.stringify(items)); } catch { /* storage unavailable */ }
  }, [items, ready, segment]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&lang=${lang}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((json: { results: SearchHit[] }) => setHits(json.results.filter((h) => h.type === type)))
        .catch(() => {});
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, lang, type]);

  const add = (hit: SearchHit) => {
    const slug = hit.href.split("/").pop()!;
    if (items.length < MAX && !items.some((p) => p.slug === slug)) { setItems([...items, { name: hit.name, slug }]); begin("scratch"); }
    setQuery(""); setHits(null); setActive(-1);
  };
  const move = (index: number, by: number) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    setItems(next);
  };
  const showHits = query.trim().length >= 2 && hits !== null;
  const share = () => {
    track("list_created", { type: segment, size: items.length });
    router.push(`/${lang}/lists/${segment}/${items.map((i) => i.slug).join(".")}`);
  };

  return (
    <div className="card p-3 sm:p-4">
      {items.length < MAX ? (
        <div className="relative">
          <input ref={input} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setActive(-1); }} placeholder={labels.add} aria-label={labels.add} autoComplete="off" enterKeyHint="search"
            onFocus={(e) => { if (window.innerWidth < 640) e.currentTarget.scrollIntoView({ block: "start", behavior: "smooth" }); }}
              role="combobox" aria-expanded={showHits} aria-controls="list-builder-results" aria-autocomplete="list" aria-activedescendant={active >= 0 ? `list-builder-${active}` : undefined}
            onKeyDown={(e) => {
              const list = hits ?? [];
              if (e.key === "Escape") { setQuery(""); setHits(null); setActive(-1); }
              if (e.key === "ArrowDown" && list.length) { e.preventDefault(); setActive((active + 1) % list.length); }
              if (e.key === "ArrowUp" && list.length) { e.preventDefault(); setActive(active <= 0 ? list.length - 1 : active - 1); }
              if (e.key === "Enter" && list.length) { e.preventDefault(); add(list[Math.max(active, 0)]); }
            }}
            className="w-full rounded-full border border-border bg-surface px-4 py-2 text-base outline-none focus:border-foreground sm:text-sm scroll-mt-28" />
          {showHits && (
            <ul id="list-builder-results" role="listbox" className="card absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto p-1 text-sm">
              {hits.length === 0 && <li role="status" className="px-3 py-1.5 text-muted">{labels.noResults}</li>}
              {hits.map((hit, index) => (
                <li key={hit.href} id={`list-builder-${index}`} role="option" aria-selected={index === active}>
                  <button type="button" onClick={() => add(hit)} className={`block w-full rounded-lg px-3 py-1.5 text-left hover:bg-surface-2 ${index === active ? "bg-surface-2" : ""}`}>
                    <span className="block font-medium">{hit.name}</span>
                    {hit.subtitle && <span className="block text-xs text-muted">{hit.subtitle}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : <p className="text-sm text-muted">{labels.full}</p>}

      {items.length === 0 ? (
        ready && (
          <div className="mt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">{labels.startTitle}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {ours.length > 0 && (
                <button type="button" onClick={() => { setItems(ours.slice(0, MAX)); begin("ours"); }} className="rounded-2xl border border-border bg-surface p-3 text-left hover:border-foreground">
                  <span className="block text-sm font-semibold">{labels.startFromOurs}</span>
                  <span className="mt-0.5 block text-xs text-muted">{labels.oursHint}</span>
                </button>
              )}
              <button type="button" onClick={() => input.current?.focus()} className="rounded-2xl border border-border bg-surface p-3 text-left hover:border-foreground">
                <span className="block text-sm font-semibold">{labels.startScratch}</span>
                <span className="mt-0.5 block text-xs text-muted">{labels.scratchHint}</span>
              </button>
            </div>
          </div>
        )
      ) : (
        <>
        <p className="mt-3 text-xs font-semibold uppercase tracking-widest text-accent">{labels.yourOrder}</p>
        <ol className="mt-1 divide-y divide-border">
          {items.map((item, index) => (
            <li key={item.slug} className="flex items-center gap-2 py-1.5">
              <span className="w-6 shrink-0 text-right font-mono text-sm tabular-nums text-muted" aria-label={`${labels.position} ${index + 1}`}>{index + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
              <button type="button" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`${labels.up}: ${item.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-sm hover:bg-surface-2 disabled:opacity-30">↑</button>
              <button type="button" disabled={index === items.length - 1} onClick={() => move(index, 1)} aria-label={`${labels.down}: ${item.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-sm hover:bg-surface-2 disabled:opacity-30">↓</button>
              <button type="button" onClick={() => setItems(items.filter((x) => x.slug !== item.slug))} aria-label={`${labels.remove}: ${item.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:text-foreground">×</button>
            </li>
          ))}
        </ol>
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" disabled={items.length < 3} onClick={share} className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-on-accent disabled:cursor-not-allowed disabled:opacity-40">{labels.share}</button>
        {items.length > 0 && <button type="button" onClick={() => setItems([])} className="rounded-full px-3 py-2 text-sm text-muted hover:text-foreground">{labels.clear}</button>}
      </div>
      {items.length < 3 && <p className="mt-2 text-xs text-muted">{labels.needThree}</p>}
    </div>
  );
}
