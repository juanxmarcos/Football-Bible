/** Seasons and matches held for a competition: npx tsx --env-file=.env.local scripts/tools/comp-matches.ts nations-league */
import { db } from "../import/lib/db";
(async () => {
  for (const slug of process.argv.slice(2)) {
    const { data: c } = await db().from("competitions").select("id").eq("slug", slug).maybeSingle();
    if (!c) { console.log(slug, "not found"); continue; }
    const { data: seasons } = await db().from("seasons").select("id, slug").eq("competition_id", c.id).limit(1000);
    let total = 0;
    for (let i = 0; i < (seasons ?? []).length; i += 100) { const { count } = await db().from("matches").select("*", { count: "exact", head: true }).in("season_id", seasons!.slice(i, i + 100).map((s) => s.id)); total += count ?? 0; }
    console.log(`${slug}: ${seasons?.length} seasons, ${total} matches`);
  }
})();
