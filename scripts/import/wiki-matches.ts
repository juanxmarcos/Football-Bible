/**
 * Match results for cups no open dataset covers, read from the match boxes of each edition's article on the
 * English Wikipedia (CC BY-SA): date, teams, score, extra time and penalties. Teams are matched through
 * Wikidata, so a club is never guessed from its name alone when it has a Wikidata item.
 * Editions that already hold matches from another source are left alone. Safe to run again.
 * Usage: npm run import:wiki-matches -- --only=supercopa-de-espana [--from=1982] [--to=2026] [--dry-run]
 */
import { db, runJob, selectAll, upsert } from "./lib/db";
import { fetchWithRetry } from "./lib/http";
import { slugify } from "./lib/slug";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "wikipedia";
const API = "https://en.wikipedia.org/w/api.php";
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const ONLY = arg("only"), FROM = Number(arg("from") ?? 0), TO = Number(arg("to") ?? 9999);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const yy = (year: number) => String(year % 100).padStart(2, "0");

type Season = { id: number; slug: string; start_year: number; end_year: number; winner_team_id: number | null; runner_up_team_id: number | null; detail_level: string };
type Config = {
  /** Article titles to try for an edition, most likely first. */
  titles: (s: Season) => string[];
  /** Every match of the edition is in the article, so the edition can be marked complete. */
  complete: boolean;
  /** Round name when the article has one match and no round heading. */
  defaultRound: string;
  /** Articles about the final alone, read when the edition's own article leaves the final out. */
  finals?: (s: Season) => string[];
  /** Country for clubs created from these articles; without it unknown clubs are skipped. */
  countryId?: number;
  /** International cups: clubs we do not hold are created without a country, to be filled in from Wikidata. */
  anyCountry?: boolean;
  /** Articles that each hold one stage of the edition (qualifying, group stage, knockout): all are read and merged. */
  parts?: (s: Season) => string[];
  /** A league: the season's playoffs, finals and any match boxes are read next to results already held (from a grid, say),
   *  no winner check is made (a league's last match need not involve its champion), and nothing else about the season changes. */
  league?: boolean;
  /** The part of an article about this season, for an article that tells two tournaments (Apertura and Clausura); null when none is. */
  section?: (text: string, s: Season, title: string) => string | null;
};
const stagesOf = (name: string) => (s: Season) => ["qualifying stages", "qualifying stage", "preliminary round", "first stage", "second stage", "group stage", "knockout stage", "knockout stages", "final stages", "round of 16", "finals", "final"]
  .flatMap((p) => [`${s.start_year} ${name} ${p}`, `${s.start_year} ${name} ${p.replace(/^./, (c) => c.toUpperCase())}`]);
