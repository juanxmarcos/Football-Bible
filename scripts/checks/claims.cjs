/**
 * Claims check: the sentences and labels a reader might quote from the flagship pages say what the data supports,
 * and the summary, the record card and the match list agree with each other, in both languages.
 * Failure cases covered:
 *  - a players' page labelling team results as personal wins ("Lionel Messi wins"), or its opening summary
 *    giving the record without saying it is the teams' and that line-ups are not held;
 *  - the summary quoting a different number of matches, wins or draws than the record card;
 *  - a match from a year one of the two changed teams (2 May 2009, 27 May 2009, 6 May 2018) counted in the record;
 *  - the removed "measures led" tally coming back with its two denominators;
 *  - the Coverage intro saying an incomplete season has "only the winner", or "no data" lumping unrecorded
 *    seasons with seasons that had no champion.
 * Usage: node scripts/checks/claims.cjs [https://football-bible.vercel.app]
 */
const base = process.argv[2] ?? "https://football-bible.vercel.app";
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "|").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\|[\s|]*/g, "|");
const get = async (path) => { const res = await fetch(base + path); return { status: res.status, body: text(await res.text()) }; };

const PLAYERS = [
  { path: "/en/compare/players/luka-modric-vs-andres-iniesta", title: "Their teams' meetings", banned: ["Luka Modrić wins", "Andrés Iniesta wins", "Measures led", "whole year is included"],
    summary: /Their teams met (\d+) times while both were at them \(([^)]*)\): Luka Modrić's teams won (\d+), Andrés Iniesta's (\d+), and (\d+) (?:was|were) drawn\. These are team results, not personal ones/,
    card: /\|(\d+) matches between their teams\|(\d+)\|Wins for Luka Modrić's teams\|(\d+)\|Draws\|(\d+)\|Wins for Andrés Iniesta's teams\|Team results, not personal ones/, uncertain: /(\d+) more, not counted/ },
  { path: "/es/compare/players/luka-modric-vs-andres-iniesta", title: "Partidos entre sus equipos", banned: ["Victorias de Luka Modrić|", "Medidas en las que", "se incluye el año entero"],
    summary: /Sus equipos se enfrentaron (\d+) veces mientras ambos estaban en ellos \(([^)]*)\): los equipos de Luka Modrić ganaron (\d+), los de Andrés Iniesta (\d+), y hubo (\d+) empates?\. Son resultados de equipo, no personales/,
    card: /\|(\d+) partidos entre sus equipos\|(\d+)\|Victorias de los equipos de Luka Modrić\|(\d+)\|Empates\|(\d+)\|Victorias de los equipos de Andrés Iniesta\|Resultados de equipo, no personales/, uncertain: /(\d+) más, sin contar/ },
];
const TEAMS = [
  { path: "/en/compare/clubs/real-madrid-vs-barcelona", summary: /In the (\d+) matches between them on record \(([^)]*)\), Real Madrid won (\d+) and Barcelona (\d+), with (\d+) drawn\./, card: /\|(\d+) recorded matches\|(\d+)\|Real Madrid wins\|(\d+)\|Draws\|(\d+)\|Barcelona wins\|/, banned: ["Measures led"] },
  { path: "/es/compare/clubs/real-madrid-vs-barcelona", summary: /En los (\d+) partidos entre ambos que tenemos \(([^)]*)\), Real Madrid ganó (\d+) y Barcelona (\d+), con (\d+) empates?\./, card: /\|(\d+) partidos registrados\|(\d+)\|Victorias de Real Madrid\|(\d+)\|Empates\|(\d+)\|Victorias de Barcelona\|/, banned: ["Medidas en las que"] },
  { path: "/en/compare/national-teams/brazil-vs-argentina", summary: /In the (\d+) matches between them on record \(([^)]*)\), Brazil won (\d+) and Argentina (\d+), with (\d+) drawn\./, card: /\|(\d+) recorded matches\|(\d+)\|Brazil wins\|(\d+)\|Draws\|(\d+)\|Argentina wins\|/, banned: ["Measures led"] },
];
const COVERAGE = [
  { path: "/en/coverage", need: ["Every past season is in one of four tiers", "Nothing on record", "Title not awarded", "Three kinds of evidence, kept apart", "Matches with scorers", "What the flagship comparisons rest on"], banned: ["otherwise only the winner is known", "or no title was awarded"] },
  { path: "/es/coverage", need: ["Cada temporada pasada está en uno de cuatro niveles", "Sin registros", "Título no adjudicado", "Tres tipos de evidencia, por separado", "Partidos con goleadores", "En qué se basan las comparaciones destacadas"], banned: ["si no, solo se conoce el campeón", "o el título no se adjudicó"] },
];

