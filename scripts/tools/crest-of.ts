/** Crest and logo addresses: npx tsx --env-file=.env.local scripts/tools/crest-of.ts liverpool manchester-united */
import { db } from "../import/lib/db";
(async () => {
  const { data: teams } = await db().from("teams").select("slug, crest_url, source, updated_at").in("slug", process.argv.slice(2));
  for (const t of teams ?? []) console.log(t.slug, t.crest_url, t.source, t.updated_at);
  const { data: comps } = await db().from("competitions").select("slug, logo_url").order("sort_order");
  for (const c of comps ?? []) console.log("  comp", c.slug, c.logo_url);
})();
