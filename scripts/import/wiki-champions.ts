/**
 * Checks the champion of league seasons whose winner was worked out from the results alone.
 * A table computed from results cannot know about title play-offs, halved points or deductions, so each
 * season's Wikipedia article (CC BY-SA) is read for the champion it names. Where that club is one we hold and
 * differs from the recorded winner, the recorded winner is corrected. Safe to run again.
 * Usage: npm run import:wiki-champions -- [--only=belgian-pro-league] [--dry-run]
 */
import { db, runJob, selectAll } from "./lib/db";
import { clean, itemsOf, parseTeam, wikitext } from "./lib/wikibox";

const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(","), DRY = process.argv.includes("--dry-run");
type Season = { id: number; slug: string; start_year: number; end_year: number; winner_team_id: number | null; runner_up_team_id: number | null };
const span = (s: Season) => (s.start_year === s.end_year ? [String(s.start_year)] : [`${s.start_year}–${String(s.end_year).slice(2)}`, ...(s.end_year % 100 === 0 ? [`${s.start_year}–${s.end_year}`] : [])]);
const named = (...names: string[]) => (s: Season) => span(s).flatMap((y) => names.map((n) => `${y} ${n}`));
const TITLES: Record<string, (s: Season) => string[]> = {
  "scottish-premiership": named("Scottish Premiership", "Scottish Premier League", "Scottish Premier Division"),
  "belgian-pro-league": named("Belgian Pro League", "Belgian First Division A", "Belgian First Division"),
  "super-lig": named("Süper Lig", "1.Lig", "1. Lig"),
  "super-league-greece": named("Super League Greece", "Alpha Ethniki"),
  mls: named("Major League Soccer season"),
};

runJob("wiki-champions", "wikipedia", async () => {
  const stats = { seasons: 0, agreed: 0, corrected: 0, noArticle: 0, unread: 0 };
  const teams = await selectAll<{ id: number; kind: string; name: string; wikidata_id: string | null }>("teams", "id, kind, name, wikidata_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t]));
  for (const [slug, titles] of Object.entries(TITLES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    const { data } = await db().from("seasons").select("id, slug, start_year, end_year, winner_team_id, runner_up_team_id").eq("competition_id", competition!.id).eq("is_current", false).order("start_year");
    for (const season of (data ?? []) as Season[]) {
      stats.seasons++;
      let text: string | null = null;
      for (const title of titles(season)) { text = await wikitext(title); if (text) break; }
      if (!text) { stats.noArticle++; console.log(`${slug} ${season.slug}: no article`); continue; }
      const field = (name: string) => text!.match(new RegExp(`^\\s*\\|\\s*${name}\\s*=\\s*(\\S.*)$`, "mi"))?.[1];
      const raw = field("winners") ?? field("champions") ?? field("champion") ?? field("winner") ?? field("mls_cup") ?? field("cup");
      const club = parseTeam(clean(raw ?? ""));
      const item = club.title ? (await itemsOf([club.title])).get(club.title) : undefined;
      const team = item ? byItem.get(item) : undefined;
      if (!team) { stats.unread++; console.log(`${slug} ${season.slug}: champion not read (${(raw ?? "none").slice(0, 60)})`); continue; }
      if (team.id === season.winner_team_id) { stats.agreed++; continue; }
      stats.corrected++;
      console.log(`${slug} ${season.slug}: champion is ${team.name}, not ${teams.find((t) => t.id === season.winner_team_id)?.name ?? "none"}`);
      if (!DRY) {
        const patch: Record<string, number | null> = { winner_team_id: team.id };
        if (season.runner_up_team_id === team.id) patch.runner_up_team_id = season.winner_team_id;
        const { error } = await db().from("seasons").update(patch).eq("id", season.id);
        if (error) throw new Error(error.message);
      }
    }
  }
  return stats;
});
