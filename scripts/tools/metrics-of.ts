/** Metrics of a player: npx tsx --env-file=.env.local scripts/tools/metrics-of.ts lionel-messi trophy */
import { db } from "../import/lib/db";
(async () => {
  const [slug, prefix = ""] = process.argv.slice(2);
  const { data: p } = await db().from("people").select("id, name").eq("slug", slug).single();
  const { data } = await db().from("entity_metrics").select("metric, value").eq("entity_type", "player").eq("entity_id", p!.id).like("metric", `${prefix}%`).order("metric");
  console.log(p!.name + ": " + (data ?? []).map((m) => `${m.metric}=${m.value}`).join("; "));
})();
