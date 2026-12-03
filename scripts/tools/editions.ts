/** Matches held per edition of a competition. Usage: tsx scripts/tools/editions.ts <competition-slug> */
import { db as client } from "../import/lib/db";
const db = client();
(async () => {
  const { data: c } = await db.from("competitions").select("id").eq("slug", process.argv[2]).single();
  const { data: seasons } = await db.from("seasons").select("id, slug, detail_level, winner_team_id, runner_up_team_id").eq("competition_id", c!.id).order("start_year");
  const out: string[] = [];
  for (const s of seasons ?? []) {
    const { count } = await db.from("matches").select("id", { count: "exact", head: true }).eq("season_id", s.id);
    out.push(`${s.slug}:${count}${s.detail_level === "full" ? "" : "(" + s.detail_level + ")"}${s.runner_up_team_id ? "" : "!ru"}`);
  }
  console.log(process.argv[2], out.join(" "));
})();
