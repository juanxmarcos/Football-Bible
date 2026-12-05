import Link from "next/link";
import { PageHero, type Banner } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { ComparePicker } from "@/components/ComparePicker";
import { CompareActions, SavedComparisons } from "@/components/SavedComparisons";
import { getDictionary, type Locale } from "@/lib/i18n";
import { getRanking } from "@/lib/data/grades";
import { getFeaturedComparisons } from "@/lib/data/featured";
import { TYPE_SEGMENTS, urls, type TypeSegment } from "@/lib/urls";

/** Heading, type tabs, picker and suggested match-ups shared by the compare pages. */
export async function CompareShell({ locale, segment, picked, banners, children }: { locale: Locale; segment: TypeSegment; picked: { name: string; slug: string }[]; banners?: (Banner | null)[]; children?: React.ReactNode }) {
  const t = getDictionary(locale);
  const type = TYPE_SEGMENTS[segment];
    const top = picked.length === 0 ? (await getRanking(locale, type, "overall", null, 8))?.rows ?? [] : [];
  const neighbours = [[0, 1], [2, 3], [0, 2], [4, 5], [1, 3], [6, 7]].filter(([a, b]) => top[a] && top[b]).map(([a, b]) => [top[a], top[b]] as { name: string; slug: string }[]);
  // The hand-picked match-ups of this kind come first; neighbours at the top of the ranking fill the rest.
  const featured = picked.length === 0 ? (await getFeaturedComparisons(locale)).pairs.filter((p) => p.type === type).map((p) => p.sides.map((e) => ({ name: e.name, slug: e.slug }))) : [];
  const same = (x: { slug: string }[], y: { slug: string }[]) => x.every((e) => y.some((o) => o.slug === e.slug));
  const pairs = [...featured, ...neighbours.filter((n) => !featured.some((f) => same(f, n)))].slice(0, 6);
  return (
    <div>
      <PageHero locale={locale} banner={getDefaultBanner(`compare-${segment}`)} banners={banners} crumbs={[
        { name: t.common.home, href: urls.home(locale) }, { name: t.grades.compare, href: urls.compare(locale) },
        ...(picked.length ? [{ name: picked.map((p) => p.name).join(` ${t.grades.vs} `), href: urls.compare(locale, segment, picked.map((p) => p.slug)) }] : []),
      ]}
        title={picked.length ? picked.map((p) => p.name).join(` ${t.grades.vs} `) : t.grades.compare} subtitle={picked.length === 0 ? t.grades.compareIntro : undefined} />
      <nav aria-label={t.grades.compare} className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto whitespace-nowrap px-4 [scrollbar-width:none]">
        {(Object.keys(TYPE_SEGMENTS) as TypeSegment[]).map((seg) => (
          <Link key={seg} href={urls.compare(locale, seg)} aria-current={seg === segment ? "page" : undefined}
            className={`inline-block shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${seg === segment ? "bg-ink text-on-ink" : "bg-surface-2 text-muted hover:text-foreground"}`}>
            {t.grades.types[TYPE_SEGMENTS[seg]]}
          </Link>
        ))}
      </nav>
      <ComparePicker key={`${segment}-${picked.map((p) => p.slug).join()}`} lang={locale} type={type} segment={segment} initial={picked}
        labels={{ pick: t.grades.pick, compareNow: t.grades.compareNow, remove: t.grades.remove, needTwo: t.grades.needTwo, noResults: t.search.noResults }} />
      {picked.length >= 2 && <CompareActions title={picked.map((p) => p.name).join(` ${t.grades.vs} `)} path={urls.compare(locale, segment, picked.map((p) => p.slug))} labels={{ share: t.grades.share, copied: t.grades.linkCopied, save: t.grades.save, saved: t.grades.savedLabel }} />}
      {children}
      <SavedComparisons labels={{ title: t.grades.savedTitle, remove: t.grades.remove }} />
      {pairs.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-xl font-bold tracking-tight">{t.grades.popular}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {pairs.map(([a, b]) => (
              <li key={`${a.slug}-${b.slug}`}>
                <Link href={urls.compare(locale, segment, [a.slug, b.slug])} className="card block px-4 py-3 text-sm font-medium hover:shadow-md">
                  {a.name} <span className="font-normal text-muted">{t.grades.vs}</span> {b.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