const span = (s: Season) => `${s.start_year}–${yy(s.end_year)}`;
/** A national cup whose season article is "<season> <name>" and whose final, where it has an article, is "<year> <name> final". */
const cup = (countryId: number, names: string[]): Config => ({
  complete: false, defaultRound: "Final", countryId,
  finals: (s) => names.flatMap((n) => [...new Set([s.end_year, s.start_year])].flatMap((y) => [`${y} ${n} final`, `${y} ${n} Final`])),
  titles: (s) => names.flatMap((n) => (s.start_year === s.end_year ? [`${s.start_year} ${n}`] : [`${span(s)} ${n}`])),
});
/** Opening tournaments are told in the article of the season they open, closing ones in the season they close. */
const OPENING = /^(apertura|invierno|inicial|transicion)$/, CLOSING = /^(clausura|verano|final)$/;
const tagOf = (s: Season) => s.slug.match(/^\d{4}-([a-z]+)$/)?.[1] ?? null;
/** Words a heading uses for each tournament tag. */
const HEADING: Record<string, RegExp> = {
  apertura: /apertura|opening/i, clausura: /clausura|closing/i, invierno: /invierno|winter/i, verano: /verano|summer/i,
  inicial: /inicial|initial/i, final: /\bfinal\b(?!s| stage| phase|e)/i, transicion: /transici[oó]n/i, metropolitano: /metropolitano/i, nacional: /nacional/i,
};
/** The section whose heading names the season's tournament, down to the next heading of the same level or above. */
function sectionOf(text: string, s: Season, title: string): string | null {
  const tag = tagOf(s);
  if (!tag) return text;
  const re = HEADING[tag];
  if (!re) return null;
  // An article about this tournament alone is read whole.
  if (re.test(title)) return text;
  const heads = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, level: h[1].length, name: h[2] }));
  const start = heads.find((h) => re.test(h.name));
  if (!start) return null;
  const end = heads.find((h) => h.at > start.at && h.level <= start.level);
  return text.slice(start.at, end?.at ?? text.length);
}
/** A league whose season articles are "<span> <name>"; split seasons read the article of the year they open or close. */
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** own: articles about one tournament alone, tried after the season articles. */
const league = (countryId: number, names: string[], parts?: (s: Season) => string[], own?: (s: Season) => string[]): Config => ({
  complete: false, defaultRound: "Final", countryId, league: true, section: sectionOf, parts,
  titles: (s) => {
    const tag = tagOf(s), y = s.start_year;
    const spans = tag && OPENING.test(tag) ? [`${y}–${yy(y + 1)}`, String(y)]
      : tag && CLOSING.test(tag) ? [`${y - 1}–${yy(y)}`, String(y)]
      : tag ? [String(y)]
      : s.end_year > s.start_year ? [`${y}–${yy(s.end_year)}`] : [String(y)];
    return [...spans.flatMap((sp) => names.map((n) => `${sp} ${n}`)), ...(own?.(s) ?? [])];
  },
});
const CONFIG: Record<string, Config> = {
  "liga-mx": league(149, ["Liga MX season", "Mexican Primera División season", "Mexican Primera División"], undefined, (s) => (tagOf(s) ? [`Primera División de México ${cap(tagOf(s)!)} ${s.start_year}`] : [])),
  "argentine-primera-division": league(16, ["Argentine Primera División", "Argentine Primera División season"]),
  brasileirao: league(36, ["Campeonato Brasileiro Série A"]),
  mls: league(249, ["Major League Soccer season"], (s) => [`${s.start_year} MLS Cup Playoffs`, `${s.start_year} MLS Cup playoffs`, `MLS Cup ${s.start_year}`]),
  "austrian-cup": cup(21, ["Austrian Cup"]),
  "swiss-cup": cup(225, ["Swiss Cup"]),
  "ukrainian-cup": cup(246, ["Ukrainian Cup"]),
  "danish-cup": cup(65, ["Danish Cup"]),
  "svenska-cupen": cup(224, ["Svenska Cupen"]),
  "norwegian-cup": cup(172, ["Norwegian Football Cup"]),
  "russian-cup": cup(190, ["Russian Cup"]),
  "polish-cup": cup(184, ["Polish Cup"]),
  "czech-cup": cup(63, ["Czech Cup"]),
  "cupa-romaniei": cup(189, ["Cupa României"]),
  "serbian-cup": cup(206, ["Serbian Cup"]),
  "emperors-cup": cup(118, ["Emperor's Cup"]),
  "korea-cup": cup(217, ["Korea Cup", "Korean FA Cup"]),
  "kings-cup-saudi": cup(203, ["King's Cup (Saudi Arabia)", "King Cup", "King Cup of Champions"]),
  "chinese-fa-cup": cup(180, ["Chinese FA Cup"]),
  "bulgarian-cup": cup(40, ["Bulgarian Cup"]),
  "magyar-kupa": cup(106, ["Magyar Kupa"]),
  "israel-state-cup": cup(114, ["Israel State Cup"]),
  "cypriot-cup": cup(62, ["Cypriot Cup"]),
  "finnish-cup": cup(82, ["Finnish Cup"]),
  "fai-cup": cup(112, ["FAI Cup"]),
  "slovak-cup": cup(211, ["Slovak Cup"]),
  "slovenian-cup": cup(212, ["Slovenian Football Cup", "Slovenian Cup"]),
  // Since 1999 "National Challenge Cup" is the amateur cup, a different competition: the name is only tried for earlier editions.
  "us-open-cup": ((base: Config): Config => ({ ...base, titles: (s) => base.titles(s).filter((t) => s.start_year < 1999 || !t.includes("National Challenge Cup")) }))(cup(249, ["U.S. Open Cup", "Lamar Hunt U.S. Open Cup", "National Challenge Cup"])),
  "copa-mx": cup(149, ["Copa MX", "Copa México"]),
  "croatian-cup": cup(59, ["Croatian Football Cup"]),
  "irish-cup": cup(170, ["Irish Cup"]),
  "welsh-cup": cup(258, ["Welsh Cup"]),
  "icelandic-cup": cup(107, ["Icelandic Men's Football Cup", "Icelandic Cup"]),
  "belarusian-cup": cup(26, ["Belarusian Cup"]),
  "kazakhstan-cup": cup(121, ["Kazakhstan Cup"]),
  "bosnian-cup": cup(33, ["Bosnia and Herzegovina Football Cup", "Bosnian Cup"]),
  "macedonian-cup": cup(169, ["Macedonian Football Cup"]),
  "albanian-cup": cup(8, ["Albanian Cup", "Kupa e Shqipërisë"]),
  "georgian-cup": cup(88, ["Georgian Cup"]),
  "armenian-cup": cup(17, ["Armenian Cup"]),
  "azerbaijan-cup": cup(22, ["Azerbaijan Cup"]),
  "latvian-cup": cup(129, ["Latvian Football Cup", "Latvian Cup"]),
  "lithuanian-cup": cup(135, ["Lithuanian Football Cup", "Lithuanian Cup"]),
  "estonian-cup": cup(75, ["Estonian Cup"]),
  "luxembourg-cup": cup(136, ["Luxembourg Cup"]),
  "maltese-fa-trophy": cup(143, ["Maltese FA Trophy"]),
  "moldovan-cup": cup(150, ["Moldovan Cup"]),
  "montenegrin-cup": cup(153, ["Montenegrin Cup"]),
  "kosovar-cup": cup(125, ["Kosovar Cup"]),
  "faroe-islands-cup": cup(79, ["Faroe Islands Cup"]),
  "egypt-cup": cup(70, ["Egypt Cup"]),
  "nedbank-cup": cup(215, ["Nedbank Cup"]),
  "moroccan-throne-cup": cup(155, ["Moroccan Throne Cup"]),
  "tunisian-cup": cup(240, ["Tunisian Cup"]),
  "algerian-cup": cup(9, ["Algerian Cup"]),
  "nigeria-fa-cup": cup(165, ["Nigeria Federation Cup", "Nigerian FA Cup", "Nigeria FA Cup"]),
  "ghana-fa-cup": cup(90, ["Ghana FA Cup", "Ghanaian FA Cup"]),
  "coupe-de-cote-divoire": cup(116, ["Coupe de Côte d'Ivoire", "Côte d'Ivoire Cup"]),
  "cameroonian-cup": cup(44, ["Cameroonian Cup"]),
  "emir-of-qatar-cup": cup(187, ["Emir of Qatar Cup", "Amir Cup (Qatar)"]),
  "uae-presidents-cup": cup(247, ["UAE President's Cup"]),
  "hazfi-cup": cup(110, ["Hazfi Cup"]),
  "thai-fa-cup": cup(231, ["Thai FA Cup"]),
  "uzbekistan-cup": cup(253, ["Uzbekistan Cup"]),
  "malaysia-fa-cup": cup(140, ["Malaysia FA Cup"]),
  "australia-cup": cup(20, ["Australia Cup"]),
  "iraq-fa-cup": cup(111, ["Iraq FA Cup"]),
  "jordan-fa-cup": cup(120, ["Jordan FA Cup"]),
  "kuwait-emir-cup": cup(126, ["Kuwait Emir Cup"]),
  "vietnamese-cup": cup(257, ["Vietnamese Cup", "Vietnamese National Cup"]),
  "copa-argentina": cup(16, ["Copa Argentina"]),
  "copa-chile": cup(51, ["Copa Chile"]),
  "copa-colombia": cup(55, ["Copa Colombia"]),
  "copa-venezuela": cup(256, ["Copa Venezuela"]),
  "copa-paraguay": cup(179, ["Copa Paraguay"]),
  "canadian-championship": cup(45, ["Canadian Championship"]),
  "supercopa-de-espana": { complete: true, defaultRound: "Final", finals: (s) => [`${s.start_year} Supercopa de España final`, `${s.start_year} Supercopa de España Final`], titles: (s) => [`${s.start_year - 1}–${yy(s.start_year)} Supercopa de España`, `${s.start_year} Supercopa de España`] },
  "uefa-super-cup": { complete: true, defaultRound: "Final", titles: (s) => [`${s.start_year} UEFA Super Cup`, `${s.start_year} European Super Cup`] },
  "community-shield": { complete: true, defaultRound: "Final", titles: (s) => [`${s.start_year} FA Community Shield`, `${s.start_year} FA Charity Shield`] },
  "supercoppa-italiana": { complete: true, defaultRound: "Final", titles: (s) => [`${s.start_year} Supercoppa Italiana`, `${span(s)} Supercoppa Italiana`, `${s.start_year - 1}–${yy(s.start_year)} Supercoppa Italiana`] },
  "trophee-des-champions": { complete: true, defaultRound: "Final", titles: (s) => [`${s.start_year} Trophée des Champions`, `${s.start_year} Challenge des Champions`] },
  "intercontinental-cup": { anyCountry: true, complete: true, defaultRound: "Final", titles: (s) => [`${s.start_year} Intercontinental Cup`] },
  "club-world-cup": { anyCountry: true, complete: true, defaultRound: "Final", finals: (s) => [`${s.start_year} FIFA Club World Cup final`, `${s.start_year} FIFA Club World Cup Final`], titles: (s) => [`${s.start_year} FIFA Club World Cup`, `${s.start_year} FIFA Club World Championship`] },
  "copa-del-rey": { complete: false, defaultRound: "Final", countryId: 2, finals: (s) => [`${s.end_year} Copa del Rey final`, `${s.end_year} Copa del Rey Final`, `${s.end_year} Copa del Generalísimo final`, `${s.end_year} Copa del Generalísimo Final`], titles: (s) => (s.start_year === s.end_year ? [`${s.start_year} Copa del Rey`, `${s.start_year} Copa del Generalísimo`, `${s.start_year} Copa del Presidente de la República`] : [`${span(s)} Copa del Rey`, `${span(s)} Copa del Generalísimo`]) },
  "coppa-italia": { complete: false, defaultRound: "Final", countryId: 3, finals: (s) => [`${s.end_year} Coppa Italia final`, `${s.end_year} Coppa Italia Final`], titles: (s) => (s.start_year === s.end_year ? [`${s.start_year} Coppa Italia`] : [`${span(s)} Coppa Italia`]) },
  "coupe-de-france": { complete: false, defaultRound: "Final", countryId: 5, finals: (s) => [`${s.end_year} Coupe de France final`, `${s.end_year} Coupe de France Final`], titles: (s) => [`${span(s)} Coupe de France`] },
  "dfb-pokal": { complete: false, defaultRound: "Final", countryId: 4, finals: (s) => [`${s.end_year} DFB-Pokal final`, `${s.end_year} DFB-Pokal Final`], titles: (s) => [`${span(s)} DFB-Pokal`] },
  "taca-de-portugal": { complete: false, defaultRound: "Final", countryId: 185, finals: (s) => [`${s.end_year} Taça de Portugal final`, `${s.end_year} Taça de Portugal Final`], titles: (s) => [`${span(s)} Taça de Portugal`] },
  "scottish-cup": { complete: false, defaultRound: "Final", countryId: 204, finals: (s) => [`${s.end_year} Scottish Cup final`, `${s.end_year} Scottish Cup Final`], titles: (s) => [`${span(s)} Scottish Cup`] },
  "scottish-league-cup": { complete: false, defaultRound: "Final", countryId: 204, finals: (s) => [`${s.end_year} Scottish League Cup final`, `${s.start_year} Scottish League Cup final`, `${s.end_year} Scottish League Cup Final`, `${s.start_year} Scottish League Cup Final`], titles: (s) => [`${span(s)} Scottish League Cup`] },
  "belgian-cup": { complete: false, defaultRound: "Final", countryId: 27, finals: (s) => [`${s.end_year} Belgian Cup final`, `${s.end_year} Belgian Cup Final`], titles: (s) => [`${span(s)} Belgian Cup`] },
  "turkish-cup": { complete: false, defaultRound: "Final", countryId: 241, finals: (s) => [`${s.end_year} Turkish Cup final`, `${s.end_year} Turkish Cup Final`], titles: (s) => [`${span(s)} Turkish Cup`] },
  "greek-cup": { complete: false, defaultRound: "Final", countryId: 92, finals: (s) => [`${s.end_year} Greek Football Cup final`, `${s.end_year} Greek Cup final`, `${s.end_year} Greek Football Cup Final`, `${s.end_year} Greek Cup Final`], titles: (s) => [`${span(s)} Greek Football Cup`, `${span(s)} Greek Cup`] },
  "knvb-cup": { complete: false, defaultRound: "Final", countryId: 123, finals: (s) => [`${s.end_year} KNVB Cup final`, `${s.end_year} KNVB Cup Final`], titles: (s) => [`${span(s)} KNVB Cup`] },
  "cup-winners-cup": { anyCountry: true, complete: false, defaultRound: "Final", finals: (s) => [`${s.end_year} European Cup Winners' Cup final`, `${s.end_year} European Cup Winners' Cup Final`, `${s.end_year} UEFA Cup Winners' Cup final`, `${s.end_year} UEFA Cup Winners' Cup Final`], titles: (s) => [`${span(s)} European Cup Winners' Cup`, `${span(s)} UEFA Cup Winners' Cup`] },
  "copa-libertadores": { anyCountry: true, complete: false, defaultRound: "Final", parts: stagesOf("Copa Libertadores"), finals: (s) => [`${s.start_year} Copa Libertadores finals`, `${s.start_year} Copa Libertadores Finals`, `${s.start_year} Copa Libertadores final`, `${s.start_year} Copa Libertadores Final`], titles: (s) => [`${s.start_year} Copa Libertadores`, `${s.start_year} Copa Libertadores de América`] },
  "copa-sudamericana": { anyCountry: true, complete: false, defaultRound: "Final", parts: stagesOf("Copa Sudamericana"), finals: (s) => [`${s.start_year} Copa Sudamericana final`, `${s.start_year} Copa Sudamericana finals`, `${s.start_year} Copa Sudamericana Final`, `${s.start_year} Copa Sudamericana Finals`], titles: (s) => [`${s.start_year} Copa Sudamericana`] },
  "recopa-sudamericana": { anyCountry: true, complete: true, defaultRound: "Final", titles: (s) => [`${s.start_year} Recopa Sudamericana`] },
  "dfl-supercup": { complete: true, defaultRound: "Final", countryId: 4, titles: (s) => [`${s.start_year} DFL-Supercup`, `${s.start_year} DFB-Supercup`] },
  "supertaca-candido-de-oliveira": { complete: true, defaultRound: "Final", countryId: 185, titles: (s) => [`${s.start_year} Supertaça Cândido de Oliveira`] },
  "johan-cruyff-shield": { complete: true, defaultRound: "Final", countryId: 123, titles: (s) => [`${s.start_year} Johan Cruyff Shield`, `${s.start_year} Dutch Super Cup`] },
  "supercopa-do-brasil": { complete: true, defaultRound: "Final", countryId: 36, titles: (s) => [`${s.start_year} Supercopa do Brasil`, `${s.start_year} Supercopa Rei`] },
  "campeon-de-campeones": { complete: true, defaultRound: "Final", countryId: 149, titles: (s) => [`${s.start_year} Campeón de Campeones`] },
  "supercopa-argentina": { complete: true, defaultRound: "Final", countryId: 16, titles: (s) => [`${s.start_year} Supercopa Argentina`] },
  "copa-do-brasil": { anyCountry: true, complete: false, defaultRound: "Final", finals: (s) => [`${s.start_year} Copa do Brasil finals`, `${s.start_year} Copa do Brasil Finals`], titles: (s) => [`${s.start_year} Copa do Brasil`] },
  "europa-league": { anyCountry: true, complete: false, defaultRound: "Final", finals: (s) => [`${s.end_year} UEFA Europa League final`, `${s.end_year} UEFA Europa League Final`, `${s.end_year} UEFA Cup final`, `${s.end_year} UEFA Cup Final`], titles: (s) => [`${span(s)} UEFA Europa League knockout phase`, `${span(s)} UEFA Europa League knockout stage`, `${span(s)} UEFA Cup knockout stage`, `${span(s)} UEFA Cup`] },
};

