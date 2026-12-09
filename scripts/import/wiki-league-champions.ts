/**
 * Champions and runners-up of leagues, read from the roll of honour on Wikipedia (CC BY-SA): the league's list
 * of champions, or the table on the league's own page. This is how seasons arrive for leagues that crown two
 * champions a year (Apertura and Clausura, each kept as a season of its own) or settle the title in play-offs,
 * where no single league table names the champion. A table is trusted only when its champions agree with the
 * ones already on record; leagues we hold nothing for are named below as read without that check.
 * Seasons not held are added with champion and runner-up; held seasons only have empty fields filled.
 * Usage: npm run import:wiki-league-champions -- [--only=liga-mx] [--dry-run]
 */
import { db, runJob, selectAll } from "./lib/db";
import { slugify } from "./lib/slug";
import { clean, itemsOf, parseTeam, wikitext } from "./lib/wikibox";
import { SECOND, WINNER, sectionsOf, tablesOf } from "./lib/wikitable";

const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(","), DRY = process.argv.includes("--dry-run");
/** Pages tried in order; `sections` keeps only tables under matching headings; `unchecked` allows a league we hold no champions for; `winner` names the champion's column where the page calls it something else; `read` marks a list checked by hand against the record books where we hold too few champions to compare. */
type League = { pages: string[]; sections?: RegExp; unchecked?: boolean; winner?: RegExp; read?: boolean; pair?: [RegExp, RegExp]; from?: number };
// `pair` names the two team columns of a table that lists both sides and marks the winner in bold (super cups); `from` is the first official edition.
const cup = (...articles: string[]): League => ({ pages: [...articles.flatMap((a) => [`List of ${a} finals`, `List of ${a} winners`]), ...articles], unchecked: true });
const fresh = (people: string, ...articles: string[]): League => ({ pages: [`List of ${people} football champions`, ...articles], unchecked: true });
const LEAGUES: Record<string, League> = {
  "liga-mx": { pages: ["List of Mexican football champions"], sections: /^Liga MX champions/i, unchecked: true },
  "categoria-primera-a": { pages: ["List of Colombian football champions", "Categoría Primera A"], unchecked: true },
  "argentine-primera-division": { pages: ["List of Argentine Primera División champions"], sections: /professional|champions|era/i },
  "chilean-primera-division": { pages: ["List of Chilean football champions", "Chilean Primera División", "Liga de Primera"] },
  "paraguayan-primera-division": { pages: ["List of Paraguayan football champions", "Paraguayan Primera División"], read: true },
  "uruguayan-primera-division": { pages: ["List of Uruguayan football champions", "Uruguayan Primera División", "Liga AUF Uruguaya"] },
  "peruvian-primera-division": { pages: ["List of Peruvian football champions"] },
  "ecuadorian-serie-a": { pages: ["List of Ecuadorian football champions", "Ecuadorian Serie A", "LigaPro Serie A"] },
  botola: { pages: ["List of Moroccan football champions"], sections: /FRMF|GNF|LNFP/ },
  mls: { pages: ["List of MLS Cup finals", "MLS Cup"] },
  // Leagues added without any season: read without the check against the record.
  "bolivian-primera-division": fresh("Bolivian", "FBF División Profesional", "Bolivian Primera División"),
  "venezuelan-primera-division": { ...fresh("Venezuelan", "Liga FUTVE", "Venezuelan Primera División"), sections: /^List of champions/i },
  "costa-rican-primera-division": fresh("Costa Rican", "Liga FPD"),
  "honduran-liga-nacional": fresh("Honduran", "Honduran Liga Nacional", "Liga Nacional de Fútbol Profesional de Honduras"),
  "guatemalan-liga-nacional": fresh("Guatemalan", "Liga Nacional de Fútbol de Guatemala", "Liga Guate"),
  "salvadoran-primera-division": fresh("Salvadoran", "Primera División de Fútbol de El Salvador", "Salvadoran Primera División"),
  "liga-panamena": fresh("Panamanian", "Liga Panameña de Fútbol"),
  "canadian-premier-league": fresh("Canadian", "Canadian Premier League", "Canadian Premier League Finals"),
  "jamaica-premier-league": fresh("Jamaican", "Jamaica Premier League", "National Premier League"),
  "a-league-men": { pages: ["List of Australian men's soccer champions"], sections: /A-League Men \(2005/i, unchecked: true },
  "indian-super-league": { pages: ["List of Indian Super League finals", "ISL Cup", "Indian Super League"], unchecked: true },
  "liga-1-indonesia": { ...fresh("Indonesian", "Liga 1 (Indonesia)", "Super League (Indonesia)"), sections: /^Professional era/i },
  "malaysia-super-league": fresh("Malaysian", "Malaysia Super League"),
  "v-league-1": fresh("Vietnamese", "V.League 1"),
  "iraq-stars-league": fresh("Iraqi", "Iraq Stars League"),
  "jordanian-pro-league": fresh("Jordanian", "Jordanian Pro League"),
  "kuwait-premier-league": fresh("Kuwaiti", "Kuwait Premier League", "Kuwaiti Premier League"),
  "nigeria-premier-football-league": fresh("Nigerian", "Nigeria Premier Football League"),
  "ghana-premier-league": fresh("Ghanaian", "Ghana Premier League"),
  "ivorian-ligue-1": fresh("Ivorian", "Ligue 1 (Ivory Coast)"),
  "elite-one": fresh("Cameroonian", "Elite One"),
  "senegal-ligue-1": fresh("Senegalese", "Ligue 1 (Senegal)", "Senegal Premier League"),
  linafoot: fresh("Congolese", "Linafoot"),
  girabola: { pages: ["Girabola"], sections: /^Since independence/i, winner: /^club$/, unchecked: true },
  "zambia-super-league": fresh("Zambian", "Zambia Super League"),
  "tanzanian-premier-league": fresh("Tanzanian", "Tanzanian Premier League"),
  "kenyan-premier-league": fresh("Kenyan", "Kenyan Premier League"),
  "sudan-premier-league": fresh("Sudanese", "Sudan Premier League"),
  "andorran-primera-divisio": fresh("Andorran", "Primera Divisió"),
  "gibraltar-football-league": fresh("Gibraltarian", "Gibraltar Football League", "Gibraltar Premier Division"),
  "campionato-sammarinese": fresh("Sammarinese", "Campionato Sammarinese di Calcio"),
  "bahraini-premier-league": fresh("Bahraini", "Bahraini Premier League"),
  "oman-professional-league": fresh("Omani", "Oman Professional League"),
  "lebanese-premier-league": fresh("Lebanese", "Lebanese Premier League"),
  "syrian-premier-league": fresh("Syrian", "Syrian Premier League"),
  "hong-kong-premier-league": fresh("Hong Kong", "Hong Kong Premier League", "Hong Kong First Division League"),
  "singapore-premier-league": fresh("Singaporean", "Singapore Premier League"),
  "philippines-football-league": fresh("Philippine", "Philippines Football League"),
  "bangladesh-football-league": fresh("Bangladeshi", "Bangladesh Football League", "Bangladesh Premier League (football)"),
  "myanmar-national-league": fresh("Burmese", "Myanmar National League"),
  "cambodian-premier-league": fresh("Cambodian", "Cambodian Premier League"),
  "tajikistan-higher-league": fresh("Tajik", "Tajikistan Higher League"),
  "kyrgyz-premier-league": fresh("Kyrgyz", "Kyrgyz Premier League"),
  "yokary-liga": fresh("Turkmen", "Ýokary Liga"),
  "west-bank-premier-league": fresh("Palestinian", "West Bank Premier League"),
  "yemeni-league": fresh("Yemeni", "Yemeni League"),
  "dhivehi-premier-league": fresh("Maldivian", "Dhivehi Premier League", "Dhivehi League"),
  "dpr-korea-premier-league": fresh("North Korean", "DPR Korea Premier Football League"),
  "taiwan-football-premier-league": fresh("Taiwanese", "Taiwan Football Premier League", "Chinese Taipei National Football League"),
  "mongolian-premier-league": fresh("Mongolian", "Mongolian Premier League"),
  "new-zealand-national-league": fresh("New Zealand", "New Zealand National League", "New Zealand Football Championship"),
  "fiji-premier-league": fresh("Fijian", "Fiji Premier League", "National Football League (Fiji)"),
  "tt-premier-football-league": fresh("Trinidad and Tobago", "TT Premier Football League", "TT Pro League"),
  "ligue-haitienne": fresh("Haitian", "Ligue Haïtienne"),
  "liga-primera-de-nicaragua": fresh("Nicaraguan", "Liga Primera de Nicaragua", "Nicaraguan Primera División"),
  "liga-dominicana-de-futbol": fresh("Dominican", "Liga Dominicana de Fútbol"),
  "cuban-campeonato-nacional": fresh("Cuban", "Campeonato Nacional de Fútbol de Cuba"),
  "suriname-major-league": fresh("Surinamese", "Suriname Major League", "SVB Eerste Divisie", "SVB Topklasse"),
  "ethiopian-premier-league": fresh("Ethiopian", "Ethiopian Premier League"),
  "uganda-premier-league": fresh("Ugandan", "Uganda Premier League"),
  "zimbabwe-premier-soccer-league": fresh("Zimbabwean", "Zimbabwe Premier Soccer League"),
  "mocambola": fresh("Mozambican", "Moçambola"),
  "malian-premiere-division": fresh("Malian", "Malian Première Division"),
  "burkinabe-premier-league": fresh("Burkinabé", "Burkinabé Premier League"),
  "guinee-championnat-national": fresh("Guinean", "Guinée Championnat National"),
  "libyan-premier-league": fresh("Libyan", "Libyan Premier League"),
  "togolese-championnat-national": fresh("Togolese", "Togolese Championnat National"),
  "benin-premier-league": fresh("Beninese", "Benin Premier League"),
  "gabon-championnat-national-d1": fresh("Gabonese", "Gabon Championnat National D1"),
  "congo-ligue-1": fresh("Congolese", "Congo Ligue 1", "Congo Premier League"),
  "rwanda-premier-league": fresh("Rwandan", "Rwanda Premier League"),
  "botswana-premier-league": fresh("Botswana", "Botswana Premier League"),
  "namibia-premiership": fresh("Namibian", "Namibia Premiership", "Namibia Premier League", "Namibia Premier Football League"),
  "super-league-of-malawi": fresh("Malawian", "Super League of Malawi"),
  "ligue-1-mauritania": fresh("Mauritanian", "Ligue 1 Mauritania", "Super D1"),
  "niger-premier-league": fresh("Nigerien", "Niger Premier League", "Super Ligue (Niger)"),
  "sierra-leone-premier-league": fresh("Sierra Leonean", "Sierra Leone National Premier League"),
  "liberian-first-division": fresh("Liberian", "Liberian First Division", "LFA First Division"),
  "gfa-league-first-division": fresh("Gambian", "GFA League First Division"),
  "burundi-ligue-a": fresh("Burundian", "Burundi Ligue A", "Burundi Premier League"),
  "lesotho-premier-league": fresh("Lesotho", "Lesotho Premier League"),
  "premier-league-of-eswatini": fresh("Eswatini", "Premier League of Eswatini", "Swazi Premier League"),
  "mauritian-premier-league": fresh("Mauritian", "Mauritian Premier League", "Mauritian League"),
  "malagasy-pro-league": fresh("Malagasy", "Malagasy Pro League", "THB Champions League"),
  "cape-verdean-football-championship": fresh("Cape Verdean", "Cape Verdean Football Championship"),
  // National cups: the same reading, of the table of finals.
  "croatian-cup": cup("Croatian Football Cup"),
  "irish-cup": cup("Irish Cup"),
  "welsh-cup": cup("Welsh Cup"),
  "icelandic-cup": cup("Icelandic Men's Football Cup", "Icelandic Cup"),
  "belarusian-cup": cup("Belarusian Cup"),
  "kazakhstan-cup": cup("Kazakhstan Cup"),
  "bosnian-cup": { ...cup("Bosnia and Herzegovina Football Cup", "Bosnian Cup"), sections: /^Football Cup finals/i },
  "macedonian-cup": { ...cup("Macedonian Football Cup"), sections: /^Winners/i },
  "albanian-cup": cup("Albanian Cup", "Kupa e Shqipërisë"),
  "georgian-cup": cup("Georgian Cup"),
  "armenian-cup": cup("Armenian Cup"),
  "azerbaijan-cup": cup("Azerbaijan Cup"),
  "latvian-cup": cup("Latvian Football Cup", "Latvian Cup"),
  "lithuanian-cup": cup("Lithuanian Football Cup", "Lithuanian Cup"),
  "estonian-cup": { ...cup("Estonian Cup"), sections: /^Finals/i },
  "luxembourg-cup": cup("Luxembourg Cup"),
  "maltese-fa-trophy": cup("Maltese FA Trophy"),
  "moldovan-cup": cup("Moldovan Cup"),
  "montenegrin-cup": cup("Montenegrin Cup"),
  "kosovar-cup": cup("Kosovar Cup"),
  "faroe-islands-cup": cup("Faroe Islands Cup"),
  "egypt-cup": cup("Egypt Cup"),
  "nedbank-cup": cup("Nedbank Cup"),
  "moroccan-throne-cup": { ...cup("Moroccan Throne Cup"), sections: /Royal Moroccan/i },
  "tunisian-cup": cup("Tunisian Cup"),
  "algerian-cup": cup("Algerian Cup"),
  "nigeria-fa-cup": cup("Nigeria Federation Cup", "Nigerian FA Cup", "Nigeria FA Cup"),
  "ghana-fa-cup": cup("Ghana FA Cup", "Ghanaian FA Cup"),
  "coupe-de-cote-divoire": cup("Coupe de Côte d'Ivoire", "Côte d'Ivoire Cup"),
  "cameroonian-cup": cup("Cameroonian Cup"),
  "emir-of-qatar-cup": cup("Emir of Qatar Cup", "Amir Cup (Qatar)"),
  "uae-presidents-cup": cup("UAE President's Cup"),
  "hazfi-cup": { ...cup("Hazfi Cup"), sections: /^Finals/i },
  "thai-fa-cup": cup("Thai FA Cup"),
  "uzbekistan-cup": cup("Uzbekistan Cup"),
  "malaysia-fa-cup": cup("Malaysia FA Cup"),
  "australia-cup": cup("Australia Cup"),
  "iraq-fa-cup": cup("Iraq FA Cup"),
  "jordan-fa-cup": cup("Jordan FA Cup"),
  "kuwait-emir-cup": cup("Kuwait Emir Cup"),
  "vietnamese-cup": { ...cup("Vietnamese Cup", "Vietnamese National Cup"), sections: /^Winners/i },
  "copa-argentina": cup("Copa Argentina"),
  "copa-chile": cup("Copa Chile"),
  "copa-colombia": cup("Copa Colombia"),
  "copa-venezuela": cup("Copa Venezuela"),
  "copa-paraguay": cup("Copa Paraguay"),
  "canadian-championship": cup("Canadian Championship"),
  // Continental cups and national super cups, new to the site.
  "copa-sudamericana": cup("Copa Sudamericana"),
  "recopa-sudamericana": cup("Recopa Sudamericana"),
  "dfl-supercup": { ...cup("DFL-Supercup"), sections: /^Matches/, pair: [/champions$/, /winners$/] },
  "supertaca-candido-de-oliveira": { ...cup("Supertaça Cândido de Oliveira"), sections: /^Performance/, from: 1979 },
  "johan-cruyff-shield": cup("Johan Cruyff Shield"),
  "supercopa-do-brasil": cup("Supercopa do Brasil"),
  "campeon-de-campeones": { ...cup("Campeón de Campeones"), sections: /^Results/, pair: [/^(league|apertura) champion/, /^(cup|clausura) champion/] },
  "supercopa-argentina": cup("Supercopa Argentina"),
  // Cups we already hold: only read where the winners on record agree with the table.
  "austrian-cup": { ...cup("Austrian Cup"), unchecked: false },
  "swiss-cup": { ...cup("Swiss Cup"), unchecked: false },
  "ukrainian-cup": { ...cup("Ukrainian Cup"), unchecked: false },
  "danish-cup": { ...cup("Danish Cup"), unchecked: false },
  "svenska-cupen": { ...cup("Svenska Cupen"), unchecked: false },
  "norwegian-cup": { ...cup("Norwegian Football Cup"), unchecked: false },
  "russian-cup": { ...cup("Russian Cup", "Russian Cup (football)"), unchecked: false },
  "polish-cup": { ...cup("Polish Cup"), unchecked: false },
  "czech-cup": { ...cup("Czech Cup"), unchecked: false },
  "cupa-romaniei": { ...cup("Cupa României"), unchecked: false },
  "serbian-cup": { ...cup("Serbian Cup"), unchecked: false },
  "emperors-cup": { ...cup("Emperor's Cup"), unchecked: false },
  "korea-cup": { ...cup("Korea Cup", "Korean FA Cup"), unchecked: false },
  "kings-cup-saudi": { ...cup("King's Cup (Saudi Arabia)", "King Cup"), unchecked: false },
  "chinese-fa-cup": { ...cup("Chinese FA Cup"), unchecked: false },
  "bulgarian-cup": { ...cup("Bulgarian Cup"), unchecked: false },
  "magyar-kupa": { ...cup("Magyar Kupa"), unchecked: false },
  "israel-state-cup": { ...cup("Israel State Cup"), unchecked: false },
  "cypriot-cup": { ...cup("Cypriot Cup"), unchecked: false },
  "finnish-cup": { ...cup("Finnish Cup"), unchecked: false },
  "fai-cup": { ...cup("FAI Cup"), unchecked: false },
  "slovak-cup": { ...cup("Slovak Cup"), unchecked: false },
  "slovenian-cup": { ...cup("Slovenian Football Cup", "Slovenian Cup"), unchecked: false },
  "us-open-cup": { ...cup("U.S. Open Cup", "Lamar Hunt U.S. Open Cup"), unchecked: false },
  "copa-mx": { ...cup("Copa MX"), unchecked: false },
  "scottish-cup": { ...cup("Scottish Cup"), unchecked: false },
  "scottish-league-cup": { ...cup("Scottish League Cup"), unchecked: false },
  "belgian-cup": { ...cup("Belgian Cup"), unchecked: false },
  "turkish-cup": { ...cup("Turkish Cup"), unchecked: false },
  "greek-cup": { ...cup("Greek Football Cup", "Greek Cup"), unchecked: false },
  "taca-de-portugal": { ...cup("Taça de Portugal"), unchecked: false },
  "copa-do-brasil": { ...cup("Copa do Brasil"), unchecked: false },
  "knvb-cup": { ...cup("KNVB Cup"), unchecked: false },
  "dfb-pokal": { ...cup("DFB-Pokal"), unchecked: false },
  "coupe-de-france": { ...cup("Coupe de France"), unchecked: false },
  "coppa-italia": { ...cup("Coppa Italia"), unchecked: false },
  "copa-del-rey": { ...cup("Copa del Rey"), unchecked: false },
  "fa-cup": { ...cup("FA Cup"), unchecked: false },
  "efl-cup": { ...cup("EFL Cup", "Football League Cup"), unchecked: false },
};
const TAGS: [RegExp, string][] = [[/\bape(rtura)?\b/i, "Apertura"], [/\bcla(usura)?\b/i, "Clausura"], [/\binv(ierno)?\b/i, "Invierno"], [/\bver(ano)?\b/i, "Verano"], [/\bfinalizaci[oó]n\b/i, "Finalización"],
  [/\bmetropolitano\b/i, "Metropolitano"], [/\bnacional\b/i, "Nacional"], [/\binicial\b/i, "Inicial"], [/\btransici[oó]n\b/i, "Transición"], [/\bfinal\b/i, "Final"], [/\d\s+A\b/, "Apertura"], [/\d\s+C\b/, "Clausura"], [/\d\s*[–-]\s*II\b|\bII\b/, "II"], [/\d\s*[–-]\s*I\b|\bI\b/, "I"]];
type Club = { title: string | null; label: string };
/** A club as written in a roll of honour, without the running count of titles after its name: "ASEC Mimosas (3)". */
const club = (raw: string): Club => { const c = parseTeam(raw); return { title: c.title, label: c.label.replace(/\s*\(\d+\)\s*$/, "").trim() }; };
type Entry = { raw: string; slug: string; label: string; start: number; end: number; winner: Club; second: Club; third: Club | null };
/** The season a row is for, from its season cell: "1943–44", "2005", "Ape–2005", "2005–II", "1967 Metropolitano". */
function seasonOf(raw: string, row: string[]): Pick<Entry, "slug" | "label" | "start" | "end"> | null {
  // The tournament may sit in a column of its own, next to the year: a cell holding nothing but its name.
  const apart = row.map((c) => clean(c).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^}]*\}\}/g, "").trim()).find((c) => /^(torneo )?(apertura|clausura|finalizaci[oó]n|invierno|verano|inicial|final|transici[oó]n|metropolitano|nacional|I|II)$/i.test(c));
  const text = (apart && !TAGS.some(([re]) => re.test(clean(raw))) ? `${clean(raw)} ${apart}` : clean(raw)).replace(/\{\{(?:nowrap|sort|sortname|hs)\|(?:[^|}]*\|)?([^}]*)\}\}/gi, "$1").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^}]*\}\}/g, "").replace(/<[^>]+>/g, " ");
  const m = text.match(/((?:18|19|20)\d\d)(?:\s*[–\/-]\s*(\d{4}|\d{2})(?!\d))?/);
  if (!m) return null;
  const start = Number(m[1]), tag = TAGS.find(([re]) => re.test(text))?.[1];
  const end = m[2] ? (m[2].length === 4 ? Number(m[2]) : Math.floor(start / 100) * 100 + Number(m[2]) + (Number(m[2]) < start % 100 ? 100 : 0)) : start;
  if (end < start || end > start + 1) return null;
  const base = end === start ? String(start) : `${start}-${String(end % 100).padStart(2, "0")}`, name = end === start ? String(start) : `${start}/${String(end % 100).padStart(2, "0")}`;
  return tag ? { slug: `${base}-${slugify(tag)}`, label: `${tag} ${name}`, start, end } : { slug: base, label: name, start, end };
}

