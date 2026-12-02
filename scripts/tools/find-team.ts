/** Finds teams by part of the name: npx tsx --env-file=.env.local scripts/tools/find-team.ts boca "san lorenzo" */
import { db } from "../import/lib/db";
(async () => {
  for (const term of process.argv.slice(2)) {
    const { data } = await db().from("teams").select("slug, name, kind, wikidata_id").ilike("name", `%${term}%`).limit(8);
    console.log(term + ": " + (data ?? []).map((t) => `${t.slug} (${t.name}, ${t.kind}, ${t.wikidata_id})`).join(" | "));
  }
})();
