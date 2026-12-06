import type { Metadata } from "next";
import { ScrollRow } from "@/components/ScrollRow";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { JsonLd } from "@/components/Breadcrumbs";
import { CompetitionGroups, CompetitionLogo } from "@/components/CompetitionGroups";
import { TopGraded } from "@/components/TopGraded";
import { getFeaturedComparisons } from "@/lib/data/featured";
import { FeaturedComparisons } from "@/components/FeaturedComparisons";
import { getDictionary, isLocale } from "@/lib/i18n";
import { listCompetitions } from "@/lib/data/competitions";
import { getDefaultBanner } from "@/lib/data/shared";
import { phoneVersion } from "@/components/PageHero";
import { pageMetadata } from "@/lib/seo";
import { TYPE_SEGMENTS, segmentOf, urls, type TypeSegment } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return pageMetadata(lang, null, siteConfig.description[lang], { en: urls.home("en"), es: urls.home("es") });
}

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  const [competitions, banner] = await Promise.all([listCompetitions(lang), getDefaultBanner("home")]);
  const flagship = (await getFeaturedComparisons(lang)).pairs[0];

  return (
    <div className="space-y-8">
      {/* Tells search engines the site's name and that it can be searched from its own address. */}
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebSite", name: siteConfig.name, url: `${siteConfig.url}${urls.home(lang)}`, inLanguage: lang, description: siteConfig.description[lang],
        potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${siteConfig.url}/${lang}/search?q={search_term_string}` }, "query-input": "required name=search_term_string" } }} />
      {/* Dark hero panel: headline on the left, intro on the right, then a scrolling row of competitions. */}
      <section className="relative isolate overflow-hidden rounded-3xl bg-ink px-5 py-8 text-on-ink sm:px-10 sm:py-12">
        {banner && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={banner.url} {...phoneVersion(banner.url)} alt="" aria-hidden="true" fetchPriority="high" className="absolute inset-0 -z-10 h-full w-full object-cover" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-black/60 via-black/65 to-black/85" />
          </>
        )}
        <div className="grid gap-6 lg:grid-cols-2 lg:items-end">
          <h1 className="display text-4xl sm:text-6xl lg:text-7xl">
            {t.home.heroLead} <span className="accent-text">{t.home.heroAccent}</span>
          </h1>
          <p className="max-w-md text-base text-on-ink-muted sm:text-lg lg:justify-self-end">{t.home.heroIntro}</p>
        </div>
        {/* The two first actions, in view without scrolling: look someone up, or open the comparison everyone argues about. */}
        <div className="mt-6 grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-stretch">
          <form action={urls.search(lang)} method="get" role="search" className="flex min-w-0 items-center gap-2 rounded-2xl border border-ink-border bg-ink-surface/80 p-2 backdrop-blur-sm">
            <label className="sr-only" htmlFor="hero-search">{t.search.label}</label>
            <input id="hero-search" name="q" type="search" required minLength={2} placeholder={t.search.placeholder} autoComplete="off" enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-base text-on-ink outline-none placeholder:text-on-ink-muted" />
            <button type="submit" className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent">{t.search.label}</button>
          </form>
          {flagship && (
            <Link href={urls.compare(lang, segmentOf(flagship.type), flagship.sides.map((x) => x.slug))} className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-ink-border bg-ink-surface/80 px-4 py-2.5 backdrop-blur-sm hover:border-on-ink-muted">
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold uppercase tracking-widest text-on-ink-muted">{t.home.flagship}</span>
                <span className="block font-semibold leading-tight">{flagship.sides[0].name} <span className="font-normal text-on-ink-muted">{t.grades.vs}</span> {flagship.sides[1].name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono text-sm font-bold"><span className="text-accent">{flagship.sides[0].grade?.toFixed(1)}</span><span className="text-on-ink-muted">–</span><span className="text-accent">{flagship.sides[1].grade?.toFixed(1)}</span><span aria-hidden="true" className="ml-1 text-on-ink-muted">→</span></span>
            </Link>
          )}
        </div>
        {/* The rankings, one tap away: pick who is ranked here, then the measure and filters on the page itself. */}
        <nav aria-label={t.grades.rankings} className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-widest text-on-ink-muted">{t.grades.rankings}</span>
          {(Object.keys(TYPE_SEGMENTS) as TypeSegment[]).map((seg) => (
            <Link key={seg} href={urls.rankings(lang, seg)} className="rounded-full border border-ink-border bg-ink-surface/80 px-3 py-1.5 font-medium text-on-ink backdrop-blur-sm hover:border-accent">{t.grades.types[TYPE_SEGMENTS[seg]]}</Link>
          ))}
        </nav>
        <h2 className="mb-3 mt-8 text-xs font-semibold uppercase tracking-widest text-on-ink-muted">{t.home.browse}</h2>
        <ScrollRow tone="dark" previousLabel={t.common.previous} nextLabel={t.common.next} className="-mx-5 flex snap-x gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
          {competitions.filter((c) => c.currentSeasonLabel).map((c) => (
            <li key={c.id} className="w-40 shrink-0 snap-start sm:w-44">
              <Link href={urls.competition(lang, c.slug)} className="flex h-24 flex-col justify-between rounded-2xl border border-ink-border bg-ink-surface/80 p-3 backdrop-blur-sm hover:border-on-ink-muted">
                <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-tight">{c.name}</span><CompetitionLogo url={c.logoUrl} size={36} /></span>
              </Link>
            </li>
          ))}
        </ScrollRow>
      </section>

      <TopGraded type="club" locale={lang} />
      <FeaturedComparisons locale={lang} />
      <AdSlot placement="leaderboard" locale={lang} />
      <TopGraded type="player" locale={lang} />
      <TopGraded type="national_team" locale={lang} />
      <TopGraded type="manager" locale={lang} />
      <div className="lg:hidden"><AdSlot placement="rectangle" locale={lang} /></div>
      <CompetitionGroups competitions={competitions} locale={lang} />
      {/* The hero photograph's licence asks for a credit; it sits here rather than over the picture. */}
      {banner && (
        <p className="text-center text-[11px] text-muted">
          {t.home.heroPhoto}: {banner.sourceUrl ? <a href={banner.sourceUrl} rel="noopener nofollow" className="underline-offset-2 hover:underline">{banner.credit ?? "Wikimedia Commons"}</a> : banner.credit}
        </p>
      )}
    </div>
  );
}
