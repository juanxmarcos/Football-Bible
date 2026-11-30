/**
 * Imports national teams and their tournaments.
 *  - National teams (FIFA code, confederation, names): Wikidata (CC0).
 *  - World Cup 2026 and Euro 2024 in full (groups, bracket, results): football-data.org API.
 *  - Winner and runner-up of every edition of the World Cup, Euros and Copa América: Wikidata.
 * Usage: npm run import:national [-- --history-only]
 */
import { db, runJob, selectAll, upsert } from "./lib/db";
import { footballData, MATCH_STATUS } from "./lib/footballdata";
import { slugify } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";

const SOURCE = "football-data";
const historyOnly = process.argv.includes("--history-only");

const CONFEDERATIONS: Record<string, string> = { Q35572: "UEFA", Q58733: "CONMEBOL", Q160549: "CONCACAF", Q168360: "CAF", Q83276: "AFC", Q83225: "OFC" };
const TOURNAMENTS = [
  { slug: "world-cup", wikidata: "Q19317", api: "WC", edition: 2026 },
  { slug: "european-championship", wikidata: "Q260858", api: "EC", edition: 2024 },
  { slug: "copa-america", wikidata: "Q178750", api: null, edition: 2024 },
];
const STAGES: Record<string, { name: string; order: number }> = {
  LAST_32: { name: "Round of 32", order: 20 }, LAST_16: { name: "Round of 16", order: 21 }, QUARTER_FINALS: { name: "Quarter-finals", order: 22 },
  SEMI_FINALS: { name: "Semi-finals", order: 23 }, THIRD_PLACE: { name: "Third place play-off", order: 24 }, FINAL: { name: "Final", order: 25 },
};
/** API country names that differ from ours. */
const NAME_ALIASES: Record<string, string> = {
  "korea republic": "south korea", "ir iran": "iran", "usa": "united states", "czechia": "czech republic", "türkiye": "turkey", "turkiye": "turkey",
  "cote d'ivoire": "ivory coast", "côte d'ivoire": "ivory coast", "cape verde islands": "cape verde", "cabo verde": "cape verde", "congo dr": "democratic republic of the congo",
  "dr congo": "democratic republic of the congo", "bosnia-herzegovina": "bosnia and herzegovina", "republic of ireland": "ireland", "china pr": "china", "curaçao": "curaçao",
};

type Pair = { home: number | null; away: number | null };
type ApiMatch = {
  id: number; utcDate: string; status: string; stage: string; group: string | null; matchday: number | null;
  homeTeam: { id: number | null; name: string | null; tla?: string | null }; awayTeam: { id: number | null; name: string | null; tla?: string | null };
  score: { winner: string | null; duration?: string; fullTime: Pair; halfTime: Pair; regularTime?: Pair; extraTime?: Pair; penalties?: Pair };
};
type ApiStanding = { position: number; team: { id: number; name: string }; playedGames: number; won: number; draw: number; lost: number; points: number; goalsFor: number; goalsAgainst: number };

