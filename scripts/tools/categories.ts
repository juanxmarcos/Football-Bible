/** Lists grade categories: npx tsx --env-file=.env.local scripts/tools/categories.ts */
import { db } from "../import/lib/db";
(async () => {
  const { data, error } = await db().from("grade_categories").select("*").order("entity_type").order("sort_order");
  if (error) throw error;
  console.log(Object.keys(data![0]).join(","));
  for (const c of data ?? []) console.log(`${c.entity_type} | ${c.key} | ${c.name} | w=${c.weight} | ${c.formula_key} | ${c.measure} | overall=${c.is_overall} | sort=${c.sort_order}`);
})();
