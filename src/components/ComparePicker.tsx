"use client";

import { track } from "@vercel/analytics";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SearchHit } from "@/app/api/search/route";

type Picked = { name: string; slug: string };
type Labels = { pick: string; compareNow: string; remove: string; needTwo: string; noResults: string };

/** Lets the reader pick two to four entities of one type and opens their comparison URL. */
export function ComparePicker({ lang, type, segment, initial, labels }: { lang: string; type: SearchHit["type"]; segment: string; initial: Picked[]; labels: Labels }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked[]>(initial);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);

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
    if (picked.length < 4 && !picked.some((p) => p.slug === slug)) setPicked([...picked, { name: hit.name, slug }]);
    setQuery(""); setHits(null);
  };
  const [active, setActive] = useState(-1);
  const showHits = query.trim().length >= 2 && hits !== null;

  return (
    <div className="card p-3">
      <ul className="flex flex-wrap gap-2">
        {picked.map((p) => (
          <li key={p.slug} className="flex items-center gap-1 rounded-full bg-ink py-1 pl-3 pr-1 text-sm font-medium text-on-ink">
            {p.name}
            <button type="button" onClick={() => setPicked(picked.filter((x) => x.slug !== p.slug))} aria-label={`${labels.remove} ${p.name}`} className="flex h-6 w-6 items-center justify-center rounded-full text-on-ink-muted hover:text-on-ink">×</button>
          </li>
        ))}
      </ul>
      <div className="relative mt-2 flex flex-col gap-2 sm:flex-row">
        {picked.length < 4 && (
          <div className="relative flex-1">
            <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setActive(-1); }} placeholder={labels.pick} aria-label={labels.pick} autoComplete="off"
              onFocus={(e) => { if (window.innerWidth < 640) e.currentTarget.scrollIntoView({ block: "start", behavior: "smooth" }); }}
              role="combobox" aria-expanded={showHits} aria-controls="compare-picker-results" aria-autocomplete="list" aria-activedescendant={active >= 0 ? `compare-picker-${active}` : undefined}
              onKeyDown={(e) => {
                const list = hits ?? [];
                if (e.key === "Escape") { setQuery(""); setHits(null); setActive(-1); }
                if (e.key === "ArrowDown" && list.length) { e.preventDefault(); setActive((active + 1) % list.length); }
                if (e.key === "ArrowUp" && list.length) { e.preventDefault(); setActive(active <= 0 ? list.length - 1 : active - 1); }
                // Enter adds the highlighted result, or the first one when nothing is highlighted.
                if (e.key === "Enter" && list.length) { e.preventDefault(); add(list[Math.max(active, 0)]); setActive(-1); }
              }}
              className="w-full rounded-full border border-border bg-surface px-4 py-2 text-base outline-none focus:border-foreground sm:text-sm scroll-mt-28" />
            {showHits && (
              <ul id="compare-picker-results" role="listbox" className="card absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto p-1 text-sm">
                {hits.length === 0 && <li role="status" className="px-3 py-1.5 text-muted">{labels.noResults}</li>}
                {hits.map((hit, index) => (
                  <li key={hit.href} id={`compare-picker-${index}`} role="option" aria-selected={index === active}>
                    <button type="button" onClick={() => add(hit)} className={`block w-full rounded-lg px-3 py-1.5 text-left hover:bg-surface-2 ${index === active ? "bg-surface-2" : ""}`}>
                      <span className="block font-medium">{hit.name}</span>
                      {hit.subtitle && <span className="block text-xs text-muted">{hit.subtitle}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button type="button" disabled={picked.length < 2} onClick={() => { track("comparison_built", { type: segment, size: picked.length }); router.push(`/${lang}/compare/${segment}/${picked.map((p) => p.slug).join("-vs-")}`); }}
          className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-on-accent disabled:cursor-not-allowed disabled:opacity-40">
          {labels.compareNow}
        </button>
      </div>
      {picked.length < 2 && <p className="mt-2 text-xs text-muted">{labels.needTwo}</p>}
    </div>
  );
}
