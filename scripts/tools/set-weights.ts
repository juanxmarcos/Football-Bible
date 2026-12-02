/** Sets category weights: npx tsx --env-file=.env.local scripts/tools/set-weights.ts player honours=0.3 peak=0.6 longevity=0.1 */
import { db } from "../import/lib/db";
(async () => {
  const [type, ...pairs] = process.argv.slice(2);
  for (const pair of pairs) {
    const [key, weight] = pair.split("=");
    const { error, data } = await db().from("grade_categories").update({ weight: Number(weight) }).eq("entity_type", type).eq("key", key).select("key, weight");
    console.log(error ? `error: ${error.message}` : JSON.stringify(data));
  }
})();
