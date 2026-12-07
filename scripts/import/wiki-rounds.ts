/**
 * Round names and group tables for national-team tournaments whose results came without them.
 * The matches are already held; each edition's Wikipedia articles (CC BY-SA) say which group or round a match
 * belonged to. A match is recognised by its date and score, and by the teams' FIFA codes when two matches
 * share both. Nothing is added or removed: only the round of a match we hold is filled in, and the group
 * tables are worked out from those matches. Safe to run again.
 * Usage: npm run import:wiki-rounds -- [--only=european-championship] [--from=1960] [--to=2024] [--dry-run]
 */
import { db, runJob, upsert } from "./lib/db";
import { slugify } from "./lib/slug";
import { boxes, wikitext, type Box } from "./lib/wikibox";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const ONLY = arg("only"), FROM = Number(arg("from") ?? 0), TO = Number(arg("to") ?? 9999), DRY = process.argv.includes("--dry-run");
type Season = { id: number; slug: string; start_year: number; end_year: number };
const years = (s: Season) => [...new Set([Number(s.slug.slice(0, 4)), s.start_year, s.end_year])].filter((y) => y > 1800);
const TITLES: Record<string, (s: Season) => string[]> = {
  "european-championship": (s) => years(s).flatMap((y) => [`UEFA Euro ${y}`, `${y} European Nations' Cup`]),
  "copa-america": (s) => (s.slug === "1959-argentina" ? ["1959 South American Championship (Argentina)"] : s.slug === "1959-ecuador" ? ["1959 South American Championship (Ecuador)"] : years(s).flatMap((y) => [`${y} Copa América`, `${y} South American Championship`])),
  "africa-cup-of-nations": (s) => years(s).flatMap((y) => [`${y} Africa Cup of Nations`, `${y} African Cup of Nations`]),
  "asian-cup": (s) => years(s).map((y) => `${y} AFC Asian Cup`),
  "gold-cup": (s) => years(s).flatMap((y) => [`${y} CONCACAF Gold Cup`, `${y} CONCACAF Championship`]),
  "confederations-cup": (s) => years(s).flatMap((y) => [`${y} FIFA Confederations Cup`, `${y} King Fahd Cup`]),
  "nations-league": (s) => [`${s.end_year} UEFA Nations League Finals`],
};

