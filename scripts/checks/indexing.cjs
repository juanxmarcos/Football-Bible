/**
 * Indexing check: which pages search engines are offered, and at which address.
 * Failure cases covered: a curated comparison marked noindex in one language (addresses use translated names),
 * a reversed pair claiming its own canonical address, an arbitrary pair or a filtered ranking left indexable,
 * and language alternates that point at the other language's wording of the address.
 * Usage: node scripts/checks/indexing.cjs [https://football-bible.vercel.app]
 */
const base = process.argv[2] ?? "https://football-bible.vercel.app";
const CASES = [
  // [path, expected canonical path, indexable, expected address in the other language]
  ["/en/compare/clubs/real-madrid-vs-barcelona", "/en/compare/clubs/real-madrid-vs-barcelona", true, "/es/compare/clubs/real-madrid-vs-barcelona"],
  ["/en/compare/clubs/barcelona-vs-real-madrid", "/en/compare/clubs/real-madrid-vs-barcelona", true, "/es/compare/clubs/real-madrid-vs-barcelona"],
  ["/es/compare/national-teams/brasil-vs-argentina", "/es/compare/national-teams/brasil-vs-argentina", true, "/en/compare/national-teams/brazil-vs-argentina"],
  ["/es/compare/national-teams/argentina-vs-brasil", "/es/compare/national-teams/brasil-vs-argentina", true, "/en/compare/national-teams/brazil-vs-argentina"],
  ["/en/compare/players/lionel-messi-vs-cristiano-ronaldo", "/en/compare/players/lionel-messi-vs-cristiano-ronaldo", true, "/es/compare/players/lionel-messi-vs-cristiano-ronaldo"],
  ["/en/compare/clubs/everton-vs-fulham", "/en/compare/clubs/everton-vs-fulham", false, null],
  ["/en/rankings/players", "/en/rankings/players", true, "/es/rankings/players"],
  ["/en/rankings/players/overall/retired.forwards", null, false, null],
  ["/en/competitions/world-cup/compare/2022-vs-2026", "/en/competitions/world-cup/compare/2022-vs-2026", true, "/es/competitions/copa-mundial/compare/2022-vs-2026"],
  ["/en/competitions/world-cup/compare/2026-vs-2022", "/en/competitions/world-cup/compare/2022-vs-2026", true, null],
  ["/en/competitions/world-cup/compare/1970-vs-2026", null, false, null],
  ["/en/competitions/copa-america/winners", "/en/competitions/copa-america/winners", true, "/es/competitions/copa-america/winners"],
];

(async () => {
  let failed = 0;
  for (const [path, canonical, indexable, other] of CASES) {
    const res = await fetch(base + path);
    const html = await res.text();
    const strip = (u) => (u ? u.replace(/^https?:\/\/[^/]+/, "") : null);
    const gotCanonical = strip(html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]);
    const robots = html.match(/<meta name="robots" content="([^"]*)"/)?.[1] ?? "";
    const otherLang = path.startsWith("/en") ? "es" : "en";
    const gotOther = strip(html.match(new RegExp(`hrefLang="${otherLang}" href="([^"]*)"`))?.[1]);
    const problems = [];
    if (res.status !== 200) problems.push(`status ${res.status}`);
    if (canonical && gotCanonical !== canonical) problems.push(`canonical ${gotCanonical}, expected ${canonical}`);
    if (indexable === robots.includes("noindex")) problems.push(indexable ? "marked noindex" : "left indexable");
    if (other && gotOther !== other) problems.push(`${otherLang} alternate ${gotOther}, expected ${other}`);
    if (problems.length) failed++;
    console.log(`${problems.length ? "FAIL" : "ok  "} ${path}${problems.length ? ": " + problems.join("; ") : ""}`);
  }
  if (failed) { console.error(`${failed} indexing check(s) failed`); process.exit(1); }
  console.log("indexing: all checks passed");
})();
