/** Tries the honours reader on cached articles: npx tsx scripts/tools/try-honours.ts Zinedine_Zidane */
import { readdirSync, readFileSync } from "node:fs";
import { parseHonours } from "../import/honours";
const role = process.argv.includes("--managers") ? "manager" : "player";
const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const totals: [string, number][] = [];
for (const f of names.length ? names.map((n) => `${n}.txt`) : readdirSync(".cache/honours")) {
  const h = parseHonours(readFileSync(`.cache/honours/${f}`, "utf8"), role);
  const total = [...h.values()].reduce((a, n) => a + n, 0);
  totals.push([f, total]);
  if (names.length) console.log(f, total, [...h].map(([k, v]) => `${k} ${v}`).join("; "));
}
if (!names.length) console.log(totals.sort((a, b) => b[1] - a[1]).slice(0, 25).map(([f, n]) => `${f.replace(".txt", "")} ${n}`).join(", "));
