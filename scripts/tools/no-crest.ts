/** Clubs without a crest: npx tsx --env-file=.env.local scripts/tools/no-crest.ts */
import { db, selectAll } from "../import/lib/db";
(async () => {
  const teams = (await selectAll<{ id: number; name: string; kind: string; wikidata_id: string | null; crest_url: string | null; country_id: number | null }>("teams", "id, name, kind, wikidata_id, crest_url, country_id")).filter((t) => t.kind === "club" && !t.crest_url);
  const withQ = teams.filter((t) => t.wikidata_id), without = teams.filter((t) => !t.wikidata_id);
  console.log(`no crest: ${teams.length}; with wikidata ${withQ.length}; without ${without.length}`);
  console.log("with:", withQ.slice(0, 40).map((t) => t.name).join(", "));
  console.log("without:", without.slice(0, 60).map((t) => t.name).join(", "));
  void db;
})();
