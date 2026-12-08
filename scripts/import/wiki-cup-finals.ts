/**
 * Winners and runners-up of national cups, read from the table of finals on the cup's Wikipedia page (CC BY-SA).
 * The columns are found from the table's own headings. The table is trusted only when its winners agree with the
 * winners already on record; then empty winners and empty runners-up are filled. Nothing on record is replaced.
 * Usage: npm run import:wiki-cup-finals -- [--only=austrian-cup] [--dry-run]
 */
import { db, runJob, selectAll } from "./lib/db";
import { slugify } from "./lib/slug";
import { clean, itemsOf, parseTeam, wikitext } from "./lib/wikibox";

const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(","), DRY = process.argv.includes("--dry-run");
const lists = (name: string, ...more: string[]) => [`List of ${name} finals`, `List of ${name} winners`, ...more, name];
/** Pages that may hold the table of finals, in the order tried. */
const PAGES: Record<string, string[]> = {
  "austrian-cup": lists("Austrian Cup"), "swiss-cup": lists("Swiss Cup"), "ukrainian-cup": lists("Ukrainian Cup"), "danish-cup": lists("Danish Cup"),
  "svenska-cupen": lists("Svenska Cupen"), "norwegian-cup": lists("Norwegian Football Cup"), "russian-cup": lists("Russian Cup", "Russian Cup (football)"),
  "polish-cup": lists("Polish Cup"), "czech-cup": lists("Czech Cup"), "cupa-romaniei": lists("Cupa României"), "serbian-cup": lists("Serbian Cup"),
  "emperors-cup": lists("Emperor's Cup"), "korea-cup": lists("Korea Cup", "Korean FA Cup"), "kings-cup-saudi": lists("King's Cup (Saudi Arabia)", "King Cup"),
  "chinese-fa-cup": lists("Chinese FA Cup"), "bulgarian-cup": lists("Bulgarian Cup"), "magyar-kupa": lists("Magyar Kupa"), "israel-state-cup": lists("Israel State Cup"),
  "cypriot-cup": lists("Cypriot Cup"), "finnish-cup": lists("Finnish Cup"), "fai-cup": lists("FAI Cup"), "slovak-cup": lists("Slovak Cup"),
  "slovenian-cup": lists("Slovenian Football Cup", "Slovenian Cup"), "us-open-cup": lists("U.S. Open Cup", "Lamar Hunt U.S. Open Cup"), "copa-mx": lists("Copa MX"),
  "scottish-cup": lists("Scottish Cup"), "scottish-league-cup": lists("Scottish League Cup"), "belgian-cup": lists("Belgian Cup"), "turkish-cup": lists("Turkish Cup"),
  "greek-cup": lists("Greek Football Cup", "Greek Cup"), "taca-de-portugal": lists("Taça de Portugal"), "copa-do-brasil": lists("Copa do Brasil"),
};

