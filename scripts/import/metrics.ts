/**
 * Stores, for every club and national team, the number of Wikipedia language editions with an article
 * about it (from Wikidata, CC0). The grade formulas use it as an open measure of how widely a team is followed.
 * Usage: npm run import:metrics
 */
import { runJob, selectAll, upsert } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";

runJob("metrics", "wikidata", async () => {
  const teams = await selectAll<{ id: number; kind: string; wikidata_id: string | null }>("teams", "id, kind, wikidata_id");
  const byQid = new Map(teams.filter((t) => t.wikidata_id).map((t) => [t.wikidata_id!, t]));
  const today = new Date().toISOString().slice(0, 10);
  const rows: Record<string, unknown>[] = [];
  const ids = [...byQid.keys()];
  for (let i = 0; i < ids.length; i += 150) {
    const result = await sparql(`SELECT ?item ?n WHERE { VALUES ?item { ${ids.slice(i, i + 150).map((id) => `wd:${id}`).join(" ")} } ?item wikibase:sitelinks ?n }`);
    for (const r of result) {
      const team = byQid.get(qid(r.item))!;
      rows.push({ entity_type: team.kind === "club" ? "club" : "national_team", entity_id: team.id, metric: "wikipedia_languages", value: Number(r.n), as_of: today, source: "wikidata" });
    }
  }
  await upsert("entity_metrics", rows, "entity_type,entity_id,metric");
  return { teams: rows.length };
});
