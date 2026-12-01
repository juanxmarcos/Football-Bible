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
      .eq("is_current", true).eq("competitions.team_kind", "club"),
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
  competition: { slug: string; name: string }; seasonSlug: string; seasonLabel: string; isCurrent: boolean; startYear: number;
  position: number; played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; points: number;
};

export type ClubDetail = {
  id: number; slug: string; name: string; officialName: string | null; foundedYear: number | null; city: string | null;
  country: string | null; flag: string | null; website: string | null;
  stadium: { name: string; capacity: number | null } | null;
  seasons: ClubSeasonRecord[];
  titles: { competition: { slug: string; name: string }; won: string[]; runnerUp: string[] }[];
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
      .select("position, played, won, drawn, lost, goals_for, goals_against, points, seasons!inner(slug, label, is_current, start_year, competitions!inner(id, slug, name))")
      .eq("team_id", id),
    supabasePublic.from("seasons").select("label, start_year, competitions!inner(id, slug, name, sort_order)").eq("winner_team_id", id),
    supabasePublic.from("seasons").select("label, start_year, competitions!inner(id, slug, name, sort_order)").eq("runner_up_team_id", id),
    supabasePublic.from("matches")
      .select(`id, match_date, home_score, away_score, seasons!inner(competitions!inner(id, name)),
               home:teams!matches_home_team_id_fkey(id, slug, name, kind), away:teams!matches_away_team_id_fkey(id, slug, name, kind)`)
      .or(`home_team_id.eq.${id},away_team_id.eq.${id}`).eq("status", "finished")
      .order("match_date", { ascending: false }).limit(10),
  ]);

  const team = unwrap(teamRes, "getClub");
  type Comp = { id: number; slug: string; name: string; sort_order?: number };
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

  const titles = new Map<number, { order: number; competition: { slug: string; name: string }; won: [number, string][]; runnerUp: [number, string][] }>();
  for (const [rows, key] of [[won, "won"], [runner, "runnerUp"]] as const) {
    for (const s of rows) {
      const c = compOf(s);
      if (!titles.has(c.id)) titles.set(c.id, { order: c.sort_order ?? 0, competition: comp(c), won: [], runnerUp: [] });
      titles.get(c.id)![key].push([s.start_year, s.label]);
    }
  }
  const labels = (list: [number, string][]) => list.sort((a, b) => a[0] - b[0]).map(([, label]) => label);

  const recent = matches.map((m) => ({
    id: m.id, date: m.match_date, competition: comp((m.seasons as unknown as { competitions: Comp }).competitions).name,
    home: m.home as unknown as TeamRef, away: m.away as unknown as TeamRef, homeScore: m.home_score!, awayScore: m.away_score!,
  }));
  await localizeTeams(recent.flatMap((m) => [m.home, m.away]), locale);

  const tr = (await getTranslations("team", [id], locale)).get(id);
  const country = team.countries as unknown as { id: number; name: string; iso2: string | null } | null;
  const countryTr = country ? (await getTranslations("country", [country.id], locale)).get(country.id) : undefined;

  return {
    id, slug: tr?.slug ?? team.slug, name: tr?.name ?? team.name, officialName: team.official_name, foundedYear: team.founded_year,
    city: team.city, country: countryTr?.name ?? country?.name ?? null, flag: country?.iso2 ?? null, website: team.website,
    stadium: team.stadiums as unknown as { name: string; capacity: number | null } | null,
    seasons: standings
      .map((s) => {
        const season = seasonOf(s);
        return {
          competition: comp(season.competitions), seasonSlug: season.slug, seasonLabel: season.label, isCurrent: season.is_current, startYear: season.start_year,
          position: s.position, played: s.played, won: s.won, drawn: s.drawn, lost: s.lost, goalsFor: s.goals_for, goalsAgainst: s.goals_against, points: s.points,
        };
      })
      .sort((a, b) => b.startYear - a.startYear),
    titles: [...titles.values()].sort((a, b) => a.order - b.order).map((t) => ({ competition: t.competition, won: labels(t.won), runnerUp: labels(t.runnerUp) })),
    recentMatches: recent,
  };
}

/** Slugs of clubs in current seasons, to pre-build their pages. */
export async function listCurrentClubSlugs(): Promise<string[]> {
  const groups = await listCurrentClubs("en");
  return [...new Set(groups.flatMap((g) => g.clubs.map((c) => c.slug)))];
}
