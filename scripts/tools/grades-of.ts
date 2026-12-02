/** Grade breakdown of a team or person: npx tsx --env-file=.env.local scripts/tools/grades-of.ts club juventus */
import { db } from "../import/lib/db";
(async () => {
  const [type, slug] = process.argv.slice(2);
  const table = type === "club" || type === "national_team" ? "teams" : "people";
  const { data: e } = await db().from(table).select("id, name").eq("slug", slug).limit(1).single();
  const { data: cats } = await db().from("grade_categories").select("id, key, name, weight, measure, is_overall, sort_order").eq("entity_type", type).order("sort_order");
  const { data: grades } = await db().from("grades").select("category_id, value, computed_rationale").eq("entity_type", type).eq("entity_id", e!.id);
  console.log(e!.name);
  for (const c of cats ?? []) { const g = (grades ?? []).find((x) => x.category_id === c.id); console.log(`  [${c.measure}${c.is_overall ? " headline" : ""}] ${c.name} (w ${c.weight}): ${g?.value ?? "-"} — ${((g?.computed_rationale as { en?: string } | null)?.en ?? "").slice(0, 230)}`); }
})();
