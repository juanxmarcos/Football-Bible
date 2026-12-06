import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { JsonLd } from "@/components/Breadcrumbs";
import { TeamBadge, TeamLink } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { ExpandableSeasons } from "@/components/ExpandableSeasons";
import { Flag } from "@/components/Flag";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner, getTeamBanner, getTeamPhotoBanner } from "@/lib/data/shared";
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
  return pageMetadata(lang, club.name, getDictionary(lang).club.description(club.name), { en: urls.club("en", club.slug), es: urls.club("es", club.slug) }, false);
}

export default async function ClubPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const club = await getClub(lang, slug);
  if (!club) notFound();
  const t = getDictionary(lang);
  const { manager, squad } = await getClubPeople(lang, club.id);
  const grades = await getEntityGrades(lang, "club", club.id);
  const banner = await getTeamBanner(club.id);
  const pct = (won: number, played: number) => (played ? `${Math.round((100 * won) / played)}%` : null);
  const seasonColumns = [
    { key: "position", label: t.table.pos, title: t.table.position, strong: true }, { key: "played", label: t.table.played, title: t.table.playedLong }, { key: "won", label: t.table.won, title: t.table.wonLong },
    { key: "drawn", label: t.table.drawn, title: t.table.drawnLong }, { key: "lost", label: t.table.lost, title: t.table.lostLong }, { key: "gf", label: t.table.goalsFor, title: t.table.goalsForLong },
    { key: "ga", label: t.table.goalsAgainst, title: t.table.goalsAgainstLong }, { key: "points", label: t.table.points, title: t.table.pointsLong }, { key: "win", label: t.club.winPct, strong: true },
  ];
  const scorers = await getScorers(lang, { teamId: club.id }, 8);
  const squadGroups = (["GK", "DF", "MF", "FW", "other"] as const)
    .map((key) => ({ key, players: squad.filter((p: SquadPlayer) => (p.position ?? "other") === key) }))
    .filter((g) => g.players.length > 0);
  // The domestic league leads; other competitions of the season are listed beneath it.
  const currentAll = club.seasons.filter((s) => s.isCurrent);
  const current = currentAll.find((s) => s.kind === "league") ?? currentAll[0];
  const currentOthers = currentAll.filter((s) => s !== current);
  const num = "px-2 py-1.5 text-right font-mono tabular-nums";
  const head = "px-2 py-1.5 text-right font-medium";

  const compact = (n: number) => new Intl.NumberFormat(lang === "es" ? "es-ES" : "en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(n);
  // A figure taken from a publication is shown with where it came from and when.
  const figure = (text: string, f: { asOf: string; source: string }) => <><span className="font-mono">{text}</span><span className="block text-[11px] text-muted">{f.source} · {f.asOf.slice(0, 4)}</span></>;
  const facts: [string, React.ReactNode][] = [
    [t.club.fullName, club.officialName],
    [t.club.manager, manager ? <Link href={urls.manager(lang, manager.slug)} className="text-accent hover:underline">{manager.name}</Link> : null],
    [t.common.founded, club.foundedYear ? <span className="font-mono">{club.foundedYear}</span> : null],
    [t.common.stadium, club.stadium?.name],
    [t.common.capacity, club.stadium?.capacity ? <span className="font-mono">{formatNumber(club.stadium.capacity, lang)}</span> : null],
    [t.club.socialFollowers, club.figures.social_followers ? <span className="font-mono">{compact(club.figures.social_followers.value)}</span> : null],
    [t.club.avgAttendance, club.figures.avg_attendance ? figure(formatNumber(club.figures.avg_attendance.value, lang), club.figures.avg_attendance) : null],
    [t.club.shirtSales, club.figures.shirt_sales ? figure(compact(club.figures.shirt_sales.value), club.figures.shirt_sales) : null],
    [t.club.valuation, club.figures.valuation_eur ? figure(`€${compact(club.figures.valuation_eur.value)}`, club.figures.valuation_eur) : null],
    [t.common.city, club.city],
    [t.common.country, club.country],
    [t.common.website, club.website ? <a href={club.website} rel="noopener nofollow" className="break-all text-accent hover:underline">{club.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a> : null],
  ];

  return (
    <div>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "SportsTeam", name: club.name, sport: "Association football",
        url: `${siteConfig.url}${urls.club(lang, club.slug)}`,
        ...(club.officialName ? { legalName: club.officialName } : {}),
        ...(club.foundedYear ? { foundingDate: String(club.foundedYear) } : {}),
        ...(club.stadium ? { location: { "@type": "StadiumOrArena", name: club.stadium.name } } : {}),
      }} />

      <PageHero locale={lang} banner={banner ?? await getTeamPhotoBanner(club.id) ?? getDefaultBanner(club.slug)} crumbs={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.nav.clubs, href: urls.clubs(lang) },
        { name: club.name, href: urls.club(lang, club.slug) },
      ]} title={club.name}
        badge={<TeamBadge team={{ id: club.id, name: club.name, kind: "club" }} size="lg" />}
        subtitle={<><Flag code={club.flag} /> {[club.city, club.country].filter(Boolean).join(", ")}</>}
        aside={<span className="flex shrink-0 flex-col items-center gap-2"><HeaderRing grades={grades} /><Link href={urls.compare(lang, "clubs", [club.slug])} className="rounded-full border border-white/40 bg-black/40 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/70">{t.grades.compareWith}</Link></span>} />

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
              {currentOthers.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {currentOthers.map((s) => (
                    <li key={s.competition.slug}>
                      <Link href={urls.season(lang, s.competition.slug, s.seasonSlug)} className="card inline-block px-3 py-1.5 hover:border-accent">
                        <span className="font-medium">{s.competition.name}</span>{" "}
                        <span className="text-muted">{t.table.position.toLowerCase()} <span className="font-mono">{s.position}</span> · {s.played} {t.table.playedLong.toLowerCase()} · {s.points} {t.table.pointsLong.toLowerCase()}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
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
              <h2 id="scorers" className="mb-2 text-xl font-bold tracking-tight">{t.club.topScorers} <span className="text-base font-normal text-muted">{t.club.allCompetitionsThisSeason}</span></h2>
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
                    {row.competition.key === "premier-league" && row.won.length > 0 && (
                      <p className="mt-1 text-xs text-muted">{t.club.englishTitlesNote(row.won.length, row.won.filter((label) => Number(label.slice(0, 4)) >= 1992).length)}</p>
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

          {club.allSeasons.length > 0 && (
            <section aria-labelledby="seasons">
              <h2 id="seasons" className="mb-1 text-xl font-bold tracking-tight">{t.club.seasonRecord}</h2>
              <p className="mb-2 text-xs text-muted">{t.club.clickSeason}</p>
              <ExpandableSeasons seasonLabel={t.common.season} detailLabel={t.nav.competitions} columns={seasonColumns}
                groups={club.allSeasons.map((s) => ({
                  id: String(s.startYear), label: s.label, summary: s.competitions.length === 1 ? s.competitions[0].competition.name : t.club.allCompetitions,
                  // The consolidated row shows the league position; points only make sense per competition.
                  totals: { position: s.competitions.find((c) => c.position !== null)?.position ?? null, played: s.played, won: s.won, drawn: s.drawn, lost: s.lost, gf: s.goalsFor, ga: s.goalsAgainst, points: s.competitions.length === 1 ? s.competitions[0].points : null, win: pct(s.won, s.played) },
                  details: s.competitions.map((c) => ({
                    label: c.competition.name, href: urls.season(lang, c.competition.slug, c.seasonSlug),
                    values: { position: c.position, played: c.played, won: c.won, drawn: c.drawn, lost: c.lost, gf: c.goalsFor, ga: c.goalsAgainst, points: c.points, win: pct(c.won, c.played) },
                  })),
                }))} />
            </section>
          )}

          {club.alumni.length > 0 && (
            <section aria-labelledby="former-players">
              <h2 id="former-players" className="mb-2 text-xl font-bold tracking-tight">{t.club.formerPlayers}</h2>
              <ul className="card grid grid-cols-1 gap-x-6 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {club.alumni.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex items-baseline gap-2 border-b border-border py-1.5 last:border-0">
                    {p.slug ? <Link href={urls.player(lang, p.slug)} className="truncate font-medium hover:underline">{p.name}</Link> : <span className="truncate font-medium">{p.name}</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs text-muted">{t.club.formerPlayersNote}</p>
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

        <aside className="order-first space-y-6 lg:order-none">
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
            <p className="border-t border-border px-3 py-1.5 text-[11px]"><Link href={urls.reportCorrection(lang, "club", club.slug)} className="text-muted underline-offset-2 hover:text-foreground hover:underline">{t.common.reportLink}</Link></p>
          </section>
          <AdSlot placement="sidebar" locale={lang} />
        </aside>
      </div>
    </div>
  );
}
