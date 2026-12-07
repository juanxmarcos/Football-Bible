/**
 * Runners-up and third places for national-team tournaments where we hold only the champion.
 * Read from the summary box of each edition's Wikipedia article (CC BY-SA). An edition is touched only when
 * the champion named there is the one already on record; only empty fields are filled. Safe to run again.
 * Usage: npm run import:wiki-podium -- [--only=copa-america] [--dry-run]
 */
import { db, runJob, selectAll } from "./lib/db";
import { clean, wikitext } from "./lib/wikibox";

const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(","), DRY = process.argv.includes("--dry-run");
type Season = { id: number; slug: string; start_year: number; end_year: number; winner_team_id: number | null; runner_up_team_id: number | null; third_team_id: number | null };
const years = (s: Season) => [...new Set([Number(s.slug.slice(0, 4)), s.start_year, s.end_year])].filter((y) => y > 1800);
const TITLES: Record<string, (s: Season) => string[]> = {
  "world-cup": (s) => years(s).map((y) => `${y} FIFA World Cup`),
  "european-championship": (s) => years(s).flatMap((y) => [`UEFA Euro ${y}`, `${y} European Nations' Cup`]),
  "copa-america": (s) => (s.slug === "1959-argentina" ? ["1959 South American Championship (Argentina)"] : s.slug === "1959-ecuador" ? ["1959 South American Championship (Ecuador)"] : years(s).flatMap((y) => [`${y} Copa América`, `${y} South American Championship`])),
  "africa-cup-of-nations": (s) => years(s).flatMap((y) => [`${y} Africa Cup of Nations`, `${y} African Cup of Nations`]),
  "asian-cup": (s) => years(s).map((y) => `${y} AFC Asian Cup`),
  "gold-cup": (s) => years(s).flatMap((y) => [`${y} CONCACAF Gold Cup`, `${y} CONCACAF Championship`]),
  "confederations-cup": (s) => years(s).flatMap((y) => [`${y} FIFA Confederations Cup`, `${y} King Fahd Cup`]),
  "nations-league": (s) => [`${s.end_year} UEFA Nations League Finals`],
};
/** Codes of teams that no longer play under them, and a few the articles use that differ from ours. */
const OLD: Record<string, string[]> = { URS: ["Soviet Union"], TCH: ["Czechoslovakia"], YUG: ["Yugoslavia"], FRG: ["West Germany", "Germany"], GDR: ["East Germany"], ANT: ["Netherlands Antilles", "Curaçao"], ROC: ["Taiwan", "Chinese Taipei"], ZAI: ["Zaire", "DR Congo"], UAR: ["Egypt"], BIR: ["Myanmar"], BURMA: ["Myanmar"], US: ["United States"], SVN: ["South Vietnam"], VSO: ["South Vietnam"] };

runJob("wiki-podium", "wikipedia", async () => {
  const stats = { editions: 0, runnersUp: 0, thirds: 0, noArticle: 0, notChampion: 0, unread: 0 };
  const teams = (await selectAll<{ id: number; kind: string; name: string; short_name: string | null }>("teams", "id, kind, name, short_name")).filter((t) => t.kind === "national");
  const byName = new Map(teams.map((t) => [t.name.toLowerCase(), t.id]));
  const byCode = new Map(teams.filter((t) => t.short_name).map((t) => [t.short_name!.toUpperCase(), t.id]));
  const team = (raw: string | undefined): number | null => {
    let v = clean(raw ?? "");
    const tpl = v.match(/\{\{\s*(?:fb|fbu|fb-rt|fb-big|flagicon|flag|fbicon)[^|}]*\|\s*([^|}]+)/i);
    if (tpl) v = tpl[1];
    v = v.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/ national (football|soccer) team$/i, "").trim();
    if (!v) return null;
    return byCode.get(v.toUpperCase()) ?? byName.get(v.toLowerCase()) ?? (OLD[v.toUpperCase()] ?? []).map((n) => byName.get(n.toLowerCase())).find(Boolean) ?? null;
  };
  for (const [slug, titles] of Object.entries(TITLES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    const { data } = await db().from("seasons").select("id, slug, start_year, end_year, winner_team_id, runner_up_team_id, third_team_id").eq("competition_id", competition!.id).order("start_year");
    for (const season of (data ?? []) as Season[]) {
      if (!season.winner_team_id || season.runner_up_team_id) continue;
      stats.editions++;
      let text: string | null = null;
      for (const title of titles(season)) { text = await wikitext(title); if (text) break; }
      if (!text) { stats.noArticle++; console.log(`${slug} ${season.slug}: no article`); continue; }
      const field = (name: string) => text!.match(new RegExp(`^\\s*\\|\\s*${name}(?:_other)?\\s*=\\s*(\\S.*)$`, "m"))?.[1];
      const champion = team(field("champions")), second = team(field("runner_up") ?? field("second")), third = team(field("third_place") ?? field("third"));
      if (champion !== season.winner_team_id) { stats.notChampion++; console.log(`${slug} ${season.slug}: champion in the article (${field("champions") ?? "none"}) is not the one on record`); continue; }
      if (!second || second === champion) { stats.unread++; console.log(`${slug} ${season.slug}: runner-up not read (${field("runner_up") ?? "none"})`); continue; }
      const patch: Record<string, number> = { runner_up_team_id: second };
      stats.runnersUp++;
      if (!season.third_team_id && third && third !== second && third !== champion) { patch.third_team_id = third; stats.thirds++; }
      if (!DRY) { const { error } = await db().from("seasons").update(patch).eq("id", season.id); if (error) throw new Error(error.message); }
      console.log(`${slug} ${season.slug}: ${field("runner_up") ?? field("second")}${patch.third_team_id ? `, third ${field("third_place") ?? field("third")}` : ""}`);
    }
  }
  return stats;
});
