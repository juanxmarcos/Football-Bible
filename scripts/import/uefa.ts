/**
 * Imports the UEFA club competitions.
 *  - Champions League current season (fixtures, results, league-phase table, clubs): football-data.org API.
 *  - Every final of the Champions League and Europa League with winner and runner-up: Wikidata (CC0).
 * Clubs from outside the five leagues get a basic page.
 * Usage: npm run import:uefa [-- --history-only]
 */
import { CURRENT_SEASON_START, seasonSlug } from "./config";
import { resolveTeamNames, upsertClubs } from "./lib/clubs";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { footballData, MATCH_STATUS } from "./lib/footballdata";
import { slugify } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";

const SOURCE = "football-data";
const historyOnly = process.argv.includes("--history-only");
/** Languages club names may be written in by the API. */
const LANGUAGES = ["en", "de", "fr", "es", "it", "pt", "nl", "tr", "cs", "sk", "nb", "da", "sv", "pl", "el", "uk", "hr", "sr", "az", "hu", "ro"];
const UK = new Set(["england", "scotland", "wales", "northern-ireland"]);

type ApiTeam = { id: number; name: string; area?: { name: string } };
type ApiMatch = {
  id: number; utcDate: string; status: string; stage: string; matchday: number | null;
  homeTeam: { id: number | null; name: string | null }; awayTeam: { id: number | null; name: string | null };
  score: { duration?: string; fullTime: { home: number | null; away: number | null }; halfTime: { home: number | null; away: number | null }; penalties?: { home: number | null; away: number | null } };
};
type ApiStanding = { position: number; team: { id: number; name: string }; playedGames: number; won: number; draw: number; lost: number; points: number; goalsFor: number; goalsAgainst: number };

const STAGES: Record<string, { name: string; kind: "league" | "knockout"; order: number }> = {
  LEAGUE_STAGE: { name: "League phase", kind: "league", order: 1 },
  PLAYOFFS: { name: "Knockout play-offs", kind: "knockout", order: 2 },
  LAST_16: { name: "Round of 16", kind: "knockout", order: 3 },
  QUARTER_FINALS: { name: "Quarter-finals", kind: "knockout", order: 4 },
  SEMI_FINALS: { name: "Semi-finals", kind: "knockout", order: 5 },
  FINAL: { name: "Final", kind: "knockout", order: 6 },
};

