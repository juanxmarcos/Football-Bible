/**
 * Imports the roll of honour of cups and tournaments from Wikidata (CC0): every edition with its winner,
 * and the runner-up where the final is recorded. Competitions that do not exist yet are created.
 * These are "summary" competitions: winners and finalists only, no match data.
 * Usage: npm run import:history [-- --only=fa-cup]
 */
import { upsertClubs } from "./lib/clubs";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";

type Entry = {
  slug: string; label: string; name?: string; es: { name: string; slug: string };
  kind: "cup" | "international"; teamKind: "club" | "national"; /** Other Wikidata items whose editions belong to this competition (an earlier name, e.g. the UEFA Cup). */ also?: string[]; country?: string; confederation?: string; founded?: number; order: number; format: string; formatEs: string;
};

const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];
const CUP = "Knockout competition decided by a final.";
const CUP_ES = "Competición eliminatoria que se decide en una final.";
/** `label` is the competition's English name on Wikidata, used to find it. */
const COMPETITIONS: Entry[] = [
  { slug: "fa-cup", label: "FA Cup", es: { name: "FA Cup", slug: "fa-cup" }, kind: "cup", teamKind: "club", country: "england", confederation: "UEFA", founded: 1871, order: 110, format: CUP, formatEs: CUP_ES },
  { slug: "efl-cup", label: "EFL Cup", es: { name: "Copa de la Liga inglesa", slug: "copa-de-la-liga-inglesa" }, kind: "cup", teamKind: "club", country: "england", confederation: "UEFA", founded: 1960, order: 112, format: CUP, formatEs: CUP_ES },
  { slug: "copa-del-rey", label: "Copa del Rey", es: { name: "Copa del Rey", slug: "copa-del-rey" }, kind: "cup", teamKind: "club", country: "spain", confederation: "UEFA", founded: 1903, order: 114, format: CUP, formatEs: CUP_ES },
  { slug: "coppa-italia", label: "Coppa Italia", es: { name: "Copa Italia", slug: "copa-italia" }, kind: "cup", teamKind: "club", country: "italy", confederation: "UEFA", founded: 1922, order: 116, format: CUP, formatEs: CUP_ES },
  { slug: "dfb-pokal", label: "DFB-Pokal", es: { name: "Copa de Alemania", slug: "copa-de-alemania" }, kind: "cup", teamKind: "club", country: "germany", confederation: "UEFA", founded: 1935, order: 118, format: CUP, formatEs: CUP_ES },
  { slug: "coupe-de-france", label: "Coupe de France", es: { name: "Copa de Francia", slug: "copa-de-francia" }, kind: "cup", teamKind: "club", country: "france", confederation: "UEFA", founded: 1917, order: 120, format: CUP, formatEs: CUP_ES },
  { slug: "taca-de-portugal", label: "Taça de Portugal", es: { name: "Copa de Portugal", slug: "copa-de-portugal" }, kind: "cup", teamKind: "club", country: "portugal", confederation: "UEFA", founded: 1938, order: 122, format: CUP, formatEs: CUP_ES },
  { slug: "knvb-cup", label: "KNVB Cup", es: { name: "Copa de los Países Bajos", slug: "copa-de-los-paises-bajos" }, kind: "cup", teamKind: "club", country: "netherlands", confederation: "UEFA", founded: 1898, order: 124, format: CUP, formatEs: CUP_ES },
  { slug: "scottish-cup", label: "Scottish Cup", es: { name: "Copa de Escocia", slug: "copa-de-escocia" }, kind: "cup", teamKind: "club", country: "scotland", confederation: "UEFA", founded: 1873, order: 130, format: CUP, formatEs: CUP_ES },
  { slug: "scottish-league-cup", label: "Scottish League Cup", es: { name: "Copa de la Liga de Escocia", slug: "copa-de-la-liga-de-escocia" }, kind: "cup", teamKind: "club", country: "scotland", confederation: "UEFA", founded: 1946, order: 131, format: CUP, formatEs: CUP_ES },
  { slug: "belgian-cup", label: "Belgian Cup", es: { name: "Copa de Bélgica", slug: "copa-de-belgica" }, kind: "cup", teamKind: "club", country: "belgium", confederation: "UEFA", founded: 1911, order: 132, format: CUP, formatEs: CUP_ES },
  { slug: "turkish-cup", label: "Turkish Cup", es: { name: "Copa de Turquía", slug: "copa-de-turquia" }, kind: "cup", teamKind: "club", country: "turkey", confederation: "UEFA", founded: 1962, order: 133, format: CUP, formatEs: CUP_ES },
  { slug: "greek-cup", label: "Greek Football Cup", name: "Greek Cup", es: { name: "Copa de Grecia", slug: "copa-de-grecia" }, kind: "cup", teamKind: "club", country: "greece", confederation: "UEFA", founded: 1931, order: 134, format: CUP, formatEs: CUP_ES },
  { slug: "austrian-cup", label: "Austrian Cup", es: { name: "Copa de Austria", slug: "copa-de-austria" }, kind: "cup", teamKind: "club", country: "austria", confederation: "UEFA", founded: 1919, order: 140, format: CUP, formatEs: CUP_ES },
  { slug: "swiss-cup", label: "Swiss Cup", es: { name: "Copa de Suiza", slug: "copa-de-suiza" }, kind: "cup", teamKind: "club", country: "switzerland", confederation: "UEFA", founded: 1925, order: 141, format: CUP, formatEs: CUP_ES },
  { slug: "ukrainian-cup", label: "Ukrainian Cup", es: { name: "Copa de Ucrania", slug: "copa-de-ucrania" }, kind: "cup", teamKind: "club", country: "ukraine", confederation: "UEFA", founded: 1992, order: 142, format: CUP, formatEs: CUP_ES },
  { slug: "danish-cup", label: "Danish Cup", es: { name: "Copa de Dinamarca", slug: "copa-de-dinamarca" }, kind: "cup", teamKind: "club", country: "denmark", confederation: "UEFA", founded: 1954, order: 143, format: CUP, formatEs: CUP_ES },
  { slug: "svenska-cupen", label: "Svenska Cupen", es: { name: "Copa de Suecia", slug: "copa-de-suecia" }, kind: "cup", teamKind: "club", country: "sweden", confederation: "UEFA", founded: 1941, order: 144, format: CUP, formatEs: CUP_ES },
  { slug: "norwegian-cup", label: "Norwegian Football Cup", name: "Norwegian Cup", es: { name: "Copa de Noruega", slug: "copa-de-noruega" }, kind: "cup", teamKind: "club", country: "norway", confederation: "UEFA", founded: 1902, order: 145, format: CUP, formatEs: CUP_ES },
  { slug: "russian-cup", label: "Russian Cup", es: { name: "Copa de Rusia", slug: "copa-de-rusia" }, kind: "cup", teamKind: "club", country: "russia", confederation: "UEFA", founded: 1992, order: 146, format: CUP, formatEs: CUP_ES },
  { slug: "polish-cup", label: "Polish Cup", es: { name: "Copa de Polonia", slug: "copa-de-polonia" }, kind: "cup", teamKind: "club", country: "poland", confederation: "UEFA", founded: 1925, order: 147, format: CUP, formatEs: CUP_ES },
  { slug: "czech-cup", label: "Czech Cup", es: { name: "Copa de la República Checa", slug: "copa-de-la-republica-checa" }, kind: "cup", teamKind: "club", country: "czech-republic", confederation: "UEFA", founded: 1993, order: 148, format: CUP, formatEs: CUP_ES },
  { slug: "cupa-romaniei", label: "Cupa României", es: { name: "Copa de Rumanía", slug: "copa-de-rumania" }, kind: "cup", teamKind: "club", country: "romania", confederation: "UEFA", founded: 1933, order: 149, format: CUP, formatEs: CUP_ES },
  { slug: "serbian-cup", label: "Serbian Cup", es: { name: "Copa de Serbia", slug: "copa-de-serbia" }, kind: "cup", teamKind: "club", country: "serbia", confederation: "UEFA", founded: 2006, order: 150, format: CUP, formatEs: CUP_ES },
  { slug: "emperors-cup", label: "Emperor's Cup", es: { name: "Copa del Emperador", slug: "copa-del-emperador" }, kind: "cup", teamKind: "club", country: "japan", confederation: "AFC", founded: 1921, order: 151, format: CUP, formatEs: CUP_ES },
  { slug: "korea-cup", label: "Korea Cup", es: { name: "Copa de Corea", slug: "copa-de-corea" }, kind: "cup", teamKind: "club", country: "south-korea", confederation: "AFC", founded: 1996, order: 152, format: CUP, formatEs: CUP_ES },
  { slug: "kings-cup-saudi", label: "King Cup of Champions", name: "King's Cup (Saudi Arabia)", es: { name: "Copa del Rey de Campeones", slug: "copa-del-rey-de-campeones" }, kind: "cup", teamKind: "club", country: "saudi-arabia", confederation: "AFC", founded: 1957, order: 153, format: CUP, formatEs: CUP_ES },
  { slug: "chinese-fa-cup", label: "Chinese FA Cup", es: { name: "Copa de China", slug: "copa-de-china" }, kind: "cup", teamKind: "club", country: "china", confederation: "AFC", founded: 1956, order: 154, format: CUP, formatEs: CUP_ES },
  { slug: "bulgarian-cup", label: "Bulgarian Cup", es: { name: "Copa de Bulgaria", slug: "copa-de-bulgaria" }, kind: "cup", teamKind: "club", country: "bulgaria", confederation: "UEFA", founded: 1938, order: 155, format: CUP, formatEs: CUP_ES },
  { slug: "magyar-kupa", label: "Magyar Kupa", es: { name: "Copa de Hungría", slug: "copa-de-hungria" }, kind: "cup", teamKind: "club", country: "hungary", confederation: "UEFA", founded: 1909, order: 156, format: CUP, formatEs: CUP_ES },
  { slug: "israel-state-cup", label: "Israel State Cup", es: { name: "Copa de Israel", slug: "copa-de-israel" }, kind: "cup", teamKind: "club", country: "israel", confederation: "UEFA", founded: 1928, order: 157, format: CUP, formatEs: CUP_ES },
  { slug: "cypriot-cup", label: "Cypriot Cup", es: { name: "Copa de Chipre", slug: "copa-de-chipre" }, kind: "cup", teamKind: "club", country: "cyprus", confederation: "UEFA", founded: 1934, order: 158, format: CUP, formatEs: CUP_ES },
  { slug: "finnish-cup", label: "Finnish Cup", es: { name: "Copa de Finlandia", slug: "copa-de-finlandia" }, kind: "cup", teamKind: "club", country: "finland", confederation: "UEFA", founded: 1955, order: 159, format: CUP, formatEs: CUP_ES },
  { slug: "fai-cup", label: "FAI Cup", es: { name: "Copa de Irlanda", slug: "copa-de-irlanda" }, kind: "cup", teamKind: "club", country: "ireland", confederation: "UEFA", founded: 1921, order: 160, format: CUP, formatEs: CUP_ES },
  { slug: "slovak-cup", label: "Slovak Cup", es: { name: "Copa de Eslovaquia", slug: "copa-de-eslovaquia" }, kind: "cup", teamKind: "club", country: "slovakia", confederation: "UEFA", founded: 1961, order: 161, format: CUP, formatEs: CUP_ES },
  { slug: "slovenian-cup", label: "Slovenian Football Cup", name: "Slovenian Cup", es: { name: "Copa de Eslovenia", slug: "copa-de-eslovenia" }, kind: "cup", teamKind: "club", country: "slovenia", confederation: "UEFA", founded: 1991, order: 162, format: CUP, formatEs: CUP_ES },
  { slug: "us-open-cup", label: "U.S. Open Cup", es: { name: "U.S. Open Cup", slug: "u-s-open-cup" }, kind: "cup", teamKind: "club", country: "united-states", confederation: "CONCACAF", founded: 1914, order: 163, format: CUP, formatEs: CUP_ES },
  { slug: "copa-mx", label: "Copa MX", es: { name: "Copa MX", slug: "copa-mx" }, kind: "cup", teamKind: "club", country: "mexico", confederation: "CONCACAF", founded: 1907, order: 164, format: CUP, formatEs: CUP_ES },
  { slug: "copa-do-brasil", label: "Copa do Brasil", es: { name: "Copa de Brasil", slug: "copa-de-brasil" }, kind: "cup", teamKind: "club", country: "brazil", confederation: "CONMEBOL", founded: 1989, order: 126, format: CUP, formatEs: CUP_ES },
  { slug: "copa-libertadores", label: "Copa Libertadores", es: { name: "Copa Libertadores", slug: "copa-libertadores" }, kind: "cup", teamKind: "club", confederation: "CONMEBOL", founded: 1960, order: 75, format: CUP, formatEs: CUP_ES },
  { slug: "conference-league", label: "UEFA Conference League", es: { name: "Liga Conferencia de la UEFA", slug: "liga-conferencia" }, kind: "cup", teamKind: "club", confederation: "UEFA", founded: 2021, order: 72, format: "Europe's third club competition: a league phase followed by knockout rounds.", formatEs: "La tercera competición europea de clubes: fase de liga y eliminatorias." },
  { slug: "cup-winners-cup", label: "UEFA Cup Winners' Cup", es: { name: "Recopa de Europa", slug: "recopa-de-europa" }, kind: "cup", teamKind: "club", confederation: "UEFA", founded: 1960, order: 73, format: "Contested by Europe's domestic cup winners from 1960 to 1999.", formatEs: "Disputada por los campeones de copa europeos entre 1960 y 1999." },
  { slug: "uefa-super-cup", label: "UEFA Super Cup", es: { name: "Supercopa de Europa", slug: "supercopa-de-europa" }, kind: "cup", teamKind: "club", confederation: "UEFA", founded: 1972, order: 74, format: "One match between the Champions League and Europa League holders.", formatEs: "Un partido entre los campeones de la Liga de Campeones y la Liga Europa." },
  { slug: "club-world-cup", label: "FIFA Club World Cup", es: { name: "Mundial de Clubes de la FIFA", slug: "mundial-de-clubes" }, kind: "cup", teamKind: "club", founded: 2000, order: 76, format: "The champions of each continent, and since 2025 an expanded 32-club tournament.", formatEs: "Los campeones de cada continente y, desde 2025, un torneo ampliado a 32 clubes." },
  { slug: "africa-cup-of-nations", label: "Africa Cup of Nations", es: { name: "Copa Africana de Naciones", slug: "copa-africana-de-naciones" }, kind: "international", teamKind: "national", confederation: "CAF", founded: 1957, order: 102, format: "Africa's national team championship.", formatEs: "El campeonato de selecciones de África." },
  { slug: "asian-cup", label: "AFC Asian Cup", es: { name: "Copa Asiática", slug: "copa-asiatica" }, kind: "international", teamKind: "national", confederation: "AFC", founded: 1956, order: 104, format: "Asia's national team championship.", formatEs: "El campeonato de selecciones de Asia." },
  { slug: "gold-cup", label: "CONCACAF Gold Cup", es: { name: "Copa Oro de la CONCACAF", slug: "copa-oro" }, kind: "international", teamKind: "national", confederation: "CONCACAF", founded: 1991, order: 106, format: "The national team championship of North and Central America and the Caribbean.", formatEs: "El campeonato de selecciones de Norteamérica, Centroamérica y el Caribe." },
  { slug: "nations-league", label: "UEFA Nations League", es: { name: "Liga de Naciones de la UEFA", slug: "liga-de-naciones" }, kind: "international", teamKind: "national", confederation: "UEFA", founded: 2018, order: 108, format: "A league of European national teams that ends with a four-team finals.", formatEs: "Una liga de selecciones europeas que termina con una fase final a cuatro." },
  { slug: "confederations-cup", label: "FIFA Confederations Cup", es: { name: "Copa FIFA Confederaciones", slug: "copa-confederaciones" }, kind: "international", teamKind: "national", founded: 1992, order: 109, format: "Contested by the continental champions from 1992 to 2017.", formatEs: "Disputada por los campeones continentales entre 1992 y 2017." },
  // Already covered competitions whose roll of honour has gaps.
  { slug: "europa-league", label: "UEFA Europa League", also: ["Q715496"], es: { name: "", slug: "" }, kind: "cup", teamKind: "club", order: 70, format: "", formatEs: "" },
  { slug: "intercontinental-cup", label: "Intercontinental Cup", es: { name: "Copa Intercontinental", slug: "copa-intercontinental" }, kind: "cup", teamKind: "club", founded: 1960, order: 77, format: "Played between the champions of Europe and South America until 2004.", formatEs: "La disputaban los campeones de Europa y Sudamérica hasta 2004." },
  { slug: "supercopa-de-espana", label: "Supercopa de España", es: { name: "Supercopa de España", slug: "supercopa-de-espana" }, kind: "cup", teamKind: "club", country: "spain", confederation: "UEFA", founded: 1982, order: 130, format: "Season-opening trophy between the league and cup winners (four clubs since 2020).", formatEs: "Trofeo entre los campeones de Liga y Copa (cuatro clubes desde 2020)." },
  { slug: "community-shield", label: "FA Community Shield", es: { name: "Community Shield", slug: "community-shield" }, kind: "cup", teamKind: "club", country: "england", confederation: "UEFA", founded: 1908, order: 131, format: "One match between the league champions and the FA Cup winners.", formatEs: "Un partido entre el campeón de liga y el de la FA Cup." },
  { slug: "supercoppa-italiana", label: "Supercoppa Italiana", es: { name: "Supercopa de Italia", slug: "supercopa-de-italia" }, kind: "cup", teamKind: "club", country: "italy", confederation: "UEFA", founded: 1988, order: 132, format: "Trophy between the league and cup winners (four clubs since 2023).", formatEs: "Trofeo entre los campeones de liga y copa (cuatro clubes desde 2023)." },
  { slug: "trophee-des-champions", label: "Trophée des Champions", es: { name: "Supercopa de Francia", slug: "supercopa-de-francia" }, kind: "cup", teamKind: "club", country: "france", confederation: "UEFA", founded: 1995, order: 133, format: "One match between the league champions and the cup winners.", formatEs: "Un partido entre el campeón de liga y el de copa." },
  { slug: "copa-america", label: "Copa América", es: { name: "", slug: "" }, kind: "international", teamKind: "national", order: 100, format: "", formatEs: "" },
];

