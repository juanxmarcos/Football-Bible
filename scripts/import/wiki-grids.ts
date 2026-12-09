/**
 * League results where no open dataset covers them, read from the results grid of each season's article on the
 * English Wikipedia (CC BY-SA): the "Sports results" table that gives the score of every home and away match.
 * A grid has no dates, so these matches are stored without one (pages show them by round, never as recent form).
 * Clubs are matched through Wikidata. A season is stored only when every club in its grid is identified and the
 * grid is filled; seasons that already hold matches from any source are left alone. Safe to run again.
 * Usage: npm run import:wiki-grids -- --only=liga-mx [--from=1990] [--to=2026] [--dry-run]
 */
import { db, runJob, selectAll, upsert } from "./lib/db";
import { slugify } from "./lib/slug";
import { clean, itemsOf, parseTeam, wikitext } from "./lib/wikibox";

const SOURCE = "wikipedia";
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const ONLY = arg("only")?.split(","), FROM = Number(arg("from") ?? 0), TO = Number(arg("to") ?? 9999), DRY = process.argv.includes("--dry-run");
const yy = (n: number) => String(n % 100).padStart(2, "0");

type Season = { id: number; slug: string; label: string; start_year: number; end_year: number; is_current: boolean };
/** Opening tournaments are told in the article of the season they open, closing ones in the season they close. */
const OPENING = /^(apertura|invierno|inicial|transicion)$/, CLOSING = /^(clausura|verano|final)$/;
const tagOf = (s: Season) => s.slug.match(/^\d{4}-([a-z]+)$/)?.[1] ?? null;
/** Article titles for a season, most likely first, from the league's article names ("{span} Liga MX season"). */
function titlesFor(names: string[], s: Season): string[] {
  const tag = tagOf(s), y = s.start_year;
  const spans = tag && OPENING.test(tag) ? [`${y}–${yy(y + 1)}`, String(y)]
    : tag && CLOSING.test(tag) ? [`${y - 1}–${yy(y)}`, String(y)]
    : tag ? [String(y)]
    : s.end_year > s.start_year ? [`${y}–${yy(s.end_year)}`] : [String(y)];
  return spans.flatMap((span) => names.map((n) => `${span} ${n}`));
}
const LEAGUES: Record<string, { names: string[]; countryId: number }> = {
  "liga-mx": { names: ["Liga MX season", "Mexican Primera División season"], countryId: 149 },
  "argentine-primera-division": { names: ["Argentine Primera División", "Argentine Primera División season"], countryId: 16 },
  brasileirao: { names: ["Campeonato Brasileiro Série A"], countryId: 36 },
  mls: { names: ["Major League Soccer season"], countryId: 249 },
  "primeira-liga": { names: ["Primeira Liga", "Primeira Divisão"], countryId: 185 },
};
/** Words a heading uses for each tournament tag. */
const HEADING: Record<string, RegExp> = {
  apertura: /apertura|opening/i, clausura: /clausura|closing/i, invierno: /invierno|winter/i, verano: /verano|summer/i,
  inicial: /inicial|initial/i, final: /\bfinal\b(?!s| stage| phase|e)/i, transicion: /transici[oó]n/i, metropolitano: /metropolitano/i, nacional: /nacional/i,
};

type Grid = { at: number; heading: string; teams: string[]; names: Map<string, string>; cells: Map<string, string> };
/** Every "Sports results" grid in an article, with the headings above it. */
function grids(text: string): Grid[] {
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, level: h[1].length, name: clean(h[2]) }));
  const out: Grid[] = [];
  for (const start of text.matchAll(/\{\{\s*#invoke:\s*sports results\s*\|/gi)) {
    let depth = 0, end = -1;
    for (let i = start.index!; i < text.length - 1; i++) {
      const two = text.slice(i, i + 2);
      if (two === "{{") { depth++; i++; } else if (two === "}}") { depth--; i++; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) continue;
    // Split the call at its own pipes only, not those inside links or templates.
    const body = text.slice(start.index! + 2, end - 2), pieces: string[] = [];
    let level0 = 0, piece = "";
    for (let i = 0; i < body.length; i++) {
      const two = body.slice(i, i + 2);
      if (two === "[[" || two === "{{") { level0++; piece += two; i++; continue; }
      if ((two === "]]" || two === "}}") && level0 > 0) { level0--; piece += two; i++; continue; }
      if (body[i] === "|" && level0 === 0) { pieces.push(piece); piece = ""; continue; }
      piece += body[i];
    }
    pieces.push(piece);
    const params = new Map<string, string>();
    for (const p of pieces) { const eq = p.indexOf("="); if (eq > 0) params.set(p.slice(0, eq).trim(), p.slice(eq + 1).trim()); }
    const teams = [...params.entries()].filter(([k]) => /^team\d+$/.test(k)).sort((a, b) => Number(a[0].slice(4)) - Number(b[0].slice(4))).map(([, v]) => v.trim());
    if (teams.length < 4) continue;
    const names = new Map(teams.map((t) => [t, params.get(`name_${t}`) ?? ""]));
    const cells = new Map([...params.entries()].filter(([k]) => k.startsWith("match_")).map(([k, v]) => [k.slice(6), v]));
    // The headings that hold this grid: the nearest one of each level above it.
    const chain: string[] = [];
    let level = 9;
    for (const h of headings.filter((x) => x.at < start.index!).reverse()) if (h.level < level) { chain.unshift(h.name); level = h.level; }
    out.push({ at: start.index!, heading: chain.join(" / "), teams, names, cells });
  }
  return out;
}
/** The scores in a grid cell: "2–1", "[[Clásico|0–0]]", or several meetings ("2–1<br>1–1"). */
function scoresOf(raw: string): [number, number][] {
  const v = raw.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/g, "").replace(/\{\{(?:small|nowrap)\|([^}]*)\}\}/gi, "$1").replace(/\{\{[^}]*\}\}/g, "");
  if (!v.trim() || /^(null|—|–|-|x)$/i.test(v.trim())) return [];
  // One meeting per line; anything after the score on a line is a note (an awarded result, a footnote).
  return v.split(/<br\s*\/?>|\n/i).map((line) => line.match(/(\d+)\s*[–—−-]\s*(\d+)/)).filter((m): m is RegExpMatchArray => Boolean(m)).map((m) => [Number(m[1]), Number(m[2])]);
}

