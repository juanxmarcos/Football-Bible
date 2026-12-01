import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { Breadcrumbs, JsonLd } from "@/components/Breadcrumbs";
import { TeamBadge, TeamLink } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { Flag } from "@/components/Flag";
import { GradePanel, HeaderRing } from "@/components/Grades";
import { getClub, listCurrentClubSlugs } from "@/lib/data/clubs";
import { getEntityGrades } from "@/lib/data/grades";
import { ScorersTable } from "@/components/ScorersTable";
import { getClubPeople, getScorers, type SquadPlayer } from "@/lib/data/people";
import { formatDate, formatNumber } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/clubs/[slug]">;

/** Clubs in a current season are built ahead of time; the rest on first visit. */
export async function generateStaticParams() {
  const slugs = await listCurrentClubSlugs();
  return locales.flatMap((lang) => slugs.map((slug) => ({ lang, slug })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};
  const club = await getClub(lang, slug);
  if (!club) return {};
  return pageMetadata(lang, club.name, getDictionary(lang).club.description(club.name), { en: urls.club("en", club.slug), es: urls.club("es", club.slug) });
}

export default async function ClubPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const club = await getClub(lang, slug);
  if (!club) notFound();
  const t = getDictionary(lang);
  const { manager, squad } = await getClubPeople(lang, club.id);
  const grades = await getEntityGrades(lang, "club", club.id);
  const scorers = await getScorers(lang, { teamId: club.id }, 8);
  const squadGroups = (["GK", "DF", "MF", "FW", "other"] as const)
    .map((key) => ({ key, players: squad.filter((p: SquadPlayer) => (p.position ?? "other") === key) }))
    .filter((g) => g.players.length > 0);
  const current = club.seasons.find((s) => s.isCurrent);
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  const head = "px-2 py-1.5 text-right font-medium";

  const facts: [string, React.ReactNode][] = [
    [t.club.fullName, club.officialName],
    [t.club.manager, manager ? <Link href={urls.manager(lang, manager.slug)} className="text-accent hover:underline">{manager.name}</Link> : null],
    [t.common.founded, club.foundedYear ? <span className="font-mono">{club.foundedYear}</span> : null],
    [t.common.stadium, club.stadium?.name],
    [t.common.capacity, club.stadium?.capacity ? <span className="font-mono">{formatNumber(club.stadium.capacity, lang)}</span> : null],
    [t.common.city, club.city],
    [t.common.country, club.country],
    [t.common.website, club.website ? <a href={club.website} rel="noopener nofollow" className="break-all text-accent hover:underline">{club.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a> : null],
  ];

  return (
    <div>
      <Breadcrumbs items={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.nav.clubs, href: urls.clubs(lang) },
        { name: club.name, href: urls.club(lang, club.slug) },
      ]} />
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "SportsTeam", name: club.name, sport: "Association football",
        url: `${siteConfig.url}${urls.club(lang, club.slug)}`,
        ...(club.officialName ? { legalName: club.officialName } : {}),
        ...(club.foundedYear ? { foundingDate: String(club.foundedYear) } : {}),
        ...(club.stadium ? { location: { "@type": "StadiumOrArena", name: club.stadium.name } } : {}),
      }} />

      <div className="flex items-center gap-3">
        <TeamBadge team={{ id: club.id, name: club.name, kind: "club" }} size="lg" />
        <div className="min-w-0">
          <h1 className="display text-3xl sm:text-5xl">{club.name}</h1>
          <p className="text-sm text-muted"><Flag code={club.flag} /> {[club.city, club.country].filter(Boolean).join(", ")}</p>
        </div>
        <HeaderRing grades={grades} />
      </div>

      <div className="my-5"><AdSlot placement="leaderboard" locale={lang} /></div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          {current && (
            <section aria-labelledby="current">
              <h2 id="current" className="mb-2 text-xl font-bold tracking-tight">
                {t.club.currentSeason}{" "}
                <Link href={urls.season(lang, current.competition.slug, current.seasonSlug)} className="text-base font-normal text-accent hover:underline">
                  {current.competition.name} <span className="font-mono">{current.seasonLabel}</span>
                </Link>
              </h2>
              {/* Cards instead of a table: readable on a phone without scrolling. */}
              <dl className="grid grid-cols-4 gap-2 text-center sm:grid-cols-8">
                {([
                  [t.table.position, current.position], [t.table.playedLong, current.played], [t.table.wonLong, current.won], [t.table.drawnLong, current.drawn],
                  [t.table.lostLong, current.lost], [t.table.goalsForLong, current.goalsFor], [t.table.goalsAgainstLong, current.goalsAgainst], [t.table.pointsLong, current.points],
                ] as const).map(([label, value]) => (
                  <div key={label} className="card px-1 py-2">
                    <dd className="font-mono text-xl font-bold tracking-tight tabular-nums">{value}</dd>
                    <dt className="text-[10px] leading-tight text-muted">{label}</dt>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {squad.length > 0 && (
            <section aria-labelledby="squad">
              <h2 id="squad" className="mb-2 text-xl font-bold tracking-tight">{t.club.squad}</h2>
              <div className="card overflow-x-auto">
                <table className="w-full min-w-max border-collapse text-sm">
                  <thead className="border-b border-border text-xs text-muted">
                    <tr>
                      <th scope="col" className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)]">{t.nav.players}</th>
                      <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.person.nationality}</th>
                      <th scope="col" className={head}>{t.person.age}</th>
                      <th scope="col" className={`${head} hidden sm:table-cell`}>{t.person.joined}</th>
                      <th scope="col" className={head}>{t.person.apps}</th>
                      <th scope="col" className={head}>{t.person.goals}</th>
                    </tr>
                  </thead>
                  {squadGroups.map((group) => (
                    <tbody key={group.key}>
                      <tr className="border-b border-border bg-surface-2">
                        <th scope="colgroup" colSpan={6} className="sticky left-0 px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-widest text-muted">{t.person.positionsPlural[group.key]}</th>
                      </tr>
                      {group.players.map((p) => (
                        <tr key={p.id} className="border-b border-border last:border-0">
                          <th scope="row" className="sticky left-0 z-10 max-w-[10.5rem] truncate bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)] sm:max-w-none">
                            <Link href={urls.player(lang, p.slug)} className="hover:underline">{p.name}</Link>
                          </th>
                          <td className="whitespace-nowrap px-2 py-1.5 text-muted"><Flag code={p.flag} /> {p.country ?? t.common.notAvailable}</td>
                          <td className={num}>{p.age ?? t.common.notAvailable}</td>
                          <td className={`${num} hidden text-muted sm:table-cell`}>{p.since ?? t.common.notAvailable}</td>
                          <td className={num}>{p.appearances ?? t.common.notAvailable}</td>
                          <td className={num}>{p.goals ?? t.common.notAvailable}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
              <p className="mt-1.5 max-w-3xl text-xs text-muted">{t.club.squadNote} {t.person.statsNote}</p>
            </section>
          )}

          {scorers.length > 0 && (
            <section aria-labelledby="scorers">
              <h2 id="scorers" className="mb-2 text-xl font-bold tracking-tight">{t.club.topScorers}</h2>
              <ScorersTable rows={scorers} locale={lang} showTeam={false} />
            </section>
          )}

          {club.titles.length > 0 && (
            <section aria-labelledby="honours">
              <h2 id="honours" className="mb-2 text-xl font-bold tracking-tight">{t.club.honours}</h2>
              <ul className="space-y-2">
                {club.titles.map((row) => (
                  <li key={row.competition.slug} className="card px-3 py-2 text-sm">
                    <Link href={urls.competition(lang, row.competition.slug)} className="font-medium hover:underline">{row.competition.name}</Link>
                    {row.won.length > 0 && (
                      <p className="mt-1"><span className="font-medium">{t.club.champions} ({row.won.length}):</span> <span className="font-mono text-xs text-muted">{row.won.join(", ")}</span></p>
                    )}
                    {row.runnerUp.length > 0 && (
                      <p className="mt-1"><span className="font-medium">{t.club.runnersUp} ({row.runnerUp.length}):</span> <span className="font-mono text-xs text-muted">{row.runnerUp.join(", ")}</span></p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="lg:hidden"><AdSlot placement="rectangle" locale={lang} /></div>

          {club.seasons.length > 0 && (
            <section aria-labelledby="seasons">
              <h2 id="seasons" className="mb-2 text-xl font-bold tracking-tight">{t.club.seasonRecord}</h2>
              <div className="card overflow-x-auto">
                <table className="w-full min-w-max border-collapse text-sm">
                  <thead className="border-b border-border text-xs text-muted">
                    <tr>
                      <th scope="col" className="sticky left-0 z-10 bg-surface px-2 py-1.5 text-left font-medium shadow-[1px_0_0_var(--border)]">{t.common.season}</th>
                      <th scope="col" className="hidden px-2 py-1.5 text-left font-medium sm:table-cell">{t.nav.competitions}</th>
                      <th scope="col" className={head}><abbr title={t.table.position} className="no-underline">{t.table.pos}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.playedLong} className="no-underline">{t.table.played}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.wonLong} className="no-underline">{t.table.won}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.drawnLong} className="no-underline">{t.table.drawn}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.lostLong} className="no-underline">{t.table.lost}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.goalsForLong} className="no-underline">{t.table.goalsFor}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.goalsAgainstLong} className="no-underline">{t.table.goalsAgainst}</abbr></th>
                      <th scope="col" className={head}><abbr title={t.table.pointsLong} className="no-underline">{t.table.points}</abbr></th>
                    </tr>
                  </thead>
                  <tbody>
                    {club.seasons.map((s) => (
                      <tr key={`${s.competition.slug}-${s.seasonSlug}`} className="border-b border-border last:border-0">
                        <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-surface px-2 py-1.5 text-left font-mono font-normal tabular-nums shadow-[1px_0_0_var(--border)]">
                          <Link href={urls.season(lang, s.competition.slug, s.seasonSlug)} className="text-accent hover:underline">{s.seasonLabel}</Link>
                        </th>
                        <td className="hidden px-2 py-1.5 sm:table-cell">{s.competition.name}</td>
                        <td className={`${num} font-semibold`}>{s.position}</td>
                        <td className={num}>{s.played}</td>
                        <td className={num}>{s.won}</td>
                        <td className={num}>{s.drawn}</td>
                        <td className={num}>{s.lost}</td>
                        <td className={num}>{s.goalsFor}</td>
                        <td className={num}>{s.goalsAgainst}</td>
                        <td className={`${num} font-semibold`}>{s.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {club.recentMatches.length > 0 && (
            <section aria-labelledby="recent">
              <h2 id="recent" className="mb-2 text-xl font-bold tracking-tight">{t.club.recentResults}</h2>
              <ul className="card divide-y divide-border overflow-hidden text-sm">
                {club.recentMatches.map((m) => (
                  <li key={m.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.25rem_minmax(0,1fr)] items-center gap-2 px-2 py-1.5">
                    <span className="font-mono text-xs text-muted">{m.date ? formatDate(m.date, lang) : ""}</span>
                    <span className="truncate text-right"><TeamLink team={m.home} locale={lang} className={m.home.id === club.id ? "font-semibold" : ""} /></span>
                    <span className="text-center font-mono tabular-nums">{m.homeScore}–{m.awayScore}</span>
                    <span className="truncate"><TeamLink team={m.away} locale={lang} className={m.away.id === club.id ? "font-semibold" : ""} /></span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <GradePanel grades={grades} locale={lang} />
          <section aria-labelledby="facts" className="card">
            <h2 id="facts" className="border-b border-border px-3 py-2 text-sm font-semibold">{t.club.facts}</h2>
            <dl className="divide-y divide-border text-sm">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 px-3 py-1.5">
                  <dt className="shrink-0 text-muted">{label}</dt>
                  <dd className="min-w-0 text-right">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <AdSlot placement="sidebar" locale={lang} />
        </aside>
      </div>
    </div>
  );
}