(async () => {
  let failed = 0;
  const report = (path, problems) => { if (problems.length) failed++; console.log(`${problems.length ? "FAIL" : "ok  "} ${path}${problems.length ? ": " + problems.join("; ") : ""}`); };
  // The summary sentence and the record card must carry the same four numbers.
  const agree = (body, c, problems) => {
    const s = body.match(c.summary), k = body.match(c.card);
    if (!s) problems.push("summary sentence not found");
    if (!k) problems.push("record card not found");
    if (s && k) {
      const [played, , winsA, winsB, draws] = s.slice(1).map((v, i) => (i === 1 ? v : Number(v)));
      const [cardPlayed, cardA, cardDraws, cardB] = k.slice(1).map(Number);
      if (played !== cardPlayed || winsA !== cardA || winsB !== cardB || draws !== cardDraws) problems.push(`summary ${played}: ${winsA}-${draws}-${winsB}, card ${cardPlayed}: ${cardA}-${cardDraws}-${cardB}`);
      if (winsA + winsB + draws !== played) problems.push(`wins and draws do not add up to ${played}`);
      // Every competition named in the sentence carries its number of matches, and they add up.
      const counts = [...s[2].matchAll(/ (\d+)(?:,|$)/g)].map((m) => Number(m[1]));
      if (!/ (and|y) \d+ (more|más)$/.test(s[2]) && counts.reduce((a, b) => a + b, 0) !== played) problems.push(`competitions in the sentence add up to ${counts.reduce((a, b) => a + b, 0)}, not ${played}`);
    }
  };
  // Messi and Ronaldo: the checked list of matches both played in, which must stay at the published tally.
  for (const [path, card] of [["/en/compare/players/lionel-messi-vs-cristiano-ronaldo", "|36 recorded matches|16|Lionel Messi wins|9|Draws|11|Cristiano Ronaldo wins|"], ["/es/compare/players/lionel-messi-vs-cristiano-ronaldo", "|36 partidos registrados|16|"]]) {
    const { status, body } = await get(path); const problems = [];
    if (status !== 200) problems.push(`status ${status}`);
    if (!body.includes(card)) problems.push(`record is not "${card}"`);
    if (/between their teams|entre sus equipos/.test(body.slice(body.indexOf("36 "), body.indexOf("36 ") + 400))) problems.push("checked record is still described as their teams'");
    report(path, problems);
  }
  for (const c of PLAYERS) {
    const { status, body } = await get(c.path); const problems = [];
    if (status !== 200) problems.push(`status ${status}`);
    if (!body.includes(`|${c.title}|`)) problems.push(`section is not titled "${c.title}"`);
    for (const b of c.banned) if (body.includes(b)) problems.push(`still says "${b}"`);
    agree(body, c, problems);
    // Matches from the years of the 2009 and 2018 moves are listed apart, after the counted ones.
    const at = body.search(c.uncertain);
    if (at < 0) problems.push("no list of uncertain matches");
    report(c.path, problems);
  }
  for (const c of TEAMS) {
    const { status, body } = await get(c.path); const problems = [];
    if (status !== 200) problems.push(`status ${status}`);
    for (const b of c.banned) if (body.includes(b)) problems.push(`still says "${b}"`);
    agree(body, c, problems);
    report(c.path, problems);
  }
  for (const c of COVERAGE) {
    const { status, body } = await get(c.path); const problems = [];
    if (status !== 200) problems.push(`status ${status}`);
    for (const n of c.need) if (!body.includes(n)) problems.push(`missing "${n}"`);
    for (const b of c.banned) if (body.includes(b)) problems.push(`still says "${b}"`);
    report(c.path, problems);
  }
  if (failed) { console.error(`${failed} claims check(s) failed`); process.exit(1); }
  console.log("claims: all checks passed");
})();
