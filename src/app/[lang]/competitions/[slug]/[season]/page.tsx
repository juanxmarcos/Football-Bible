import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { StandingsTable } from "@/components/StandingsTable";
import { TeamLink } from "@/components/TeamLink";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { ScorersTable } from "@/components/ScorersTable";
import { getCompetition, getSeason, getSeasonGoalLeaders, listCompetitions, type MatchRow } from "@/lib/data/competitions";
import { getScorers } from "@/lib/data/people";
import { formatDate } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/competitions/[slug]/[season]">;

/** Current seasons are built ahead of time; older seasons are built on first visit and then cached. */
export async function generateStaticParams() {
  const all = await Promise.all(
    locales.map(async (lang) =>
      (await listCompetitions(lang)).filter((c) => c.currentSeasonSlug).map((c) => ({ lang, slug: c.slug, season: c.currentSeasonSlug! })),
    ),
  );
  return all.flat();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug, season: seasonSlug } = await params;
  if (!isLocale(lang)) return {};
  const competition = await getCompetition(lang, slug);
  const season = competition?.seasons.find((s) => s.slug === seasonSlug);
  if (!competition || !season) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, `${competition.name} ${season.label}`, t.competition.seasonDescription(competition.name, season.label), {
    en: urls.season("en", competition.slugs.en, season.slug), es: urls.season("es", competition.slugs.es, season.slug),
  });
}

function MatchList({ matches, lang, pens }: { matches: MatchRow[]; lang: "en" | "es"; pens: string }) {
  return (
    <ul className="card divide-y divide-border overflow-hidden text-sm">
      {matches.map((m) => (
        <li key={m.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_3.25rem_minmax(0,1fr)] items-center gap-2 px-2 py-1.5">
          <span className="font-mono text-xs text-muted">{m.date ? formatDate(m.date, lang, false) : ""}</span>
          <span className="truncate text-right"><TeamLink team={m.home} locale={lang} className={m.finished && m.homeScore! > m.awayScore! ? "font-semibold" : ""} /></span>
          <span className="text-center font-mono tabular-nums">
            {m.finished ? `${m.homeScore}–${m.awayScore}` : "v"}
            {m.homePens !== null && m.awayPens !== null && <span className="block text-[10px] leading-none text-muted">{m.homePens}–{m.awayPens} {pens}</span>}
          </span>
          <span className="truncate"><TeamLink team={m.away} locale={lang} className={m.finished && m.awayScore! > m.homeScore! ? "font-semibold" : ""} /></span>
        </li>
      ))}
    </ul>
  );
}

