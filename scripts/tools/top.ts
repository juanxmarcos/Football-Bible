/** Top of a ranking: npx tsx --env-file=.env.local scripts/tools/top.ts player 40 */
import { db } from "../import/lib/db";
(async () => {
  const [type, n = "30"] = process.argv.slice(2);
  const { data: c } = await db().from("grade_categories").select("id").eq("entity_type", type).eq("is_overall", true).single();
  const { data: g } = await db().from("grades").select("entity_id, value").eq("entity_type", type).eq("category_id", c!.id).not("value", "is", null).order("value", { ascending: false }).order("entity_id").limit(Number(n));
  const table = type === "club" || type === "national_team" ? "teams" : "people";
  const { data: names } = await db().from(table).select("id, name").in("id", (g ?? []).map((x) => x.entity_id));
  console.log((g ?? []).map((x) => `${names?.find((p) => p.id === x.entity_id)?.name} ${x.value}`).join(", "));
})();
