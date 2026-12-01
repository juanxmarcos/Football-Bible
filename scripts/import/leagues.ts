/**
 * Imports the domestic leagues: clubs, stadiums, seasons, matches and standings.
 * Results come from openfootball (CC0); club facts from Wikidata (CC0).
 * Usage: npm run import:leagues [-- --league=premier-league] [-- --from=2024]
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CURRENT_SEASON_START, EXTRA_LEAGUES, FIRST_SEASON_START, LEAGUES, seasonSlug, type LeagueSource } from "./config";
import { resolveTeamNames, upsertClubs } from "./lib/clubs";
import { db, runJob, upsert } from "./lib/db";
import { fetchSeason, readScore, type OpenFootballSeason } from "./lib/openfootball";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

/** Points removed by league rulings: { "serie-a": { "2022-23": { "Q1422": 10 } } } keyed by Wikidata id. */
const deductionsFile = join(process.cwd(), "data", "mappings", "points-deductions.json");
const DEDUCTIONS: Record<string, Record<string, Record<string, number>>> = existsSync(deductionsFile)
  ? JSON.parse(readFileSync(deductionsFile, "utf8"))
  : {};

type Row = { team: number; played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number; deducted: number };

async function importLeague(league: LeagueSource, fromYear: number): Promise<Record<string, number>> {
  const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", league.slug).single();
  if (!competition) throw new Error(`competition ${league.slug} is not seeded`);

  // 1. Download every available season.
  // Once the current season has been loaded by import:current (fresher data), leave it alone.
  const { count: currentFromApi } = await db().from("matches")
    .select("id, seasons!inner(competition_id, is_current)", { count: "exact", head: true })
    .eq("seasons.competition_id", competition.id).eq("seasons.is_current", true).eq("source", "football-data");
  const lastYear = currentFromApi ? CURRENT_SEASON_START - 1 : CURRENT_SEASON_START;

  // Seasons already loaded from football-data.org are fuller (scorers, squads): never overwrite them.
  const { data: apiSeasons } = await db().from("seasons").select("start_year").eq("competition_id", competition.id).eq("source", "football-data");
  const fromApi = new Set((apiSeasons ?? []).map((s) => s.start_year as number));

  const files = new Map<number, OpenFootballSeason>();
  for (let year = fromYear; year <= lastYear; year++) {
    if (fromApi.has(year)) continue;
    try {
      files.set(year, await fetchSeason(seasonSlug(year), league.openfootball));
    } catch {
      // Season not published by the source: skip it.
    }
  }

  // 2. Resolve club names and make sure every club exists.
  const names = [...new Set([...files.values()].flatMap((f) => f.matches.flatMap((m) => [m.team1, m.team2])))];
  const { resolved, unresolved } = await resolveTeamNames(league.countrySlug, names, league.clubCountries, league.languages);
  if (unresolved.length > 0) {
    throw new Error(`Unresolved team names for ${league.slug}; add them to data/mappings/team-names.json: ${unresolved.join(" | ")}`);
  }
  const sourceNames = new Map<string, string[]>();
  for (const [name, id] of resolved) sourceNames.set(id, [...(sourceNames.get(id) ?? []), name]);
  const teamIdByQid = await upsertClubs([...resolved.values()], competition.country_id, "full", sourceNames);
  const teamId = (name: string) => teamIdByQid.get(resolved.get(name)!)!;
  const qidByTeamId = new Map([...teamIdByQid].map(([q, id]) => [id, q]));

  let matchCount = 0;
  for (const [year, file] of files) {
    const slug = seasonSlug(year);
    const dates = file.matches.map((m) => m.date).sort();
    await upsert("seasons", [{
      competition_id: competition.id, slug, label: `${year}/${String((year + 1) % 100).padStart(2, "0")}`,
      start_year: year, end_year: year + 1, start_date: dates[0] ?? null, end_date: dates.at(-1) ?? null,
      is_current: year === CURRENT_SEASON_START, format: "league", detail_level: "full", source: "openfootball",
    }], "competition_id,slug");
    const { data: season } = await db().from("seasons").select("id").eq("competition_id", competition.id).eq("slug", slug).single();
    const seasonId = season!.id as number;

    // 3. Matches.
    const matches = file.matches.map((m) => {
      const score = readScore(m);
      const ft = score.ft;
      return {
        season_id: seasonId, round: m.round ?? null,
        matchday: m.round && /(\d+)/.test(m.round) ? Number(m.round.match(/(\d+)/)![1]) : null,
        match_date: m.date, home_team_id: teamId(m.team1), away_team_id: teamId(m.team2),
        status: ft ? "finished" : "scheduled",
        home_score: ft?.[0] ?? null, away_score: ft?.[1] ?? null,
        home_score_ht: score.ht?.[0] ?? null, away_score_ht: score.ht?.[1] ?? null,
        source: "openfootball",
        // Stable across reschedules: one home fixture per pairing per season.
        source_key: `${league.openfootball}/${slug}/${resolved.get(m.team1)}-${resolved.get(m.team2)}`,
      };
    });
    matchCount += await upsert("matches", [...new Map(matches.map((m) => [m.source_key, m])).values()], "source,source_key");

    // 4. Standings, computed from finished matches.
    const table = new Map<number, Row>();
    const row = (team: number) => {
      if (!table.has(team)) {
        const deducted = DEDUCTIONS[league.slug]?.[slug]?.[qidByTeamId.get(team)!] ?? 0;
        table.set(team, { team, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: -deducted, deducted });
      }
      return table.get(team)!;
    };
    for (const m of matches) {
      const home = row(m.home_team_id);
      const away = row(m.away_team_id);
      if (m.status !== "finished") continue;
      const [hs, as] = [m.home_score!, m.away_score!];
      home.played++; away.played++;
      home.gf += hs; home.ga += as; away.gf += as; away.ga += hs;
      if (hs > as) { home.won++; away.lost++; home.points += league.pointsForWin; }
      else if (hs < as) { away.won++; home.lost++; away.points += league.pointsForWin; }
      else { home.drawn++; away.drawn++; home.points++; away.points++; }
    }
    // Order: points, goal difference, goals scored. Leagues that use head-to-head first may differ among tied clubs.
    const ordered = [...table.values()].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    const complete = matches.length > 0 && matches.every((m) => m.status === "finished");

    await db().from("standings").delete().eq("season_id", seasonId);
    const { error } = await db().from("standings").insert(ordered.map((r, i) => ({
      season_id: seasonId, team_id: r.team, position: i + 1, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost,
      goals_for: r.gf, goals_against: r.ga, points: r.points, points_deducted: r.deducted, source: "computed",
    })));
    if (error) throw new Error(`standings: ${error.message}`);

    await upsert("season_teams", ordered.map((r, i) => ({ season_id: seasonId, team_id: r.team, final_position: complete ? i + 1 : null })), "season_id,team_id");
    if (complete) {
      await db().from("seasons").update({ winner_team_id: ordered[0].team, runner_up_team_id: ordered[1].team, third_team_id: ordered[2].team }).eq("id", seasonId);
    }
  }
  return { [`${league.slug}_seasons`]: files.size, [`${league.slug}_clubs`]: new Set(resolved.values()).size, [`${league.slug}_matches`]: matchCount };
}

runJob("leagues", "openfootball+wikidata", async () => {
  const only = arg("league");
  const fromYear = Number(arg("from") ?? FIRST_SEASON_START);
  const stats: Record<string, number> = {};
  for (const league of [...LEAGUES, ...EXTRA_LEAGUES].filter((l) => !only || l.slug === only)) {
    Object.assign(stats, await importLeague(league, fromYear));
  }
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