async function importCurrent(competitionSlug: string, code: string): Promise<Record<string, number>> {
  const slug = seasonSlug(CURRENT_SEASON_START);
  const { data: competition } = await db().from("competitions").select("id").eq("slug", competitionSlug).single();
  if (!competition) throw new Error(`competition ${competitionSlug} is not seeded`);

  const { teams } = await footballData<{ teams: ApiTeam[] }>(`/competitions/${code}/teams?season=${CURRENT_SEASON_START}`);
  const { matches } = await footballData<{ matches: ApiMatch[] }>(`/competitions/${code}/matches?season=${CURRENT_SEASON_START}`);
  const standings = await footballData<{ standings: { type: string; stage: string; table: ApiStanding[] }[] }>(`/competitions/${code}/standings?season=${CURRENT_SEASON_START}`);

  // Resolve each club within its own country.
  const countries = await selectAll<{ id: number; slug: string; name: string; wikidata_id: string }>("countries", "id, slug, name, wikidata_id");
  const countryByName = new Map(countries.map((c) => [c.name.toLowerCase(), c]));
  const teamIdByApiId = new Map<number, number>();
  const unresolvedAll: string[] = [];
  const byArea = new Map<string, ApiTeam[]>();
  for (const t of teams) byArea.set(t.area?.name ?? "", [...(byArea.get(t.area?.name ?? "") ?? []), t]);
  for (const [area, list] of byArea) {
    const country = countryByName.get(area.toLowerCase());
    if (!country) { unresolvedAll.push(...list.map((t) => `${t.name} (unknown country ${area})`)); continue; }
    // England etc. are filed under the UK, and Dutch clubs under the Netherlands proper rather than the Kingdom.
    const wikidataCountries = UK.has(country.slug) ? ["Q145", country.wikidata_id] : country.wikidata_id === "Q29999" ? ["Q55", "Q29999"] : [country.wikidata_id];
    const { resolved, unresolved } = await resolveTeamNames(country.slug, list.map((t) => t.name), wikidataCountries, LANGUAGES);
    unresolvedAll.push(...unresolved.map((n) => `${n} (${area})`));
    const sourceNames = new Map<string, string[]>();
    for (const [name, id] of resolved) sourceNames.set(id, [...(sourceNames.get(id) ?? []), name]);
    const ids = await upsertClubs([...resolved.values()], country.id, "basic", sourceNames);
    for (const t of list) {
      const id = resolved.get(t.name) ? ids.get(resolved.get(t.name)!) : undefined;
      if (!id) continue;
      teamIdByApiId.set(t.id, id);
      await db().from("teams").update({ football_data_id: t.id }).eq("id", id);
    }
  }
  if (unresolvedAll.length > 0) throw new Error(`Unresolved team names; add them to data/mappings/team-names.json: ${unresolvedAll.join(" | ")}`);

  const dates = matches.map((m) => m.utcDate.slice(0, 10)).sort();
  await upsert("seasons", [{
    competition_id: competition.id, slug, label: `${CURRENT_SEASON_START}/${String((CURRENT_SEASON_START + 1) % 100).padStart(2, "0")}`,
    start_year: CURRENT_SEASON_START, end_year: CURRENT_SEASON_START + 1, start_date: dates[0], end_date: dates.at(-1),
    is_current: true, format: "league_phase_knockout", detail_level: "full", source: SOURCE,
  }], "competition_id,slug");
  const { data: season } = await db().from("seasons").select("id").eq("competition_id", competition.id).eq("slug", slug).single();
  const seasonId = season!.id as number;

  const stageCodes = [...new Set(matches.map((m) => m.stage))].filter((s) => STAGES[s]);
  await upsert("stages", stageCodes.map((s) => ({ season_id: seasonId, slug: slugify(STAGES[s].name), name: STAGES[s].name, kind: STAGES[s].kind, sort_order: STAGES[s].order })), "season_id,slug");
  const { data: stageRows } = await db().from("stages").select("id, slug").eq("season_id", seasonId);
  const stageId = (code: string) => (STAGES[code] ? (stageRows ?? []).find((s) => s.slug === slugify(STAGES[code].name))?.id ?? null : null);

  // Knockout ties are listed before their teams are known: skip those until both sides exist.
  const known = matches.filter((m) => m.homeTeam.id && m.awayTeam.id && teamIdByApiId.has(m.homeTeam.id) && teamIdByApiId.has(m.awayTeam.id));
  await db().from("matches").delete().eq("season_id", seasonId).neq("source", SOURCE);
  const count = await upsert("matches", known.map((m) => {
    const status = MATCH_STATUS[m.status] ?? "scheduled";
    const played = status === "finished" || status === "awarded";
    return {
      season_id: seasonId, stage_id: stageId(m.stage), round: STAGES[m.stage]?.name ?? m.stage,
      matchday: m.stage === "LEAGUE_STAGE" ? m.matchday : null, match_date: m.utcDate.slice(0, 10), kickoff_at: m.utcDate,
      home_team_id: teamIdByApiId.get(m.homeTeam.id!)!, away_team_id: teamIdByApiId.get(m.awayTeam.id!)!, status,
      home_score: played ? m.score.fullTime.home : null, away_score: played ? m.score.fullTime.away : null,
      home_score_ht: played ? m.score.halfTime.home : null, away_score_ht: played ? m.score.halfTime.away : null,
      home_pens: played ? m.score.penalties?.home ?? null : null, away_pens: played ? m.score.penalties?.away ?? null : null,
      source: SOURCE, source_key: String(m.id),
    };
  }), "source,source_key");

  const table = standings.standings.find((s) => s.type === "TOTAL")?.table ?? [];
  await db().from("standings").delete().eq("season_id", seasonId);
  const leagueStage = stageId("LEAGUE_STAGE");
  const { error } = await db().from("standings").insert(table.filter((r) => teamIdByApiId.has(r.team.id)).map((r) => ({
    season_id: seasonId, stage_id: leagueStage, team_id: teamIdByApiId.get(r.team.id)!, position: r.position, played: r.playedGames, won: r.won, drawn: r.draw, lost: r.lost,
    goals_for: r.goalsFor, goals_against: r.goalsAgainst, points: r.points, source: SOURCE,
  })));
  if (error) throw new Error(`standings: ${error.message}`);
  await upsert("season_teams", [...new Set(teamIdByApiId.values())].map((id) => ({ season_id: seasonId, team_id: id })), "season_id,team_id");

  return { [`${competitionSlug}_clubs`]: teamIdByApiId.size, [`${competitionSlug}_matches`]: count };
}

