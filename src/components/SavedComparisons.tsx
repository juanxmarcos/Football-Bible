"use client";

import { track } from "@vercel/analytics";
import Link from "next/link";
import { useEffect, useState } from "react";

type Saved = { title: string; path: string };
const KEY = "fb:saved-comparisons";
const EVENT = "fb:saved-comparisons-changed";

/** Saved comparisons live in this browser only: no account, nothing sent anywhere. */
function read(): Saved[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((x) => x && typeof x.title === "string" && typeof x.path === "string").slice(0, 30) : [];
  } catch { return []; }
}
function write(list: Saved[]) {
  try { window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, 30))); } catch { /* storage unavailable: the buttons simply do nothing lasting */ }
  window.dispatchEvent(new Event(EVENT));
}
function useSaved(): Saved[] {
  const [list, setList] = useState<Saved[]>([]);
  useEffect(() => {
    const sync = () => setList(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  return list;
}

const button = "rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium hover:bg-surface-2";

/** Share and Save for the comparison on screen. */
export function CompareActions({ title, path, labels, event = "comparison" }: { title: string; path: string; labels: { share: string; copied: string; save: string; saved: string }; /** What is being shared or saved, for the usage counts. */ event?: "comparison" | "list" }) {
  const saved = useSaved();
  const [copied, setCopied] = useState(false);
  const isSaved = saved.some((s) => s.path === path);
  const share = async () => {
    const url = `${window.location.origin}${path}`;
    track(`${event}_shared`);
    try {
      if (navigator.share) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* the reader closed the share sheet */ }
  };
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" onClick={share} className={button}>{copied ? labels.copied : labels.share}</button>
      <button type="button" aria-pressed={isSaved} onClick={() => { if (!isSaved) track(`${event}_saved`); write(isSaved ? saved.filter((s) => s.path !== path) : [{ title, path }, ...saved]); }} className={`${button} ${isSaved ? "border-accent text-accent" : ""}`}>
        {isSaved ? labels.saved : labels.save}
      </button>
    </div>
  );
}

/** The reader's saved comparisons, newest first. Shows nothing until there is one. */
export function SavedComparisons({ labels }: { labels: { title: string; remove: string } }) {
  const saved = useSaved();
  if (saved.length === 0) return null;
  return (
    <section className="mt-8" aria-labelledby="saved-comparisons">
      <h2 id="saved-comparisons" className="mb-2 text-xl font-bold tracking-tight">{labels.title}</h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {saved.map((s) => (
          <li key={s.path} className="card flex items-center gap-2 px-4 py-3 text-sm">
            <Link href={s.path} className="min-w-0 flex-1 font-medium hover:underline">{s.title}</Link>
            <button type="button" aria-label={`${labels.remove}: ${s.title}`} onClick={() => write(saved.filter((x) => x.path !== s.path))} className="shrink-0 text-muted hover:text-foreground">×</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