let lastCall = 0, lastRaw = 0;
/** One request at a time, spaced out, as Wikimedia asks of automated clients. */
async function api(params: Record<string, string>): Promise<Record<string, unknown>> {
  for (let attempt = 1; ; attempt++) {
    const wait = lastCall + 3000 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const response = await fetchWithRetry(`${API}?${new URLSearchParams({ format: "json", formatversion: "2", maxlag: "5", ...params })}`);
    const text = await response.text();
    try { const json = JSON.parse(text); if (!json.error || json.error.code !== "maxlag") return json; } catch { /* a plain-text "too many requests" notice */ }
    if (attempt >= 6) throw new Error(`Wikipedia would not answer for ${JSON.stringify(params).slice(0, 120)}`);
    await sleep(5000 * attempt);
  }
}
/** The source of an article, following a redirect; null when there is no such article. */
async function wikitext(title: string, hops = 0): Promise<string | null> {
  const wait = lastRaw + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRaw = Date.now();
  let text: string;
  try { text = await (await fetchWithRetry(`https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title.replace(/ /g, "_"))}&action=raw`)).text(); } catch (error) { if (/^404/.test((error as Error).message)) return null; throw error; }
  const redirect = text.match(/^#REDIRECT\s*\[\[([^\]|#]+)/i);
  return redirect && hops < 3 ? wikitext(redirect[1].trim(), hops + 1) : text;
}
const readArticle = wikitext;
const CACHE = join(process.cwd(), "data", "mappings", "wiki-items.json");
const known: Record<string, string> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
/** Wikidata items of articles, following redirects. */
async function itemsOf(all: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(all.filter((t) => known[t]).map((t) => [t, known[t]]));
  const titles = all.filter((t) => !known[t]);
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const json = (await api({ action: "query", prop: "pageprops", ppprop: "wikibase_item", redirects: "1", titles: batch.join("|") })) as { query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages?: { title: string; pageprops?: { wikibase_item?: string } }[] } };
    const item = new Map((json.query?.pages ?? []).map((p) => [p.title, p.pageprops?.wikibase_item]));
    const step = new Map([...(json.query?.normalized ?? []), ...(json.query?.redirects ?? [])].map((r) => [r.from, r.to]));
    for (const t of batch) {
      let end = t;
      for (let hop = 0; hop < 4 && step.has(end); hop++) end = step.get(end)!;
      const q = item.get(end);
      if (q) { out.set(t, q); known[t] = q; }
    }
  }
  if (titles.length) writeFileSync(CACHE, JSON.stringify(known, null, 1));
  return out;
}

