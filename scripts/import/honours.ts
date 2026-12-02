/**
 * Reads each player's full list of team trophies from the "Honours" section of his English Wikipedia article,
 * so totals include competitions we hold no matches for (MLS, the Saudi league, the Olympics, the Finalissima…).
 * Only the facts are taken: which competition, how many times. Stored as metrics: `trophies_total` and one
 * `trophy:<competition>` per competition. Runners-up lines and individual awards are left out.
 * One request every two seconds, pages kept in .cache/honours; each player is saved as soon as he is read.
 * Usage: npm run import:honours [-- --limit=600] [-- --slug=lionel-messi]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { db, runJob, upsert } from "./lib/db";

const LIMIT = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 600);
const onlySlug = process.argv.find((a) => a.startsWith("--slug="))?.split("=")[1];
const CACHE = ".cache/honours";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Removes templates (which nest), references and comments, so only the visible list text is left. */
function strip(text: string): string {
  let out = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>/g, "").replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "");
  for (let before = ""; before !== out; ) { before = out; out = out.replace(/\{\{[^{}]*\}\}/g, ""); }
  return out;
}

/** Team trophies listed in an article: competition name and number of wins, summed over all teams. */
export function parseHonours(wikitext: string): Map<string, number> {
  const out = new Map<string, number>();
  const start = wikitext.search(/^==\s*Honours\s*==\s*$/m);
  if (start < 0) return out;
  const rest = wikitext.slice(start).replace(/^==[^\n]*\n/, "");
  const end = rest.search(/^==[^=]/m);
  let individual = false;
  for (const raw of strip(end < 0 ? rest : rest.slice(0, end)).split("\n")) {
    const line = raw.trim();
    // A bold or sub-heading line names the team the following lines belong to; "Individual" and what follows are not team trophies.
    if (/^(?:'''|;|=+)/.test(line)) { individual = /individual|orders|records|decorations|performances|awards/i.test(line); continue; }
    if (individual || !line.startsWith("*") || /runner|third|fourth|finalist|bronze|silver/i.test(line.split(":")[0])) continue;
    // "[[Competition]]: years" or, without a link, "Competition: years".
    const linked = line.match(/^\*+\s*\[\[(?:[^\]|]*\|)?([^\]]+)\]\]\s*:?\s*(.*)$/);
    const plain = linked ? null : line.match(/^\*+\s*([^:[]+?)\s*:\s*(.*)$/);
    const m = linked ? [linked[0], linked[1], "", linked[2]] : plain ? [plain[0], plain[1], "", plain[2]] : null;
    if (!m) continue;
    const name = m[1].replace(/'{2,3}/g, "").trim();
    // Each win is a season or year; a line with no years at all is one win.
    const wins = (m[3].replace(/\[\[[^\]|]*\|/g, "").match(/(?:18|19|20)\d\d(?:[–-]\d{2,4})?/g) ?? []).length || 1;
    if (name && name.length < 80) out.set(name, (out.get(name) ?? 0) + wins);
  }
  return out;
}

async function article(title: string): Promise<string | null> {
  const file = `${CACHE}/${title.replace(/[^\p{L}\p{N}]+/gu, "_")}.txt`;
  if (existsSync(file)) return readFileSync(file, "utf8") || null;
  await sleep(2000);
  const res = await fetch(`https://en.wikipedia.org/w/index.php?action=raw&title=${encodeURIComponent(title.replace(/ /g, "_"))}`, { headers: { "User-Agent": "FootballBible/1.0 (https://football-bible.vercel.app)" } });
  if (res.status === 429) throw new Error("Wikipedia asked us to slow down; run again later (what was read is kept).");
  const text = res.ok ? await res.text() : "";
  writeFileSync(file, text);
  return text || null;
}

runJob("honours", "wikipedia", async () => {
  mkdirSync(CACHE, { recursive: true });
  const stats = { players: 0, with_honours: 0, trophies: 0 };
  let people: { id: number; wikipedia_en: string | null }[];
  if (onlySlug) {
    people = (await db().from("people").select("id, wikipedia_en").eq("slug", onlySlug)).data ?? [];
  } else {
    const { data: headline } = await db().from("grade_categories").select("id").eq("entity_type", "player").eq("is_overall", true).single();
    const { data: top } = await db().from("grades").select("entity_id").eq("entity_type", "player").eq("category_id", headline!.id).not("value", "is", null).order("value", { ascending: false }).order("entity_id").limit(Math.min(LIMIT, 1000));
    const ids = (top ?? []).map((g) => g.entity_id as number);
    people = [];
    for (let i = 0; i < ids.length; i += 200) people.push(...((await db().from("people").select("id, wikipedia_en").in("id", ids.slice(i, i + 200))).data ?? []));
    people.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const p of people.filter((x) => x.wikipedia_en)) {
    let text: string | null;
    try { text = await article(p.wikipedia_en!); } catch (error) { console.log(`honours: stopped early (${(error as Error).message})`); break; }
    stats.players++;
    const honours = text ? parseHonours(text) : new Map<string, number>();
    if (honours.size === 0) continue;
    const total = [...honours.values()].reduce((a, n) => a + n, 0);
    await db().from("entity_metrics").delete().eq("entity_type", "player").eq("entity_id", p.id).like("metric", "trophy:%");
    await upsert("entity_metrics", [
      { entity_type: "player", entity_id: p.id, metric: "trophies_total", value: total, as_of: today, source: "wikipedia" },
      ...[...honours].map(([name, n]) => ({ entity_type: "player", entity_id: p.id, metric: `trophy:${name}`, value: n, as_of: today, source: "wikipedia" })),
    ], "entity_type,entity_id,metric");
    stats.with_honours++; stats.trophies += total;
  }
  return stats;
});
