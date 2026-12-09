import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";
import { getTranslations, localizeTeams, resolveSlug, unwrap, type TeamRef } from "./shared";

export type ClubListGroup = {
  competition: { slug: string; name: string; seasonLabel: string };
  clubs: (TeamRef & { city: string | null })[];
};

/** Clubs playing in the current season of each league, grouped by league. */
export async function listCurrentClubs(locale: Locale): Promise<ClubListGroup[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("clubs");

  const seasons = unwrap(
    await supabasePublic.from("seasons")
      .select("id, label, competitions!inner(id, slug, name, kind, sort_order), season_teams(teams(id, slug, name, kind, city))")
      .eq("is_current", true).eq("competitions.team_kind", "club").eq("competitions.hidden", false),
    "listCurrentClubs",
  );
  const comps = seasons.map((s) => s.competitions as unknown as { id: number; slug: string; name: string; sort_order: number });
  const compTr = await getTranslations("competition", comps.map((c) => c.id), locale);

  const groups = seasons
    .map((s, i) => ({
      order: comps[i].sort_order,
      competition: { slug: compTr.get(comps[i].id)?.slug ?? comps[i].slug, name: compTr.get(comps[i].id)?.name ?? comps[i].name, seasonLabel: s.label },
      clubs: (s.season_teams as unknown as { teams: TeamRef & { city: string | null } }[]).map((st) => st.teams),
    }))
    .filter((g) => g.clubs.length > 0)
    .sort((a, b) => a.order - b.order);

  await localizeTeams(groups.flatMap((g) => g.clubs), locale);
  for (const g of groups) g.clubs.sort((a, b) => a.name.localeCompare(b.name));
  return groups.map(({ competition, clubs }) => ({ competition, clubs }));
}

export type ClubSeasonRecord = {
  competition: { slug: string; name: string }; /** league, cup or international */ kind?: string; seasonSlug: string; seasonLabel: string; isCurrent: boolean; startYear: number;
  position: number; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; points: number;
};

export type ClubCompetitionSeason = {
  competition: { slug: string; name: string }; seasonSlug: string; position: number | null; points: number | null;
  played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number;
};
/** One season across every competition we hold, with the per-competition rows behind it. */
export type ClubSeason = { startYear: number; label: string; isCurrent: boolean; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; competitions: ClubCompetitionSeason[] };

export type ClubDetail = {
  id: number; slug: string; name: string; officialName: string | null; foundedYear: number | null; city: string | null;
  country: string | null; flag: string | null; website: string | null;
  stadium: { name: string; capacity: number | null } | null;
  /** Published figures about the club (social following, attendance, shirt sales, valuation), each with its source. */
  figures: Record<string, { value: number; asOf: string; source: string }>;
  seasons: ClubSeasonRecord[];
  allSeasons: ClubSeason[];
  alumni: { name: string; slug: string | null; languages: number }[];
  titles: { competition: { slug: string; name: string; /** English slug, the same in every language. */ key?: string; kind?: string }; won: string[]; runnerUp: string[] }[];
  recentMatches: { id: number; date: string | null; competition: string; home: TeamRef; away: TeamRef; homeScore: number; awayScore: number }[];
};

