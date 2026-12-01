/**
 * Adds everyone recorded on Wikidata (CC0) as having managed a club or national team we cover, with their
 * full managerial career (and playing career, if they had one), so former managers and managers currently
 * without a club have pages and grades too. People already present only get their managerial spells refreshed.
 * Usage: npm run import:managers-history
 */
import { db, runJob, selectAll, upsert } from "./lib/db";
import { slugify } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";
import { chunk, day, managerCareers, NOT_SENIOR, personFacts, playerCareers, position, year } from "./lib/wikidata-people";


runJob("managers-history", "wikidata", async () => {
  const [standings, seasonTeams, teams, existing, countries] = await Promise.all([
    selectAll<{ team_id: number }>("standings", "team_id", "id"),
    selectAll<{ team_id: number }>("season_teams", "team_id", "season_id,team_id"),
    selectAll<{ id: number; kind: string; wikidata_id: string | null }>("teams", "id, kind, wikidata_id"),
    selectAll<{ id: number; slug: string; wikidata_id: string | null; is_manager: boolean }>("people", "id, slug, wikidata_id, is_manager"),
    selectAll<{ id: number; wikidata_id: string | null }>("countries", "id, wikidata_id"),
  ]);
  const inTables = new Set(standings.map((s) => s.team_id));
  const inTournaments = new Set(seasonTeams.map((s) => s.team_id));
  const covered = teams.filter((t) => t.wikidata_id && (t.kind === "club" ? inTables.has(t.id) : inTournaments.has(t.id)));
  const teamByQid = new Map(teams.filter((t) => t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const countryByQid = new Map(countries.filter((c) => c.wikidata_id).map((c) => [c.wikidata_id!, c.id]));
  const byQid = new Map(existing.filter((p) => p.wikidata_id).map((p) => [p.wikidata_id!, p]));
  const usedSlugs = new Set(existing.map((p) => p.slug));

  // 1. Everyone who has coached one of those teams.
  const managers = new Set<string>();
  for (const batch of chunk(covered, 40)) {
    const rows = await sparql(`SELECT DISTINCT ?person WHERE { VALUES ?team { ${batch.map((t) => `wd:${t.wikidata_id}`).join(" ")} } ?person p:P6087 ?st . ?st ps:P6087 ?team . ?person wdt:P31 wd:Q5 }`);
    for (const r of rows) managers.add(qid(r.person));
  }
  const stats = { teams: covered.length, managers: managers.size, added: 0, manager_spells: 0 };

  for (const batch of chunk([...managers], 300)) {
    const fresh = batch.filter((q) => !byQid.has(q));
    const facts = await personFacts(fresh);
    const coaching = await managerCareers(batch);
    const playing = await playerCareers(fresh);
    const played = new Set(playing.filter((s) => !NOT_SENIOR.test(s.teamLabel)).map((s) => s.person));

    const rows: Record<string, unknown>[] = [];
    for (const q of fresh) {
      const f = facts.get(q);
      if (!f) continue;
      const born = year(f.born);
      let slug = slugify(f.name) || `person-${q.toLowerCase()}`;
      if (usedSlugs.has(slug) && born) slug = `${slug}-${born}`;
      if (usedSlugs.has(slug)) slug = `${slug}-${q.toLowerCase()}`;
      usedSlugs.add(slug);
      rows.push({
        slug, name: f.name, birth_date: day(f.born), death_date: day(f.died), birth_place: f.birthPlace ?? null, country_id: f.country ? countryByQid.get(f.country) ?? null : null,
        is_player: played.has(q), is_manager: true, position: played.has(q) ? position(f.position) : null, position_detail: played.has(q) ? f.position ?? null : null,
        // As a player he is long retired; whether he still manages is worked out from his spells when shown.
        retired: played.has(q), wikidata_id: q, wikipedia_en: f.enwiki ?? null, wikipedia_es: f.eswiki ?? null, source: "wikidata",
      });
    }
    if (rows.length) await upsert("people", rows, "wikidata_id");
    // People we already had who turn out to have managed: mark them as managers too.
    const known = batch.filter((q) => byQid.has(q) && !byQid.get(q)!.is_manager).map((q) => byQid.get(q)!.id);
    for (const part of chunk(known, 200)) await db().from("people").update({ is_manager: true }).in("id", part);

    const { data: now } = await db().from("people").select("id, wikidata_id").in("wikidata_id", batch);
    const idByQid = new Map((now ?? []).map((p) => [p.wikidata_id as string, p.id as number]));
    stats.added += rows.length;

    // Managerial spells from Wikidata replace earlier Wikidata ones; a current job known from the results feed stays.
    const { data: currentJobs } = await db().from("manager_spells").select("person_id, team_id").in("person_id", [...idByQid.values()]).eq("is_current", true);
    const currentTeam = new Map((currentJobs ?? []).map((s) => [s.person_id as number, s.team_id as number | null]));
    for (const part of chunk([...idByQid.values()], 200)) await db().from("manager_spells").delete().in("person_id", part).eq("source", "wikidata");
    const spells = coaching.filter((s) => idByQid.has(s.person)).map((s, i) => {
      const personId = idByQid.get(s.person)!;
      const teamId = teamByQid.get(s.team) ?? null;
      return {
        person_id: personId, team_id: teamId, team_name: s.teamLabel, team_wikidata_id: s.team, is_national: s.national,
        start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end),
        is_current: !s.end && teamId !== null && currentTeam.get(personId) === teamId, source: "wikidata", source_key: `m:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
      };
    });
    stats.manager_spells += await upsert("manager_spells", spells, "source,source_key");

    // Playing careers and a popularity signal for the people added.
    const freshIds = new Map([...idByQid].filter(([q]) => fresh.includes(q)));
    const num = (v?: string) => (v !== undefined && Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
    const playerSpells = playing.filter((s) => freshIds.has(s.person)).map((s, i) => ({
      person_id: freshIds.get(s.person)!, team_id: teamByQid.get(s.team) ?? null, team_name: s.teamLabel, team_wikidata_id: s.team, is_national: s.national,
      start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end), is_current: false, is_youth: NOT_SENIOR.test(s.teamLabel),
      shirt_number: num(s.number), appearances: num(s.apps), goals: num(s.goals), source: "wikidata", source_key: `p:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
    }));
    await upsert("player_spells", playerSpells, "source,source_key");
    const today = new Date().toISOString().slice(0, 10);
    await upsert("entity_metrics", [...freshIds].flatMap(([q, id]) => {
      const n = facts.get(q)?.sitelinks;
      return n ? [{ entity_type: "manager", entity_id: id, metric: "wikipedia_languages", value: n, as_of: today, source: "wikidata" }, ...(played.has(q) ? [{ entity_type: "player", entity_id: id, metric: "wikipedia_languages", value: n, as_of: today, source: "wikidata" }] : [])] : [];
    }), "entity_type,entity_id,metric");
    console.log(`managers-history: ${stats.added} added, ${stats.manager_spells} spells`);
  }
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