type Scorer = { home: boolean; title: string | null; name: string; minute: number | null; added: number | null; kind: "goal" | "penalty" | "own_goal" };
/** Scorers of one side, as the match box lists them: a name, then {{goal|minute|note|minute|note…}}. */
function scorers(raw: string | undefined, home: boolean): Scorer[] {
  const out: Scorer[] = [];
  for (const entry of clean(raw ?? "").split(/<br\s*\/?>|\n\*|\{\{\s*(?:ubl|unbulleted list|plainlist)\s*\|/i)) {
    const tpl = entry.match(/\{\{\s*goal\s*\|([^}]*)\}\}/i);
    if (!tpl) continue;
    const who = parseTeam(entry.slice(0, tpl.index));
    const name = who.label.replace(/^[\s*|]+|[\s*|]+$/g, "").trim();
    if (!name || name.length > 60) continue;
    const parts = tpl[1].split("|").map((x) => x.trim());
    for (let i = 0; i < parts.length; i += 2) {
      const m = parts[i].match(/^(\d+)(?:\+(\d+))?/);
      if (!m) continue;
      const note = (parts[i + 1] ?? "").toLowerCase();
      out.push({ home, title: who.title, name, minute: Number(m[1]), added: m[2] ? Number(m[2]) : null, kind: /o\.?g/.test(note) ? "own_goal" : /pen/.test(note) ? "penalty" : "goal" });
    }
  }
  return out;
}

type Box = { goals: Scorer[]; date: string | null; home: { title: string | null; label: string }; away: { title: string | null; label: string }; score: [number, number] | null; aet: boolean; pens: [number, number] | null; round: string; leg: number | null; venue: string | null };

/** Splits template source at the bars that separate its parameters, leaving nested templates and links whole. */
function params(body: string): Map<string, string> {
  const parts: string[] = [];
  let depth = 0, current = "";
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === "{{" || two === "[[") { depth++; current += two; i++; } else if (two === "}}" || two === "]]") { depth--; current += two; i++; } else if (body[i] === "|" && depth === 0) { parts.push(current); current = ""; } else current += body[i];
  }
  parts.push(current);
  const out = new Map<string, string>();
  for (const p of parts.slice(1)) { const eq = p.indexOf("="); if (eq > 0) out.set(p.slice(0, eq).trim().toLowerCase(), p.slice(eq + 1).trim()); }
  return out;
}
/** Positional parameters of a template body ("{{Name|a|b|c=d}}" gives a, b and c=d), splitting only at top-level bars. */
function positional(body: string): string[] {
  const parts: string[] = [];
  let depth = 0, current = "";
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === "{{" || two === "[[") { depth++; current += two; i++; } else if (two === "}}" || two === "]]") { depth--; current += two; i++; } else if (body[i] === "|" && depth === 0) { parts.push(current); current = ""; } else current += body[i];
  }
  parts.push(current);
  return parts.slice(1).filter((p) => !/^\s*[a-z_]+\s*=/i.test(p)).map((p) => p.trim());
}