/** Every final with its two clubs and the winner. A final played in year Y closes season (Y-1)/Y. */
async function importFinals(competitionSlug: string, wikidataId: string): Promise<Record<string, number>> {
  const { data: competition } = await db().from("competitions").select("id").eq("slug", competitionSlug).single();
  if (!competition) throw new Error(`competition ${competitionSlug} is not seeded`);
  const rows = await sparql(`
    SELECT ?final ?date ?winner ?team WHERE {
      ?final wdt:P31/wdt:P279* wd:Q1366722 ; wdt:P3450|wdt:P361|wdt:P179 ?x ; wdt:P585 ?date .
      { ?x wdt:P3450 wd:${wikidataId} } UNION { FILTER (?x = wd:${wikidataId}) }
      OPTIONAL { ?final wdt:P1346 ?winner . ?winner wdt:P31/wdt:P279* wd:Q476028 }
      OPTIONAL { ?final wdt:P710|wdt:P1923 ?team . ?team wdt:P31/wdt:P279* wd:Q476028 }
    }`);
  const finals = new Map<string, { year: number; winner?: string; teams: Set<string>; id: string }>();
  for (const r of rows) {
    const id = qid(r.final);
    if (!finals.has(id)) finals.set(id, { id, year: Number(r.date.slice(0, 4)), teams: new Set() });
    const f = finals.get(id)!;
    if (r.winner) f.winner = qid(r.winner);
    if (r.team) f.teams.add(qid(r.team));
  }
  const played = [...finals.values()].filter((f) => f.winner);
  const clubIds = [...new Set(played.flatMap((f) => [f.winner!, ...f.teams]))];
  const teamIdByQid = await upsertClubs(clubIds, null, "basic");

  const { data: existing } = await db().from("seasons").select("id, slug").eq("competition_id", competition.id);
  const existingBySlug = new Map((existing ?? []).map((s) => [s.slug as string, s.id as number]));
  const inserts: Record<string, unknown>[] = [];
  for (const f of played) {
    const start = f.year - 1;
    const slug = seasonSlug(start);
    const runnerUp = [...f.teams].find((t) => t !== f.winner);
    const result = { winner_team_id: teamIdByQid.get(f.winner!) ?? null, runner_up_team_id: runnerUp ? teamIdByQid.get(runnerUp) ?? null : null };
    if (existingBySlug.has(slug)) {
      await db().from("seasons").update(result).eq("id", existingBySlug.get(slug)!);
    } else {
      inserts.push({
        competition_id: competition.id, slug, label: `${start}/${String(f.year % 100).padStart(2, "0")}`, start_year: start, end_year: f.year,
        is_current: false, format: "knockout", detail_level: "summary", source: "wikidata", ...result,
      });
    }
  }
  await upsert("seasons", [...new Map(inserts.map((s) => [s.slug as string, s])).values()], "competition_id,slug");
  return { [`${competitionSlug}_finals`]: played.length };
}

runJob("uefa", "football-data+wikidata", async () => {
  const stats: Record<string, number> = {};
  if (!historyOnly) Object.assign(stats, await importCurrent("champions-league", "CL"));
  Object.assign(stats, await importFinals("champions-league", "Q18756"));
  Object.assign(stats, await importFinals("europa-league", "Q18760"));
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
