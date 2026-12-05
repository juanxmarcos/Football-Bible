import Link from "next/link";
import { siteConfig } from "../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { JsonLd } from "@/components/Breadcrumbs";
import { YOUTH_TROPHY } from "@/lib/grading/formulas";
import { ExpandableSeasons } from "@/components/ExpandableSeasons";
import { Flag } from "@/components/Flag";
import { PageHero, type Banner } from "@/components/PageHero";
import { GradePanel, HeaderRing } from "@/components/Grades";
import type { EntityGrades } from "@/lib/data/grades";
import { PersonBadge, TeamLink } from "@/components/TeamLink";
import { getDictionary, type Locale } from "@/lib/i18n";
import type { CareerRow, PersonDetail } from "@/lib/data/people";
import { cleanCredit, formatDate, formatNumber } from "@/lib/format";
import { urls } from "@/lib/urls";

const num = "px-2 py-1.5 text-right font-mono tabular-nums";
const head = "px-2 py-1.5 text-right font-medium";

function TeamCell({ row, locale }: { row: CareerRow; locale: Locale }) {
  return row.team ? <TeamLink team={row.team} locale={locale} /> : <span>{row.teamName}</span>;
}

function years(row: CareerRow, present: string): string {
  if (row.startYear === null && row.endYear === null) return "—";
  if (!row.isCurrent && row.endYear === row.startYear) return String(row.startYear);
  const end = row.isCurrent || (row.endYear === null && row.startYear !== null) ? (row.isCurrent ? present : "") : String(row.endYear);
  return `${row.startYear ?? ""}–${end}`;
}

