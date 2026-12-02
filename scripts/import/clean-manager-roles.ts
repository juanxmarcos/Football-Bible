/**
 * Removes "managerial" spells that Wikidata marks as an assistant's or specialist coach's role (goalkeeper
 * coach, fitness coach, youth coach...). Imports now skip these; this clears the ones brought in before.
 * Usage: npm run import:clean-manager-roles
 */
import { db, runJob, selectAll } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";
import { chunk, NOT_HEAD_COACH } from "./lib/wikidata-people";

runJob("clean-manager-roles", "wikidata", async () => {
  const people = (await selectAll<{ id: number; wikidata_id: string | null; is_manager: boolean }>("people", "id, wikidata_id, is_manager")).filter((p) => p.is_manager && p.wikidata_id);
  const idByQid = new Map(people.map((p) => [p.wikidata_id!, p.id]));
  let removed = 0;
  const touched = new Set<number>();
  for (const batch of chunk([...idByQid.keys()], 150)) {
    const rows = await sparql(`SELECT ?person ?team ?start ?role WHERE { VALUES ?person { ${batch.map((q) => `wd:${q}`).join(" ")} } ?person p:P6087 ?st . ?st ps:P6087 ?team ; pq:P39 ?roleItem . ?roleItem rdfs:label ?role FILTER (lang(?role) = "en") OPTIONAL { ?st pq:P580 ?start } }`);
    for (const r of rows) {
      if (!NOT_HEAD_COACH.test(r.role) || /head coach|manager/i.test(r.role)) continue;
      const personId = idByQid.get(qid(r.person))!;
      let query = db().from("manager_spells").delete().eq("person_id", personId).eq("team_wikidata_id", qid(r.team)).eq("source", "wikidata");
      query = r.start ? query.eq("start_year", Number(r.start.slice(0, 4))) : query.is("start_year", null);
      const { data } = await query.select("id");
      if (data?.length) { removed += data.length; touched.add(personId); }
    }
  }
  // Someone left with no managerial spell at all was never a manager.
  let unmarked = 0;
  for (const part of chunk([...touched], 200)) {
    const { data: still } = await db().from("manager_spells").select("person_id").in("person_id", part);
    const has = new Set((still ?? []).map((s) => s.person_id as number));
    const none = part.filter((id) => !has.has(id));
    if (none.length) { await db().from("people").update({ is_manager: false }).in("id", none); unmarked += none.length; }
  }
  return { managers_checked: people.length, spells_removed: removed, people_affected: touched.size, no_longer_managers: unmarked };
});