runJob("wiki-grids", SOURCE, async () => {
  const stats = { seasons: 0, matches: 0, noGrid: 0, held: 0, unmatched: 0, thin: 0, clubsCreated: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; wikidata_id: string | null }>("teams", "id, kind, slug, wikidata_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));

  for (const [slug, league] of Object.entries(LEAGUES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    if (!competition) continue;
    const seasons = ((await db().from("seasons").select("id, slug, label, start_year, end_year, is_current").eq("competition_id", competition.id).order("start_year")).data ?? []) as Season[];
    for (const season of seasons) {
      if (season.start_year < FROM || season.start_year > TO || season.is_current) continue;
      const { count } = await db().from("matches").select("id", { count: "exact", head: true }).eq("season_id", season.id);
      if (count) { stats.held++; continue; }
      const tag = tagOf(season);
      let grid: Grid | undefined, used = "";
      for (const title of titlesFor(league.names, season)) {
        const text = await wikitext(title);
        if (!text) continue;
        const found = grids(text).filter((g) => !/relegation|promedio|play-?off|liguilla|final(s| stage| phase)|championship round|second (stage|phase)|copa|cup/i.test(g.heading));
        // A tournament of its own (Apertura, Clausura) takes the grid under its heading; a whole season takes a lone grid.
        const pick = tag ? found.filter((g) => (HEADING[tag] ?? new RegExp(tag, "i")).test(g.heading)) : found;
        if (pick.length === 1) { grid = pick[0]; used = title; break; }
        if (pick.length > 1) { console.log(`${slug} ${season.slug}: ${pick.length} grids in "${title}" (${pick.map((g) => g.heading).join("; ")}), left out`); used = "x"; break; }
      }
      if (!grid) { if (!used) { stats.noGrid++; console.log(`${slug} ${season.slug}: no results grid`); } continue; }

      // Every club must be identified, or the season is left out whole.
      const sides = new Map(grid.teams.map((code) => [code, parseTeam(clean(grid!.names.get(code) ?? ""))]));
      const items = await itemsOf([...new Set([...sides.values()].map((s) => s.title).filter((t): t is string => Boolean(t)))]);
      const ids = new Map<string, number>();
      let missing = "";
      for (const [code, side] of sides) {
        const q = side.title ? items.get(side.title) : undefined;
        if (!q) { missing = side.label || code; break; }
        let id = byItem.get(q);
        if (!id) {
          if (DRY) { stats.clubsCreated++; id = -stats.clubsCreated; }
          else {
            let teamSlug = slugify(side.label);
            if (!teamSlug || slugs.has(teamSlug)) teamSlug = `${teamSlug || "club"}-${q.toLowerCase()}`;
            const { data, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: side.label, official_name: side.title, country_id: league.countryId, detail_level: "basic", gradable: false, wikidata_id: q, source: SOURCE }).select("id").single();
            if (error) { missing = `${side.label} (${error.message})`; break; }
            id = data.id as number; slugs.add(teamSlug); stats.clubsCreated++;
          }
          byItem.set(q, id);
        }
        ids.set(code, id);
      }
      if (missing) { stats.unmatched++; console.log(`${slug} ${season.slug}: no club for ${missing}; left out`); continue; }

      const rows: Record<string, unknown>[] = [];
      for (const home of grid.teams) for (const away of grid.teams) {
        if (home === away) continue;
        scoresOf(grid.cells.get(`${home}_${away}`) ?? "").forEach(([h, a], i) => rows.push({
          season_id: season.id, round: "Regular season", match_date: null, home_team_id: ids.get(home), away_team_id: ids.get(away), status: "finished", home_score: h, away_score: a,
          source: SOURCE, source_key: `wpgrid/${slug}/${season.slug}/${ids.get(home)}-${ids.get(away)}/${i + 1}`,
        }));
      }
      // A grid not yet filled in (or mostly blank) is not a season's results.
      const n = grid.teams.length;
      if (rows.length < (n * (n - 1)) / 2 * 0.9) { stats.thin++; console.log(`${slug} ${season.slug}: only ${rows.length} results for ${n} clubs in "${used}"; left out`); continue; }
      if (!DRY) {
        await upsert("stages", [{ season_id: season.id, slug: "regular-season", name: "Regular season", kind: "league", sort_order: 1 }], "season_id,slug");
        const { data: stage } = await db().from("stages").select("id").eq("season_id", season.id).eq("slug", "regular-season").single();
        for (const r of rows) r.stage_id = stage?.id ?? null;
      }
      stats.matches += await upsert("matches", rows, "source,source_key");
      stats.seasons++;
      console.log(`${slug} ${season.slug}: ${rows.length} matches, ${n} clubs, from "${used}"${grid.heading ? ` (${grid.heading})` : ""}`);
    }
  }
  return stats;
});