/** A cell's text without its attributes, and how many columns it spans. */
function cell(raw: string): { text: string; span: number; tall: boolean } {
  let depth = 0, bar = -1;
  for (let i = 0; i < raw.length; i++) {
    const two = raw.slice(i, i + 2);
    if (two === "[[" || two === "{{") { depth++; i++; } else if (two === "]]" || two === "}}") { depth--; i++; } else if (raw[i] === "|" && depth === 0) { bar = i; break; }
  }
  const attrs = bar > 0 && /^[^[\]{}]*=/.test(raw.slice(0, bar)) ? raw.slice(0, bar) : "";
  return { text: (attrs ? raw.slice(bar + 1) : raw).trim(), span: Number(attrs.match(/colspan\s*=\s*"?(\d+)/i)?.[1] ?? 1), tall: Number(attrs.match(/rowspan\s*=\s*"?(\d+)/i)?.[1] ?? 1) > 1 };
}
const plain = (c: string) => clean(c).replace(/\{\{abbr\|[^|}]*\|([^}]*)\}\}/gi, "$1").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/<[^>]+>/g, "").replace(/\{\{[^}]*\}\}/g, "").trim().toLowerCase();
const WINNER = /^(winners?|champions?|cup winners?)\b/, SECOND = /^(runners?\s*[-– ]\s*up|finalists?|losing finalists?|second place)\b/;
/** Every table on a page: its column headings (wherever the heading row is, and whether or not it is marked as one) and the rows under them. */
function tablesOf(text: string): { head: string[]; rows: string[][] }[] {
  const out: { head: string[]; rows: string[][] }[] = [];
  for (const block of text.split(/^\{\|/m).slice(1)) {
    const body = block.split(/^\|\}/m)[0];
    const rows: { cells: string[]; tall: boolean[] }[] = [];
    for (const part of body.split(/^\|-.*$/m)) {
      const cells: string[] = [], tall: boolean[] = [];
      for (const line of part.split(/\n(?=[!|])/)) {
        const mark = line.trimStart()[0];
        if ((mark !== "!" && mark !== "|") || /^\s*\|\+/.test(line)) continue;
        for (const piece of line.trimStart().slice(1).split(mark === "!" ? /!!|\|\|/ : /\|\|/)) {
          const c = cell(piece);
          for (let n = 0; n < c.span; n++) { cells.push(c.text); tall.push(c.tall); }
        }
      }
      if (cells.length) rows.push({ cells, tall });
    }
    for (let i = 0; i < Math.min(4, rows.length); i++) {
      const names = rows[i].cells.map(plain);
      if (!names.some((h) => WINNER.test(h)) || !names.some((h) => SECOND.test(h))) continue;
      // A second heading row sits under the columns of the first that do not span both rows (the season, usually).
      const above = i > 0 ? rows[i - 1].cells.map(plain).filter((_, j) => rows[i - 1].tall[j]) : [];
      out.push({ head: [...above, ...names], rows: rows.slice(i + 1).map((r) => r.cells) });
      break;
    }
  }
  return out;
}

