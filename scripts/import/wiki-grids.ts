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
/** A league names its season articles; a continental cup lists the articles that hold its group tables. */
/** own: articles about one tournament alone ("Primera División de México Apertura 2005"), tried after the season articles. */
type Config = { names?: string[]; countryId?: number; groups?: (s: Season) => string[]; own?: (s: Season) => string[] };
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const continental = (name: string) => (s: Season) => ["", " de América", " group stage", " first stage", " second stage", " first round", " second round", " semi-finals"].map((p) => `${s.start_year} ${name}${p}`);
const CONFIG: Record<string, Config> = {
  "liga-mx": { names: ["Liga MX season", "Mexican Primera División season"], countryId: 149, own: (s) => (tagOf(s) ? [`Primera División de México ${cap(tagOf(s)!)} ${s.start_year}`] : []) },
  "argentine-primera-division": { names: ["Argentine Primera División", "Argentine Primera División season"], countryId: 16 },
  brasileirao: { names: ["Campeonato Brasileiro Série A"], countryId: 36 },
  mls: { names: ["Major League Soccer season"], countryId: 249 },
  "primeira-liga": { names: ["Primeira Liga", "Primeira Divisão"], countryId: 185 },
  "copa-libertadores": { groups: continental("Copa Libertadores") },
  "copa-sudamericana": { groups: continental("Copa Sudamericana") },
};
/** Words a heading uses for each tournament tag. */
const HEADING: Record<string, RegExp> = {
  apertura: /apertura|opening/i, clausura: /clausura|closing/i, invierno: /invierno|winter/i, verano: /verano|summer/i,
  inicial: /inicial|initial/i, final: /\bfinal\b(?!s| stage| phase|e)/i, transicion: /transici[oó]n/i, metropolitano: /metropolitano/i, nacional: /nacional/i,
};