/** A heading or page name read as a round, in the wording the site uses; null when it is not one. */
function roundName(raw: string): string | null {
  const v = raw.replace(/\s+/g, " ").trim();
  const group = v.match(/^group ([a-z]|\d{1,2})$/i);
  if (group) return `Group ${group[1].toUpperCase()}`;
  if (/^(round of \d+|second round|first round|final round|final stage|final group|second stage|first stage|preliminary round|play-?offs?|knockout round play-?offs?)$/i.test(v)) return v[0].toUpperCase() + v.slice(1).toLowerCase();
  if (/^quarter-?finals?$/i.test(v)) return "Quarter-finals";
  if (/^semi-?finals?$/i.test(v)) return "Semi-finals";
  if (/^(third[- ]place(d)?( play-?off| match)?|match for third place|third and fourth place|third place play-off)$/i.test(v)) return "Third place play-off";
  if (/^finals?$/i.test(v)) return "Final";
  return null;
}
/** Boxes of one article with the round each belongs to: the nearest heading above it that names a round. */
function staged(text: string, forced: string | null): (Box & { stage: string | null; codes: [string | null, string | null] })[] {
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, name: h[2].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'''?/g, "").trim() }));
  const starts = [...text.matchAll(/\{\{\s*(?:#invoke:\s*)?foot ?ball ?box[^|}\n]*/gi)].map((m) => m.index!);
  const all = boxes(text, "");
  // boxes() skips templates without both teams; pair the two lists by walking the same starts.
  const out: (Box & { stage: string | null; codes: [string | null, string | null] })[] = [];
  let i = 0;
  for (const at of starts) {
    const chunk = text.slice(at, at + 4000);
    if (!/\|\s*team1\s*=/.test(chunk) || !/\|\s*team2\s*=/.test(chunk)) continue;
    const b = all[i++];
    if (!b) break;
    const stage = forced ?? [...headings].reverse().filter((h) => h.at < at).map((h) => roundName(h.name)).find(Boolean) ?? roundName(b.round) ?? null;
    const code = (side: "team1" | "team2") => chunk.match(new RegExp(`\\|\\s*${side}\\s*=[^\\n]*?\\{\\{\\s*(?:fb|fb-rt|fbu|fb-big|flagicon|fbicon)[^|}]*\\|\\s*([A-Z]{3})\\b`))?.[1] ?? null;
    out.push({ ...b, stage, codes: [code("team1"), code("team2")] });
  }
  return out;
}

runJob("wiki-rounds", "wikipedia", async () => {
  const stats = { editions: 0, matched: 0, unmatched: 0, groups: 0, noArticle: 0 };
  const fifa = new Map<number, string>();
  for (const t of ((await db().from("teams").select("id, countries(fifa_code)").eq("kind", "national").limit(1000)).data ?? []) as unknown as { id: number; countries: { fifa_code: string | null } | null }[]) if (t.countries?.fifa_code) fifa.set(t.id, t.countries.fifa_code);

  for (const [slug, titles] of Object.entries(TITLES)) {
    if (ONLY && !ONLY.split(",").includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    if (!competition) continue;
    const seasons = ((await db().from("seasons").select("id, slug, start_year, end_year").eq("competition_id", competition.id).order("start_year")).data ?? []) as Season[];
    for (const season of seasons) {
      if (season.start_year < FROM || season.start_year > TO) continue;
      type Held = { id: number; match_date: string; home_team_id: number; away_team_id: number; home_score: number | null; away_score: number | null; home_score_et: number | null; away_score_et: number | null; round: string | null };
      const held = ((await db().from("matches").select("id, match_date, home_team_id, away_team_id, home_score, away_score, home_score_et, away_score_et, round").eq("season_id", season.id).eq("status", "finished").limit(2000)).data ?? []) as Held[];
      if (!held.length) continue;

      let main: string | null = null, mainTitle = "";
      for (const title of titles(season)) { main = await wikitext(title); if (main && /foot ?ball ?box|\{\{main\|/i.test(main)) { mainTitle = title; break; } main = null; }
      if (!main) { stats.noArticle++; console.log(`${slug} ${season.slug}: no article`); continue; }
      // Articles for the groups, the knockout stage and the final, named in the edition's article.
      const year = mainTitle.match(/\d{4}/)?.[0] ?? "";
      const named = [...main.matchAll(/\{\{\s*(?:main|see also|further)\s*\|([^}]*)\}\}|\{\{\s*:([^}|]+)[|}]|\{\{\s*#(?:lst|lsth|section|section-h):\s*([^}|]+)/gi)].flatMap((m) => (m[1] ?? m[2] ?? m[3]).split("|")).map((t) => t.replace(/^\s*(l\d+|label ?\d*)\s*=.*$/i, "").trim()).filter((t) => t.includes(year) && /group|knockout|final|stage|round/i.test(t) && !/squads|qualif|statistics|broadcast|seeding/i.test(t));
      const found = staged(main, null);
      for (const title of [...new Set(named)].slice(0, 24)) {
        const text = await wikitext(title);
        if (!text) continue;
        const group = title.match(/Group ([A-Z]|\d{1,2})$/i);
        found.push(...staged(text, group ? `Group ${group[1].toUpperCase()}` : /\bfinal$/i.test(title) ? "Final" : null));
      }

      const taken = new Set<number>();
      const updates = new Map<number, string>();
      for (const b of found) {
        if (!b.date || !b.score || !b.stage) continue;
        const same = (m: Held, day: string) => m.match_date === day && (m.home_score_et ?? m.home_score) === b.score![0] && (m.away_score_et ?? m.away_score) === b.score![1];
        const dayBefore = new Date(new Date(`${b.date}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10), dayAfter = new Date(new Date(`${b.date}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
        let candidates = held.filter((m) => same(m, b.date!));
        if (!candidates.length) candidates = held.filter((m) => same(m, dayBefore) || same(m, dayAfter));
        if (candidates.length > 1 && (b.codes[0] || b.codes[1])) candidates = candidates.filter((m) => (!b.codes[0] || !fifa.get(m.home_team_id) || fifa.get(m.home_team_id) === b.codes[0]) && (!b.codes[1] || !fifa.get(m.away_team_id) || fifa.get(m.away_team_id) === b.codes[1]));
        // Our source sometimes lists the host as the home side where the article does not: the same match, turned round.
        if (!candidates.length) {
          const turned = (m: Held, day: string) => m.match_date === day && (m.home_score_et ?? m.home_score) === b.score![1] && (m.away_score_et ?? m.away_score) === b.score![0];
          candidates = held.filter((m) => !taken.has(m.id) && turned(m, b.date!) && (!b.codes[0] || !fifa.get(m.away_team_id) || fifa.get(m.away_team_id) === b.codes[0]) && (!b.codes[1] || !fifa.get(m.home_team_id) || fifa.get(m.home_team_id) === b.codes[1]));
        }
        if (candidates.length !== 1) continue;
        updates.set(candidates[0].id, b.stage);
        taken.add(candidates[0].id);
      }
      if (process.argv.includes("--debug")) { for (const m of held.filter((x) => !updates.has(x.id))) console.log("  unplaced held:", m.match_date, m.home_score, m.away_score, m.home_score_et, fifa.get(m.home_team_id), fifa.get(m.away_team_id)); for (const b of found.filter((x) => !x.stage || !x.date || !x.score)) console.log("  unusable box:", b.date, b.score, b.stage, b.round, b.codes); }
      stats.matched += updates.size; stats.unmatched += held.length - updates.size;
      if (!updates.size) { console.log(`${slug} ${season.slug}: no match recognised in "${mainTitle}"`); continue; }

      // Stages: groups first by name, then the knockout rounds in the order they were played.
      const firstDay = new Map<string, string>();
      for (const [id, stage] of updates) { const day = held.find((m) => m.id === id)!.match_date; if (!firstDay.has(stage) || day < firstDay.get(stage)!) firstDay.set(stage, day); }
      const isGroup = (name: string) => /^group /i.test(name);
      const order = [...firstDay.keys()].sort((a, b) => (isGroup(a) !== isGroup(b) ? (isGroup(a) ? -1 : 1) : isGroup(a) ? a.localeCompare(b, "en", { numeric: true }) : firstDay.get(a)!.localeCompare(firstDay.get(b)!)));
      console.log(`${slug} ${season.slug}: ${updates.size} of ${held.length} matches placed (${order.join(", ")})`);
      stats.editions++;
      if (DRY) continue;
      await upsert("stages", order.map((name, i) => ({ season_id: season.id, slug: slugify(name), name, kind: isGroup(name) ? "group" : "knockout", sort_order: i + 1 })), "season_id,slug");
      const stageId = new Map((((await db().from("stages").select("id, slug").eq("season_id", season.id)).data ?? []) as { id: number; slug: string }[]).map((x) => [x.slug, x.id]));
      for (const name of order) {
        const ids = [...updates].filter(([, stage]) => stage === name).map(([id]) => id);
        const { error } = await db().from("matches").update({ round: name, stage_id: stageId.get(slugify(name)) ?? null }).in("id", ids);
        if (error) throw new Error(`matches: ${error.message}`);
      }
      // Group tables, where the edition has none: worked out from the matches, three points for a win from 1995.
      for (const name of order.filter(isGroup)) {
        const id = stageId.get(slugify(name));
        if (!id) continue;
        const { count } = await db().from("standings").select("team_id", { count: "exact", head: true }).eq("season_id", season.id).eq("stage_id", id);
        if (count) continue;
        const table = new Map<number, { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }>();
        const row = (team: number) => table.get(team) ?? table.set(team, { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }).get(team)!;
        const win = season.start_year >= 1995 ? 3 : 2;
        for (const m of held.filter((x) => updates.get(x.id) === name)) {
          const h = row(m.home_team_id), a = row(m.away_team_id), hs = m.home_score ?? 0, as = m.away_score ?? 0;
          h.played++; a.played++; h.gf += hs; h.ga += as; a.gf += as; a.ga += hs;
          if (hs > as) { h.won++; a.lost++; h.points += win; } else if (hs < as) { a.won++; h.lost++; a.points += win; } else { h.drawn++; a.drawn++; h.points++; a.points++; }
        }
        const rows = [...table].sort(([, x], [, y]) => y.points - x.points || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf).map(([team, r], i) => ({ season_id: season.id, stage_id: id, team_id: team, position: i + 1, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, goals_for: r.gf, goals_against: r.ga, points: r.points, source: "computed" }));
        const { error } = await db().from("standings").insert(rows);
        if (error) throw new Error(`standings: ${error.message}`);
        stats.groups++;
      }
    }
  }
  return stats;
});
