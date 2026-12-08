/**
 * Runners-up of cup editions that have no article of their own, read from the table of finals on the
 * competition's Wikipedia page (CC BY-SA). A row is used only when its winner is the club already on record
 * for that edition; only an empty runner-up is filled. Safe to run again.
 * Usage: npm run import:wiki-finalists -- [--only=knvb-cup] [--dry-run]
 */
import { db, runJob, selectAll } from "./lib/db";
import { slugify } from "./lib/slug";
import { clean, itemsOf, parseTeam, wikitext } from "./lib/wikibox";

const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(","), DRY = process.argv.includes("--dry-run");
/** Page holding the table, and which cells of a row hold the winner and the runner-up (the season is cell 0). */
const PAGES: Record<string, { page: string; winner: number; runnerUp: number }> = {
  "knvb-cup": { page: "KNVB Cup", winner: 1, runnerUp: 4 },
  "trophee-des-champions": { page: "Trophée des Champions", winner: 1, runnerUp: 3 },
};

runJob("wiki-finalists", "wikipedia", async () => {
  const stats = { rows: 0, filled: 0, notWinner: 0, unread: 0, clubsCreated: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; wikidata_id: string | null }>("teams", "id, kind, slug, wikidata_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));
  for (const [slug, config] of Object.entries(PAGES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", slug).single();
    const { data: seasons } = await db().from("seasons").select("id, slug, start_year, winner_team_id, runner_up_team_id").eq("competition_id", competition!.id);
    const open = (seasons ?? []).filter((s) => s.winner_team_id && !s.runner_up_team_id);
    const text = await wikitext(config.page);
    if (!text) throw new Error(`no page ${config.page}`);
    const rows = text.split(/^\|-.*$/m).map((r) => r.split(/\|\||\n\|/).map((c) => c.replace(/^\s*\|/, "").replace(/^\s*(?:align|style|bgcolor|colspan|rowspan)[^|]*\|/i, "").trim())).map((c) => (c[0] === "" ? c.slice(1) : c)).filter((c) => /^\d{4}/.test(c[0] ?? "") && c.length > config.runnerUp);
    const titles = rows.flatMap((c) => [parseTeam(clean(c[config.winner])).title, parseTeam(clean(c[config.runnerUp])).title]).filter((t): t is string => Boolean(t));
    const items = await itemsOf([...new Set(titles)]);
    for (const cells of rows) {
      const year = Number(cells[0].slice(0, 4));
      const season = open.find((s) => s.start_year === year);
      if (!season) continue;
      stats.rows++;
      const winner = parseTeam(clean(cells[config.winner])), second = parseTeam(clean(cells[config.runnerUp]));
      const wq = winner.title ? items.get(winner.title) : undefined, rq = second.title ? items.get(second.title) : undefined;
      if (!wq || byItem.get(wq) !== season.winner_team_id) { stats.notWinner++; console.log(`${slug} ${season.slug}: winner in the table (${winner.label}) is not the one on record`); continue; }
      if (!rq || rq === wq) { stats.unread++; console.log(`${slug} ${season.slug}: runner-up not identified (${second.label.slice(0, 40)})`); continue; }
      let id = byItem.get(rq);
      if (!id && !DRY) {
        let teamSlug = slugify(second.label);
        if (!teamSlug || slugs.has(teamSlug)) teamSlug = `${teamSlug || "club"}-${rq.toLowerCase()}`;
        const { data: made, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: second.label, official_name: second.title, country_id: competition!.country_id, detail_level: "basic", gradable: false, wikidata_id: rq, source: "wikipedia" }).select("id").single();
        if (error) { stats.unread++; console.log(`${slug} ${season.slug}: ${second.label} could not be added (${error.message})`); continue; }
        id = made.id as number; byItem.set(rq, id); slugs.add(teamSlug); stats.clubsCreated++;
      }
      if (!DRY) { const { error } = await db().from("seasons").update({ runner_up_team_id: id }).eq("id", season.id); if (error) throw new Error(error.message); }
      stats.filled++;
      console.log(`${slug} ${season.slug}: ${second.label}`);
    }
  }
  return stats;
});
