"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

const LOCALES = ["en", "es"] as const;

/** Watches the page's own language alternates (the hreflang links) and the address's query string. */
function subscribe(notify: () => void) {
  const observer = new MutationObserver(notify);
  // Next may stream a page's metadata into the body before moving it to the head, so the whole document is watched.
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("popstate", notify);
  return () => { observer.disconnect(); window.removeEventListener("popstate", notify); };
}

/** "en=/en/x|es=/es/x|?q=1": a string, so an unchanged page does not re-render. */
function snapshot() {
  const paths = LOCALES.map((l) => {
    const href = document.querySelector<HTMLLinkElement>(`link[rel="alternate"][hreflang="${l}"]`)?.getAttribute("href");
    try { return `${l}=${href ? new URL(href, window.location.origin).pathname : ""}`; } catch { return `${l}=`; }
  });
  return `${paths.join("|")}|${window.location.search}`;
}

/**
 * Links to this same page in each language. The page's hreflang alternates give the address where the page
 * declares them (they carry the translated names in addresses); otherwise the language prefix is swapped, which
 * every page accepts. Filters and searches kept in the query string travel along.
 */
export function LanguageSwitcher({ lang, label }: { lang: string; label: string }) {
  const pathname = usePathname() ?? `/${lang}`;
  const live = useSyncExternalStore(subscribe, snapshot, () => "");
  const parts = live.split("|");
  const query = parts.length > LOCALES.length ? parts.slice(LOCALES.length).join("|") : "";
  const declared = Object.fromEntries(parts.slice(0, LOCALES.length).map((p) => p.split("=") as [string, string]));
  // An alternate only counts while it belongs to the page on screen: during a move between pages the head lags behind.
  const current = declared[lang] === pathname;
  const swapped = (l: string) => pathname.replace(/^\/[a-z]{2}(?=\/|$)/, `/${l}`);
  return (
    <nav aria-label={label} className="flex shrink-0 rounded-full border border-border bg-surface-2 p-0.5 text-xs font-semibold">
      {LOCALES.map((l) => (
        <Link key={l} href={l === lang ? `${pathname}${query}` : `${current && declared[l] ? declared[l] : swapped(l)}${query}`} hrefLang={l} lang={l} data-language={l}
          aria-current={l === lang ? "true" : undefined}
          className={`rounded-full px-2.5 py-1 uppercase ${l === lang ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}>
          {l}
        </Link>
      ))}
    </nav>
  );
}
