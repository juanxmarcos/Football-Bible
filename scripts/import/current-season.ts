/**
 * Refreshes the current season of each league from the football-data.org API (free tier):
 * fixtures, results and the official league table. Run this on a schedule to keep tables fresh.
 * Needs FOOTBALL_DATA_API_KEY in .env.local. Free tier limit: 10 calls per minute.
 * Usage: npm run import:current [-- --league=la-liga]
 */
import { CURRENT_SEASON_START, LEAGUES, seasonSlug, type LeagueSource } from "./config";
import { resolveTeamNames, upsertClubs } from "./lib/clubs";
import { db, runJob, upsert } from "./lib/db";
import { fetchWithRetry } from "./lib/http";

const API = "https://api.football-data.org/v4";
const SOURCE = "football-data";
const only = process.argv.find((a) => a.startsWith("--league="))?.split("=")[1];

type ApiTeam = { id: number; name: string };
type ApiMatch = {
  id: number; utcDate: string; status: string; matchday: number | null;
  homeTeam: ApiTeam; awayTeam: ApiTeam;
  score: { fullTime: { home: number | null; away: number | null }; halfTime: { home: number | null; away: number | null } };
};
type ApiStanding = { position: number; team: ApiTeam; playedGames: number; won: number; draw: number; lost: number; points: number; goalsFor: number; goalsAgainst: number };

let lastCall = 0;
async function api<T>(path: string): Promise<T> {
  // Stay under 10 calls per minute.
  const wait = lastCall + 6500 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
  const response = await fetchWithRetry(`${API}${path}`, { headers: { "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY ?? "" } });
  return (await response.json()) as T;
}

const STATUS: Record<string, string> = {
  FINISHED: "finished", AWARDED: "awarded", POSTPONED: "postponed", SUSPENDED: "postponed", CANCELLED: "cancelled",
};

async function refreshLeague(league: LeagueSource): Promise<Record<string, number>> {
  const slug = seasonSlug(CURRENT_SEASON_START);
  const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", league.slug).single();
  if (!competition) throw new Error(`competition ${league.slug} is not seeded`);

  const { matches } = await api<{ matches: ApiMatch[] }>(`/competitions/${league.footballData}/matches?season=${CURRENT_SEASON_START}`);
  const standings = await api<{ standings: { type: string; table: ApiStanding[] }[] }>(`/competitions/${league.footballData}/standings?season=${CURRENT_SEASON_START}`);
  const table = standings.standings.find((s) => s.type === "TOTAL")?.table ?? [];
  if (matches.length === 0 || table.length === 0) throw new Error(`${league.slug}: the API returned no matches or no table`);

  // Clubs: same name matching as the other importers.
  const names = [...new Set(matches.flatMap((m) => [m.homeTeam.name, m.awayTeam.name]))];
  const { resolved, unresolved } = await resolveTeamNames(league.countrySlug, names, league.clubCountries, league.languages);
  if (unresolved.length > 0) {
    throw new Error(`Unresolved team names for ${league.slug}; add them to data/mappings/team-names.json: ${unresolved.join(" | ")}`);
  }
  const sourceNames = new Map<string, string[]>();
  for (const [name, id] of resolved) sourceNames.set(id, [...(sourceNames.get(id) ?? []), name]);
  const teamIdByQid = await upsertClubs([...resolved.values()], competition.country_id, "full", sourceNames);
  const teamId = (name: string) => teamIdByQid.get(resolved.get(name)!)!;

  const dates = matches.map((m) => m.utcDate.slice(0, 10)).sort();
  await upsert("seasons", [{
    competition_id: competition.id, slug, label: `${CURRENT_SEASON_START}/${String((CURRENT_SEASON_START + 1) % 100).padStart(2, "0")}`,
    start_year: CURRENT_SEASON_START, end_year: CURRENT_SEASON_START + 1, start_date: dates[0], end_date: dates.at(-1),
    is_current: true, format: "league", detail_level: "full", source: SOURCE,
  }], "competition_id,slug");
  const { data: season } = await db().from("seasons").select("id").eq("competition_id", competition.id).eq("slug", slug).single();
  const seasonId = season!.id as number;

  // This source now owns the season: drop rows that came from anywhere else.
  await db().from("matches").delete().eq("season_id", seasonId).neq("source", SOURCE);
  const count = await upsert("matches", matches.map((m) => {
    const status = STATUS[m.status] ?? "scheduled";
    const played = status === "finished" || status === "awarded";
    return {
      season_id: seasonId, round: m.matchday ? `Matchday ${m.matchday}` : null, matchday: m.matchday,
      match_date: m.utcDate.slice(0, 10), kickoff_at: m.utcDate,
      home_team_id: teamId(m.homeTeam.name), away_team_id: teamId(m.awayTeam.name), status,
      home_score: played ? m.score.fullTime.home : null, away_score: played ? m.score.fullTime.away : null,
      home_score_ht: played ? m.score.halfTime.home : null, away_score_ht: played ? m.score.halfTime.away : null,
      source: SOURCE, source_key: String(m.id),
    };
  }), "source,source_key");

  // The official table, so tie-breaks and deductions match the league's own.
  await db().from("standings").delete().eq("season_id", seasonId);
  const { error } = await db().from("standings").insert(table.map((r) => ({
    season_id: seasonId, team_id: teamId(r.team.name), position: r.position, played: r.playedGames, won: r.won, drawn: r.draw, lost: r.lost,
    goals_for: r.goalsFor, goals_against: r.goalsAgainst, points: r.points, source: SOURCE,
  })));
  if (error) throw new Error(`standings: ${error.message}`);

  const inSeason = new Set(table.map((r) => teamId(r.team.name)));
  await db().from("season_teams").delete().eq("season_id", seasonId).not("team_id", "in", `(${[...inSeason].join(",")})`);
  await upsert("season_teams", [...inSeason].map((id) => ({ season_id: seasonId, team_id: id })), "season_id,team_id");

  return { [`${league.slug}_matches`]: count, [`${league.slug}_played`]: matches.filter((m) => m.status === "FINISHED").length };
}

runJob("current-season", SOURCE, async () => {
  const stats: Record<string, number> = {};
  for (const league of LEAGUES.filter((l) => !only || l.slug === only)) Object.assign(stats, await refreshLeague(league));
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