/** Men's senior national teams with their country, FIFA code and confederation. Returns Wikidata id -> teams.id. */
async function importNationalTeams(): Promise<Map<string, number>> {
  const rows = await sparql(`
    SELECT ?team ?country ?fifa ?conf ?sitelinks WHERE {
      ?team wdt:P31 wd:Q135408445 ; wdt:P1532 ?country ; wikibase:sitelinks ?sitelinks .
      OPTIONAL { ?team wdt:P3441 ?fifa }
      OPTIONAL { ?assoc wdt:P3441 ?fifa ; wdt:P463 ?conf . VALUES ?conf { wd:Q35572 wd:Q58733 wd:Q160549 wd:Q168360 wd:Q83276 wd:Q83225 } }
      FILTER NOT EXISTS { ?team wdt:P576 ?dissolved }
    }`);
  const countries = await selectAll<{ id: number; slug: string; name: string; wikidata_id: string }>("countries", "id, slug, name, wikidata_id");
  const countryByQid = new Map(countries.map((c) => [c.wikidata_id, c]));

  // One team per country: the item with the most Wikipedia articles is the senior side.
  const best = new Map<string, { team: string; country: string; fifa?: string; conf?: string; sitelinks: number }>();
  for (const r of rows) {
    // Dutch teams point at the Netherlands proper; our country row is the Kingdom.
    const country = qid(r.country) === "Q55" ? "Q29999" : qid(r.country);
    if (!countryByQid.has(country)) continue;
    const current = best.get(country);
    const candidate = { team: qid(r.team), country, fifa: r.fifa, conf: r.conf ? CONFEDERATIONS[qid(r.conf)] : undefined, sitelinks: Number(r.sitelinks) };
    if (!current || candidate.sitelinks > current.sitelinks) best.set(country, { ...candidate, conf: candidate.conf ?? current?.conf, fifa: candidate.fifa ?? current?.fifa });
    else { current.conf ??= candidate.conf; current.fifa ??= candidate.fifa; }
  }

  const existing = await selectAll<{ id: number; slug: string; wikidata_id: string; kind: string }>("teams", "id, slug, wikidata_id, kind");
  const existingByQid = new Map(existing.map((t) => [t.wikidata_id, t]));
  const teams = [...best.values()].filter((t) => t.sitelinks >= 15).map((t) => {
    const country = countryByQid.get(t.country)!;
    return {
      kind: "national", slug: existingByQid.get(t.team)?.slug ?? country.slug, name: country.name, official_name: `${country.name} national football team`,
      short_name: t.fifa ?? null, country_id: country.id, confederation: t.conf ?? null, detail_level: "full", wikidata_id: t.team, source: "wikidata",
    };
  });
  await upsert("teams", teams, "wikidata_id");
  for (const t of best.values()) {
    if (t.fifa || t.conf) await db().from("countries").update({ ...(t.fifa ? { fifa_code: t.fifa } : {}), ...(t.conf ? { confederation: t.conf } : {}) }).eq("wikidata_id", t.country);
  }

  const after = await selectAll<{ id: number; wikidata_id: string; kind: string; country_id: number }>("teams", "id, wikidata_id, kind, country_id");
  const national = after.filter((t) => t.kind === "national");
  // Spanish name and slug follow the country's.
  const { data: countryTr } = await db().from("translations").select("entity_id, name, slug").eq("entity_type", "country").eq("locale", "es").limit(1000);
  const trByCountry = new Map((countryTr ?? []).map((t) => [t.entity_id as number, t]));
  await upsert("translations", national.filter((t) => trByCountry.has(t.country_id)).map((t) => ({
    entity_type: "team", entity_id: t.id, locale: "es", name: trByCountry.get(t.country_id)!.name, slug: trByCountry.get(t.country_id)!.slug,
  })), "entity_type,entity_id,locale");
  return new Map(national.map((t) => [t.wikidata_id, t.id]));
}