runJob("wiki-cup-finals", "wikipedia", async () => {
  const stats = { cups: 0, noTable: 0, distrusted: 0, winners: 0, runnersUp: 0, unread: 0, clubsCreated: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; wikidata_id: string | null }>("teams", "id, kind, slug, wikidata_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));
  for (const [slug, pages] of Object.entries(PAGES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", slug).single();
    if (!competition) continue;
    const { data } = await db().from("seasons").select("id, slug, start_year, end_year, winner_team_id, runner_up_team_id").eq("competition_id", competition.id);
    const seasons = data ?? [];
    if (!seasons.some((s) => !s.winner_team_id || !s.runner_up_team_id)) continue;
    stats.cups++;
    type Final = { year: number; winner: { title: string | null; label: string }; second: { title: string | null; label: string } };
    let best: Final[] = [], from = "";
    for (const page of pages) {
      const text = await wikitext(page);
      if (!text) continue;
      for (const t of tablesOf(text)) {
        const w = t.head.findIndex((h) => WINNER.test(h)), r = t.head.findIndex((h) => SECOND.test(h));
        if (w < 0 || r < 0) continue;
        const y = Math.max(0, t.head.findIndex((h) => /^(season|year|edition|final)\b/.test(h)));
        const finals: Final[] = [];
        for (const row of t.rows) {
          if (row.length <= Math.max(w, r)) continue;
          const year = clean(row[y] ?? "").replace(/\[\[[^\]|]*\|/g, "").match(/(18|19|20)\d\d/)?.[0];
          if (!year) continue;
          finals.push({ year: Number(year), winner: parseTeam(clean(row[w])), second: parseTeam(clean(row[r])) });
        }
        // A club is linked the first time it appears and written plainly after that: give the plain names their article.
        const linked = new Map(finals.flatMap((f) => [f.winner, f.second]).filter((c) => c.title).map((c) => [c.label, c.title]));
        for (const c of finals.flatMap((f) => [f.winner, f.second])) if (!c.title && linked.has(c.label)) c.title = linked.get(c.label)!;
        if (finals.length > best.length) { best = finals; from = page; }
      }
      if (best.length >= 10) break;
    }
    if (best.length < 5) { stats.noTable++; console.log(`${slug}: no table of finals found`); continue; }
    const items = await itemsOf([...new Set(best.flatMap((f) => [f.winner.title, f.second.title]).filter((t): t is string => Boolean(t)))]);
    // The table may give the season's first year or the year of the final: keep the reading that agrees with the record.
    const key = (s: { start_year: number; end_year: number }, byEnd: boolean) => (byEnd ? s.end_year : s.start_year);
    const score = (byEnd: boolean) => {
      let agree = 0, differ = 0;
      for (const f of best) {
        const season = seasons.find((s) => key(s, byEnd) === f.year && s.winner_team_id);
        const q = f.winner.title ? items.get(f.winner.title) : undefined;
        if (!season || !q) continue;
        if (byItem.get(q) === season.winner_team_id) agree++; else differ++;
      }
      return { agree, differ };
    };
    const a = score(false), b = score(true);
    const byEnd = b.agree > a.agree, chosen = byEnd ? b : a;
    if (chosen.agree < 5 || chosen.differ > chosen.agree * 0.15) { stats.distrusted++; console.log(`${slug}: table on "${from}" not trusted (${chosen.agree} winners agree, ${chosen.differ} differ)`); continue; }
    const seen = new Map<number, number>();
    for (const f of best) seen.set(f.year, (seen.get(f.year) ?? 0) + 1);
    const ensure = async (team: { title: string | null; label: string }, q: string): Promise<number | null> => {
      const held = byItem.get(q);
      if (held) return held;
      if (DRY) return -1;
      let teamSlug = slugify(team.label);
      if (!teamSlug || slugs.has(teamSlug)) teamSlug = `${teamSlug || "club"}-${q.toLowerCase()}`;
      const { data: made, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: team.label, official_name: team.title, country_id: competition.country_id, detail_level: "basic", gradable: false, wikidata_id: q, source: "wikipedia" }).select("id").single();
      if (error) { console.log(`${slug}: ${team.label} could not be added (${error.message})`); return null; }
      byItem.set(q, made.id as number); slugs.add(teamSlug); stats.clubsCreated++;
      return made.id as number;
    };
    let winners = 0, seconds = 0;
    for (const f of best) {
      if (seen.get(f.year) !== 1) continue; // a replayed or two-legged final listed on several rows
      const season = seasons.find((s) => key(s, byEnd) === f.year);
      if (!season || (season.winner_team_id && season.runner_up_team_id)) continue;
      const wq = f.winner.title ? items.get(f.winner.title) : undefined, rq = f.second.title ? items.get(f.second.title) : undefined;
      if (!wq) { stats.unread++; continue; }
      if (season.winner_team_id && byItem.get(wq) !== season.winner_team_id) continue;
      const patch: Record<string, number> = {};
      if (!season.winner_team_id) { const id = await ensure(f.winner, wq); if (!id) continue; patch.winner_team_id = id; winners++; }
      if (!season.runner_up_team_id && rq && rq !== wq) { const id = await ensure(f.second, rq); if (id) { patch.runner_up_team_id = id; seconds++; } }
      if (!Object.keys(patch).length) { stats.unread++; continue; }
      if (!DRY) { const { error } = await db().from("seasons").update(patch).eq("id", season.id); if (error) throw new Error(error.message); }
    }
    stats.winners += winners; stats.runnersUp += seconds;
    console.log(`${slug}: "${from}" (${byEnd ? "year of the final" : "season's first year"}; ${chosen.agree} agree, ${chosen.differ} differ) → ${winners} winners, ${seconds} runners-up`);
  }
  return stats;
});