/**
 * Results kept in one- and two-legged tables ({{OneLegResult}}, {{TwoLegResult}}): teams and scores, no dates.
 * The aggregate decides how each leg's score is written (home side first, or the first team's goals first);
 * a tie whose legs do not add up to its aggregate is left out.
 */
function legResults(text: string): Box[] {
  const out: Box[] = [];
  let round = "";
  const re = /^(={2,4})\s*([^=].*?)\s*\1\s*$|\{\{\s*(OneLegResult|TwoLegResult)\s*\|/gim;
  for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
    if (m[1]) { const h = clean(m[2]).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1"); if (!IGNORED_HEADINGS.test(h)) round = h; continue; }
    let depth = 0, end = m.index;
    for (let i = m.index; i < text.length - 1; i++) { const two = text.slice(i, i + 2); if (two === "{{") { depth++; i++; } else if (two === "}}") { depth--; i++; if (depth === 0) { end = i + 1; break; } } }
    const body = text.slice(m.index + 2, end - 2);
    re.lastIndex = end;
    if (!round) continue;
    const f = positional(body);
    const a = parseTeam(f[0] ?? ""), b = parseTeam(f[3] ?? "");
    if (!a.label || !b.label) continue;
    const base = { goals: [], date: null, aet: false, round, venue: null };
    if (/^OneLeg/i.test(m[3])) {
      const score = pairOf((f[2] ?? "").replace(/\{\{\s*pso\s*\|[^}]*\}\}/i, ""));
      if (!score) continue;
      const pso = (f[2] ?? "").match(/\{\{\s*pso\s*\|([^}]*)\}\}/i);
      out.push({ ...base, home: a, away: b, score, pens: pso ? pairOf(pso[1]) : null, aet: /aet|extra time/i.test(f[2] ?? ""), leg: null });
      continue;
    }
    const agg = pairOf((f[2] ?? "").replace(/\{\{\s*pso\s*\|[^}]*\}\}/i, "")), one = pairOf(f[5]), two = pairOf(f[6]);
    if (!agg || !one || !two) continue;
    // Second leg written as "first team – second team" or as "home (second team) – away".
    const firstWay = one[0] + two[0] === agg[0] && one[1] + two[1] === agg[1];
    const homeWay = one[0] + two[1] === agg[0] && one[1] + two[0] === agg[1];
    if (!firstWay && !homeWay) continue;
    const second: [number, number] = firstWay && !homeWay ? [two[1], two[0]] : homeWay && !firstWay ? two : one[0] === one[1] && two[0] === two[1] ? two : [-1, -1];
    if (second[0] < 0) continue;
    const pso = (f[2] ?? "").match(/\{\{\s*pso\s*\|([^}]*)\}\}/i), pens = pso ? pairOf(pso[1]) : null;
    out.push({ ...base, home: a, away: b, score: one, pens: null, leg: 1 });
    out.push({ ...base, home: b, away: a, score: second, pens: pens ? [pens[1], pens[0]] : null, aet: /aet|extra time/i.test(f[2] ?? ""), leg: 2 });
  }
  return out;
}

/**
 * Results kept in plain tables, one match a row: home team, score, away team, with a row holding only a date above
 * the matches played that day (the older DFB-Pokal and Coppa Italia articles). Both teams must be linked.
 */