/** Full results of one edition from the API: groups, knockout rounds, standings and the podium. */
async function importEdition(competitionSlug: string, code: string, edition: number): Promise<Record<string, number>> {
  const { data: competition } = await db().from("competitions").select("id").eq("slug", competitionSlug).single();
  const { matches } = await footballData<{ matches: ApiMatch[] }>(`/competitions/${code}/matches?season=${edition}`);
  // Past editions may have no stored tables; group tables are then computed from the results below.
  const standings = await footballData<{ standings: { type: string; group: string | null; table: ApiStanding[] }[] }>(`/competitions/${code}/standings?season=${edition}`)
    .catch(() => ({ standings: [] as { type: string; group: string | null; table: ApiStanding[] }[] }));

  // Map API teams to our national teams by country name.
  const nationalTeams = await selectAll<{ id: number; name: string; kind: string; short_name: string | null }>("teams", "id, name, kind, short_name");
  const byName = new Map(nationalTeams.filter((t) => t.kind === "national").map((t) => [t.name.toLowerCase(), t.id]));
  const byCode = new Map(nationalTeams.filter((t) => t.kind === "national" && t.short_name).map((t) => [t.short_name!, t.id]));
  const teamIdByApiId = new Map<number, number>();
  const missing = new Set<string>();
  for (const m of matches) {
    for (const side of [m.homeTeam, m.awayTeam]) {
      if (!side.id || !side.name || teamIdByApiId.has(side.id)) continue;
      const key = side.name.toLowerCase();
      const id = byName.get(NAME_ALIASES[key] ?? key) ?? (side.tla ? byCode.get(side.tla) : undefined);
      if (id) { teamIdByApiId.set(side.id, id); await db().from("teams").update({ football_data_id: side.id }).eq("id", id); }
      else missing.add(side.name);
    }
  }
  if (missing.size > 0) throw new Error(`${competitionSlug}: no national team for ${[...missing].join(" | ")}; add an alias in national.ts`);

  const dates = matches.map((m) => m.utcDate.slice(0, 10)).sort();
  const slug = String(edition);
  await upsert("seasons", [{
    competition_id: competition!.id, slug, label: slug, start_year: edition, end_year: edition, start_date: dates[0], end_date: dates.at(-1),
    is_current: true, format: "groups_knockout", detail_level: "full", source: SOURCE,
  }], "competition_id,slug");
  const { data: season } = await db().from("seasons").select("id").eq("competition_id", competition!.id).eq("slug", slug).single();
  const seasonId = season!.id as number;

  // Stages: one per group, then the knockout rounds.
  const groupName = (g: string) => g.replace(/^GROUP_/, "Group ").replace(/^Group$/i, "Group");
  const groups = [...new Set(matches.filter((m) => m.stage === "GROUP_STAGE" && m.group).map((m) => m.group!))].sort();
  const stageRows = [
    ...groups.map((g, i) => ({ season_id: seasonId, slug: slugify(groupName(g)), name: groupName(g), kind: "group", sort_order: i + 1 })),
    ...[...new Set(matches.map((m) => m.stage))].filter((s) => STAGES[s]).map((s) => ({ season_id: seasonId, slug: slugify(STAGES[s].name), name: STAGES[s].name, kind: "knockout", sort_order: STAGES[s].order })),
  ];
  await upsert("stages", stageRows, "season_id,slug");
  const { data: stages } = await db().from("stages").select("id, slug").eq("season_id", seasonId);
  const stageId = (name: string) => (stages ?? []).find((s) => s.slug === slugify(name))?.id ?? null;

  const known = matches.filter((m) => m.homeTeam.id && m.awayTeam.id);
  await db().from("matches").delete().eq("season_id", seasonId).neq("source", SOURCE);
  await upsert("matches", known.map((m) => {
    const status = MATCH_STATUS[m.status] ?? "scheduled";
    const played = status === "finished" || status === "awarded";
    const shootout = m.score.duration === "PENALTY_SHOOTOUT";
    // After a shoot-out the API's full-time figure can include the penalties, so rebuild the score from its parts.
    const beforePens = (side: "home" | "away") =>
      shootout && m.score.regularTime ? (m.score.regularTime[side] ?? 0) + (m.score.extraTime?.[side] ?? 0)
      : shootout && m.score.penalties ? (m.score.fullTime[side] ?? 0) - (m.score.penalties[side] ?? 0)
      : m.score.fullTime[side];
    const stageName = m.stage === "GROUP_STAGE" && m.group ? groupName(m.group) : STAGES[m.stage]?.name ?? m.stage;
    return {
      season_id: seasonId, stage_id: stageId(stageName), round: stageName, matchday: m.stage === "GROUP_STAGE" ? m.matchday : null,
      match_date: m.utcDate.slice(0, 10), kickoff_at: m.utcDate,
      home_team_id: teamIdByApiId.get(m.homeTeam.id!)!, away_team_id: teamIdByApiId.get(m.awayTeam.id!)!, status,
      home_score: played ? beforePens("home") : null, away_score: played ? beforePens("away") : null,
      home_score_ht: played ? m.score.halfTime.home : null, away_score_ht: played ? m.score.halfTime.away : null,
      home_score_et: played && m.score.duration !== "REGULAR" ? beforePens("home") : null, away_score_et: played && m.score.duration !== "REGULAR" ? beforePens("away") : null,
      home_pens: played && shootout ? m.score.penalties?.home ?? null : null, away_pens: played && shootout ? m.score.penalties?.away ?? null : null,
      source: SOURCE, source_key: String(m.id),
    };
  }), "source,source_key");

  await db().from("standings").delete().eq("season_id", seasonId);
  const tableRows = standings.standings.filter((s) => s.type === "TOTAL" && s.group).flatMap((s) =>
    s.table.filter((r) => teamIdByApiId.has(r.team.id)).map((r) => ({
      season_id: seasonId, stage_id: stageId(groupName(s.group!.replace(/^Group /, "GROUP_"))), team_id: teamIdByApiId.get(r.team.id)!, position: r.position,
      played: r.playedGames, won: r.won, drawn: r.draw, lost: r.lost, goals_for: r.goalsFor, goals_against: r.goalsAgainst, points: r.points, source: SOURCE,
    })));
  if (tableRows.length === 0) {
    // Three points for a win; ties ordered by goal difference, then goals scored.
    for (const g of groups) {
      const rows = new Map<number, { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }>();
      const row = (id: number) => rows.get(id) ?? rows.set(id, { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }).get(id)!;
      for (const m of known.filter((x) => x.stage === "GROUP_STAGE" && x.group === g && x.status === "FINISHED")) {
        const [h, a] = [row(teamIdByApiId.get(m.homeTeam.id!)!), row(teamIdByApiId.get(m.awayTeam.id!)!)];
        const [hs, as] = [m.score.fullTime.home ?? 0, m.score.fullTime.away ?? 0];
        h.played++; a.played++; h.gf += hs; h.ga += as; a.gf += as; a.ga += hs;
        if (hs > as) { h.won++; a.lost++; h.points += 3; } else if (hs < as) { a.won++; h.lost++; a.points += 3; } else { h.drawn++; a.drawn++; h.points++; a.points++; }
      }
      [...rows].sort(([, x], [, y]) => y.points - x.points || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf).forEach(([id, r], i) => tableRows.push({
        season_id: seasonId, stage_id: stageId(groupName(g)), team_id: id, position: i + 1, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost,
        goals_for: r.gf, goals_against: r.ga, points: r.points, source: "computed",
      }));
    }
  }
  if (tableRows.length > 0) {
    const { error } = await db().from("standings").insert(tableRows);
    if (error) throw new Error(`standings: ${error.message}`);
  }

  // How far each team went, and the podium.
  const ORDER = ["GROUP_STAGE", "LAST_32", "LAST_16", "QUARTER_FINALS", "SEMI_FINALS", "THIRD_PLACE", "FINAL"];
  const reached = new Map<number, string>();
  for (const m of known) {
    for (const side of [m.homeTeam, m.awayTeam]) {
      const id = teamIdByApiId.get(side.id!)!;
      if (ORDER.indexOf(m.stage) > ORDER.indexOf(reached.get(id) ?? "")) reached.set(id, m.stage);
    }
  }
  const winnerOf = (stage: string) => {
    const m = known.find((x) => x.stage === stage && x.score.winner);
    if (!m) return null;
    const [w, l] = m.score.winner === "HOME_TEAM" ? [m.homeTeam, m.awayTeam] : [m.awayTeam, m.homeTeam];
    return { winner: teamIdByApiId.get(w.id!)!, loser: teamIdByApiId.get(l.id!)! };
  };
  const final = winnerOf("FINAL");
  const third = winnerOf("THIRD_PLACE");
  const label = (id: number, stage: string) =>
    final?.winner === id ? "Winner" : final?.loser === id ? "Runner-up" : third?.winner === id ? "Third place" : third?.loser === id ? "Fourth place"
    : stage === "GROUP_STAGE" ? "Group stage" : STAGES[stage]?.name ?? stage;
  await upsert("season_teams", [...reached].map(([id, stage]) => ({ season_id: seasonId, team_id: id, stage_reached: label(id, stage) })), "season_id,team_id");
  if (final) await db().from("seasons").update({ winner_team_id: final.winner, runner_up_team_id: final.loser, third_team_id: third?.winner ?? null }).eq("id", seasonId);

  return { [`${competitionSlug}_${edition}_matches`]: known.length, [`${competitionSlug}_${edition}_teams`]: reached.size };
}