runJob("wiki-league-champions", "wikipedia", async () => {
  const stats = { leagues: 0, noTable: 0, distrusted: 0, added: 0, winners: 0, runnersUp: 0, unread: 0, clubsCreated: 0 };
  const teams = await selectAll<{ id: number; kind: string; slug: string; wikidata_id: string | null }>("teams", "id, kind, slug, wikidata_id");
  const byItem = new Map(teams.filter((t) => t.kind === "club" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));
  const slugs = new Set(teams.filter((t) => t.kind === "club").map((t) => t.slug));
  for (const [slug, league] of Object.entries(LEAGUES)) {
    if (ONLY && !ONLY.includes(slug)) continue;
    const { data: competition } = await db().from("competitions").select("id, country_id, kind").eq("slug", slug).single();
    if (!competition) { console.log(`${slug}: no such competition`); continue; }
    const { data } = await db().from("seasons").select("id, slug, start_year, end_year, winner_team_id, runner_up_team_id, third_team_id").eq("competition_id", competition.id);
    const held = new Map((data ?? []).map((s) => [s.slug as string, s]));
    // The same edition may be on record under another year ("1930" for "1929-30"): same club, same year, is the same cup.
    const wonIn = new Set((data ?? []).flatMap((s) => [`${s.start_year}|${s.winner_team_id}`, `${s.end_year}|${s.winner_team_id}`]));
    stats.leagues++;
    let entries: Entry[] = [], from = "";
    for (const page of league.pages) {
      const text = await wikitext(page);
      if (!text) continue;
      const read: Entry[] = [];
      const winnerColumn = league.pair?.[0] ?? league.winner ?? WINNER;
      for (const t of tablesOf(text, winnerColumn)) {
        if ((league.sections && !league.sections.test(t.section)) || /by club|performance|half-year|short tournament|unofficial/i.test(t.section) || (!league.winner && !league.pair && t.head.some((h) => /^(rank|club|team)\b/.test(h)))) continue;
        const w = t.head.findIndex((h) => winnerColumn.test(h)), r = t.head.findIndex((h) => (league.pair?.[1] ?? SECOND).test(h)), third = t.head.findIndex((h) => /^(third|3rd)\b/.test(h));
        let y = t.head.findIndex((h) => /^(seasons?|years?|année)/.test(h));
        if (y < 0) y = Math.max(0, t.head.findIndex((h) => /^(edition|ed\.?|tournament|championship)\b/.test(h)));
        if (DRY) console.log(`  [${page}] section "${t.section}": ${t.rows.length} rows; columns ${t.head.join(" | ").slice(0, 110)}`);
        for (const row of t.rows) {
          if (row.length <= Math.max(w, r)) continue;
          const season = seasonOf(row[y] ?? "", competition.kind === "cup" ? [] : row.filter((_, i) => i !== w && i !== r && i !== third)); // a club may be called "Nacional", and a cup final is played at an "Estadio Nacional"
          if (!season || season.start < (league.from ?? 0)) continue;
          if (league.pair) {
            // Both sides are listed; the winner is the one in bold.
            const bold = (cell: string) => /'''/.test(cell);
            const first = bold(row[w]) && !bold(row[r]), second = bold(row[r]) && !bold(row[w]);
            if (first === second) continue;
            const [a, b] = first ? [row[w], row[r]] : [row[r], row[w]];
            read.push({ raw: row.slice(0, 4).join(" ¦ ").slice(0, 90), ...season, winner: club(clean(a)), second: club(clean(b)), third: null });
            continue;
          }
          read.push({ raw: row.slice(0, 3).join(" ¦ ").slice(0, 90), ...season, winner: club(clean(row[w])), second: r >= 0 ? club(clean(row[r])) : { title: null, label: "" }, third: third >= 0 && row[third] ? club(clean(row[third])) : null });
        }
      }
      // Some pages give the roll of honour as a plain list instead: "*1972: [[Mighty Jets]]".
      if (read.length < 5) {
        const sectionAt = sectionsOf(text);
        for (const line of text.matchAll(/^\*+\s*('*\[\[[^\]]*\]\]'*|[\d–\/-]+)\s*[:–—]\s*(\S.*)$/gm)) {
          const section = sectionAt(line.index!);
          if ((league.sections && !league.sections.test(section)) || !/champion|winner|season|title|roll of hono|independence|history/i.test(section) || /by club|by team|performance|before independence|scorer/i.test(section)) continue;
          const season = seasonOf(line[1], []);
          if (season) read.push({ raw: line[0].slice(0, 90), ...season, winner: club(clean(line[2])), second: { title: null, label: "" }, third: null });
        }
        if (DRY && read.length) console.log(`  [${page}] plain list: ${read.length} lines`);
      }
      // Or only as a table of clubs with the seasons each one won: turn it round.
      if (read.length < 5) {
        for (const t of tablesOf(text, /^(club|team)\b/)) {
          const c = t.head.findIndex((h) => /^(club|team)\b/.test(h)), won = t.head.findIndex((h) => /^(winning (seasons|years)|(seasons|years?\(?s?\)?) won|championship (seasons|years))/.test(h)), lost = t.head.findIndex((h) => /^runners?-up (seasons|years)/.test(h));
          if (c < 0 || won < 0 || (league.sections && !league.sections.test(t.section))) continue;
          const byYear = new Map<string, Entry>();
          for (const row of t.rows) {
            const team = club(clean(row[c] ?? ""));
            if (!team.label) continue;
            const pieces = (cellText: string) => clean(cellText).replace(/\{\{nowrap\|([^}]*)\}\}/gi, "$1").split(/,|<br\s*\/?>/).map((x) => seasonOf(x, [])).filter((x): x is NonNullable<typeof x> => Boolean(x));
            for (const season of pieces(row[won] ?? "")) byYear.set(season.slug, { raw: `${team.label}: ${season.label}`, ...season, winner: team, second: byYear.get(season.slug)?.second ?? { title: null, label: "" }, third: null });
            if (lost >= 0) for (const season of pieces(row[lost] ?? "")) { const e = byYear.get(season.slug); if (e) e.second = team; else byYear.set(season.slug, { raw: "", ...season, winner: { title: null, label: "" }, second: team, third: null }); }
          }
          read.push(...[...byYear.values()].filter((e) => e.winner.label));
          if (DRY && byYear.size) console.log(`  [${page}] table of clubs under "${t.section}": ${byYear.size} seasons`);
        }
      }
      if (league.from) read.splice(0, read.length, ...read.filter((e) => e.start >= league.from!));
      if (read.length > entries.length) { entries = read; from = page; }
      if (entries.length >= 10) break;
    }
    if (entries.length < 5) { stats.noTable++; console.log(`${slug}: no roll of honour found`); continue; }
    // A club is linked the first time it appears and written plainly after that: give the plain names their article.
    const clubs = entries.flatMap((e) => [e.winner, e.second, ...(e.third ? [e.third] : [])]);
    const linked = new Map(clubs.filter((c) => c.title).map((c) => [c.label, c.title]));
    for (const c of clubs) if (!c.title && linked.has(c.label)) c.title = linked.get(c.label)!;
    const items = await itemsOf([...new Set(clubs.map((c) => c.title).filter((t): t is string => Boolean(t)))]);
    const q = (c: Club | null) => (c?.title ? items.get(c.title) : undefined);
    let agree = 0, differ = 0;
    for (const e of entries) {
      const season = held.get(e.slug), item = q(e.winner);
      if (!season?.winner_team_id || !item) continue;
      if (byItem.get(item) === season.winner_team_id) agree++; else differ++;
    }
    if (!(league.unchecked && agree + differ === 0) && !(league.read && differ === 0) && (agree < 5 || differ > agree * 0.15)) {
      stats.distrusted++; console.log(`${slug}: table on "${from}" not trusted (${agree} champions agree, ${differ} differ)`);
      if (!DRY) continue; // a dry run still shows what the table says
    }
    const seen = new Map<string, number>();
    // A cup final played over two legs, or replayed, fills two rows with the same two clubs: that is one final.
    const once = new Set<string>();
    const rows = competition.kind !== "cup" ? entries : entries.filter((e) => { if (e.winner.title && e.winner.title === e.second.title) return false; /* "won 3–1 on aggregate" across the row */ const k = `${e.slug}|${e.winner.title ?? e.winner.label}|${e.second.title ?? e.second.label}`; return once.has(k) ? false : Boolean(once.add(k)); });
    for (const e of rows) seen.set(e.slug, (seen.get(e.slug) ?? 0) + 1);
    const ensure = async (team: Club, item: string): Promise<number | null> => {
      const known = byItem.get(item);
      if (known) return known;
      if (DRY) return -1;
      let teamSlug = slugify(team.label);
      if (!teamSlug || slugs.has(teamSlug)) teamSlug = `${teamSlug || "club"}-${item.toLowerCase()}`;
      const { data: made, error } = await db().from("teams").insert({ kind: "club", slug: teamSlug, name: team.label, official_name: team.title, country_id: competition.country_id, detail_level: "basic", gradable: false, wikidata_id: item, source: "wikipedia" }).select("id").single();
      if (error) {
        const { data: there } = await db().from("teams").select("id, kind").eq("wikidata_id", item).maybeSingle();
        if (there?.kind === "club") { byItem.set(item, there.id as number); return there.id as number; }
        console.log(`${slug}: ${team.label} could not be added (${error.message})`); return null;
      }
      byItem.set(item, made.id as number); slugs.add(teamSlug); stats.clubsCreated++;
      return made.id as number;
    };
    let added = 0, winners = 0, seconds = 0;
    for (const e of rows) {
      if (seen.get(e.slug) !== 1) { if (DRY) console.log(`  = ${e.slug} listed more than once: ${e.raw}`); continue; } // shared titles and seasons listed in two tables are left alone
      const wq = q(e.winner), rq = q(e.second), tq = q(e.third);
      if (e.winner.title && e.winner.title === e.second.title) continue; // a note across the whole row ("not held"), not a result
      if (!wq) { stats.unread++; if (DRY) console.log(`  ${e.slug}: champion not read (${e.winner.label.slice(0, 40)})`); continue; }
      const season = held.get(e.slug);
      if (!season) {
        const known = byItem.get(wq);
        if (competition.kind === "cup" && known && (wonIn.has(`${e.start}|${known}`) || wonIn.has(`${e.end}|${known}`))) { if (DRY) console.log(`  ~ ${e.label}: on record under another year`); continue; }
        const winner = await ensure(e.winner, wq);
        if (!winner) continue;
        const second = rq && rq !== wq ? await ensure(e.second, rq) : null, thirdId = tq && tq !== wq && tq !== rq ? await ensure(e.third!, tq) : null;
        if (DRY) console.log(`  + ${e.label}: ${e.winner.label} / ${e.second.label}`);
        else {
          const { error } = await db().from("seasons").insert({ competition_id: competition.id, slug: e.slug, label: e.label, start_year: e.start, end_year: e.end, is_current: false, format: competition.kind === "cup" ? "knockout" : "league", detail_level: "summary", winner_team_id: winner, runner_up_team_id: second, third_team_id: thirdId, source: "wikipedia" });
          if (error) throw new Error(`season ${slug} ${e.slug}: ${error.message}`);
        }
        added++; if (second) seconds++;
        continue;
      }
      if (season.winner_team_id && byItem.get(wq) !== season.winner_team_id) continue;
      const patch: Record<string, number> = {};
      if (!season.winner_team_id) { const id = await ensure(e.winner, wq); if (!id) continue; patch.winner_team_id = id; winners++; }
      if (!season.runner_up_team_id && rq && rq !== wq) { const id = await ensure(e.second, rq); if (id) { patch.runner_up_team_id = id; seconds++; } }
      if (!season.third_team_id && tq && tq !== wq && tq !== rq) { const id = await ensure(e.third!, tq); if (id) patch.third_team_id = id; }
      if (Object.keys(patch).length && !DRY) { const { error } = await db().from("seasons").update(patch).eq("id", season.id); if (error) throw new Error(error.message); }
    }
    stats.added += added; stats.winners += winners; stats.runnersUp += seconds;
    console.log(`${slug}: "${from}" (${entries.length} rows; ${agree} agree, ${differ} differ) → ${added} seasons added, ${winners} champions and ${seconds} runners-up filled`);
  }
  return stats;
});