type Grid = { at: number; heading: string; teams: string[]; names: Map<string, string>; cells: Map<string, string> };
/** Every results grid in an article ("Sports results", or a "Sports table" that shows its matches), with the headings above it. */
function grids(text: string): Grid[] {
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, level: h[1].length, name: clean(h[2]) }));
  const out: Grid[] = [];
  for (const start of text.matchAll(/\{\{\s*#invoke:\s*sports (?:results|table)\s*\|/gi)) {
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
    if (!cells.size) continue; // a league table without its results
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
  const stats = { seasons: 0, groups: 0, matches: 0, noGrid: 0, held: 0, unmatched: 0, thin: 0, clubsCreated: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; name: string; wikidata_id: string | null; country_id: number | null }>("teams", "id, kind, slug, name, wikidata_id, country_id");
  // A club written without a link is known by its name, when exactly one club of that country has it.
  const byName = new Map<string, number | null>();
  for (const t of teams.filter((x) => x.kind === "club" && x.country_id)) { const k = `${t.country_id}|${slugify(t.name)}`; byName.set(k, byName.has(k) ? null : t.id); }
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));

  for (const [slug, config] of Object.entries(CONFIG)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    if (!competition) continue;
    const seasons = ((await db().from("seasons").select("id, slug, label, start_year, end_year, is_current").eq("competition_id", competition.id).order("start_year")).data ?? []) as Season[];
    for (const season of seasons) {
      if (season.start_year < FROM || season.start_year > TO || season.is_current) continue;
      const { count } = await db().from("matches").select("id", { count: "exact", head: true }).eq("season_id", season.id);
      // A league season is read only when it holds nothing; a continental edition when it holds only its knockout rounds.
      if (config.groups ? (count ?? 0) >= 40 : count) { stats.held++; continue; }
      const chosen: { grid: Grid; round: string }[] = [];
      let used = "";
      if (config.groups) {
        const seen = new Set<string>();
        for (const title of config.groups(season)) {
          const text = await wikitext(title);
          if (!text) continue;
          for (const g of grids(text)) {
            const key = [...g.teams].sort().join(",");
            if (seen.has(key) || !/group|round|stage|phase|semi/i.test(g.heading)) continue;
            seen.add(key);
            const chain = g.heading.split(" / "), last = chain.at(-1)!, above = chain.at(-2);
            const round = /^group\b/i.test(last) && above && !/^(group (stage|phase)|first (stage|round|phase))$/i.test(above) ? `${above} – ${last}` : last;
            chosen.push({ grid: g, round: round.slice(0, 80) });
            if (!used.includes(title)) used = used ? `${used} + ${title.replace(/^\d{4} /, "")}` : title;
          }
        }
      } else {
        const tag = tagOf(season);
        for (const title of [...titlesFor(config.names!, season), ...(config.own?.(season) ?? [])]) {
          const text = await wikitext(title);
          if (!text) continue;
          const own = Boolean(tag && (HEADING[tag] ?? new RegExp(tag, "i")).test(title));
          const twice = new Set<string>();
          const found = grids(text).filter((g) => { const k = `${g.heading}|${[...g.teams].sort().join(",")}`; return twice.has(k) ? false : Boolean(twice.add(k)); }).filter((g) => !/relegation|promedio|play-?off|liguilla|final(s| stage| phase)|championship round|second (stage|phase)|copa|cup/i.test(g.heading));
          // A tournament of its own (Apertura, Clausura) takes the grid under its heading; a whole season takes a lone grid.
          const pick = tag && !own ? found.filter((g) => (HEADING[tag] ?? new RegExp(tag, "i")).test(g.heading)) : found;
          if (pick.length === 1) { chosen.push({ grid: pick[0], round: "Regular season" }); used = title; break; }
          if (pick.length > 1) { console.log(`${slug} ${season.slug}: ${pick.length} grids in "${title}" (${pick.map((g) => g.heading).join("; ")}), left out`); used = "x"; break; }
        }
      }
      if (!chosen.length) { if (!used) { stats.noGrid++; console.log(`${slug} ${season.slug}: no results grid`); } continue; }

      const all = new Map(chosen.flatMap(({ grid }) => grid.teams.map((code) => [`${grid.at}|${code}`, parseTeam(clean(grid.names.get(code) ?? ""))] as const)));
      const items = await itemsOf([...new Set([...all.values()].map((s) => s.title).filter((t): t is string => Boolean(t)))]);
      const clubOf = async (side: { title: string | null; label: string }): Promise<number | string> => {
        const q = side.title ? items.get(side.title) : undefined;
        // Unlinked, or linked to an article that does not exist: the club of that name in the league's country.
        if (!q) return (config.countryId && byName.get(`${config.countryId}|${slugify(side.label)}`)) || side.label || "?";
        const known = byItem.get(q);
        if (known) return known;
        if (DRY) { stats.clubsCreated++; byItem.set(q, -stats.clubsCreated); return -stats.clubsCreated; }
        let teamSlug = slugify(side.label);
        if (!teamSlug || slugs.has(teamSlug)) teamSlug = `${teamSlug || "club"}-${q.toLowerCase()}`;
        const { data, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: side.label, official_name: side.title, country_id: config.countryId ?? null, detail_level: "basic", gradable: false, wikidata_id: q, source: SOURCE }).select("id").single();
        if (error) return `${side.label} (${error.message})`;
        slugs.add(teamSlug); stats.clubsCreated++; byItem.set(q, data.id as number);
        return data.id as number;
      };

      const rows: Record<string, unknown>[] = [], rounds: string[] = [];
      let skipped = 0;
      for (const { grid, round } of chosen) {
        // Every club of a grid must be identified, or the grid is left out whole.
        const ids = new Map<string, number>();
        let missing = "";
        for (const code of grid.teams) { const id = await clubOf(all.get(`${grid.at}|${code}`)!); if (typeof id === "string") { missing = id; break; } ids.set(code, id); }
        if (missing) { stats.unmatched++; skipped++; console.log(`${slug} ${season.slug}: no club for ${missing} (${round}); left out`); continue; }
        const mine: Record<string, unknown>[] = [];
        for (const home of grid.teams) for (const away of grid.teams) {
          if (home === away) continue;
          scoresOf(grid.cells.get(`${home}_${away}`) ?? "").forEach(([h, a], i) => mine.push({
            season_id: season.id, round, match_date: null, home_team_id: ids.get(home), away_team_id: ids.get(away), status: "finished", home_score: h, away_score: a,
            source: SOURCE, source_key: `wpgrid/${slug}/${season.slug}/${config.groups ? `${slugify(round)}/` : ""}${ids.get(home)}-${ids.get(away)}/${i + 1}`,
          }));
        }
        // A grid not yet filled in (or mostly blank) is not a set of results.
        const n = grid.teams.length;
        if (mine.length < (n * (n - 1)) / 2 * 0.9) { stats.thin++; skipped++; console.log(`${slug} ${season.slug}: only ${mine.length} results for ${n} clubs (${round}); left out`); continue; }
        // A grid that gives every match twice, once from each club's side (A–B "0–1" and B–A "1–0"), does not say who was at home.
        const mirrored = mine.filter((r) => mine.some((o) => o.home_team_id === r.away_team_id && o.away_team_id === r.home_team_id && o.home_score === r.away_score && o.away_score === r.home_score)).length;
        if (mirrored > mine.length * 0.5) { stats.thin++; skipped++; console.log(`${slug} ${season.slug}: grid gives each match from both sides (${round}); left out`); continue; }
        rows.push(...mine); rounds.push(round);
      }
      if (!rows.length || (!config.groups && skipped)) continue;
      if (!DRY) {
        await upsert("stages", [...new Set(rounds)].map((name, i) => ({ season_id: season.id, slug: slugify(name), name, kind: config.groups ? "group" : "league", sort_order: i + 1 })), "season_id,slug");
        const { data: stageRows } = await db().from("stages").select("id, slug").eq("season_id", season.id);
        for (const r of rows) r.stage_id = (stageRows ?? []).find((x) => x.slug === slugify(r.round as string))?.id ?? null;
      }
      stats.matches += await upsert("matches", rows, "source,source_key");
      stats.seasons++; stats.groups += rounds.length;
      console.log(`${slug} ${season.slug}: ${rows.length} matches in ${rounds.length} ${config.groups ? "groups" : "table"} from "${used}"${!config.groups && chosen[0].grid.heading ? ` (${chosen[0].grid.heading})` : ""}${skipped ? `, ${skipped} left out` : ""}`);
    }
  }
  return stats;
});
