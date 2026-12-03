import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { JsonLd } from "@/components/Breadcrumbs";
import { CompetitionLogo } from "@/components/CompetitionGroups";
import { StandingsTable } from "@/components/StandingsTable";
import { PageHero } from "@/components/PageHero";
import { Initials, TeamLink } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { getCompetition, getSeason, listCompetitions } from "@/lib/data/competitions";
import { ScorersTable } from "@/components/ScorersTable";
import { getScorers } from "@/lib/data/people";
import { getCompetitionBanner } from "@/lib/data/shared";
import { formatDate } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/competitions/[slug]">;

export async function generateStaticParams() {
  const all = await Promise.all(locales.map(async (lang) => (await listCompetitions(lang)).map((c) => ({ lang, slug: c.slug }))));
  return all.flat();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};
  const competition = await getCompetition(lang, slug);
  if (!competition) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, competition.name, t.competition.description(competition.name), {
    en: urls.competition("en", competition.slugs.en), es: urls.competition("es", competition.slugs.es),
  });
}

export default async function CompetitionPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const competition = await getCompetition(lang, slug);
  if (!competition) notFound();
  const t = getDictionary(lang);

  const current = competition.seasons.find((s) => s.isCurrent) ?? null;
  const season = current ? await getSeason(lang, competition.id, current.slug) : null;
  const scorers = season ? await getScorers(lang, { seasonId: season.id }, 10) : [];
  const holders = competition.seasons.find((s) => s.winner)?.winner ?? null;
  const isLeague = competition.kind === "league";
  // For tournaments, the two most recent editions with full results can be set side by side.
  const complete = isLeague ? [] : competition.seasons.filter((s) => s.hasDetail && s.winner);
  const editionPair = complete.length >= 2 ? [complete[1], complete[0]] as const : null;

  return (
    <div>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "SportsOrganization", name: competition.name, sport: "Association football",
        url: `${siteConfig.url}${urls.competition(lang, competition.slug)}`,
        ...(competition.foundedYear ? { foundingDate: String(competition.foundedYear) } : {}),
      }} />

      <PageHero locale={lang} banner={await getCompetitionBanner(competition.id, competition.slugs.en)} crumbs={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.nav.competitions, href: urls.competitions(lang) },
        { name: competition.name, href: urls.competition(lang, competition.slug) },
      ]} title={competition.name}
        badge={competition.logoUrl ? <CompetitionLogo url={competition.logoUrl} size={64} /> : <Initials name={competition.name} size="lg" />}
        subtitle={[competition.country, competition.foundedYear ? `${t.common.founded} ${competition.foundedYear}` : null].filter(Boolean).join(" · ")} />
      {holders && <p className="mt-3 text-sm"><span className="text-muted">{t.competition.holders}:</span> <TeamLink team={holders} locale={lang} className="font-medium" /></p>}
      {competition.format && <p className="mt-2 max-w-3xl text-sm text-muted"><span className="font-medium text-foreground">{t.competition.format}:</span> {competition.format}</p>}

      <div className="my-5"><AdSlot placement="leaderboard" locale={lang} /></div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          {current && season && season.standings.length > 0 && !season.standings.some((r) => r.stage?.kind === "group") && (
            <section aria-labelledby="standings">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
                <h2 id="standings" className="text-xl font-bold tracking-tight">{t.competition.standings} <span className="font-mono text-base font-normal text-muted">{current.label}</span></h2>
                <Link href={urls.season(lang, competition.slug, current.slug)} className="text-sm text-accent hover:underline">{t.competition.viewSeason} →</Link>
              </div>
              <StandingsTable rows={season.standings} locale={lang} />
              {season.lastResultDate && <p className="mt-1.5 text-xs text-muted">{t.common.dataThrough} {formatDate(season.lastResultDate, lang)}.</p>}
            </section>
          )}

          {scorers.length > 0 && current && (
            <section aria-labelledby="scorers">
              <h2 id="scorers" className="mb-2 text-xl font-bold tracking-tight">{t.person.topScorers} <span className="font-mono text-base font-normal text-muted">{current.label}</span></h2>
              <ScorersTable rows={scorers} locale={lang} />
            </section>
          )}

          <div className="lg:hidden"><AdSlot placement="rectangle" locale={lang} /></div>

          {competition.mostSuccessful.length > 0 && (
            <section aria-labelledby="most-successful">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
                <h2 id="most-successful" className="text-xl font-bold tracking-tight">{t.competition.mostSuccessful}</h2>
                <Link href={urls.competitionWinners(lang, competition.slug)} className="text-sm text-accent hover:underline">{t.edition.winnersLink(competition.teamKind === "national")} →</Link>
              </div>
              <div className="card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-border text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-2 py-1.5 text-left font-medium">{isLeague ? t.table.club : t.table.team}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.competition.titles}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{t.competition.lastTitle}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {competition.mostSuccessful.map((row) => (
                      <tr key={row.team.id} className="border-b border-border last:border-0">
                        <th scope="row" className="px-2 py-1.5 text-left font-medium"><TeamLink team={row.team} locale={lang} /></th>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums">{row.titles}</td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted">{row.lastTitle}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-labelledby="winners">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id="winners" className="text-xl font-bold tracking-tight">{t.competition.winners}</h2>
              {editionPair && <Link href={urls.editions(lang, competition.slug, editionPair[0].slug, editionPair[1].slug)} className="text-sm text-accent hover:underline">{t.edition.compareLink(editionPair[0].label, editionPair[1].label)} →</Link>}
            </div>
            {competition.verified && (
              <p className="mb-2 text-xs text-muted">
                {competition.verified.url
                  ? <a href={competition.verified.url} rel="noopener nofollow" className="underline-offset-2 hover:underline">{t.common.verifiedAgainst(competition.verified.source, formatDate(competition.verified.at, lang))}</a>
                  : t.common.verifiedAgainst(competition.verified.source, formatDate(competition.verified.at, lang))}
              </p>
            )}
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.common.season}</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.competition.winner}</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.competition.runnerUp}</th>
                  </tr>
                </thead>
                <tbody>
                  {competition.seasons.filter((s, i) => !(i === 0 && !s.winner)).map((s) => (
                    <tr key={s.id} className="border-b border-border last:border-0">
                      <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-mono font-normal tabular-nums">
                        {s.hasDetail ? <Link href={urls.season(lang, competition.slug, s.slug)} className="text-accent hover:underline">{s.label}</Link> : s.label}
                      </th>
                      <td className="px-2 py-1.5 font-medium">{s.winner ? <TeamLink team={s.winner} locale={lang} /> : <span className="font-normal text-muted">{t.common.notAvailable}</span>}</td>
                      <td className="px-2 py-1.5">{s.runnerUp ? <TeamLink team={s.runnerUp} locale={lang} /> : <span className="text-muted">{t.common.notAvailable}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
        <aside className="hidden lg:block"><div className="sticky top-4"><AdSlot placement="sidebar" locale={lang} /></div></aside>
      </div>
    </div>
  );
}