export async function getClub(locale: Locale, slug: string): Promise<ClubDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("clubs");

  const id = await resolveSlug("team", "teams", slug, locale, "club");
  if (id === null) return null;

  const [teamRes, standingsRes, wonRes, runnerRes, matchesRes] = await Promise.all([
    supabasePublic.from("teams")
      .select("id, slug, name, kind, official_name, founded_year, city, website, countries(id, name, iso2), stadiums(name, capacity)").eq("id", id).single(),
    supabasePublic.from("standings")
      .select("position, played, won, drawn, lost, goals_for, goals_against, points, seasons!inner(slug, label, is_current, start_year, competitions!inner(id, slug, name, kind))")
      .eq("team_id", id).eq("seasons.competitions.hidden", false),
    supabasePublic.from("seasons").select("label, start_year, competitions!inner(id, slug, name, kind, sort_order)").eq("winner_team_id", id).eq("competitions.hidden", false).limit(1000),
    supabasePublic.from("seasons").select("label, start_year, competitions!inner(id, slug, name, kind, sort_order)").eq("runner_up_team_id", id).eq("competitions.hidden", false).limit(1000),
    // Latest results: home and away are looked up separately so each uses its own index.
    Promise.all((["home_team_id", "away_team_id"] as const).map((side) => supabasePublic.from("matches")
      .select(`id, match_date, home_score, away_score, seasons!inner(competitions!inner(id, name)),
               home:teams!matches_home_team_id_fkey(id, slug, name, kind), away:teams!matches_away_team_id_fkey(id, slug, name, kind)`)
      .eq(side, id).eq("status", "finished").eq("seasons.competitions.hidden", false).not("match_date", "is", null).order("match_date", { ascending: false }).limit(10)))
      .then(([home, away]) => ({ error: home.error ?? away.error, data: home.error || away.error ? null : [...(home.data ?? []), ...(away.data ?? [])].sort((a, b) => String(b.match_date).localeCompare(String(a.match_date))).slice(0, 10) })),
  ]);

  const team = unwrap(teamRes, "getClub");
  type Comp = { id: number; slug: string; name: string; kind?: string; sort_order?: number };
  const standings = unwrap(standingsRes, "club standings");
  const won = unwrap(wonRes, "club titles");
  const runner = unwrap(runnerRes, "club finals");
  const matches = unwrap(matchesRes, "club matches");

  const compOf = (row: { competitions: unknown }) => row.competitions as Comp;
  const seasonOf = (row: { seasons: unknown }) => row.seasons as { slug: string; label: string; is_current: boolean; start_year: number; competitions: Comp };
  const compIds = [
    ...standings.map((s) => seasonOf(s).competitions.id), ...won.map((s) => compOf(s).id), ...runner.map((s) => compOf(s).id),
    ...matches.map((m) => (m.seasons as unknown as { competitions: Comp }).competitions.id),
  ];
  const compTr = await getTranslations("competition", compIds, locale);
  const comp = (c: Comp) => ({ slug: compTr.get(c.id)?.slug ?? c.slug, name: compTr.get(c.id)?.name ?? c.name });

  const titles = new Map<number, { order: number; competition: { slug: string; name: string; key?: string; kind?: string }; won: [number, string][]; runnerUp: [number, string][] }>();
  for (const [rows, key] of [[won, "won"], [runner, "runnerUp"]] as const) {
    for (const s of rows) {
      const c = compOf(s);
      if (!titles.has(c.id)) titles.set(c.id, { order: c.sort_order ?? 0, competition: { ...comp(c), key: c.slug, kind: c.kind }, won: [], runnerUp: [] });
      titles.get(c.id)![key].push([s.start_year, s.label]);
    }
  }
  const labels = (list: [number, string][]) => list.sort((a, b) => a[0] - b[0]).map(([, label]) => label);

  const recent = matches.map((m) => ({
    id: m.id, date: m.match_date, competition: comp((m.seasons as unknown as { competitions: Comp }).competitions).name,
    home: m.home as unknown as TeamRef, away: m.away as unknown as TeamRef, homeScore: m.home_score!, awayScore: m.away_score!,
  }));
  await localizeTeams(recent.flatMap((m) => [m.home, m.away]), locale);

  // Every finished match of the club, grouped by season and competition.
  // Added up in the database: a club with a long history has thousands of matches.
  const records = unwrap(await supabasePublic.rpc("team_season_records", { p_team: id }), "club season records") as { season_id: number; played: number; won: number; drawn: number; lost: number; goals_for: number; goals_against: number }[];
  const seasonIds = records.map((r) => r.season_id);
  const seasonRows = seasonIds.length === 0 ? [] : unwrap(await supabasePublic.from("seasons").select("id, slug, label, start_year, is_current, competitions!inner(id, slug, name, sort_order)").in("id", seasonIds).eq("competitions.hidden", false), "club seasons");
  const seasonCompTr = await getTranslations("competition", seasonRows.map((r) => (r.competitions as unknown as Comp).id), locale);
  const standingBySeasonSlug = new Map(standings.map((r) => { const se = seasonOf(r); return [`${se.competitions.id}:${se.slug}`, r]; }));
  const bySeasonId = new Map<number, ClubCompetitionSeason & { startYear: number; label: string; isCurrent: boolean; order: number }>();
  for (const r of seasonRows) {
    const c = r.competitions as unknown as Comp;
    const table = standingBySeasonSlug.get(`${c.id}:${r.slug}`);
    bySeasonId.set(r.id, {
      competition: { slug: seasonCompTr.get(c.id)?.slug ?? c.slug, name: seasonCompTr.get(c.id)?.name ?? c.name }, seasonSlug: r.slug,
      position: table?.position ?? null, points: table?.points ?? null, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0,
      startYear: r.start_year, label: r.label, isCurrent: r.is_current, order: c.sort_order ?? 0,
    });
  }
  for (const r of records) {
    const row = bySeasonId.get(r.season_id);
    if (row) Object.assign(row, { played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, goalsFor: r.goals_for, goalsAgainst: r.goals_against });
  }
  const byYear = new Map<number, ClubSeason>();
  for (const row of [...bySeasonId.values()].sort((a, b) => a.order - b.order)) {
    const season = byYear.get(row.startYear) ?? { startYear: row.startYear, label: row.label, isCurrent: row.isCurrent, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, competitions: [] };
    season.played += row.played; season.won += row.won; season.drawn += row.drawn; season.lost += row.lost; season.goalsFor += row.goalsFor; season.goalsAgainst += row.goalsAgainst;
    season.isCurrent ||= row.isCurrent;
    season.competitions.push({ competition: row.competition, seasonSlug: row.seasonSlug, position: row.position, points: row.points, played: row.played, won: row.won, drawn: row.drawn, lost: row.lost, goalsFor: row.goalsFor, goalsAgainst: row.goalsAgainst });
    byYear.set(row.startYear, season);
  }

  const figureRows = unwrap(await supabasePublic.from("entity_metrics").select("metric, value, as_of, source").eq("entity_type", "club").eq("entity_id", id).in("metric", ["social_followers", "avg_attendance", "shirt_sales", "valuation_eur"]), "club figures");
  // Former players only: anyone in the current squad is left out.
  const currentIds = new Set(unwrap(await supabasePublic.from("player_spells").select("person_id").eq("team_id", id).eq("is_current", true).limit(200), "club current players").map((s) => s.person_id as number));
  const alumniRows = unwrap(await supabasePublic.from("club_alumni").select("person_name, person_id, wikipedia_languages, people(slug)").eq("team_id", id).order("rank").limit(60), "club alumni")
    .filter((a) => !(a.person_id && currentIds.has(a.person_id as number))).slice(0, 24);

  const tr = (await getTranslations("team", [id], locale)).get(id);
  const country = team.countries as unknown as { id: number; name: string; iso2: string | null } | null;
  const countryTr = country ? (await getTranslations("country", [country.id], locale)).get(country.id) : undefined;

  return {
    id, slug: tr?.slug ?? team.slug, name: tr?.name ?? team.name, officialName: team.official_name, foundedYear: team.founded_year,
    city: team.city, country: countryTr?.name ?? country?.name ?? null, flag: country?.iso2 ?? null, website: team.website,
    stadium: team.stadiums as unknown as { name: string; capacity: number | null } | null,
    figures: Object.fromEntries(figureRows.map((f) => [f.metric as string, { value: Number(f.value), asOf: f.as_of as string, source: f.source as string }])),
    seasons: standings
      .map((s) => {
        const season = seasonOf(s);
        return {
          competition: comp(season.competitions), kind: season.competitions.kind, seasonSlug: season.slug, seasonLabel: season.label, isCurrent: season.is_current, startYear: season.start_year,
          position: s.position, played: s.played, won: s.won, drawn: s.drawn, lost: s.lost, goalsFor: s.goals_for, goalsAgainst: s.goals_against, points: s.points,
        };
      })
      .sort((a, b) => b.startYear - a.startYear),
    allSeasons: [...byYear.values()].sort((a, b) => b.startYear - a.startYear),
    alumni: alumniRows.map((a) => ({ name: a.person_name, slug: (a.people as unknown as { slug: string } | null)?.slug ?? null, languages: a.wikipedia_languages })),
    titles: [...titles.values()].sort((a, b) => a.order - b.order).map((t) => ({ competition: t.competition, won: labels(t.won), runnerUp: labels(t.runnerUp) })),
    recentMatches: recent,
  };
}

/** Slugs of clubs in current seasons, to pre-build their pages. */
export async function listCurrentClubSlugs(): Promise<string[]> {
  const groups = await listCurrentClubs("en");
  return [...new Set(groups.flatMap((g) => g.clubs.map((c) => c.slug)))];
}
