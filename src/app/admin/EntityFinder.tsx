"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Hit = { type: string; id: number; name: string; subtitle: string | null };

/** Search box for the admin home: every result links to its grades and its facts. */
export function EntityFinder() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&lang=en&ids=1`, { signal: controller.signal }).then((r) => r.json()).then((json) => setHits(json.results)).catch(() => {});
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  return (
    <div>
      <input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a club, national team, player or manager…"
        className="w-full rounded-full border border-border bg-surface px-4 py-2.5 text-base outline-none focus:border-foreground" />
      {query.trim().length >= 2 && (
        <ul className="card mt-3 divide-y divide-border">
          {hits.filter((h) => h.type !== "competition").map((h) => (
            <li key={`${h.type}-${h.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span><span className="font-medium">{h.name}</span> <span className="text-muted">· {h.type.replace("_", " ")}{h.subtitle ? ` · ${h.subtitle}` : ""}</span></span>
              <span className="flex gap-3">
                <Link href={`/admin/grades/${h.type}/${h.id}`} className="font-medium text-accent hover:underline">Grades</Link>
                <Link href={`/admin/entities/${h.type}/${h.id}`} className="font-medium text-accent hover:underline">Facts</Link>
              </span>
            </li>
          ))}
          {hits.length === 0 && <li className="px-3 py-2 text-sm text-muted">No results</li>}
        </ul>
      )}
    </div>
  );
}