function CareerTable({ rows, locale, appsLabel }: { rows: CareerRow[]; locale: Locale; appsLabel: string }) {
  const t = getDictionary(locale);
  const total = (key: "appearances" | "goals") => (rows.some((r) => r[key] !== null) ? rows.reduce((sum, r) => sum + (r[key] ?? 0), 0) : null);
  return (
    <div className="card overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th scope="col" className="w-28 px-2 py-1.5 text-left font-medium">{t.person.years}</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">{t.person.team}</th>
            <th scope="col" className={head}>{appsLabel}</th>
            <th scope="col" className={head}>{t.person.goals}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums text-muted">{years(row, t.person.present)}</td>
              <th scope="row" className="px-2 py-1.5 text-left font-medium"><span className="inline-flex flex-wrap items-center gap-x-2"><TeamCell row={row} locale={locale} />{row.isLoan && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{t.person.loan}</span>}</span></th>
              <td className={num}>{row.appearances ?? t.common.notAvailable}</td>
              <td className={num}>{row.goals ?? t.common.notAvailable}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && total("appearances") !== null && (
          <tfoot className="border-t border-border bg-surface-2 font-semibold">
            <tr>
              <td className="px-2 py-1.5" />
              <th scope="row" className="px-2 py-1.5 text-left">{t.person.total}</th>
              <td className={num}>{total("appearances")}</td>
              <td className={num}>{total("goals") ?? t.common.notAvailable}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Shared layout for player and manager pages; `role` decides which sections lead. */
export function PersonPage({ person, role, locale, grades, banner }: { person: PersonDetail; role: "player" | "manager"; locale: Locale; grades: EntityGrades | null; banner: Banner | null }) {
  const t = getDictionary(locale);
  const self = role === "player" ? urls.player(locale, person.slug) : urls.manager(locale, person.slug);
  const currentTeam = role === "player" ? person.currentTeam : person.currentManagedTeam;
  const subtitle = [role === "player" && person.position ? t.person.positions[person.position] : role === "manager" ? t.club.manager : null, currentTeam?.name ?? (role === "player" ? person.currentTeamName : null)].filter(Boolean).join(" · ");

  const facts: [string, React.ReactNode][] = [
    [role === "player" ? t.person.currentClub : t.person.currentTeam, currentTeam ? <TeamLink team={currentTeam} locale={locale} className="text-accent" /> : role === "player" ? person.currentTeamName : null],
    [t.person.age, person.age !== null ? <span className="font-mono">{person.age}</span> : null],
    [t.person.born, person.birthDate ? formatDate(person.birthDate, locale) : null],
    [t.person.died, person.deathDate ? formatDate(person.deathDate, locale) : null],
    [t.person.birthPlace, person.birthPlace],
    [t.person.nationality, person.country ? <><Flag code={person.flag} /> {person.country}</> : null],
    [t.person.position, role === "player" && person.position ? <>{t.person.positions[person.position]}{person.secondaryPositions.length > 0 && <span className="block text-xs text-muted">{person.secondaryPositions.join(", ")}</span>}</> : null],
    [t.person.height, role === "player" && person.heightCm ? <span className="font-mono">{(person.heightCm / 100).toFixed(2)} m</span> : null],
  ];

  const managerTable = person.managerCareer.length > 0 && (
    <section aria-labelledby="managerial">
      <h2 id="managerial" className="mb-2 text-xl font-bold tracking-tight">{t.person.managerialCareer}</h2>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th scope="col" className="w-28 px-2 py-1.5 text-left font-medium">{t.person.years}</th>
              <th scope="col" className="sticky left-0 bg-surface px-2 py-1.5 text-left font-medium">{t.person.team}</th>
              <th scope="col" className={head}><abbr title={t.table.playedLong} className="no-underline">{t.person.matches}</abbr></th>
              <th scope="col" className={head}><abbr title={t.table.wonLong} className="no-underline">{t.table.won}</abbr></th>
              <th scope="col" className={head}><abbr title={t.table.drawnLong} className="no-underline">{t.table.drawn}</abbr></th>
              <th scope="col" className={head}><abbr title={t.table.lostLong} className="no-underline">{t.table.lost}</abbr></th>
              <th scope="col" className={head}>{t.person.winPct}</th>
            </tr>
          </thead>
          <tbody>
            {person.managerCareer.map((row, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums text-muted">{years(row, t.person.present)}</td>
                <th scope="row" className="px-2 py-1.5 text-left font-medium"><TeamCell row={row} locale={locale} /></th>
                {row.played > 0 ? (
                  <>
                    <td className={num}>{row.played}</td><td className={num}>{row.won}</td><td className={num}>{row.drawn}</td><td className={num}>{row.lost}</td>
                    <td className={`${num} font-semibold`}>{formatNumber(Math.round((row.won / row.played) * 1000) / 10, locale)}</td>
                  </>
                ) : (
                  <td colSpan={5} className={`${num} text-muted`}>{t.common.notAvailable}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 max-w-3xl text-xs text-muted">{t.person.recordNote}</p>
    </section>
  );

  // Commons sometimes repeats the author text ("Unknown authorUnknown author"): show it once.
  const credit = cleanCredit(person.photo?.credit);
  const statColumns = [{ key: "apps", label: t.person.apps }, { key: "goals", label: t.person.goals, strong: true }, { key: "assists", label: t.person.assists }];
  const sum = (rows: { appearances: number | null; goals: number | null; assists: number | null }[], key: "appearances" | "goals" | "assists") => (rows.some((r) => r[key] !== null) ? rows.reduce((a, r) => a + (r[key] ?? 0), 0) : null);
  // The full list of team trophies: as a player on the player page, as a manager on the manager page.
  const youthTitles = (person.honours?.items ?? []).filter((h) => YOUTH_TROPHY.test(h.name)).reduce((sum, h) => sum + h.count, 0);
  const honoursSection = person.honours && (
      <section aria-labelledby="honours">
        <h2 id="honours" className="mb-2 text-xl font-bold tracking-tight">{t.person.honours} <span className="font-mono text-base font-semibold text-accent">{person.honours.total}</span></h2>
        {/* The grade counts senior trophies only, so the split is said where the list is. */}
        {youthTitles > 0 && <p className="mb-2 text-xs text-muted">{t.person.honoursSplit(person.honours.total - youthTitles, youthTitles)}</p>}
        <ul className="card grid gap-x-6 gap-y-0 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {person.honours.items.map((h) => (
            <li key={h.name} className="flex items-baseline justify-between gap-3 border-b border-border py-1.5 last:border-0">
              <span className="min-w-0">{h.name}</span><span className="shrink-0 font-mono font-semibold tabular-nums">{h.count}</span>
            </li>
          ))}
        </ul>
        <p className="mt-1.5 max-w-3xl text-xs text-muted">{role === "manager" ? t.person.honoursNoteManager : t.person.honoursNote}{person.honours.sourceUrl && <> <a href={person.honours.sourceUrl} rel="noopener noreferrer" target="_blank" className="text-accent hover:underline">{t.person.honoursSource}</a></>}</p>
      </section>
  );

  const playerTables = (
    <>
      {person.seasonStats.length > 0 && (
        <section aria-labelledby="season-stats">
          <h2 id="season-stats" className="mb-1 text-xl font-bold tracking-tight">{t.person.thisSeason}</h2>
          <p className="mb-2 text-xs text-muted">{t.club.clickSeason}</p>
          <ExpandableSeasons seasonLabel={t.common.season} detailLabel={t.nav.competitions} columns={statColumns} openFirst
            groups={person.seasonStats.map((s) => ({
              id: s.seasonLabel, label: s.seasonLabel, summary: s.rows.length === 1 ? s.rows[0].competition : t.club.allCompetitions,
              totals: { apps: sum(s.rows, "appearances"), goals: sum(s.rows, "goals"), assists: sum(s.rows, "assists") },
              details: s.rows.map((r) => ({ label: r.competition, values: { apps: r.appearances, goals: r.goals, assists: r.assists } })),
            }))} />
        </section>
      )}
      {role === "player" && honoursSection}
      {person.clubCareer.length > 0 && (
        <section aria-labelledby="club-career">
          <h2 id="club-career" className="mb-2 text-xl font-bold tracking-tight">{t.person.clubCareer}</h2>
          <CareerTable rows={person.clubCareer} locale={locale} appsLabel={t.person.apps} />
          <p className="mt-1.5 max-w-3xl text-xs text-muted">{t.person.statsNote}</p>
          {person.allCompetitions && (
            <div className="mt-4">
              <h3 className="mb-2 text-base font-bold tracking-tight">{t.person.allCompetitions}</h3>
              <div className="card overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead className="border-b border-border text-xs text-muted"><tr><th scope="col" className="px-3 py-2 text-left font-medium">{t.nav.competitions}</th><th scope="col" className="px-3 py-2 text-right font-medium">{t.person.apps}</th><th scope="col" className="px-3 py-2 text-right font-medium">{t.person.goals}</th></tr></thead>
                  <tbody>
                    {(["league", "cup", "continental", "other"] as const).map((key) => { const row = person.allCompetitions![key]; return row && (
                      <tr key={key} className="border-b border-border"><th scope="row" className="px-3 py-1.5 text-left font-normal">{t.person.competitionKinds[key]}</th><td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.apps}</td><td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.goals}</td></tr>
                    ); })}
                    <tr><th scope="row" className="px-3 py-2 text-left font-semibold">{t.person.total}</th><td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{person.allCompetitions.total.apps}</td><td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-accent">{person.allCompetitions.total.goals}</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-1.5 max-w-3xl text-xs text-muted">{t.person.allCompetitionsNote}</p>
            </div>
          )}
        </section>
      )}
      {person.international.length > 0 && (
        <section aria-labelledby="international">
          <h2 id="international" className="mb-2 text-xl font-bold tracking-tight">{t.person.international}</h2>
          <CareerTable rows={person.international} locale={locale} appsLabel={t.person.caps} />
        </section>
      )}
      {person.youthCareer.length > 0 && (
        <section aria-labelledby="youth">
          <h2 id="youth" className="mb-2 text-xl font-bold tracking-tight">{t.person.youthCareer}</h2>
          <CareerTable rows={person.youthCareer} locale={locale} appsLabel={t.person.apps} />
        </section>
      )}
    </>
  );

  return (
    <div>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "Person", name: person.name, url: `${siteConfig.url}${self}`,
        jobTitle: role === "player" ? "Footballer" : "Football manager",
        ...(person.birthDate ? { birthDate: person.birthDate } : {}),
        ...(person.country ? { nationality: person.country } : {}),
        ...(currentTeam ? { memberOf: { "@type": "SportsTeam", name: currentTeam.name } } : {}),
      }} />

      <PageHero locale={locale} banner={banner} crumbs={[
        { name: t.common.home, href: urls.home(locale) },
        ...(currentTeam && currentTeam.kind === "club" ? [{ name: currentTeam.name, href: urls.club(locale, currentTeam.slug) }] : []),
        { name: person.name, href: self },
      ]} title={person.name}
        badge={<PersonBadge name={person.name} photo={person.photo?.url} />}
        subtitle={<span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          {subtitle && <span><Flag code={person.flag} /> {subtitle}</span>}
          {role === "player" && (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide [text-shadow:none] ${person.retired ? "bg-white/20 text-white" : "bg-emerald-500 text-black"}`}>{person.retired ? t.person.retired : t.person.active}</span>
          )}
          {role === "manager" && person.managerStatus && (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide [text-shadow:none] ${person.managerStatus === "active" ? "bg-emerald-500 text-black" : person.managerStatus === "unattached" ? "bg-amber-400 text-black" : "bg-white/20 text-white"}`}>
              {person.managerStatus === "active" ? t.person.active : person.managerStatus === "unattached" ? t.person.unattached : t.person.retired}
            </span>
          )}
        </span>}
        aside={<span className="flex shrink-0 flex-col items-center gap-2"><HeaderRing grades={grades} /><Link href={urls.compare(locale, role === "player" ? "players" : "managers", [person.slug])} className="rounded-full border border-white/40 bg-black/40 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/70">{t.grades.compareWith}</Link></span>} />

      <div className="my-5"><AdSlot placement="leaderboard" locale={locale} /></div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          {role === "manager" ? <>{managerTable}{honoursSection}</> : playerTables}
          <div className="lg:hidden"><AdSlot placement="rectangle" locale={locale} /></div>
          {role === "manager" ? (person.isPlayer ? playerTables : null) : managerTable}
        </div>

        {/* On a phone the grade and the key facts come before the tables; on desktop they sit in the side column. */}
        <aside className="order-first space-y-6 lg:order-none">
          <GradePanel grades={grades} locale={locale} />
          <section aria-labelledby="facts" className="card overflow-hidden">
            <h2 id="facts" className="border-b border-border px-3 py-2 text-sm font-semibold">{t.club.facts}</h2>
            <dl className="divide-y divide-border text-sm">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 px-3 py-1.5">
                  <dt className="shrink-0 text-muted">{label}</dt>
                  <dd className="min-w-0 text-right">{value}</dd>
                </div>
              ))}
              {role === "player" && (
                <div className="flex justify-between gap-4 px-3 py-1.5">
                  <dt className="shrink-0 text-muted">{t.person.marketValue}</dt>
                  <dd className="min-w-0 text-right">
                    {person.marketValue ? (
                      <>
                        <span className="font-mono">{new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-GB", { style: "currency", currency: person.marketValue.currency, notation: "compact" }).format(person.marketValue.value)}</span>
                        <span className="block text-xs text-muted">
                          {person.marketValue.sourceUrl ? <a href={person.marketValue.sourceUrl} rel="noopener nofollow" className="hover:underline">{person.marketValue.source}</a> : person.marketValue.source}
                          {" · "}{formatDate(person.marketValue.asOf, locale)}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">{t.person.marketValueNone}</span>
                    )}
                  </dd>
                </div>
              )}
            </dl>
            {person.verified && (
              <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
                {person.verified.url
                  ? <a href={person.verified.url} rel="noopener nofollow" className="underline-offset-2 hover:underline">{t.common.verifiedFacts(person.verified.source, formatDate(person.verified.at, locale))}</a>
                  : t.common.verifiedFacts(person.verified.source, formatDate(person.verified.at, locale))}
              </p>
            )}
            <p className="border-t border-border px-3 py-1.5 text-[11px]"><Link href={urls.reportCorrection(locale, role, person.slug)} className="text-muted underline-offset-2 hover:text-foreground hover:underline">{t.common.reportLink}</Link></p>
            {person.photo && siteConfig.images.photos && (
              <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
                {t.person.photo}: {person.photo.sourceUrl ? <a href={person.photo.sourceUrl} rel="noopener nofollow" className="underline-offset-2 hover:underline">{credit ?? "Wikimedia Commons"}</a> : credit}
              </p>
            )}
          </section>
          {person.isPlayer && person.isManager && (
            <Link href={role === "player" ? urls.manager(locale, person.slug) : urls.player(locale, person.slug)} className="card block px-3 py-2 text-sm font-medium text-accent hover:underline">
              {role === "player" ? t.person.alsoManager : t.person.alsoPlayer} →
            </Link>
          )}
          <AdSlot placement="sidebar" locale={locale} />
        </aside>
      </div>
    </div>
  );
}
