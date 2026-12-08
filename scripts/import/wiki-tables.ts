/**
 * Final league tables for older seasons we hold only as a champion's name.
 * Each season's Wikipedia article (CC BY-SA) carries the table as a "Sports table"; this reads it, matches the
 * clubs by their Wikidata items and stores the table. A table is kept only when its top club is the champion
 * already on record for that season, so a group table or a lower division is never mistaken for the final one.
 * Italy before 1929 is left out: its titles were settled by regional rounds and a national final, not one table.
 * Seasons that already have a table are left alone. Safe to run again.
 * Usage: npm run import:wiki-tables -- [--only=primeira-liga] [--from=1934] [--to=1993] [--dry-run]
 */
import { db, runJob, selectAll } from "./lib/db";
import { slugify } from "./lib/slug";
import { clean, itemsOf, params, parseTeam, wikitext } from "./lib/wikibox";

const SOURCE = "wikipedia";
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const ONLY = arg("only")?.split(","), FROM = Number(arg("from") ?? 0), TO = Number(arg("to") ?? 9999), DRY = process.argv.includes("--dry-run");
type Season = { id: number; slug: string; start_year: number; end_year: number; winner_team_id: number | null; runner_up_team_id: number | null; fresh?: boolean };
const span = (s: Season) => s.start_year === s.end_year ? [String(s.start_year)] : [`${s.start_year}–${String(s.end_year).slice(2)}`, ...(s.end_year % 100 === 0 ? [`${s.start_year}–${s.end_year}`] : [])];
const TITLES: Record<string, (s: Season) => string[]> = {
  "primeira-liga": (s) => span(s).flatMap((y) => [`${y} Primeira Divisão`, `${y} Campeonato da Liga`, `${y} Primeira Liga`]),
  brasileirao: (s) => [`${s.start_year} Campeonato Brasileiro Série A`, `${s.start_year} Torneio Roberto Gomes Pedrosa`, `${s.start_year} Campeonato Nacional de Clubes`, `${s.start_year} Copa Brasil`],
  eredivisie: (s) => span(s).flatMap((y) => [`${y} Netherlands Football League Championship`, `${y} Eredivisie`]),
  "scottish-premiership": (s) => span(s).flatMap((y) => [`${y} Scottish Premier Division`, `${y} Scottish Division One`, `${y} Scottish Football League`]),
  "belgian-pro-league": (s) => span(s).flatMap((y) => [`${y} Belgian First Division`]),
  "super-lig": (s) => span(s).flatMap((y) => [`${y} 1.Lig`, `${y} Milli Lig`, `${y} Süper Lig`]),
  "super-league-greece": (s) => span(s).flatMap((y) => [`${y} Alpha Ethniki`]),
  "austrian-bundesliga": (s) => span(s).flatMap((y) => [`${y} Austrian Football Bundesliga`, `${y} Austrian Bundesliga`]),
  "swiss-super-league": (s) => span(s).flatMap((y) => [`${y} Swiss Super League`, `${y} Nationalliga A`]),
  "ukrainian-premier-league": (s) => span(s).flatMap((y) => [`${y} Ukrainian Premier League`, `${y} Vyshcha Liha`]),
  "danish-superliga": (s) => span(s).flatMap((y) => [`${y} Danish Superliga`]),
  allsvenskan: (s) => [`${s.start_year} Allsvenskan`],
  eliteserien: (s) => [`${s.start_year} Eliteserien`, `${s.start_year} Tippeligaen`, `${s.start_year} 1. divisjon`, `${s.start_year} Norwegian First Division`],
  "russian-premier-league": (s) => span(s).flatMap((y) => [`${y} Russian Premier League`, `${y} Russian Top Division`, `${y} Russian Top League`]),
  ekstraklasa: (s) => span(s).flatMap((y) => [`${y} Ekstraklasa`]),
  "czech-first-league": (s) => span(s).flatMap((y) => [`${y} Czech First League`]),
  hnl: (s) => span(s).flatMap((y) => [`${y} Croatian Football League`, `${y} Croatian First Football League`, `${y} Prva HNL`]),
  "liga-1-romania": (s) => span(s).flatMap((y) => [`${y} Liga I`, `${y} Divizia A`]),
  "serbian-superliga": (s) => span(s).flatMap((y) => [`${y} Serbian SuperLiga`]),
  "j1-league": (s) => [`${s.start_year} J1 League`, `${s.start_year} J.League Division 1`, `${s.start_year} J.League`],
  "k-league-1": (s) => [`${s.start_year} K League 1`, `${s.start_year} K League Classic`, `${s.start_year} K League`, `${s.start_year} K-League`, `${s.start_year} Korean Super League`],
  "saudi-pro-league": (s) => span(s).flatMap((y) => [`${y} Saudi Pro League`, `${y} Saudi Professional League`, `${y} Saudi Premier League`]),
  "chinese-super-league": (s) => [`${s.start_year} Chinese Super League`],
  "bulgarian-first-league": (s) => span(s).flatMap((y) => [`${y} First Professional Football League (Bulgaria)`, `${y} A Group`]),
  "nb-i": (s) => span(s).flatMap((y) => [`${y} Nemzeti Bajnokság I`]),
  "israeli-premier-league": (s) => span(s).flatMap((y) => [`${y} Israeli Premier League`, `${y} Liga Leumit`, `${y} Liga Alef`]),
  "cypriot-first-division": (s) => span(s).flatMap((y) => [`${y} Cypriot First Division`]),
  veikkausliiga: (s) => [`${s.start_year} Veikkausliiga`],
  "league-of-ireland": (s) => span(s).flatMap((y) => [`${y} League of Ireland Premier Division`]),
  "slovak-first-league": (s) => span(s).flatMap((y) => [`${y} Slovak First Football League`, `${y} Slovak Superliga`]),
  prvaliga: (s) => span(s).flatMap((y) => [`${y} Slovenian PrvaLiga`]),
  "nifl-premiership": (s) => span(s).flatMap((y) => [`${y} NIFL Premiership`, `${y} IFA Premiership`, `${y} Irish Premier League`, `${y} Irish League`]),
  "cymru-premier": (s) => span(s).flatMap((y) => [`${y} Cymru Premier`, `${y} Welsh Premier League`, `${y} League of Wales`]),
  "besta-deild": (s) => span(s).flatMap((y) => [`${y} Besta deild karla`, `${y} Úrvalsdeild`, `${y} Úrvalsdeild karla`]),
  "belarusian-premier-league": (s) => span(s).flatMap((y) => [`${y} Belarusian Premier League`]),
  "kazakhstan-premier-league": (s) => span(s).flatMap((y) => [`${y} Kazakhstan Premier League`, `${y} Kazakhstan Super League`, `${y} Kazakhstan Top Division`]),
  "bosnian-premier-league": (s) => span(s).flatMap((y) => [`${y} Premier League of Bosnia and Herzegovina`]),
  "macedonian-first-league": (s) => span(s).flatMap((y) => [`${y} Macedonian First Football League`, `${y} Macedonian First League`]),
  "kategoria-superiore": (s) => span(s).flatMap((y) => [`${y} Kategoria Superiore`, `${y} Albanian Superliga`, `${y} Albanian National Championship`]),
  "erovnuli-liga": (s) => span(s).flatMap((y) => [`${y} Erovnuli Liga`, `${y} Umaglesi Liga`]),
  "armenian-premier-league": (s) => span(s).flatMap((y) => [`${y} Armenian Premier League`]),
  "azerbaijan-premier-league": (s) => span(s).flatMap((y) => [`${y} Azerbaijan Premier League`, `${y} Azerbaijan Top League`, `${y} Azerbaijan Top Division`]),
  "virsliga": (s) => span(s).flatMap((y) => [`${y} Latvian Higher League`]),
  "a-lyga": (s) => span(s).flatMap((y) => [`${y} A Lyga`, `${y} LFF Lyga`]),
  "meistriliiga": (s) => span(s).flatMap((y) => [`${y} Meistriliiga`]),
  "luxembourg-national-division": (s) => span(s).flatMap((y) => [`${y} Luxembourg National Division`]),
  "maltese-premier-league": (s) => span(s).flatMap((y) => [`${y} Maltese Premier League`, `${y} Maltese First Division`]),
  "moldovan-super-liga": (s) => span(s).flatMap((y) => [`${y} Moldovan Super Liga`, `${y} Moldovan National Division`]),
  "montenegrin-first-league": (s) => span(s).flatMap((y) => [`${y} Montenegrin First League`]),
  "kosovo-superleague": (s) => span(s).flatMap((y) => [`${y} Football Superleague of Kosovo`, `${y} Kosovo Superleague`, `${y} Raiffeisen Superliga`]),
  "faroe-islands-premier-league": (s) => span(s).flatMap((y) => [`${y} Faroe Islands Premier League`, `${y} 1. deild`]),
  "egyptian-premier-league": (s) => span(s).flatMap((y) => [`${y} Egyptian Premier League`]),
  "south-african-premiership": (s) => span(s).flatMap((y) => [`${y} South African Premiership`, `${y} South African Premier Division`, `${y} Premier Soccer League`]),
  "botola": (s) => span(s).flatMap((y) => [`${y} Botola Pro`, `${y} Botola`]),
  "tunisian-ligue-1": (s) => span(s).flatMap((y) => [`${y} Tunisian Ligue Professionnelle 1`, `${y} Tunisian National Championship`]),
  "algerian-ligue-1": (s) => span(s).flatMap((y) => [`${y} Algerian Ligue Professionnelle 1`, `${y} Algerian Championnat National`, `${y} Algerian Ligue 1`]),
  "qatar-stars-league": (s) => span(s).flatMap((y) => [`${y} Qatar Stars League`]),
  "uae-pro-league": (s) => span(s).flatMap((y) => [`${y} UAE Pro League`, `${y} UAE Pro-League`, `${y} UAE Football League`]),
  "persian-gulf-pro-league": (s) => span(s).flatMap((y) => [`${y} Persian Gulf Pro League`, `${y} Persian Gulf Cup`, `${y} Iran Pro League`]),
  "thai-league-1": (s) => span(s).flatMap((y) => [`${y} Thai League 1`, `${y} Thai Premier League`, `${y} Thai League`]),
  "uzbekistan-super-league": (s) => span(s).flatMap((y) => [`${y} Uzbekistan Super League`, `${y} Uzbek League`, `${y} Uzbekistan Professional Football League`]),
  "argentine-primera-division": (s) => span(s).flatMap((y) => [`${y} Argentine Primera División`]),
  "uruguayan-primera-division": (s) => span(s).flatMap((y) => [`${y} Uruguayan Primera División season`, `${y} Uruguayan Primera División`, `${y} Campeonato Uruguayo Primera División`]),
  "chilean-primera-division": (s) => span(s).flatMap((y) => [`${y} Chilean Primera División season`, `${y} Campeonato Nacional Primera División`, `${y} Primera División de Chile`]),
  "peruvian-primera-division": (s) => span(s).flatMap((y) => [`${y} Liga 1 (Peru)`, `${y} Torneo Descentralizado`, `${y} Peruvian Primera División`]),
  "ecuadorian-serie-a": (s) => span(s).flatMap((y) => [`${y} Ecuadorian Serie A`, `${y} Campeonato Ecuatoriano de Fútbol Serie A`, `${y} Campeonato Ecuatoriano de Fútbol`]),
  "paraguayan-primera-division": (s) => span(s).flatMap((y) => [`${y} Paraguayan Primera División season`, `${y} Paraguayan Primera División`]),
  "liga-mx": (s) => span(s).flatMap((y) => [`${y} Mexican Primera División season`, `${y} Liga MX season`]),
  "categoria-primera-a": (s) => [`${s.start_year} Categoría Primera A season`, `${s.start_year} Campeonato Profesional`],
  "venezuelan-primera-division": (s) => span(s).flatMap((y) => [`${y} Venezuelan Primera División season`]),
  "bolivian-primera-division": (s) => span(s).flatMap((y) => [`${y} Bolivian Primera División season`, `${y} Liga de Fútbol Profesional Boliviano season`, `${y} Bolivian Primera División`]),
  "a-league-men": (s) => span(s).flatMap((y) => [`${y} A-League Men`, `${y} A-League`]),
  mls: (s) => [`${s.start_year} Major League Soccer season`],
  "ligue-1": (s) => span(s).flatMap((y) => [`${y} French Division 1`, `${y} Ligue 1`]),
};
/**
 * Leagues whose earlier seasons we do not hold at all: first and last starting year to add. A season is added
 * only when the champion named in the article's summary box is the club at the top of its one league table.
 */
