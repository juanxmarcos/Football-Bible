import { wikitext } from "./lib/wikibox";
import { tablesOf } from "./lib/wikitable";
(async () => {
  for (const page of process.argv.slice(2)) {
    const text = await wikitext(page);
    if (!text) { console.log(page, "none"); continue; }
    console.log("=====", page, text.length);
    for (const t of tablesOf(text, /./)) { console.log("##", t.section, "|", t.rows.length, "|", t.head.join(" | ").slice(0, 160)); for (const r of t.rows.slice(0, 2)) console.log("   ", r.map((c) => c.slice(0, 45)).join(" ¦ ").slice(0, 260)); }
  }
})();
