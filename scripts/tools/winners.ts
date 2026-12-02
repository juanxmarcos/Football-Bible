/** Winner of given seasons: npx tsx --env-file=.env.local scripts/tools/winners.ts serie-a 2004-05 2005-06 */
import { db } from "../import/lib/db";
(async () => {
  const [slug, ...seasons] = process.argv.slice(2);
  const { data: c } = await db().from("competitions").select("id").eq("slug", slug).single();
  let q = db().from("seasons").select("slug, source, teams!seasons_winner_team_id_fkey(name, slug)").eq("competition_id", c!.id).order("start_year").limit(1000);
  if (seasons.length) q = q.in("slug", seasons);
  const { data } = await q;
  console.log(slug + ": " + (data ?? []).map((s) => `${s.slug}=${(s.teams as unknown as { slug: string } | null)?.slug ?? "-"}`).join(", "));
})();