const ADD: Record<string, [number, number]> = { "scottish-premiership": [1890, 1993], "belgian-pro-league": [1895, 1994], "super-lig": [1959, 1993], "super-league-greece": [1959, 1993],
  "austrian-bundesliga": [1974, 2024], "swiss-super-league": [1944, 2024], "ukrainian-premier-league": [1992, 2024], "danish-superliga": [1991, 2024], allsvenskan: [1959, 2025], eliteserien: [1963, 2025],
  "russian-premier-league": [1992, 2024], ekstraklasa: [1962, 2024], "czech-first-league": [1993, 2024], hnl: [1992, 2024], "liga-1-romania": [1946, 2024], "serbian-superliga": [2006, 2024],
  "j1-league": [1993, 2025], "k-league-1": [1983, 2025], "saudi-pro-league": [1976, 2024], "chinese-super-league": [2004, 2025], "bulgarian-first-league": [1948, 2024], "nb-i": [1950, 2024],
  "israeli-premier-league": [1955, 2024], "cypriot-first-division": [1934, 2024], veikkausliiga: [1990, 2025], "league-of-ireland": [1985, 2025], "slovak-first-league": [1993, 2024], prvaliga: [1991, 2024],
  "nifl-premiership": [1890, 2024], "cymru-premier": [1992, 2024], "besta-deild": [1955, 2025], "belarusian-premier-league": [1992, 2025], "kazakhstan-premier-league": [1992, 2025], "bosnian-premier-league": [2000, 2024], "macedonian-first-league": [1992, 2024], "kategoria-superiore": [1945, 2024], "erovnuli-liga": [1990, 2025], "armenian-premier-league": [1992, 2024], "azerbaijan-premier-league": [1992, 2024], "virsliga": [1992, 2025], "a-lyga": [1999, 2025], "meistriliiga": [1998, 2025], "luxembourg-national-division": [1945, 2024], "maltese-premier-league": [1945, 2024], "moldovan-super-liga": [1992, 2024], "montenegrin-first-league": [2006, 2024], "kosovo-superleague": [1999, 2024], "faroe-islands-premier-league": [1976, 2025], "egyptian-premier-league": [1948, 2024], "south-african-premiership": [1996, 2024], "botola": [1956, 2024], "tunisian-ligue-1": [1956, 2024], "algerian-ligue-1": [1964, 2024], "qatar-stars-league": [1995, 2024], "uae-pro-league": [1990, 2024], "persian-gulf-pro-league": [2001, 2024], "thai-league-1": [2004, 2024], "uzbekistan-super-league": [1992, 2025], "argentine-primera-division": [1931, 1966], "uruguayan-primera-division": [1932, 2025], "chilean-primera-division": [1933, 2001], "peruvian-primera-division": [1966, 2025], "ecuadorian-serie-a": [1957, 2025], "paraguayan-primera-division": [1950, 2007] };