export default async function SeasonPage({ params }: Props) {
  const { lang, slug, season: seasonSlug } = await params;
  if (!isLocale(lang)) notFound();
  const competition = await getCompetition(lang, slug);
  if (!competition) notFound();
  const season = await getSeason(lang, competition.id, seasonSlug);
  if (!season) notFound();
  const t = getDictionary(lang);
  const scorers = await getScorers(lang, { seasonId: season.id }, 10);
  const goalLeaders = scorers.length === 0 ? await getSeasonGoalLeaders(lang, season.id) : [];

  const roundName = (name: string) => (/^Group /.test(name) ? `${t.rounds.Group} ${name.slice(6)}` : t.rounds[name] ?? name);
  const groupTables = [...new Map(season.standings.filter((r) => r.stage?.kind === "group").map((r) => [r.stage!.name, r.stage!])).values()].sort((a, b) => a.order - b.order);

  // Group matches by matchday (or round name), newest played first, upcoming last.
  const rounds = new Map<string, MatchRow[]>();
  for (const m of season.matches) {
    // Leagues and league phases group by matchday; groups and knockout rounds by their own name.
    const isGroup = /^Group /.test(m.round ?? "");
    const key = m.matchday !== null && !isGroup ? `${t.competition.matchday} ${m.matchday}` : (roundName(m.round ?? "") || t.competition.results);
    rounds.set(key, [...(rounds.get(key) ?? []), m]);
  }
  const played = [...rounds].filter(([, list]) => list.some((m) => m.finished)).reverse();
  const upcoming = [...rounds].filter(([, list]) => list.every((m) => !m.finished));

  // One edition gets a neutral backdrop: the competition's own photo may show a different year's final.
  return (
    <div>
      <PageHero locale={lang} banner={getDefaultBanner(`season-${competition.slug}`)} crumbs={[
        { name: t.common.home, href: urls.home(lang) },
        { name: t.nav.competitions, href: urls.competitions(lang) },
        { name: competition.name, href: urls.competition(lang, competition.slug) },
        { name: season.label, href: urls.season(lang, competition.slug, season.slug) },
      ]}
        title={<>{competition.name} <span className="font-mono font-normal text-white/70">{season.label}</span></>}
        subtitle={<>
          {season.winner && <span><span className="text-white/70">{t.competition.champion}:</span> <TeamLink team={season.winner} locale={lang} className="font-medium" /></span>}
          {season.lastResultDate && season.isCurrent && <span className="block text-xs text-white/70">{t.common.dataThrough} {formatDate(season.lastResultDate, lang)}.</span>}
        </>} />

      <div className="mb-5"><AdSlot placement="leaderboard" locale={lang} /></div>

      {season.standings.length === 0 && season.matches.length === 0 && scorers.length === 0 && goalLeaders.length === 0 ? (
        <p className="card p-4 text-sm text-muted">{t.competition.summaryOnly}</p>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-8">
            {season.standings.length === 0 ? null : groupTables.length > 0 ? (
              <section aria-labelledby="standings">
                <h2 id="standings" className="mb-2 text-xl font-bold tracking-tight">{t.rounds.groups}</h2>
                <div className="grid gap-4 md:grid-cols-2">
                  {groupTables.map((stage) => (
                    <div key={stage.name}>
                      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{roundName(stage.name)}</h3>
                      <StandingsTable rows={season.standings.filter((r) => r.stage?.name === stage.name)} locale={lang} compact />
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <section aria-labelledby="standings">
                <h2 id="standings" className="mb-2 text-xl font-bold tracking-tight">{t.competition.standings}</h2>
                <StandingsTable rows={season.standings} locale={lang} />
                <p className="mt-1.5 max-w-3xl text-xs text-muted">{t.table.tieBreakNote}</p>
              </section>
            )}

            {scorers.length > 0 && (
              <section aria-labelledby="scorers">
                <h2 id="scorers" className="mb-2 text-xl font-bold tracking-tight">{t.person.topScorers}</h2>
                <ScorersTable rows={scorers} locale={lang} />
              </section>
            )}
            {goalLeaders.length > 0 && (
              <section aria-labelledby="scorers">
                <h2 id="scorers" className="mb-2 text-xl font-bold tracking-tight">{t.person.topScorers}</h2>
                <ol className="card divide-y divide-border text-sm">
                  {goalLeaders.map((g, i) => (
                    <li key={`${g.name}-${g.team.id}`} className="flex items-center gap-3 px-3 py-1.5">
                      <span className="w-5 text-right font-mono text-xs text-muted">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                      <span className="hidden shrink-0 text-muted sm:inline"><TeamLink team={g.team} locale={lang} /></span>
                      <span className="w-6 shrink-0 text-right font-mono font-semibold tabular-nums">{g.goals}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <div className="lg:hidden"><AdSlot placement="rectangle" locale={lang} /></div>

            {played.length > 0 && (
              <section aria-labelledby="results">
                <h2 id="results" className="mb-2 text-xl font-bold tracking-tight">{t.competition.results}</h2>
                <div className="grid gap-4 xl:grid-cols-2">
                  {played.map(([round, list]) => (
                    <div key={round}>
                      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{round}</h3>
                      <MatchList matches={list} lang={lang} pens={t.rounds.pens} />
                    </div>
                  ))}
                </div>
              </section>
            )}
            {upcoming.length > 0 && (
              <section aria-labelledby="fixtures">
                <h2 id="fixtures" className="mb-2 text-xl font-bold tracking-tight">{t.competition.fixtures}</h2>
                <div className="grid gap-4 xl:grid-cols-2">
                  {upcoming.slice(0, 6).map(([round, list]) => (
                    <div key={round}>
                      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{round}</h3>
                      <MatchList matches={list} lang={lang} pens={t.rounds.pens} />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
          <aside className="hidden lg:block"><div className="sticky top-4"><AdSlot placement="sidebar" locale={lang} /></div></aside>
        </div>
      )}
    </div>
  );
}
