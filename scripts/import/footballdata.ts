/**
 * Imports club competitions from the football-data.org API (free tier): for each competition and season,
 * the clubs, every match with its stage, the official tables and the top scorers.
 * Competitions are the rows in the database that carry a football-data code (external_ids.football_data).
 * The free tier serves recent seasons only; seasons it refuses are skipped.
 * Usage: npm run import:fd [-- --seasons=2023,2024,2025,2026] [-- --competition=la-liga] [-- --current]
 */
import { resolveTeamNames, upsertClubs } from "./lib/clubs";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { footballData, MATCH_STATUS } from "./lib/footballdata";
import { slugify } from "./lib/slug";

const SOURCE = "football-data";
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const onlyCompetition = arg("competition");
const currentOnly = process.argv.includes("--current");
const LANGUAGES = ["en", "de", "fr", "es", "it", "pt", "nl", "tr", "cs", "sk", "nb", "da", "sv", "pl", "el", "uk", "hr", "sr", "az", "hu", "ro"];
const UK = new Set(["england", "scotland", "wales", "northern-ireland"]);

type Pair = { home: number | null; away: number | null };
type ApiTeam = { id: number; name: string; shortName?: string | null; crest?: string | null; area?: { name: string } };
type ApiMatch = {
  id: number; utcDate: string; status: string; stage: string; group: string | null; matchday: number | null;
  homeTeam: { id: number | null; name: string | null }; awayTeam: { id: number | null; name: string | null };
  score: { winner: string | null; duration?: string; fullTime: Pair; halfTime: Pair; regularTime?: Pair; extraTime?: Pair; penalties?: Pair };
};
type ApiStanding = { position: number; team: { id: number }; playedGames: number; won: number; draw: number; lost: number; points: number; goalsFor: number; goalsAgainst: number };
type ApiScorer = { player: { id: number; name: string; dateOfBirth?: string | null; nationality?: string | null; section?: string | null; position?: string | null }; team: { id: number }; playedMatches: number | null; goals: number | null; assists: number | null };
type ApiSeason = { startDate: string; endDate: string };

/** Name, kind and order of each stage the API uses. Anything unknown is shown under its own name. */
const STAGES: Record<string, { name: string; kind: "league" | "knockout"; order: number }> = {
  LEAGUE_STAGE: { name: "League phase", kind: "league", order: 10 },
  PRELIMINARY_ROUND: { name: "Preliminary round", kind: "knockout", order: 1 }, QUALIFICATION: { name: "Qualifying", kind: "knockout", order: 2 },
  QUALIFICATION_ROUND_1: { name: "First qualifying round", kind: "knockout", order: 3 }, QUALIFICATION_ROUND_2: { name: "Second qualifying round", kind: "knockout", order: 4 },
  QUALIFICATION_ROUND_3: { name: "Third qualifying round", kind: "knockout", order: 5 }, PLAYOFF_ROUND: { name: "Play-off round", kind: "knockout", order: 6 },
  PLAYOFFS: { name: "Knockout play-offs", kind: "knockout", order: 30 }, LAST_32: { name: "Round of 32", kind: "knockout", order: 31 }, LAST_16: { name: "Round of 16", kind: "knockout", order: 32 },
  QUARTER_FINALS: { name: "Quarter-finals", kind: "knockout", order: 33 }, SEMI_FINALS: { name: "Semi-finals", kind: "knockout", order: 34 },
  THIRD_PLACE: { name: "Third place play-off", kind: "knockout", order: 35 }, FINAL: { name: "Final", kind: "knockout", order: 36 },
};
const humanize = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const groupName = (g: string) => g.replace(/^GROUP_/, "Group ").replace(/^Group\s+/i, "Group ");
function stageOf(m: ApiMatch): { name: string; kind: "league" | "group" | "knockout"; order: number } | null {
  if (m.stage === "REGULAR_SEASON") return null;
  if (m.stage === "GROUP_STAGE") return m.group ? { name: groupName(m.group), kind: "group", order: 10 + (m.group.charCodeAt(m.group.length - 1) % 32) } : { name: "Group stage", kind: "group", order: 10 };
  return STAGES[m.stage] ?? { name: humanize(m.stage), kind: "knockout", order: 29 };
}
const position = (label?: string | null): "GK" | "DF" | "MF" | "FW" | null => {
  const l = (label ?? "").toLowerCase();
  return l.includes("keeper") ? "GK" : /defen|back/.test(l) ? "DF" : l.includes("midfield") ? "MF" : /offen|forward|wing|striker|attack/.test(l) ? "FW" : null;
};

