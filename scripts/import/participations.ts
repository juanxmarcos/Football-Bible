/**
 * Records which World Cups and continental championships each player was in the squad for, from Wikidata
 * ("participant in", P1344; CC0). The grades use it to credit national-team titles by squad rather than by
 * the dates of an international career. Safe to run again.
 * Usage: npm run import:participations
 */
import { runJob, selectAll, upsert } from "./lib/db";
import { chunk, values } from "./lib/wikidata-people";
import { qid, sparql } from "./lib/wikidata";

/** Tournament and year from an event's English label, or null when it is not one we credit. */
export function tournamentOf(label: string): { kind: "world_cup" | "continental"; years: number[] } | null {
  if (/women|youth|U-?\d\d|under-\d\d|futsal|beach|olympic|qualif/i.test(label)) return null;
  const year = Number(label.match(/(19|20)\d\d/)?.[0]);
  if (!year) return null;
  if (/^\d{4} FIFA World Cup$/.test(label)) return { kind: "world_cup", years: [year] };
  // Euro 2020 was played in 2021, and two Africa Cups a year after the one in their name.
  if (/^UEFA Euro \d{4}$|European Nations' Cup|UEFA European (Football )?Championship/.test(label)) return { kind: "continental", years: year === 2020 ? [2020, 2021] : [year] };
  if (/Copa Am[ée]rica|South American Championship/.test(label)) return { kind: "continental", years: [year] };
  if (/Africa(n)? Cup of Nations/.test(label)) return { kind: "continental", years: year === 2021 || year === 2023 ? [year, year + 1] : [year] };
  if (/AFC Asian Cup|CONCACAF Gold Cup|CONCACAF Championship|OFC Nations Cup/.test(label)) return { kind: "continental", years: [year] };
  return null;
}

runJob("participations", "wikidata", async () => {
  const people = (await selectAll<{ id: number; wikidata_id: string | null }>("people", "id, wikidata_id")).filter((p) => p.wikidata_id);
  const idByQid = new Map(people.map((p) => [p.wikidata_id!, p.id]));
  const rows = new Map<string, Record<string, unknown>>();
  for (const batch of chunk([...idByQid.keys()], 300)) {
    const found = await sparql(`
      SELECT ?person ?label WHERE {
        VALUES ?person { ${values(batch)} }
        ?person wdt:P1344 ?event . ?event rdfs:label ?label FILTER (lang(?label) = "en")
      }`);
    for (const r of found) {
      const t = tournamentOf(r.label);
      const personId = idByQid.get(qid(r.person));
      if (!t || !personId) continue;
      for (const year of t.years) rows.set(`${personId}:${t.kind}:${year}`, { person_id: personId, kind: t.kind, year, label: r.label, source: "wikidata" });
    }
  }
  await upsert("person_tournaments", [...rows.values()], "person_id,kind,year");
  const stats = { people: new Set([...rows.values()].map((r) => r.person_id)).size, rows: rows.size };
  console.log("participations:", stats);
  return stats;
});
