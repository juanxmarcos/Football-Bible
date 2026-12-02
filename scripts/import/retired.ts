/**
 * Adds the notable former players of every club we cover (the same list the "Past players" grade uses), so
 * retired players have pages and grades too: facts and full career from Wikidata (CC0).
 * A player counts as retired when he has died, is past 41, or his last recorded club spell ended more than
 * two years ago; everyone else is active. Safe to run again: people already present are only re-flagged.
 * Usage: npm run import:retired [-- --limit=3000]
 */
import { db, runJob, selectAll, upsert } from "./lib/db";
import { slugify } from "./lib/slug";
import extraPlayers from "../../data/mappings/extra-players.json";
import { chunk, day, NOT_SENIOR, personFacts, playerCareers, position, year } from "./lib/wikidata-people";

const LIMIT = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 100000);
const THIS_YEAR = new Date().getUTCFullYear();

runJob("retired", "wikidata", async () => {
  const [alumni, existing, countries, teams] = await Promise.all([
    selectAll<{ wikidata_id: string; wikipedia_languages: number }>("club_alumni", "wikidata_id, wikipedia_languages", "team_id,rank"),
    selectAll<{ id: number; slug: string; wikidata_id: string | null }>("people", "id, slug, wikidata_id"),
    selectAll<{ id: number; wikidata_id: string | null }>("countries", "id, wikidata_id"),
    selectAll<{ id: number; wikidata_id: string | null }>("teams", "id, wikidata_id"),
  ]);
  const known = new Set(existing.map((p) => p.wikidata_id).filter(Boolean));
  const languages = new Map<string, number>();
  for (const a of alumni) languages.set(a.wikidata_id, Math.max(languages.get(a.wikidata_id) ?? 0, a.wikipedia_languages));
  // Best known first, so a limited run still brings in the names readers look for.
  // Players named by hand (award winners no covered club lists) go first.
  const extra: string[] = [];
  for (const group of chunk(extraPlayers.titles, 40)) {
    const res = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&props=info&format=json&titles=${encodeURIComponent(group.join("|"))}`, { headers: { "User-Agent": "FootballBible/1.0 (https://football-bible.vercel.app)" } });
    const body = (await res.json()) as { entities?: Record<string, unknown> };
    extra.push(...Object.keys(body.entities ?? {}).filter((q) => /^Q\d+$/.test(q)));
  }
  const wanted = [...new Set([...extra.filter((q) => !known.has(q)), ...[...languages].filter(([q]) => !known.has(q)).sort((a, b) => b[1] - a[1]).slice(0, LIMIT).map(([q]) => q)])];
  const countryByQid = new Map(countries.filter((c) => c.wikidata_id).map((c) => [c.wikidata_id!, c.id]));
  const teamByQid = new Map(teams.filter((t) => t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const usedSlugs = new Set(existing.map((p) => p.slug));
  const stats = { candidates: wanted.length, added: 0, spells: 0, retired: 0, active: 0 };

  for (const batch of chunk(wanted, 400)) {
    const facts = await personFacts(batch);
    const careers = await playerCareers(batch);
    const careerOf = new Map<string, typeof careers>();
    for (const s of careers) careerOf.set(s.person, [...(careerOf.get(s.person) ?? []), s]);

    const rows: Record<string, unknown>[] = [];
    for (const q of batch) {
      const f = facts.get(q);
      const mine = (careerOf.get(q) ?? []).filter((s) => !s.national && !NOT_SENIOR.test(s.teamLabel));
      if (!f || mine.length === 0) continue; // not a footballer with a recorded career
      const born = year(f.born);
      const lastYear = Math.max(0, ...mine.map((s) => year(s.end) ?? year(s.start) ?? 0));
      const openSpell = mine.some((s) => !s.end && (year(s.start) ?? 0) >= THIS_YEAR - 6);
      const retired = Boolean(f.died) || (born !== null && born <= THIS_YEAR - 41) || (!openSpell && lastYear <= THIS_YEAR - 2);
      let slug = slugify(f.name) || `person-${q.toLowerCase()}`;
      if (usedSlugs.has(slug) && born) slug = `${slug}-${born}`;
      if (usedSlugs.has(slug)) slug = `${slug}-${q.toLowerCase()}`;
      usedSlugs.add(slug);
      const height = f.height ? Math.round(Number(f.height) * (Number(f.height) < 3 ? 100 : 1)) : null;
      rows.push({
        slug, name: f.name, birth_date: day(f.born), death_date: day(f.died), birth_place: f.birthPlace ?? null, country_id: f.country ? countryByQid.get(f.country) ?? null : null,
        is_player: true, is_manager: false, position: position(f.position), position_detail: f.position ?? null, height_cm: height && height > 140 && height < 230 ? height : null,
        retired, wikidata_id: q, wikipedia_en: f.enwiki ?? null, wikipedia_es: f.eswiki ?? null, source: "wikidata",
      });
      if (retired) stats.retired++; else stats.active++;
    }
    if (rows.length === 0) continue;
    await upsert("people", rows, "wikidata_id");
    const { data: inserted } = await db().from("people").select("id, wikidata_id").in("wikidata_id", rows.map((r) => r.wikidata_id as string));
    const idByQid = new Map((inserted ?? []).map((p) => [p.wikidata_id as string, p.id as number]));
    stats.added += idByQid.size;

    const num = (v?: string) => (v !== undefined && Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
    const spells = careers.filter((s) => idByQid.has(s.person)).map((s, i) => ({
      person_id: idByQid.get(s.person)!, team_id: teamByQid.get(s.team) ?? null, team_name: s.teamLabel, team_wikidata_id: s.team, is_national: s.national,
      start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end),
      // Never "current": squads come from the results feed, and a stale open spell here must not put a player in one.
      is_current: false, is_youth: NOT_SENIOR.test(s.teamLabel), shirt_number: num(s.number), appearances: num(s.apps), goals: num(s.goals), source: "wikidata", source_key: `p:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
    }));
    for (const part of chunk([...idByQid.values()], 200)) await db().from("player_spells").delete().in("person_id", part);
    stats.spells += await upsert("player_spells", spells, "source,source_key");

    // Popularity signal and the link from each club's past-players list.
    await upsert("entity_metrics", [...idByQid].map(([q, id]) => ({ entity_type: "player", entity_id: id, metric: "wikipedia_languages", value: facts.get(q)?.sitelinks ?? languages.get(q) ?? 0, as_of: new Date().toISOString().slice(0, 10), source: "wikidata" })), "entity_type,entity_id,metric");
    for (const [q, id] of idByQid) await db().from("club_alumni").update({ person_id: id }).eq("wikidata_id", q);
    console.log(`retired: ${stats.added}/${wanted.length} added`);
  }

  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