function tableResults(text: string): Box[] {
  const out: Box[] = [];
  let round = "", date: string | null = null;
  const cellText = (c: string) => { const bar = c.replace(/\[\[[^\]]*\]\]|\{\{[^}]*\}\}/g, (x) => "x".repeat(x.length)).lastIndexOf("|"); return (bar >= 0 && !/\[\[/.test(c.slice(0, bar)) ? c.slice(bar + 1) : c).trim(); };
  for (const block of text.split(/\n(?=={2,4}[^=])/)) {
    const h = block.match(/^(={2,4})\s*([^=].*?)\s*\1/);
    if (h) { const name = clean(h[2]).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1"); if (!IGNORED_HEADINGS.test(name)) { round = name; date = null; } }
    if (!round || /group|standings|table|top ?scorers|statistics/i.test(round)) continue;
    for (const table of block.match(/\{\|[\s\S]*?\n\|\}/g) ?? []) {
      for (const row of table.split(/\n\|-[^\n]*/)) {
        const cells = row.split("\n").filter((l) => /^[|!]/.test(l) && !/^\{\||^\|\}/.test(l)).flatMap((l) => l.slice(1).split(/\|\||!!/)).map(cellText).filter((c) => c !== "");
        if (cells.length === 1) { const d = parseDate(clean(cells[0])); if (d) date = d; continue; }
        for (let i = 1; i + 1 < cells.length; i++) {
          const raw = cells[i].replace(/\{\{\s*pso\s*\|[^}]*\}\}/i, "").replace(/\(([^)]*)\)/g, "");
          if (!/^\s*\d+\s*[–—−:-]\s*\d+\s*(?:a\.?e\.?t\.?|aet)?\s*$/i.test(clean(raw).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1"))) continue;
          const home = parseTeam(cells[i - 1]), away = parseTeam(cells[i + 1]);
          const score = pairOf(clean(raw).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(":", "–"));
          if (!home.title || !away.title || !score) continue;
          const pens = cells[i].match(/\{\{\s*pso\s*\|([^}]*)\}\}/i)?.[1] ?? cells[i].match(/\((\d+\s*[–-]\s*\d+)\s*(?:p|pen|on pen)/i)?.[1];
          out.push({ goals: [], date, home, away, score, aet: /a\.?e\.?t|extra time/i.test(cells[i]), pens: pens ? pairOf(pens) : null, round, leg: null, venue: null });
          break;
        }
      }
    }
  }
  return out;
}

/** Leg tables and plain tables together; a tie in both counts once. */
function extraResults(text: string): Box[] {
  const legs = legResults(text);
  const seen = new Set(legs.map((b) => [b.home.title ?? b.home.label, b.away.title ?? b.away.label].sort().join("|")));
  return [...legs, ...tableResults(text).filter((b) => !seen.has([b.home.title ?? b.home.label, b.away.title ?? b.away.label].sort().join("|")))];
}

const clean = (v: string) => v.replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>/g, "").replace(/<ref[\s\S]*?<\/ref>/g, "").replace(/'''?/g, "").replace(/&ndash;|&minus;|&mdash;/g, "–").replace(/&nbsp;/g, " ").trim();
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function parseDate(raw: string): string | null {
  const v = clean(raw);
  const iso = (y: number, m: number, d: number) => (y > 1850 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);
  const tpl = v.match(/\{\{\s*(?:start ?date|dts|date)[^|}]*\|\s*(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/i);
  if (tpl) return iso(Number(tpl[1]), Number(tpl[2]), Number(tpl[3]));
  const dmy = v.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (dmy && MONTHS.includes(dmy[2].toLowerCase())) return iso(Number(dmy[3]), MONTHS.indexOf(dmy[2].toLowerCase()) + 1, Number(dmy[1]));
  const mdy = v.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdy && MONTHS.includes(mdy[1].toLowerCase())) return iso(Number(mdy[3]), MONTHS.indexOf(mdy[1].toLowerCase()) + 1, Number(mdy[2]));
  const plain = v.match(/(\d{4})-(\d{2})-(\d{2})/);
  return plain ? iso(Number(plain[1]), Number(plain[2]), Number(plain[3])) : null;
}
function parseTeam(raw: string): { title: string | null; label: string } {
  const v = clean(raw);
  const link = v.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/);
  if (link) return { title: link[1].trim().replace(/_/g, " "), label: (link[2] ?? link[1]).trim() };
  return { title: null, label: v.replace(/\{\{[^}]*\}\}/g, "").trim() };
}
const pairOf = (raw: string | undefined): [number, number] | null => {
  const m = clean(raw ?? "").replace(/\{\{\s*score link\s*\|([^}]*)\}\}/gi, (_, inner: string) => inner.split("|").find((x) => /^\s*\d+\s*[–—−-]\s*\d+\s*$/.test(x)) ?? "").replace(/\[\[[^\]|]*\|/g, "").match(/(\d+)\s*[–—−-]\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
};
const IGNORED_HEADINGS = /^(match(es)?( details| summary)?|details|summary|road to the final|background|venue|teams|qualified teams|officials|format|results?|overview|fixtures?|bracket|report|first leg|second leg|replay|notes|references)$/i;

/** A date written without its year ("May 11", "11 May"), placed in the edition: in a two-year edition, July onwards is the first year. */
function yearless(raw: string, years?: { start_year: number; end_year: number }): string | null {
  if (!years) return null;
  const v = clean(raw).replace(/\{\{[^}]*\}\}|\[\[|\]\]/g, "").trim();
  const md = v.match(/^([A-Za-z]+)\.? (\d{1,2})$/)?.slice(1) ?? v.match(/^(\d{1,2}) ([A-Za-z]+)$/)?.slice(1).reverse();
  if (!md) return null;
  const month = MONTHS.findIndex((x) => x.startsWith(md[0].toLowerCase().slice(0, 3))) + 1, day = Number(md[1]);
  if (month < 1 || day < 1 || day > 31) return null;
  const year = years.start_year === years.end_year ? years.start_year : month >= 7 ? years.start_year : years.end_year;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function boxes(text: string, defaultRound: string, years?: { start_year: number; end_year: number }): Box[] {
  const out: Box[] = [];
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, name: h[2].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'''?/g, "").trim() }));
  const starts = [...text.matchAll(/\{\{\s*(?:#invoke:\s*)?foot ?ball ?box[^|}\n]*/gi)];
  for (const s of starts) {
    let depth = 0, end = -1;
    for (let i = s.index!; i < text.length - 1; i++) {
      const two = text.slice(i, i + 2);
      if (two === "{{") { depth++; i++; } else if (two === "}}") { depth--; i++; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) continue;
    const p = params(text.slice(s.index! + 2, end - 2));
    if (!p.has("team1") || !p.has("team2")) continue;
    const before = headings.filter((h) => h.at < s.index!);
    const leg = /second leg/i.test(before.at(-1)?.name ?? "") ? 2 : /first leg/i.test(before.at(-1)?.name ?? "") ? 1 : null;
    const named = clean(p.get("round") ?? "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/^(match|game|tie)\s*\d+.*$/i, "");
    const round = named || [...before].reverse().find((h) => !IGNORED_HEADINGS.test(h.name))?.name || defaultRound;
    const scoreRaw = p.get("score") ?? "";
    out.push({
      goals: [...scorers(p.get("goals1"), true), ...scorers(p.get("goals2"), false)],
      date: parseDate(p.get("date") ?? "") ?? yearless(p.get("date") ?? "", years), home: parseTeam(p.get("team1")!), away: parseTeam(p.get("team2")!), score: pairOf(scoreRaw),
      aet: /^(y|yes|true|1)/i.test(clean(p.get("aet") ?? "")) || /a\.e\.t|\{\{\s*aet/i.test(scoreRaw), pens: pairOf(p.get("penaltyscore")),
      round: /^(match(es)?|details)$/i.test(round) ? defaultRound : round.slice(0, 80), leg, venue: clean(p.get("stadium") ?? "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^}]*\}\}/g, "").trim().slice(0, 120) || null,
    });
  }
  return out;
}

runJob("wiki-matches", SOURCE, async () => {
  const stats = { goals: 0, goalsLinked: 0, editions: 0, matches: 0, noArticle: 0, skippedHeld: 0, unmatchedTeams: 0, clubsCreated: 0, winnerMismatch: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; name: string; official_name: string | null; wikidata_id: string | null; country_id: number | null }>("teams", "id, kind, slug, name, official_name, wikidata_id, country_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const personByArticle = new Map((await selectAll<{ id: number; wikipedia_en: string | null }>("people", "id, wikipedia_en")).filter((p) => p.wikipedia_en).map((p) => [p.wikipedia_en!.replace(/_/g, " "), p.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));
  const otherItems = new Set(teams.filter((t) => t.kind !== "club" && t.wikidata_id).map((t) => t.wikidata_id!));

  for (const [slug, config] of Object.entries(CONFIG)) {
    if (!ONLY || !ONLY.split(",").includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    if (!competition) continue;
    const seasons = ((await db().from("seasons").select("id, slug, start_year, end_year, winner_team_id, runner_up_team_id, detail_level").eq("competition_id", competition.id).order("start_year")).data ?? []) as Season[];
    // A season told in two tournaments is read in each of them, never again as the whole year.
    const tagged = config.league ? new Set(seasons.filter((x) => tagOf(x)).flatMap((x) => [x.start_year, x.end_year])) : new Set<number>();
    for (const season of seasons) {
      if (season.start_year < FROM || season.start_year > TO) continue;
      if (config.league && !tagOf(season) && tagged.has(season.start_year)) continue;
      const wikitext = async (title: string) => { const text = await readArticle(title); return text && config.section ? config.section(text, season, title) : text; };
      // An edition holding only its final (or a replayed final) from another source is still read; the final is not added twice.
      // Results read from a league's grid count as held too: they share this importer's source but not its keys.
      const heldQuery = db().from("matches").select("home_team_id, away_team_id, match_date, round, home_score, away_score").eq("season_id", season.id);
      const heldRows = ((await (config.league ? heldQuery.or(`source.neq.${SOURCE},source_key.like.wpgrid/*`) : heldQuery.neq("source", SOURCE)).limit(config.league ? 5000 : 10)).data ?? []) as { home_team_id: number; away_team_id: number; match_date: string | null; round: string | null; home_score: number | null; away_score: number | null }[];
      if (heldRows.length > 3 && !config.league) { stats.skippedHeld++; continue; }
      let found: Box[] = [], used = "", page = "";
      for (const title of config.titles(season)) {
        const text = await wikitext(title);
        if (!text) continue;
        // A two-year title must really be about this edition: the first candidate for a super cup can be the year before.
        found = boxes(text, config.defaultRound, season).filter((b) => b.date && b.score && Number(b.date.slice(0, 4)) >= season.start_year - 1 && Number(b.date.slice(0, 4)) <= season.end_year + 1);
        if (found.length) { used = title; page = text; break; }
        if (!page && extraResults(text).length) { page = text; used = title; }
      }
      // An edition told across several articles: read every stage and merge (the same match in two articles counts once).
      if (config.parts) for (const title of config.parts(season)) {
        if (title === used) continue;
        const text = await wikitext(title);
        const extra = text ? boxes(text, config.defaultRound, season).filter((b) => b.date && b.score && Number(b.date.slice(0, 4)) >= season.start_year - 1 && Number(b.date.slice(0, 4)) <= season.end_year + 1) : [];
        if (extra.length) { found = [...found, ...extra]; used = used ? `${used} + ${title.replace(/^\d{4} /, "")}` : title; if (!page) page = text!; }
      }
      // The final often has an article of its own and is left out of the edition's: read it when the winner is not in the last match held.
      const inRange = (b: Box) => Boolean(b.date && b.score && Number(b.date.slice(0, 4)) >= season.start_year - 1 && Number(b.date.slice(0, 4)) <= season.end_year + 1);
      const lastOf = (list: Box[]) => [...list.filter((b) => b.date)].sort((a, b) => a.date!.localeCompare(b.date!)).at(-1);
      const winnerItem = teams.find((t) => t.id === season.winner_team_id)?.wikidata_id;
      if (config.finals && winnerItem) {
        const probe = lastOf(found) ? await itemsOf([lastOf(found)!.home.title, lastOf(found)!.away.title].filter((t): t is string => Boolean(t))) : new Map<string, string>();
        if (![...probe.values()].includes(winnerItem) || !found.some((b) => /^finals?$/i.test(b.round))) {
          // An article placed whole inside this one ("{{:2014 Copa del Rey final}}") names the final's article exactly.
          const placed = [...page.matchAll(/\{\{:([^}|]*final[^}|]*)\}\}/gi)].map((m) => m[1].trim());
          for (const title of [...placed, ...config.finals(season)]) {
            const text = await wikitext(title);
            const extra = text ? boxes(text, "Final", season).filter(inRange).map((b) => ({ ...b, round: "Final" })) : [];
            if (extra.length) { found = [...found, ...extra]; used = used ? `${used} + ${title}` : title; break; }
          }
        }
      }
      // Rounds kept in result tables rather than match boxes: added for ties the boxes leave out.
      if (page) {
        const boxed = new Set(found.map((b) => [b.home.title ?? b.home.label, b.away.title ?? b.away.label].sort().join("|")));
        found = [...found, ...extraResults(page).filter((b) => !boxed.has([b.home.title ?? b.home.label, b.away.title ?? b.away.label].sort().join("|")))];
      } else for (const title of config.titles(season)) {
        const text = await wikitext(title);
        const legs = text ? extraResults(text) : [];
        if (legs.length) { found = [...found, ...legs]; used = used ? `${used} + ${title}` : title; page = text!; break; }
      }
      if (!found.length) { stats.noArticle++; console.log(`${slug} ${season.slug}: no match boxes found`); continue; }

      const items = await itemsOf([...new Set(found.flatMap((b) => [b.home.title, b.away.title]).filter((t): t is string => Boolean(t)))]);
      const teamId = async (side: { title: string | null; label: string }): Promise<number | null> => {
        const q = side.title ? items.get(side.title) : undefined;
        if (q && byItem.has(q)) return byItem.get(q)!;
        // Unlinked, or linked to a missing article: the one club in the country carrying exactly that name or official name.
        if (!q && config.countryId) {
          const want = slugify(side.label);
          const hits = [...new Set(teams.filter((t) => t.kind === "club" && t.country_id === config.countryId && (slugify(t.name) === want || (t.official_name && slugify(t.official_name) === want))).map((t) => t.id))];
          if (want && hits.length === 1) return hits[0];
        }
        if (!q || !(config.countryId || config.anyCountry)) return null;
        // Linked to something we hold that is not a club (a national team's nickname, say): not a club to create.
        if (otherItems.has(q)) return null;
        // A club we hold without a Wikidata item, under the same name in the same country.
        const same = !config.countryId ? undefined : teams.find((t) => t.kind === "club" && !t.wikidata_id && t.country_id === config.countryId && (slugify(t.name) === slugify(side.label) || slugify(t.name) === slugify(side.title!)));
        if (same) { if (!process.argv.includes("--dry-run")) await db().from("teams").update({ wikidata_id: q }).eq("id", same.id); same.wikidata_id = q; byItem.set(q, same.id); return same.id; }
        if (process.argv.includes("--dry-run")) { stats.clubsCreated++; byItem.set(q, -stats.clubsCreated); return byItem.get(q)!; }
        let teamSlug = slugify(side.label);
        // A club added by another import since this one started: the same name and no Wikidata item yet means the same club.
        const { data: there } = await db().from("teams").select("id, name, wikidata_id").eq("kind", "club").eq("slug", teamSlug || "-").maybeSingle();
        if (there && !there.wikidata_id && slugify(there.name as string) === teamSlug) { await db().from("teams").update({ wikidata_id: q }).eq("id", there.id); byItem.set(q, there.id as number); slugs.add(teamSlug); return there.id as number; }
        if (!teamSlug || slugs.has(teamSlug) || there) teamSlug = `${teamSlug || "club"}-${q.toLowerCase()}`;
        const { data, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: side.label, official_name: side.title, country_id: config.countryId ?? null, detail_level: "basic", gradable: false, wikidata_id: q, source: SOURCE }).select("id").single();
        if (error) throw new Error(`insert club ${side.label}: ${error.message}`);
        slugs.add(teamSlug); byItem.set(q, data.id as number); stats.clubsCreated++;
        return data.id as number;
      };

      const rows: Record<string, unknown>[] = [];
      const goalsOf = new Map<string, { team: number; g: Scorer }[]>();
      let unmatched = 0;
      for (const b of found) {
        const home = await teamId(b.home), away = await teamId(b.away);
        if (home === null || away === null) { unmatched++; console.log(`  ${slug} ${season.slug}: no team for ${home === null ? b.home.label : b.away.label}`); continue; }
        const key = b.date ? `wp/${slug}/${season.slug}/${b.date}/${home}-${away}` : `wp/${slug}/${season.slug}/${slugify(b.round)}/${home}-${away}/${b.leg ?? 1}`;
        // A box whose scorers do not add up to its score is left without scorers, never with a partial list.
        if (b.goals.length === b.score![0] + b.score![1] && b.goals.filter((g) => g.home).length === b.score![0]) goalsOf.set(key, b.goals.map((g) => ({ team: g.home ? home : away, g })));
        rows.push({
          season_id: season.id, round: b.round, leg: b.leg, match_date: b.date, home_team_id: home, away_team_id: away, status: "finished", home_score: b.score![0], away_score: b.score![1],
          home_score_et: b.aet ? b.score![0] : null, away_score_et: b.aet ? b.score![1] : null, home_pens: b.pens?.[0] ?? null, away_pens: b.pens?.[1] ?? null, venue: b.venue, source: SOURCE, source_key: key,
        });
      }
      stats.unmatchedTeams += unmatched;
      // In a league the same clubs meet again in the playoffs: an undated result is the same match only in the same round.
      // A box outside the playoffs with the grid's home club, away club and score is that grid result.
      const bare = (round: string) => round.toLowerCase().replace(/[^a-z0-9]/g, "");
      const KNOCKOUT = /final|quarter|semi|repechage|reclasific|play-?off|liguilla|knockout|round of|leg|bracket|championship|tiebreak|desempate/i;
      const samePair = (r: Record<string, unknown>, h: { home_team_id: number; away_team_id: number; match_date: string | null; round?: string | null; home_score?: number | null; away_score?: number | null }) =>
        [r.home_team_id, r.away_team_id].sort().join("-") === [h.home_team_id, h.away_team_id].sort().join("-") &&
        (r.match_date && h.match_date ? Math.abs(Date.parse(String(r.match_date)) - Date.parse(h.match_date)) <= 3 * 86400000
          : !config.league || bare(String(r.round ?? "")) === bare(h.round ?? "")
            // An undated result read from a table is the dated match held with the same home club and score.
            || ((Boolean(h.match_date) || !KNOCKOUT.test(String(r.round ?? ""))) && r.home_team_id === h.home_team_id && r.home_score === h.home_score && r.away_score === h.away_score));
      const all = [...new Map(rows.map((r) => [r.source_key as string, r])).values()];
      if (!all.length) continue;

      // The last match decides the edition: it, or the final held from another source, must involve the recorded winner, or the article is the wrong one.
      const involves = (r: Record<string, unknown>) => r.home_team_id === season.winner_team_id || r.away_team_id === season.winner_team_id;
      const dated = all.filter((r) => r.match_date);
      const last = dated.length ? [...dated].sort((a, b) => String(a.match_date).localeCompare(String(b.match_date))).at(-1)! : all.find((r) => /^finals?$/i.test(String(r.round))) ?? all.at(-1)!;
      if (!config.league && season.winner_team_id && !involves(last) && !heldRows.some(involves)) { stats.winnerMismatch++; console.log(`${slug} ${season.slug}: last match in "${used}" does not involve the recorded winner; left out`); continue; }
      const unique = all.filter((r) => !heldRows.some((h) => samePair(r, h)));
      if (!unique.length) continue;

      const stageNames = [...new Map(unique.map((r) => [slugify(r.round as string), r.round as string])).values()];
      const kindOf = (name: string) => (/group|zone|zona/i.test(name) ? "group" : config.league && /regular|matchday|fecha|jornada|^round \d+$/i.test(name) ? "league" : "knockout");
      await upsert("stages", stageNames.map((name, i) => ({ season_id: season.id, slug: slugify(name), name, kind: kindOf(name), sort_order: (config.league ? 20 : 0) + i + 1 })), "season_id,slug");
      const { data: stageRows } = process.argv.includes("--dry-run") ? { data: [] as { id: number; slug: string }[] } : await db().from("stages").select("id, slug").eq("season_id", season.id);
      for (const r of unique) r.stage_id = (stageRows ?? []).find((s) => s.slug === slugify(r.round as string))?.id ?? null;
      stats.matches += await upsert("matches", unique, "source,source_key");
      stats.editions++;
      // Scorers, for matches that have none yet. Players are matched by the article their name links to.
      if (goalsOf.size && !process.argv.includes("--dry-run")) {
        const stored = ((await db().from("matches").select("id, source_key").eq("season_id", season.id).eq("source", SOURCE).limit(2000)).data ?? []) as { id: number; source_key: string }[];
        const has = new Set<number>();
        for (let i = 0; i < stored.length; i += 150) for (const g of ((await db().from("match_goals").select("match_id").in("match_id", stored.slice(i, i + 150).map((m) => m.id)).limit(5000)).data ?? []) as { match_id: number }[]) has.add(g.match_id);
        const goalRows = stored.filter((m) => !has.has(m.id) && goalsOf.has(m.source_key)).flatMap((m) => goalsOf.get(m.source_key)!.map(({ team, g }) => ({ match_id: m.id, team_id: team, person_id: (g.title && personByArticle.get(g.title)) ?? null, player_name: g.name, minute: g.minute, added_minute: g.added, kind: g.kind })));
        for (let i = 0; i < goalRows.length; i += 500) { const { error } = await db().from("match_goals").insert(goalRows.slice(i, i + 500)); if (error) throw new Error(`match_goals: ${error.message}`); }
        stats.goals += goalRows.length; stats.goalsLinked += goalRows.filter((r) => r.person_id).length;
      }

      const dates = unique.filter((r) => r.match_date).map((r) => String(r.match_date)).sort();
      const patch: Record<string, unknown> = dates.length ? { start_date: dates[0], end_date: dates.at(-1) } : {};
      if (config.complete && unmatched === 0) patch.detail_level = "full";
      if (!config.league && season.winner_team_id && !season.runner_up_team_id) {
        const other = last.home_team_id === season.winner_team_id ? last.away_team_id : last.home_team_id;
        if (/final/i.test(String(last.round)) || stageNames.length === 1) patch.runner_up_team_id = other;
      }
      if (!process.argv.includes("--dry-run") && Object.keys(patch).length) await db().from("seasons").update(patch).eq("id", season.id);
      console.log(`${slug} ${season.slug}: ${unique.length} matches from "${used}"${unmatched ? `, ${unmatched} left out` : ""}`);
    }
  }
  return stats;
});
