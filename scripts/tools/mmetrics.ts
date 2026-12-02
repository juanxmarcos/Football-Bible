/** Metrics of a manager: npx tsx --env-file=.env.local scripts/tools/mmetrics.ts carlos-alberto-parreira */
import { db } from "../import/lib/db";
(async () => {
  const { data: p } = await db().from("people").select("id, name").eq("slug", process.argv[2]).single();
  const { data } = await db().from("entity_metrics").select("metric, value").eq("entity_type", "manager").eq("entity_id", p!.id).like("metric", "troph%").order("metric");
  console.log(p!.name + ": " + (data ?? []).map((m) => `${m.metric}=${m.value}`).join("; "));
})();
