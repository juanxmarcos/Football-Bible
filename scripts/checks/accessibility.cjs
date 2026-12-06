/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Accessibility check: axe-core (WCAG 2 A and AA plus best practices) on the main page types, at phone width,
 * in the light and the dark theme. Usage: node scripts/checks/accessibility.cjs [base URL]
 */
const { chromium } = require("playwright");
const fs = require("fs");
const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const base = process.argv[2] || process.env.SITE_URL || "https://football-bible.vercel.app";
let failed = 0;
const pages = ["/en", "/en/players/lionel-messi", "/en/compare/players/lionel-messi-vs-cristiano-ronaldo", "/en/rankings/players", "/es/clubs/real-madrid", "/en/competitions/la-liga", "/en/competitions/world-cup/2022", "/en/lists/players", "/en/coverage", "/en/how-we-grade", "/en/search?q=madrid", "/es/national-teams/brasil", "/en/managers/pep-guardiola", "/en/competitions", "/en/lists/players/pele.lionel-messi.diego-maradona", "/en/competitions/world-cup/winners"];
(async () => { const b = await chromium.launch();
  for (const scheme of ["light", "dark"]) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const seen = new Map();
    for (const path of pages) {
      await p.goto(base + path, { waitUntil: "load", timeout: 60000 }); await p.waitForTimeout(1000);
      await p.evaluate(axe);
      const res = await p.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "best-practice"] }));
      for (const v of res.violations) {
        const key = v.id; const e = seen.get(key) ?? { impact: v.impact, help: v.help, n: 0, pages: new Set(), ex: [] };
        e.n += v.nodes.length; e.pages.add(path); if (e.ex.length < 3) e.ex.push(v.nodes[0].html.slice(0, 150) + (v.nodes[0].any[0] && v.nodes[0].any[0].message ? " :: " + v.nodes[0].any[0].message.slice(0, 120) : ""));
        seen.set(key, e);
      }
    }
    console.log("\n=== " + scheme + (seen.size ? "" : ": no violations"));
    failed += seen.size;
    for (const [k, e] of seen) console.log(`${e.impact} ${k} (${e.n} nodes, ${e.pages.size} pages: ${[...e.pages].slice(0, 4).join(" ")})\n   ${e.ex.join("\n   ")}`);
    await p.close();
  }
  await b.close();
  console.log(failed ? `\naccessibility: ${failed} kinds of violation` : "\naccessibility: all checks passed");
  process.exit(failed ? 1 : 0); })();
