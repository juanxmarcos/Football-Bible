import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { getDictionary, isLocale, type Locale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/search">;
type Kind = "club" | "national_team" | "player" | "manager" | "competition";
const ORDER: Kind[] = ["player", "club", "national_team", "manager", "competition"];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  // Result pages are endless variations of the same content: not for search engines.
  return { title: getDictionary(lang).searchPage.resultsTitle, robots: { index: false, follow: true } };
}

async function Results({ searchParams, locale }: { searchParams: Props["searchParams"]; locale: Locale }) {
  const t = getDictionary(locale);
  const sp = await searchParams;
  const q = String(Array.isArray(sp.q) ? sp.q[0] : sp.q ?? "").trim().slice(0, 60);
  const type = ORDER.find((k) => k === sp.type);
  const pill = (active: boolean) => `inline-block rounded-full px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-on-ink" : "bg-surface-2 text-muted hover:text-foreground"}`;
  const form = (
    <form action={urls.search(locale)} className="mb-4 flex gap-2">
      <input type="search" name="q" defaultValue={q} placeholder={t.search.placeholder} aria-label={t.search.label} autoFocus={!q} className="min-w-0 flex-1 rounded-full border border-border bg-surface px-4 py-2.5 text-base outline-none focus:border-foreground" />
      <button type="submit" className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-black">{t.search.label}</button>
    </form>
  );
  if (q.length < 2) return <>{form}<p className="card p-4 text-sm text-muted">{t.searchPage.emptyIntro}</p></>;

  const { data } = await supabasePublic.rpc("search_entities", { q, loc: locale, max_per_type: type ? 30 : 8 });
  const rows = ((data ?? []) as { entity_type: Kind; entity_id: number; name: string; slug: string; subtitle: string | null }[]);
  const href = (k: Kind, slug: string) => (k === "club" ? urls.club(locale, slug) : k === "player" ? urls.player(locale, slug) : k === "manager" ? urls.manager(locale, slug) : k === "competition" ? urls.competition(locale, slug) : urls.nationalTeam(locale, slug));
  const present = ORDER.filter((k) => rows.some((r) => r.entity_type === k));
  const shown = (type ? [type] : present).filter((k) => rows.some((r) => r.entity_type === k));
  return (
    <>
      {form}
      <h2 className="mb-3 text-lg font-semibold">{t.searchPage.resultsFor(q)}</h2>
      {present.length > 1 && (
        <nav aria-label={t.search.label} className="mb-4 flex flex-wrap gap-1.5">
          <Link href={urls.search(locale, q)} aria-current={!type ? "true" : undefined} className={pill(!type)}>{t.searchPage.all}</Link>
          {present.map((k) => <Link key={k} href={urls.search(locale, q, k)} aria-current={type === k ? "true" : undefined} className={pill(type === k)}>{t.search.types[k]}</Link>)}
        </nav>
      )}
      {shown.length === 0 ? (
        <p className="card p-4 text-sm text-muted">{t.searchPage.nothing(q)}<Link href={urls.coverage(locale)} className="text-accent hover:underline">{t.searchPage.seeCoverage}</Link>.</p>
      ) : shown.map((k) => (
        <section key={k} className="mb-6">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">{t.search.types[k]}</h3>
          <ul className="card divide-y divide-border">
            {rows.filter((r) => r.entity_type === k).map((r) => (
              <li key={`${k}-${r.entity_id}`}>
                <Link href={href(k, r.slug)} className="flex items-baseline justify-between gap-3 px-4 py-2.5 hover:bg-surface-2">
                  <span className="min-w-0 truncate font-medium">{r.name}</span>
                  {r.subtitle && <span className="shrink-0 text-xs text-muted">{r.subtitle}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Full search results, with a filter by type. The typeahead in the header leads here on Enter. */
export default async function SearchPage({ params, searchParams }: Props) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHero locale={lang} banner={getDefaultBanner("search")} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.searchPage.resultsTitle, href: urls.search(lang) }]} title={t.searchPage.resultsTitle} />
      <Suspense fallback={<p className="card p-4 text-sm text-muted">…</p>}><Results searchParams={searchParams} locale={lang} /></Suspense>
    </div>
  );
}
