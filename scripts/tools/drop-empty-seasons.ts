/** Deletes named seasons of a competition, but only those with no matches: npx tsx --env-file=.env.local scripts/tools/drop-empty-seasons.ts nations-league 2019 2021 */
import { db } from "../import/lib/db";
(async () => {
  const [slug, ...seasons] = process.argv.slice(2);
  const { data: c } = await db().from("competitions").select("id").eq("slug", slug).single();
  for (const s of seasons) {
    const { data: season } = await db().from("seasons").select("id").eq("competition_id", c!.id).eq("slug", s).maybeSingle();
    if (!season) { console.log(s, "not found"); continue; }
    const { count } = await db().from("matches").select("*", { count: "exact", head: true }).eq("season_id", season.id);
    if (count) { console.log(s, `kept: ${count} matches`); continue; }
    const { error } = await db().from("seasons").delete().eq("id", season.id);
    console.log(s, error ? `error: ${error.message}` : "deleted");
  }
})();
