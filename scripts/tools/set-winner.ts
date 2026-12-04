/**
 * Sets the winner and runner-up of one edition from its recorded final, for editions no roll of honour covers yet.
 * The last match on record must be between the two teams named, and the first must have won it (on the score or the shoot-out).
 * Usage: tsx scripts/tools/set-winner.ts <competition-slug> <season-slug> <winner-team-slug> <runner-up-team-slug> [note]
 */
import { db as client } from "../import/lib/db";
const db = client();
(async () => {
  const [comp, season, winner, runnerUp, note] = process.argv.slice(2);
  const { data: c } = await db.from("competitions").select("id").eq("slug", comp).single();
  const { data: s } = await db.from("seasons").select("id, winner_team_id, runner_up_team_id").eq("competition_id", c!.id).eq("slug", season).single();
  const { data: teams } = await db.from("teams").select("id, slug").in("slug", [winner, runnerUp]).eq("kind", "national");
  const w = teams?.find((t) => t.slug === winner), r = teams?.find((t) => t.slug === runnerUp);
  if (!s || !w || !r) throw new Error("season or team not found");
  const { data: last } = await db.from("matches").select("home_team_id, away_team_id, home_score, away_score, home_pens, away_pens, match_date").eq("season_id", s.id).order("match_date", { ascending: false }).order("id", { ascending: false }).limit(1);
  const m = last?.[0];
  if (!m || ![m.home_team_id, m.away_team_id].includes(w.id) || ![m.home_team_id, m.away_team_id].includes(r.id)) throw new Error("the last recorded match is not between these two teams");
  const home = m.home_score * 100 + (m.home_pens ?? 0), away = m.away_score * 100 + (m.away_pens ?? 0);
  const won = home === away ? null : home > away ? m.home_team_id : m.away_team_id;
  if (won !== w.id) throw new Error(`the recorded final (${m.match_date}, ${m.home_score}-${m.away_score}) was not won by ${winner}`);
  const { error } = await db.from("seasons").update({ winner_team_id: w.id, runner_up_team_id: r.id, ...(note ? { notes: note } : {}) }).eq("id", s.id);
  if (error) throw new Error(error.message);
  console.log(`${comp} ${season}: winner ${winner}, runner-up ${runnerUp} (final ${m.match_date} ${m.home_score}-${m.away_score}); was`, s.winner_team_id, s.runner_up_team_id);
})().catch((e) => { console.error("set-winner:", e.message); process.exit(1); });
