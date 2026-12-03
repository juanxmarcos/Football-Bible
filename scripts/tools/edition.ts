/** Summary of what is recorded for one edition. Usage: tsx scripts/tools/edition.ts <competition-slug> <season-slug> */
import { db as client } from "../import/lib/db";
const db = client();
(async () => {
  const [comp, slug] = process.argv.slice(2);
  const { data: c } = await db.from("competitions").select("id").eq("slug", comp).single();
  const { data: s } = await db.from("seasons").select("id, label, slug, detail_level, runner_up_team_id, winner_team_id").eq("competition_id", c!.id).eq("slug", slug).single();
  const { data: m } = await db.from("matches").select("id, round, home_score, away_score, home_pens, status, match_date").eq("season_id", s!.id).limit(1000);
  const ids = (m ?? []).map((x) => x.id);
  let goals = 0;
  for (let i = 0; i < ids.length; i += 150) { const { count } = await db.from("match_goals").select("id", { count: "exact", head: true }).in("match_id", ids.slice(i, i + 150)); goals += count ?? 0; }
  const rounds = new Map<string, number>(); for (const x of m ?? []) rounds.set(x.round ?? "-", (rounds.get(x.round ?? "-") ?? 0) + 1);
  console.log(JSON.stringify(s), "matches", ids.length, "finished", (m ?? []).filter((x) => x.status === "finished").length, "goal rows", goals, "score goals", (m ?? []).reduce((a, x) => a + (x.home_score ?? 0) + (x.away_score ?? 0), 0), "pens", (m ?? []).filter((x) => x.home_pens !== null).length, JSON.stringify([...rounds]));
})();