/** Winner (and runner-up where a final was played) of every edition, from Wikidata. */
async function importHistory(competitionSlug: string, wikidataId: string, teamIdByQid: Map<string, number>): Promise<Record<string, number>> {
  const { data: competition } = await db().from("competitions").select("id").eq("slug", competitionSlug).single();
  const editions = await sparql(`
    SELECT ?edition ?label ?start ?winner WHERE {
      ?edition wdt:P3450 wd:${wikidataId} ; rdfs:label ?label FILTER (lang(?label) = "en")
      OPTIONAL { ?edition wdt:P580 ?start } OPTIONAL { ?edition wdt:P585 ?start } OPTIONAL { ?edition wdt:P1346 ?winner }
    }`);
  const finals = await sparql(`
    SELECT ?final ?date ?winner ?team WHERE {
      ?final wdt:P31/wdt:P279* wd:Q1366722 ; wdt:P3450|wdt:P361|wdt:P179 ?x ; wdt:P585 ?date .
      { ?x wdt:P3450 wd:${wikidataId} } UNION { FILTER (?x = wd:${wikidataId}) }
      OPTIONAL { ?final wdt:P1346 ?winner } OPTIONAL { ?final wdt:P710|wdt:P1923 ?team }
    }`);

  const byYear = new Map<number, { winner?: number; runnerUp?: number }>();
  for (const r of editions) {
    const y = Number((r.label.match(/(1[89]\d\d|20\d\d)/) ?? [])[1] ?? r.start?.slice(0, 4));
    if (!Number.isInteger(y)) continue;
    const entry = byYear.get(y) ?? {};
    if (r.winner && teamIdByQid.has(qid(r.winner))) entry.winner = teamIdByQid.get(qid(r.winner));
    byYear.set(y, entry);
  }
  const finalTeams = new Map<string, { year: number; winner?: string; teams: Set<string> }>();
  for (const r of finals) {
    const id = qid(r.final);
    if (!finalTeams.has(id)) finalTeams.set(id, { year: Number(r.date.slice(0, 4)), teams: new Set() });
    const f = finalTeams.get(id)!;
    if (r.winner && teamIdByQid.has(qid(r.winner))) f.winner = qid(r.winner);
    if (r.team && teamIdByQid.has(qid(r.team))) f.teams.add(qid(r.team));
  }
  for (const f of finalTeams.values()) {
    if (!f.winner) continue;
    const entry = byYear.get(f.year) ?? {};
    entry.winner = teamIdByQid.get(f.winner);
    const other = [...f.teams].find((t) => t !== f.winner);
    if (other) entry.runnerUp = teamIdByQid.get(other);
    byYear.set(f.year, entry);
  }

  const { data: existing } = await db().from("seasons").select("id, slug, detail_level").eq("competition_id", competition!.id);
  const existingBySlug = new Map((existing ?? []).map((s) => [s.slug as string, s]));
  const thisYear = new Date().getUTCFullYear();
  const inserts: Record<string, unknown>[] = [];
  for (const [y, result] of byYear) {
    if (y > thisYear) continue;
    const before = existingBySlug.get(String(y));
    const patch = { ...(result.winner ? { winner_team_id: result.winner } : {}), ...(result.runnerUp ? { runner_up_team_id: result.runnerUp } : {}) };
    if (before) {
      // Editions imported in full already carry their podium from the results.
      if (before.detail_level !== "full" && Object.keys(patch).length > 0) await db().from("seasons").update(patch).eq("id", before.id);
      if (before.detail_level === "summary" || !before) continue;
      if (Object.keys(patch).length > 0 && before.detail_level === "full") {
        const { data: row } = await db().from("seasons").select("winner_team_id").eq("id", before.id).single();
        if (!row?.winner_team_id) await db().from("seasons").update(patch).eq("id", before.id);
      }
    } else {
      inserts.push({ competition_id: competition!.id, slug: String(y), label: String(y), start_year: y, end_year: y, is_current: false, format: "groups_knockout", detail_level: "summary", source: "wikidata", winner_team_id: result.winner ?? null, runner_up_team_id: result.runnerUp ?? null });
    }
  }
  await upsert("seasons", inserts, "competition_id,slug");
  return { [`${competitionSlug}_editions`]: byYear.size, [`${competitionSlug}_with_winner`]: [...byYear.values()].filter((r) => r.winner).length, [`${competitionSlug}_with_runner_up`]: [...byYear.values()].filter((r) => r.runnerUp).length };
}

runJob("national", "football-data+wikidata", async () => {
  const stats: Record<string, number> = {};
  const teamIdByQid = await importNationalTeams();
  stats.national_teams = teamIdByQid.size;
  for (const t of TOURNAMENTS) {
    if (t.api && !historyOnly) Object.assign(stats, await importEdition(t.slug, t.api, t.edition));
    Object.assign(stats, await importHistory(t.slug, t.wikidata, teamIdByQid));
  }
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
