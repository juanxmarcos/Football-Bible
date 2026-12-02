/** One-off for grading 3.5: adds the Prime categories and sets the new weights. Safe to run again. */
import { db } from "../import/lib/db";
(async () => {
  const rows = [
    { entity_type: "club", key: "prime", name: "Prime era", description: "The club at its height: the trophies of its best five consecutive years.", weight: 0.2, formula_key: "club_prime", params: {}, is_overall: false, is_active: true, sort_order: 13, measure: "career", es: { name: "Mejor etapa", description: "El club en su mejor momento: los títulos de sus cinco mejores años consecutivos." } },
    { entity_type: "manager", key: "prime", name: "Prime", description: "The manager at his height: the trophies of his best five consecutive years.", weight: 0.2, formula_key: "manager_prime", params: {}, is_overall: false, is_active: true, sort_order: 11, measure: "career", es: { name: "Mejor etapa", description: "El entrenador en su mejor momento: los títulos de sus cinco mejores años consecutivos." } },
  ];
  for (const { es, ...row } of rows) {
    const { data, error } = await db().from("grade_categories").upsert(row, { onConflict: "entity_type,key" }).select("id").single();
    if (error) throw new Error(error.message);
    const t = await db().from("translations").upsert({ entity_type: "grade_category", entity_id: data.id, locale: "es", name: es.name, description: es.description }, { onConflict: "entity_type,entity_id,locale" });
    if (t.error) throw new Error(t.error.message);
  }
  const weights: [string, string, number][] = [["club", "history", 0.35], ["club", "europe", 0.3], ["club", "legends", 0.15], ["manager", "trophies", 0.35], ["manager", "results", 0.25], ["manager", "record", 0.2], ["player", "peak", 0.75], ["player", "honours", 0.15], ["player", "longevity", 0.1]];
  for (const [type, key, weight] of weights) { const { error } = await db().from("grade_categories").update({ weight }).eq("entity_type", type).eq("key", key); if (error) throw new Error(error.message); }
  const { data: peak } = await db().from("grade_categories").update({ name: "Prime", description: "How good the player was at his best: top individual awards first, then the best seasons we hold. Where neither exists it is a capped estimate from honours, and says so." }).eq("entity_type", "player").eq("key", "peak").select("id").single();
  await db().from("translations").update({ name: "Mejor nivel" }).eq("entity_type", "grade_category").eq("entity_id", peak!.id).eq("locale", "es");
  console.log("done");
})();