runJob("football-data", SOURCE, async () => {
  const stats: Record<string, number> = { seasons: 0, matches: 0, scorers: 0, new_clubs: 0, new_people: 0, skipped_seasons: 0 };
  const competitions = (await selectAll<{ id: number; slug: string; kind: string; team_kind: string; tier: number | null; external_ids: Record<string, string> }>(
    "competitions", "id, slug, kind, team_kind, tier, external_ids")).filter((c) => c.external_ids?.football_data && c.team_kind === "club" && (!onlyCompetition || c.slug === onlyCompetition));
  const countries = await selectAll<{ id: number; slug: string; name: string; wikidata_id: string | null }>("countries", "id, slug, name, wikidata_id");
  const countryByName = new Map(countries.map((c) => [c.name.toLowerCase(), c]));

  // Clubs and people already known by their API id.
  const teamIdByApiId = new Map((await selectAll<{ id: number; football_data_id: number | null }>("teams", "id, football_data_id")).filter((t) => t.football_data_id).map((t) => [t.football_data_id!, t.id]));
  const people = await selectAll<{ id: number; slug: string; football_data_id: number | null }>("people", "id, slug, football_data_id");
  const personIdByApiId = new Map(people.filter((p) => p.football_data_id).map((p) => [p.football_data_id!, p.id]));
  const usedPersonSlugs = new Set(people.map((p) => p.slug));
  const usedTeamSlugs = new Set((await selectAll<{ slug: string; kind: string }>("teams", "slug, kind")).filter((t) => t.kind === "club").map((t) => t.slug));

  /** Makes sure every club in the list has a row, matching to Wikidata where possible and falling back to the API's own data. */
  async function ensureTeams(teams: ApiTeam[], fullDetail: boolean) {
    const unknown = teams.filter((t) => !teamIdByApiId.has(t.id));
    const byArea = new Map<string, ApiTeam[]>();
    for (const t of unknown) byArea.set(t.area?.name ?? "", [...(byArea.get(t.area?.name ?? "") ?? []), t]);
    for (const [area, list] of byArea) {
      const country = countryByName.get(area.toLowerCase());
      let resolved = new Map<string, string>();
      if (country?.wikidata_id) {
        const wikidataCountries = UK.has(country.slug) ? ["Q145", country.wikidata_id] : country.wikidata_id === "Q29999" ? ["Q55", "Q29999"] : [country.wikidata_id];
        try { resolved = (await resolveTeamNames(country.slug, list.map((t) => t.name), wikidataCountries, LANGUAGES)).resolved; } catch { /* Wikidata unavailable: fall back to API data below */ }
      }
      const sourceNames = new Map<string, string[]>();
      for (const [name, id] of resolved) sourceNames.set(id, [...(sourceNames.get(id) ?? []), name]);
      const idByQid = resolved.size > 0 ? await upsertClubs([...new Set(resolved.values())], country?.id ?? null, fullDetail ? "full" : "basic", sourceNames) : new Map<string, number>();
      for (const t of list) {
        let id = resolved.has(t.name) ? idByQid.get(resolved.get(t.name)!) : undefined;
        if (id !== undefined && [...teamIdByApiId.values()].includes(id)) id = undefined; // that club already belongs to another API id
        if (id === undefined) {
          // No confident Wikidata match: create a basic club from what the API tells us.
          const name = t.shortName || t.name;
          let slug = slugify(name);
          if (usedTeamSlugs.has(slug)) slug = slugify(t.name);
          if (usedTeamSlugs.has(slug)) slug = `${slug}-${t.id}`;
          usedTeamSlugs.add(slug);
          const { data, error } = await db().from("teams").insert({ kind: "club", slug, name, official_name: t.name, country_id: country?.id ?? null, detail_level: "basic", source: SOURCE, football_data_id: t.id, crest_url: t.crest ?? null }).select("id").single();
          if (error) throw new Error(`insert team ${t.name}: ${error.message}`);
          id = data.id as number;
          stats.new_clubs++;
        } else {
          await db().from("teams").update({ football_data_id: t.id, crest_url: t.crest ?? null }).eq("id", id);
        }
        teamIdByApiId.set(t.id, id);
      }
    }
    // Keep crests fresh for clubs we already knew.
    for (const t of teams.filter((x) => x.crest && !unknown.includes(x))) await db().from("teams").update({ crest_url: t.crest }).eq("id", teamIdByApiId.get(t.id)!).is("crest_url", null);
  }

  for (const competition of competitions) {
    const code = competition.external_ids.football_data;
    const info = await footballData<{ currentSeason?: ApiSeason; seasons?: ApiSeason[] }>(`/competitions/${code}`);
    const currentYear = Number(info.currentSeason?.startDate.slice(0, 4));
    const wanted = currentOnly ? [currentYear] : (arg("seasons")?.split(",").map(Number) ?? [currentYear - 3, currentYear - 2, currentYear - 1, currentYear]);

    for (const year of wanted) {
      let teams: ApiTeam[], apiSeason: ApiSeason, matches: ApiMatch[];
      try {
        const t = await footballData<{ season: ApiSeason; teams: ApiTeam[] }>(`/competitions/${code}/teams?season=${year}`);
        teams = t.teams; apiSeason = t.season;
        matches = (await footballData<{ matches: ApiMatch[] }>(`/competitions/${code}/matches?season=${year}`)).matches;
      } catch {
        stats.skipped_seasons++; // not served on this plan
        continue;
      }
      if (matches.length === 0) { stats.skipped_seasons++; continue; }
      await ensureTeams(teams, competition.kind === "league" && competition.tier === 1);

      const [startYear, endYear] = [Number(apiSeason.startDate.slice(0, 4)), Number(apiSeason.endDate.slice(0, 4))];
      const slug = startYear === endYear ? String(startYear) : `${startYear}-${String(endYear % 100).padStart(2, "0")}`;
      const label = startYear === endYear ? String(startYear) : `${startYear}/${String(endYear % 100).padStart(2, "0")}`;
      const isCurrent = year === currentYear;
      const stagesSeen = new Map<string, { name: string; kind: string; order: number }>();
      for (const m of matches) { const s = stageOf(m); if (s) stagesSeen.set(s.name, s); }
      const format = competition.kind === "league" ? "league" : stagesSeen.has("League phase") ? "league_phase_knockout" : [...stagesSeen.values()].some((s) => s.kind === "group") ? "groups_knockout" : "knockout";

      if (isCurrent) await db().from("seasons").update({ is_current: false }).eq("competition_id", competition.id).eq("is_current", true).neq("slug", slug);
      await upsert("seasons", [{ competition_id: competition.id, slug, label, start_year: startYear, end_year: endYear, start_date: apiSeason.startDate, end_date: apiSeason.endDate, is_current: isCurrent, format, detail_level: "full", source: SOURCE }], "competition_id,slug");
      const { data: season } = await db().from("seasons").select("id").eq("competition_id", competition.id).eq("slug", slug).single();
      const seasonId = season!.id as number;

      await upsert("stages", [...stagesSeen.values()].map((s) => ({ season_id: seasonId, slug: slugify(s.name), name: s.name, kind: s.kind, sort_order: s.order })), "season_id,slug");
      const { data: stageRows } = await db().from("stages").select("id, slug").eq("season_id", seasonId);
      const stageId = (name: string | undefined) => (name ? (stageRows ?? []).find((s) => s.slug === slugify(name))?.id ?? null : null);

      // Matches whose two teams are known (knockout ties are listed before their teams are decided).
      const known = matches.filter((m) => m.homeTeam.id && m.awayTeam.id && teamIdByApiId.has(m.homeTeam.id) && teamIdByApiId.has(m.awayTeam.id));
      await db().from("matches").delete().eq("season_id", seasonId).neq("source", SOURCE);
      stats.matches += await upsert("matches", known.map((m) => {
        const status = MATCH_STATUS[m.status] ?? "scheduled";
        const played = status === "finished" || status === "awarded";
        const shootout = m.score.duration === "PENALTY_SHOOTOUT";
        const beforePens = (side: "home" | "away") =>
          shootout && m.score.regularTime ? (m.score.regularTime[side] ?? 0) + (m.score.extraTime?.[side] ?? 0)
          : shootout && m.score.penalties ? (m.score.fullTime[side] ?? 0) - (m.score.penalties[side] ?? 0)
          : m.score.fullTime[side];
        const stage = stageOf(m);
        return {
          season_id: seasonId, stage_id: stageId(stage?.name), round: stage?.name ?? (m.matchday ? `Matchday ${m.matchday}` : null),
          matchday: !stage || stage.kind !== "knockout" ? m.matchday : null, match_date: m.utcDate.slice(0, 10), kickoff_at: m.utcDate,
          home_team_id: teamIdByApiId.get(m.homeTeam.id!)!, away_team_id: teamIdByApiId.get(m.awayTeam.id!)!, status,
          home_score: played ? beforePens("home") : null, away_score: played ? beforePens("away") : null,
          home_score_ht: played ? m.score.halfTime.home : null, away_score_ht: played ? m.score.halfTime.away : null,
          home_pens: played && shootout ? m.score.penalties?.home ?? null : null, away_pens: played && shootout ? m.score.penalties?.away ?? null : null,
          source: SOURCE, source_key: String(m.id),
        };
      }), "source,source_key");

      // Official tables: one for a league, one per group or for the league phase in cups.
      const tables = await footballData<{ standings: { type: string; stage: string; group: string | null; table: ApiStanding[] }[] }>(`/competitions/${code}/standings?season=${year}`).catch(() => ({ standings: [] }));
      const tableRows = tables.standings.filter((s) => s.type === "TOTAL").flatMap((s) => {
        const stageName = s.stage === "REGULAR_SEASON" ? undefined : s.group ? groupName(s.group) : STAGES[s.stage]?.name;
        return s.table.filter((r) => teamIdByApiId.has(r.team.id)).map((r) => ({
          season_id: seasonId, stage_id: stageId(stageName), team_id: teamIdByApiId.get(r.team.id)!, position: r.position, played: r.playedGames, won: r.won, drawn: r.draw, lost: r.lost,
          goals_for: r.goalsFor, goals_against: r.goalsAgainst, points: r.points, source: SOURCE,
        }));
      });
      if (tableRows.length > 0) {
        await db().from("standings").delete().eq("season_id", seasonId);
        // A team can appear once per stage only.
        const unique = [...new Map(tableRows.map((r) => [`${r.stage_id}:${r.team_id}`, r])).values()];
        const { error } = await db().from("standings").insert(unique);
        if (error) throw new Error(`standings ${competition.slug} ${slug}: ${error.message}`);
      }

      // Who took part, how the season ended.
      const participants = [...new Set(known.flatMap((m) => [teamIdByApiId.get(m.homeTeam.id!)!, teamIdByApiId.get(m.awayTeam.id!)!]))];
      const finished = known.length > 0 && known.every((m) => ["FINISHED", "AWARDED", "CANCELLED"].includes(m.status));
      const leagueTable = competition.kind === "league" ? tableRows.filter((r) => r.stage_id === null).sort((a, b) => a.position - b.position) : [];
      await upsert("season_teams", participants.map((id) => ({ season_id: seasonId, team_id: id, final_position: finished && !isCurrent ? leagueTable.find((r) => r.team_id === id)?.position ?? null : null })), "season_id,team_id");
      if (competition.kind === "league" && finished && !isCurrent && leagueTable.length >= 3) {
        await db().from("seasons").update({ winner_team_id: leagueTable[0].team_id, runner_up_team_id: leagueTable[1].team_id, third_team_id: leagueTable[2].team_id }).eq("id", seasonId);
      } else if (competition.kind !== "league") {
        const finals = known.filter((m) => m.stage === "FINAL" && m.score.winner);
        const final = finals.at(-1);
        if (final) {
          // Two-legged finals carry the aggregate winner on the last leg.
          const [w, l] = final.score.winner === "HOME_TEAM" ? [final.homeTeam, final.awayTeam] : [final.awayTeam, final.homeTeam];
          await db().from("seasons").update({ winner_team_id: teamIdByApiId.get(w.id!)!, runner_up_team_id: teamIdByApiId.get(l.id!)! }).eq("id", seasonId);
        }
      }

      // Top scorers; players we have never seen get a minimal row.
      const top = await footballData<{ scorers: ApiScorer[] }>(`/competitions/${code}/scorers?season=${year}&limit=100`).catch(() => ({ scorers: [] }));
      const newPeople = [...new Map(top.scorers.filter((s) => !personIdByApiId.has(s.player.id)).map((s) => [s.player.id, s.player])).values()].map((p) => {
        let personSlug = slugify(p.name) || `person-${p.id}`;
        if (usedPersonSlugs.has(personSlug) && p.dateOfBirth) personSlug = `${personSlug}-${p.dateOfBirth.slice(0, 4)}`;
        if (usedPersonSlugs.has(personSlug)) personSlug = `${personSlug}-${p.id}`;
        usedPersonSlugs.add(personSlug);
        return { slug: personSlug, name: p.name, birth_date: p.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(p.dateOfBirth) ? p.dateOfBirth : null, country_id: countryByName.get((p.nationality ?? "").toLowerCase())?.id ?? null,
          is_player: true, position: position(p.position ?? p.section), position_detail: p.position ?? null, football_data_id: p.id, source: SOURCE };
      });
      if (newPeople.length > 0) {
        const { data, error } = await db().from("people").upsert(newPeople, { onConflict: "football_data_id" }).select("id, football_data_id");
        if (error) throw new Error(`people: ${error.message}`);
        for (const p of data ?? []) personIdByApiId.set(p.football_data_id as number, p.id as number);
        stats.new_people += newPeople.length;
      }
      const scorerRows = top.scorers.filter((s) => personIdByApiId.has(s.player.id) && teamIdByApiId.has(s.team.id)).map((s) => ({
        person_id: personIdByApiId.get(s.player.id)!, season_id: seasonId, team_id: teamIdByApiId.get(s.team.id)!, appearances: s.playedMatches, goals: s.goals ?? 0, assists: s.assists, source: SOURCE,
      }));
      await db().from("player_season_stats").delete().eq("season_id", seasonId).eq("source", SOURCE);
      stats.scorers += await upsert("player_season_stats", [...new Map(scorerRows.map((s) => [`${s.person_id}:${s.team_id}`, s])).values()], "person_id,season_id,team_id");
      stats.seasons++;
      console.log(`football-data: ${competition.slug} ${label} done (${known.length} matches)`);
    }
  }
  // Fold duplicate clubs together, drop unreferenced ones, and rebuild the search index.
  const { error } = await db().rpc("maintain_teams");
  if (error) throw new Error(`maintain_teams: ${error.message}`);
  return stats;
});
