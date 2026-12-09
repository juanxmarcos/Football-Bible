import { wikitext } from "./lib/wikibox";
(async () => { const t = (await wikitext(process.argv[2])) ?? ""; const i = t.search(new RegExp(process.argv[3], "i")); console.log(t.length, i); console.log(t.slice(Math.max(0, i), i + Number(process.argv[4] ?? 2500))); })();
