/**
 * Second chance for squad players the main people import could not tie to Wikidata (which leaves them without
 * a career, honours or popularity): looks each one up on its own by date of birth and name.
 * Run `npm run import:people` afterwards to load their careers. Usage: npm run import:relink-people
 */
import { db, runJob, selectAll } from "./lib/db";
import { slugify } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";

const tokens = (name: string) => slugify(name).split("-").filter((t) => t.length >= 3);

runJob("relink-people", "wikidata", async () => {
  const people = await selectAll<{ id: number; name: string; birth_date: string | null; wikidata_id: string | null }>("people", "id, name, birth_date, wikidata_id");
  const used = new Set(people.map((p) => p.wikidata_id).filter(Boolean));
  // Players in a current squad first: they are the ones readers look up.
  const inSquad = new Set((await selectAll<{ person_id: number }>("season_squads", "person_id", "season_id,team_id,person_id")).map((s) => s.person_id));
  const todo = people.filter((p) => !p.wikidata_id && p.birth_date).sort((a, b) => Number(inSquad.has(b.id)) - Number(inSquad.has(a.id)));
  let linked = 0;
  for (const p of todo) {
    const rows = await sparql(`SELECT ?person ?name WHERE { ?person wdt:P569 "${p.birth_date}T00:00:00Z"^^xsd:dateTime ; wdt:P106 ?job . VALUES ?job { wd:Q937857 wd:Q628099 } { ?person rdfs:label ?name } UNION { ?person skos:altLabel ?name } }`);
    const mine = new Set(tokens(p.name));
    const score = new Map<string, number>();
    for (const r of rows) score.set(qid(r.person), Math.max(score.get(qid(r.person)) ?? 0, tokens(r.name).filter((t) => mine.has(t)).length));
    const ranked = [...score].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
    if (ranked.length === 0 || (ranked.length > 1 && ranked[0][1] === ranked[1][1]) || used.has(ranked[0][0])) continue;
    const { error } = await db().from("people").update({ wikidata_id: ranked[0][0] }).eq("id", p.id);
    if (!error) { used.add(ranked[0][0]); linked++; console.log(`relink-people: ${p.name} -> ${ranked[0][0]}`); }
  }
  return { unlinked: todo.length, linked };
});
