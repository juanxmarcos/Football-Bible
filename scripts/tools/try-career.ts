/** Tries the career-table reader on cached articles: npx tsx scripts/tools/try-career.ts Lionel_Messi */
import { readdirSync, readFileSync } from "node:fs";
import { parseCareerTotals } from "../import/honours";
const names = process.argv.slice(2);
const files = names.length ? names.map((n) => `${n}.txt`) : readdirSync(".cache/honours");
let ok = 0;
for (const f of files) { const r = parseCareerTotals(readFileSync(`.cache/honours/${f}`, "utf8")); if (r) ok++; if (names.length) console.log(f, JSON.stringify(r)); }
console.log(`${ok} of ${files.length} read`);