/** Leagues played within one calendar year. */
/** Russia switched from calendar years to autumn-spring seasons with 2011/12. */
const calendar = (slug: string, y: number) => ["allsvenskan", "eliteserien", "j1-league", "k-league-1", "chinese-super-league", "veikkausliiga", "besta-deild", "kazakhstan-premier-league", "virsliga", "a-lyga", "meistriliiga", "faroe-islands-premier-league", "uzbekistan-super-league", "argentine-primera-division", "uruguayan-primera-division", "chilean-primera-division", "peruvian-primera-division", "ecuadorian-serie-a", "paraguayan-primera-division"].includes(slug) || (slug === "belarusian-premier-league" && y >= 1995) || (slug === "erovnuli-liga" && y >= 2017) || (slug === "armenian-premier-league" && y <= 2011) || (slug === "thai-league-1" && y <= 2019) || (slug === "league-of-ireland" && y >= 2003) || (slug === "russian-premier-league" && y <= 2010);
/** Headings under which an article with several tables keeps the one that decided the title. */
const FINAL = /^(final (standings|table|classification|round|stage|group|phase)|league (table|standings)|table|standings|overall (table|standings)|(national )?championship (play-?offs?|round|group|stage)( table)?|champions'? (competition|play-?off|group)|classification|aggregate table)$/i;

type Row = { title: string | null; label: string; won: number; drawn: number; lost: number; gf: number; ga: number; points: number; deducted: number };
/** Every "Sports table" in an article, in the order written, with the heading it sits under. */
function tables(text: string): { heading: string; rows: Row[] }[] {
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, name: h[2].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'''?/g, "").trim() }));
  const out: { heading: string; rows: Row[] }[] = [];
  for (const s of text.matchAll(/\{\{\s*#invoke:\s*sports table\s*\|\s*main/gi)) {
    let depth = 0, end = -1;
    for (let i = s.index!; i < text.length - 1; i++) {
      const two = text.slice(i, i + 2);
      if (two === "{{") { depth++; i++; } else if (two === "}}") { depth--; i++; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) continue;
    const p = params(clean(text.slice(s.index! + 2, end - 2)));
    if (!/^wdl/i.test(p.get("style") ?? "")) continue;
    const num = (key: string) => { const v = (p.get(key) ?? "").replace(/[−–]/g, "-").match(/^-?\d+/); return v ? Number(v[0]) : null; };
    const win = num("winpoints") ?? 3, draw = num("drawpoints") ?? 1, loss = num("losspoints") ?? 0;
    const rows: Row[] = [];
    let whole = true;
    // Newer tables list the order on one line ("team_order=CEL, MAR, …") instead of team1, team2, …
    if (!p.has("team1") && p.has("team_order")) p.get("team_order")!.split(",").map((c) => c.trim()).filter(Boolean).forEach((c, i) => p.set(`team${i + 1}`, c));
    for (let n = 1; p.has(`team${n}`); n++) {
      const code = p.get(`team${n}`)!.trim().toLowerCase();
      const team = parseTeam(p.get(`name_${code}`) ?? "");
      const [w, d, l, gf, ga] = [num(`win_${code}`), num(`draw_${code}`), num(`loss_${code}`), num(`gf_${code}`), num(`ga_${code}`)];
      if (w === null || d === null || l === null || gf === null || ga === null || !team.label) { whole = false; break; }
      const adjust = num(`adjust_points_${code}`) ?? 0;
      rows.push({ ...team, won: w, drawn: d, lost: l, gf, ga, points: w * win + d * draw + l * loss + adjust, deducted: adjust < 0 ? -adjust : 0 });
    }
    if (whole && rows.length >= 3 && rows.some((r) => r.won + r.drawn + r.lost > 0)) out.push({ heading: [...headings].reverse().find((h) => h.at < s.index!)?.name ?? "", rows });
  }
  return out;
}

runJob("wiki-tables", SOURCE, async () => {
  const stats = { added: 0, seasons: 0, tables: 0, rows: 0, runnersUp: 0, noArticle: 0, noTable: 0, notChampion: 0, unmatchedTeams: 0, clubsCreated: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; name: string; wikidata_id: string | null; country_id: number | null }>("teams", "id, kind, slug, name, wikidata_id, country_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));

  for (const [slug, titles] of Object.entries(TITLES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", slug).single();
    if (!competition) continue;
    const countryId = competition.country_id as number | null;
    const { data } = await db().from("seasons").select("id, slug, start_year, end_year, winner_team_id, runner_up_team_id").eq("competition_id", competition.id).gte("start_year", FROM).lte("start_year", TO).order("start_year");
    const held = (data ?? []) as Season[];
    const [addFrom, addTo] = ADD[slug] ?? [1, 0];
    for (let y = Math.max(addFrom, FROM); y <= Math.min(addTo, TO); y++) if (!held.some((h) => h.start_year === y)) held.push({ id: 0, slug: calendar(slug, y) ? String(y) : `${y}-${String((y + 1) % 100).padStart(2, "0")}`, start_year: y, end_year: calendar(slug, y) ? y : y + 1, winner_team_id: null, runner_up_team_id: null, fresh: true });
    held.sort((a, b) => a.start_year - b.start_year);
    for (const season of held) {
      if (!season.winner_team_id && !season.fresh) continue;
      if (!/^\d{4}(-\d{2})?$/.test(season.slug)) continue; // an Apertura or Clausura: the year's article holds several tables
      if (!season.fresh) {
        const { count } = await db().from("standings").select("team_id", { count: "exact", head: true }).eq("season_id", season.id);
        if (count) continue;
      }
      stats.seasons++;
      let found: { heading: string; rows: Row[] }[] | null = null;
      let named: string | null = null;
      for (const title of titles(season)) {
        const text = await wikitext(title);
        if (!text) continue;
        found = tables(text);
        // Recent seasons keep the table on a page of its own, included by name: read that page instead.
        if (!found.length) {
          for (const m of text.matchAll(/\{\{\s*:?\s*((?:Template:)?\d{4}[^{}|\n]*\b(?:table|standings))\s*(?:\|[^{}]*)?\}\}/gi)) {
            const included = await wikitext(/^Template:/i.test(m[1]) ? m[1] : `Template:${m[1].trim()}`);
            if (included) found.push(...tables(included).map((t) => ({ ...t, heading: t.heading || "League table" })));
          }
        }
        const raw = ["winners", "champions", "champion", "winner"].map((k) => text.match(new RegExp(`^\\s*\\|\\s*${k}\\s*=[ \\t]*(\\S.*)$`, "mi"))?.[1]).find(Boolean);
        // Older articles leave the box empty and say it in a sentence: "[[Club]] won the championship", "won by [[Club]]".
        const prose = clean(text);
        const said = prose.match(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\] (?:won|were crowned|became|retained|claimed|secured) (?:the |their |its |a )?(?:[\w-]+ )?(?:[\w-]+ )?(?:championship|title|league|champions)/i)?.[1]
          ?? prose.match(/(?:championship|title|league) was won by \[\[([^\]|#]+)/i)?.[1];
        named = raw ? parseTeam(clean(raw)).title : said?.trim() ?? null;
        break;
      }
      if (!found) { stats.noArticle++; console.log(`${slug} ${season.slug}: no article`); continue; }
      const candidates = found.length === 1 ? found : found.filter((t) => FINAL.test(t.heading)).reverse();
      if (!candidates.length) { stats.noTable++; console.log(`${slug} ${season.slug}: no final table (${found.length} tables: ${found.map((t) => t.heading).join(", ").slice(0, 120)})`); continue; }

      let written = false;
      for (const table of candidates) {
        const items = await itemsOf([...new Set(table.rows.map((r) => r.title).filter((t): t is string => Boolean(t)))]);
        const top = table.rows[0].title ? items.get(table.rows[0].title) : undefined;
        if (season.fresh) {
          const champion = named ? (await itemsOf([named])).get(named) : undefined;
          if (!top || top !== champion || (/play-?off|phase|round|group|stage|competition/i.test(table.heading) && !/championship (round|group|stage)/i.test(table.heading))) continue;
        } else if (!top || byItem.get(top) !== season.winner_team_id) continue;
        const ids: (number | null)[] = [];
        for (const row of table.rows) {
          const q = row.title ? items.get(row.title) : undefined;
          if (q && byItem.has(q)) { ids.push(byItem.get(q)!); continue; }
          if (!q || !countryId) { ids.push(null); continue; }
          const same = teams.find((t) => t.kind === "club" && !t.wikidata_id && t.country_id === countryId && (slugify(t.name) === slugify(row.label) || slugify(t.name) === slugify(row.title!)));
          if (same) { if (!DRY) await db().from("teams").update({ wikidata_id: q }).eq("id", same.id); same.wikidata_id = q; byItem.set(q, same.id); ids.push(same.id); continue; }
          if (DRY) { stats.clubsCreated++; byItem.set(q, -stats.clubsCreated - 1); ids.push(byItem.get(q)!); continue; }
          let teamSlug = slugify(row.label);
          if (!teamSlug || slugs.has(teamSlug)) teamSlug = `${teamSlug || "club"}-${q.toLowerCase()}`;
          const { data: made, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: row.label, official_name: row.title, country_id: countryId, detail_level: "basic", gradable: false, wikidata_id: q, source: SOURCE }).select("id").single();
          if (error) {
            // Added by another import since this one started, or held as something other than a club.
            const { data: there } = await db().from("teams").select("id, kind").eq("wikidata_id", q).maybeSingle();
            if (there?.kind === "club") { byItem.set(q, there.id as number); ids.push(there.id as number); continue; }
            ids.push(null); continue;
          }
          slugs.add(teamSlug); byItem.set(q, made.id as number); stats.clubsCreated++; ids.push(made.id as number);
        }
        const missing = table.rows.filter((_, i) => ids[i] === null);
        if (missing.length || new Set(ids).size !== ids.length) { stats.unmatchedTeams += missing.length; console.log(`${slug} ${season.slug}: left out, clubs not identified: ${missing.map((r) => r.label).join(", ") || "a club listed twice"}`); written = true; break; }
        if (season.fresh && !DRY) {
          const { data: made, error } = await db().from("seasons").insert({ competition_id: competition.id, slug: season.slug, label: season.start_year === season.end_year ? String(season.start_year) : `${season.start_year}/${String(season.end_year % 100).padStart(2, "0")}`, start_year: season.start_year, end_year: season.end_year, is_current: false, format: "league", detail_level: "summary", winner_team_id: ids[0], runner_up_team_id: ids[1], third_team_id: ids[2], source: SOURCE }).select("id").single();
          if (error) throw new Error(`season ${slug} ${season.slug}: ${error.message}`);
          season.id = made.id as number; season.runner_up_team_id = ids[1]; stats.added++;
        }
        // A play-off or final-phase table is kept under that name, so it is not shown as a whole-season league table.
        let stageId: number | null = null;
        if (/play-?off|phase|round|group|stage|competition/i.test(table.heading) && !DRY) {
          const { data: stage, error } = await db().from("stages").upsert({ season_id: season.id, slug: slugify(table.heading), name: table.heading, kind: "group", sort_order: 1 }, { onConflict: "season_id,slug" }).select("id").single();
          if (error) throw new Error(`stage ${slug} ${season.slug}: ${error.message}`);
          stageId = stage.id as number;
        }
        const rows = table.rows.map((r, i) => ({ season_id: season.id, stage_id: stageId, team_id: ids[i], position: i + 1, played: r.won + r.drawn + r.lost, won: r.won, drawn: r.drawn, lost: r.lost, goals_for: r.gf, goals_against: r.ga, points: r.points, points_deducted: r.deducted, source: SOURCE }));
        if (!DRY) {
          const { error } = await db().from("standings").insert(rows);
          if (error) throw new Error(`standings ${slug} ${season.slug}: ${error.message}`);
          if (!season.runner_up_team_id) { await db().from("seasons").update({ runner_up_team_id: ids[1] }).eq("id", season.id); stats.runnersUp++; }
        }
        stats.tables++; stats.rows += rows.length; written = true;
        console.log(`${slug} ${season.slug}: ${rows.length} clubs${table.heading ? ` (${table.heading})` : ""}`);
        break;
      }
      if (!written) { stats.notChampion++; console.log(`${slug} ${season.slug}: no table topped by the recorded champion (${candidates.map((t) => `${t.heading}: ${t.rows[0].label}`).join("; ").slice(0, 140)})`); }
    }
  }
  return stats;
});