runJob("history", "wikidata", async () => {
  const stats: Record<string, number> = {};
  const countries = await selectAll<{ id: number; slug: string }>("countries", "id, slug");
  const countryId = new Map(countries.map((c) => [c.slug, c.id]));
  const nationalByQid = new Map((await selectAll<{ id: number; kind: string; wikidata_id: string | null }>("teams", "id, kind, wikidata_id")).filter((t) => t.kind === "national" && t.wikidata_id).map((t) => [t.wikidata_id!, t.id]));

  for (const entry of COMPETITIONS.filter((c) => !only || c.slug === only)) {
    try {
      // 1. Find or create the competition.
      let { data: competition } = await db().from("competitions").select("id, wikidata_id").eq("slug", entry.slug).maybeSingle();
      let wikidata = competition?.wikidata_id as string | null | undefined;
      if (!wikidata) {
        const found = await sparql(`SELECT ?c WHERE { ?c rdfs:label "${entry.label}"@en ; wikibase:sitelinks ?n . } ORDER BY DESC(?n) LIMIT 1`);
        if (!found[0]) { stats[`${entry.slug}_not_found`] = 1; continue; }
        wikidata = qid(found[0].c);
      }
      if (!competition) {
        const { data, error } = await db().from("competitions").insert({
          slug: entry.slug, name: entry.name ?? entry.label, kind: entry.kind, team_kind: entry.teamKind, country_id: entry.country ? countryId.get(entry.country) ?? null : null,
          confederation: entry.confederation ?? null, tier: 1, founded_year: entry.founded ?? null, format_summary: entry.format, sort_order: entry.order, wikidata_id: wikidata,
        }).select("id, wikidata_id").single();
        if (error) throw new Error(error.message);
        competition = data;
        await upsert("translations", [{ entity_type: "competition", entity_id: competition.id, locale: "es", name: entry.es.name, slug: entry.es.slug, description: entry.formatEs }], "entity_type,entity_id,locale");
      } else if (!competition.wikidata_id) {
        await db().from("competitions").update({ wikidata_id: wikidata }).eq("id", competition.id);
      }

      // 2. Editions with winners, and finals with both finalists (two small queries).
      const sources = [wikidata, ...(entry.also ?? [])].map((q) => `wd:${q}`).join(" ");
      const editions = await sparql(`SELECT ?s ?label ?winner WHERE { VALUES ?comp { ${sources} } ?s wdt:P3450 ?comp ; rdfs:label ?label FILTER (lang(?label) = "en") OPTIONAL { ?s wdt:P1346 ?winner } }`);
      const finals = await sparql(`SELECT ?s ?winner ?team WHERE { VALUES ?comp { ${sources} } ?s wdt:P3450 ?comp . ?final wdt:P361 ?s ; wdt:P585 ?d . OPTIONAL { ?final wdt:P1346 ?winner } OPTIONAL { ?final wdt:P710|wdt:P1923 ?team } }`);

      type Result = { label: string; winner?: string; teams: Set<string> };
      const bySeason = new Map<string, Result>();
      for (const r of editions) {
        const e = bySeason.get(r.s) ?? { label: r.label, teams: new Set<string>() };
        if (r.winner) e.winner ??= qid(r.winner);
        bySeason.set(r.s, e);
      }
      for (const r of finals) {
        const e = bySeason.get(r.s);
        if (!e) continue;
        if (r.winner) e.winner ??= qid(r.winner);
        if (r.team) e.teams.add(qid(r.team));
      }

      // 3. Teams: clubs are created from Wikidata as basic pages; national teams must already exist.
      const wanted = [...new Set([...bySeason.values()].flatMap((e) => [e.winner, ...e.teams]).filter((q): q is string => Boolean(q)))];
      let teamId: Map<string, number>;
      if (entry.teamKind === "club") {
        // Only items that really are football clubs (finals also list players and referees as participants).
        const clubs = new Set<string>();
        for (let i = 0; i < wanted.length; i += 150) {
          const rows = await sparql(`SELECT ?t WHERE { VALUES ?t { ${wanted.slice(i, i + 150).map((q) => `wd:${q}`).join(" ")} } ?t wdt:P31/wdt:P279* wd:Q476028 }`);
          for (const r of rows) clubs.add(qid(r.t));
        }
        teamId = await upsertClubs([...clubs], entry.country ? countryId.get(entry.country) ?? null : null, "basic");
      } else {
        teamId = nationalByQid;
      }

      // 4. Seasons. "2018–19 FA Cup" is the 2018-19 season; "2019 Copa América" is the 2019 edition.
      const { data: existing } = await db().from("seasons").select("id, slug, detail_level, winner_team_id, runner_up_team_id").eq("competition_id", competition.id);
      const existingBySlug = new Map((existing ?? []).map((s) => [s.slug as string, s]));
      const thisYear = new Date().getUTCFullYear();
      const inserts = new Map<string, Record<string, unknown>>();
      let filled = 0;
      for (const e of bySeason.values()) {
        const split = e.label.match(/((?:18|19|20)\d\d)\s*[–-]\s*(\d{2,4})/);
        const single = e.label.match(/((?:18|19|20)\d\d)/);
        if (!single) continue;
        const start = Number(split ? split[1] : single[1]);
        const end = split ? (split[2].length === 2 ? Math.floor(start / 100) * 100 + Number(split[2]) + (Number(split[2]) < start % 100 ? 100 : 0) : Number(split[2])) : start;
        if (start > thisYear) continue;
        const slug = split ? `${start}-${String(end % 100).padStart(2, "0")}` : String(start);
        const winner = e.winner ? teamId.get(e.winner) ?? null : null;
        const runnerUpQid = [...e.teams].find((t) => t !== e.winner && teamId.has(t));
        const runnerUp = runnerUpQid ? teamId.get(runnerUpQid)! : null;
        const before = existingBySlug.get(slug);
        if (before) {
          const patch = { ...(winner && !before.winner_team_id ? { winner_team_id: winner } : {}), ...(runnerUp && !before.runner_up_team_id ? { runner_up_team_id: runnerUp } : {}) };
          if (Object.keys(patch).length > 0) { await db().from("seasons").update(patch).eq("id", before.id); filled++; }
        } else if (winner || !inserts.has(slug)) {
          inserts.set(slug, { competition_id: competition.id, slug, label: split ? `${start}/${String(end % 100).padStart(2, "0")}` : String(start), start_year: start, end_year: end, is_current: false,
            format: "knockout", detail_level: "summary", source: "wikidata", winner_team_id: winner, runner_up_team_id: runnerUp });
        }
      }
      await upsert("seasons", [...inserts.values()], "competition_id,slug");
      stats[`${entry.slug}_added`] = inserts.size;
      stats[`${entry.slug}_with_winner`] = [...inserts.values()].filter((s) => s.winner_team_id).length;
      if (filled) stats[`${entry.slug}_filled`] = filled;
      console.log(`history: ${entry.slug} ${inserts.size} editions added, ${filled} filled`);
    } catch (error) {
      stats[`${entry.slug}_failed`] = 1;
      console.log(`history: ${entry.slug} failed: ${(error as Error).message.slice(0, 100)}`);
    }
  }
  // Fold duplicate clubs together, drop unreferenced ones, and rebuild the search index.
  const { error } = await db().rpc("maintain_teams");
  if (error) throw new Error(`maintain_teams: ${error.message}`);
  return stats;
});
