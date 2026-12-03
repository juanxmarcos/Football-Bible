/**
 * Checks that an entity's headline grade is the same everywhere a reader can meet it: home page, ranking,
 * profile and comparison, in both languages. Guards against one surface serving a stale or different version.
 * Usage: node scripts/checks/surfaces.cjs [https://football-bible.vercel.app]
 */
const { chromium } = require("playwright");

const base = process.argv[2] ?? "https://football-bible.vercel.app";
const SUBJECTS = [
  { name: "Real Madrid", profile: "clubs/real-madrid", ranking: "rankings/clubs", compare: "compare/clubs/real-madrid-vs-barcelona" },
  { name: "Lionel Messi", profile: "players/lionel-messi", ranking: "rankings/players", compare: "compare/players/lionel-messi-vs-cristiano-ronaldo" },
];
const grade = (text) => text?.match(/\d\.\d/)?.[0] ?? null;

(async () => {
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
let failed = 0;
for (const lang of ["en", "es"]) {
  for (const s of SUBJECTS) {
    const seen = {};
    await page.goto(`${base}/${lang}`, { waitUntil: "load", timeout: 90000 });
    seen.home = grade(await page.locator("li", { hasText: s.name }).first().innerText().catch(() => ""));
    await page.goto(`${base}/${lang}/${s.ranking}`, { waitUntil: "load", timeout: 90000 });
    seen.ranking = grade(await page.locator("tbody tr", { hasText: s.name }).first().locator("td").nth(1).innerText().catch(() => ""));
    await page.goto(`${base}/${lang}/${s.profile}`, { waitUntil: "load", timeout: 90000 });
    seen.profile = grade(await page.locator("h1").locator("xpath=ancestor::*[self::header or self::section or self::div][1]/..").first().innerText().catch(() => ""));
    await page.goto(`${base}/${lang}/${s.compare}`, { waitUntil: "load", timeout: 90000 });
    // The first data row of the comparison table is the headline grade; the first column belongs to the first entity.
    seen.compare = grade(await page.locator("table tbody tr:has(td)").first().locator("td").first().innerText().catch(() => ""));
    const values = Object.values(seen);
    const ok = values.every((v) => v && v === values[0]);
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${lang} ${s.name}: ${JSON.stringify(seen)}`);
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
})();
