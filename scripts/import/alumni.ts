/**
 * For every graded club, finds the best-known footballers who have played for it (Wikidata, CC0),
 * ranked by how many Wikipedia language editions have an article about them. Feeds the "Past players"
 * grade and the list of notable former players on club pages.
 * Usage: npm run import:alumni [-- --club=arsenal | --offset=0 --limit=120]
 */
import { db, runJob, selectAll, upsert } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";

const only = process.argv.find((a) => a.startsWith("--club="))?.split("=")[1];
const KEEP = 40;

runJob("alumni", "wikidata", async () => {
  // Clubs that have ever appeared in a league table we hold: the same set that gets graded.
  const standings = await selectAll<{ team_id: number }>("standings", "team_id", "id");
  const inTables = new Set(standings.map((s) => s.team_id));
  const teams = (await selectAll<{ id: number; slug: string; kind: string; wikidata_id: string | null }>("teams", "id, slug, kind, wikidata_id"))
    .filter((t) => t.kind === "club" && t.wikidata_id && inTables.has(t.id) && (!only || t.slug === only));
  const people = await selectAll<{ id: number; wikidata_id: string | null }>("people", "id, wikidata_id");
  const personByQid = new Map(people.filter((p) => p.wikidata_id).map((p) => [p.wikidata_id!, p.id]));

  let rows = 0, failed = 0;
  // A full run takes hours; --offset and --limit let it be split into parts that run side by side.
  const offset = Number(process.argv.find((x) => x.startsWith("--offset="))?.split("=")[1] ?? 0);
  const limit = Number(process.argv.find((x) => x.startsWith("--limit="))?.split("=")[1] ?? teams.length);
  for (const team of [...teams].sort((x, y) => x.id - y.id).slice(offset, offset + limit)) {
    try {
      // Men's footballers with a membership statement for this club, best-known first.
      // Two quick queries (one combined query times out): rank everyone who played for the club by fame,
      // then keep the men's footballers among the top of that list and fetch their names.
      // p:P54 reads every club a player has been at; the shortcut wdt:P54 returns only his current one when it is marked preferred,
      // which is how Cristiano Ronaldo went missing from Real Madrid.
      const ranked = await sparql(`SELECT DISTINCT ?person ?n WHERE { ?person p:P54 ?st . ?st ps:P54 wd:${team.wikidata_id} . ?person wikibase:sitelinks ?n . } ORDER BY DESC(?n) LIMIT ${KEEP * 2}`);
      if (ranked.length === 0) continue;
      const named = await sparql(`
        SELECT ?person ?name WHERE {
          VALUES ?person { ${[...new Set(ranked.map((r) => `wd:${qid(r.person)}`))].join(" ")} }
          ?person wdt:P106 wd:Q937857 ; wdt:P21 wd:Q6581097 ; rdfs:label ?name FILTER (lang(?name) = "en")
        }`);
      const nameOf = new Map(named.map((r) => [r.person, r.name]));
      const seen = new Set<string>();
      const result = ranked.filter((r) => nameOf.has(r.person) && !seen.has(r.person) && seen.add(r.person)).slice(0, KEEP).map((r) => ({ person: r.person, name: nameOf.get(r.person)!, n: r.n }));
      const alumni = result.map((r, i) => ({
        team_id: team.id, rank: i + 1, person_name: r.name, wikidata_id: qid(r.person), person_id: personByQid.get(qid(r.person)) ?? null, wikipedia_languages: Number(r.n),
      }));
      await db().from("club_alumni").delete().eq("team_id", team.id);
      rows += await upsert("club_alumni", alumni, "team_id,rank");
    } catch {
      failed++;
    }
  }
  return { clubs: teams.length, rows, failed };
});
