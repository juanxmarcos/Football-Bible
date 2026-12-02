/**
 * Reads the squad lists of World Cups and continental championships from the English Wikipedia's
 * "… squads" pages and records which of our players were in them, so national-team titles are credited
 * by squad. Only the fact of squad membership is taken. One request every two seconds; pages are kept
 * in .cache/squads so a second run asks for nothing. Safe to run again.
 * Usage: npm run import:squads [-- --only=copa-america]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { db, runJob, selectAll, upsert } from "./lib/db";

const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];
const CACHE = ".cache/squads";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Page titles to try for one edition, most likely first. */
const TITLES: Record<string, { kind: "world_cup" | "continental"; titles: (y: number, slug: string) => string[] }> = {
  "world-cup": { kind: "world_cup", titles: (y) => [`${y} FIFA World Cup squads`] },
  "european-championship": { kind: "continental", titles: (y) => (y <= 1964 ? [`${y} European Nations' Cup squads`] : [`UEFA Euro ${y} squads`]) },
  "copa-america": { kind: "continental", titles: (y, slug) => (y === 2016 ? ["Copa América Centenario squads"] : slug === "1959-argentina" ? ["1959 South American Championship (Argentina) squads"] : slug === "1959-ecuador" ? ["1959 South American Championship (Ecuador) squads"] : [`${y} Copa América squads`, `${y} South American Championship squads`]) },
  "africa-cup-of-nations": { kind: "continental", titles: (y) => [`${y} Africa Cup of Nations squads`, `${y} African Cup of Nations squads`] },
  "asian-cup": { kind: "continental", titles: (y) => [`${y} AFC Asian Cup squads`] },
  "gold-cup": { kind: "continental", titles: (y) => [`${y} CONCACAF Gold Cup squads`, `${y} CONCACAF Championship squads`] },
};

async function page(title: string): Promise<string | null> {
  const file = `${CACHE}/${title.replace(/[^\p{L}\p{N}]+/gu, "_")}.txt`;
  if (existsSync(file)) { const text = readFileSync(file, "utf8"); return text || null; }
  await sleep(2000);
  const res = await fetch(`https://en.wikipedia.org/w/index.php?action=raw&title=${encodeURIComponent(title.replace(/ /g, "_"))}`, { headers: { "User-Agent": "FootballBible/1.0 (https://football-bible.vercel.app)" } });
  if (res.status === 429) throw new Error("Wikipedia asked us to slow down; run again later (pages already read are kept).");
  const text = res.ok ? await res.text() : "";
  writeFileSync(file, /^#REDIRECT/i.test(text) ? "" : text);
  return text && !/^#REDIRECT/i.test(text) ? text : null;
}

/** Article titles of the players listed with the squad templates. */
export function squadPlayers(wikitext: string): string[] {
  const out = new Set<string>();
  for (const m of wikitext.matchAll(/\{\{\s*nat fs (?:g )?player[^\n]*?\|\s*name\s*=\s*(?:'')?\[\[([^\]|#]+)/gi)) out.add(m[1].replace(/_/g, " ").trim());
  return [...out];
}

runJob("squads", "wikipedia", async () => {
  mkdirSync(CACHE, { recursive: true });
  const people = await selectAll<{ id: number; wikipedia_en: string | null }>("people", "id, wikipedia_en");
  const byTitle = new Map(people.filter((p) => p.wikipedia_en).map((p) => [p.wikipedia_en!, p.id]));
  const stats = { editions: 0, missing: 0, players: 0, matched: 0 };
  for (const [slug, cfg] of Object.entries(TITLES).filter(([s]) => !only || s === only)) {
    const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
    const { data: seasons } = await db().from("seasons").select("id, slug, start_year, is_current").eq("competition_id", competition!.id).order("start_year");
    for (const season of seasons ?? []) {
      if (season.is_current) continue;
      let found: { title: string; players: string[] } | null = null;
      for (const title of cfg.titles(season.start_year as number, season.slug as string)) {
        const text = await page(title);
        const players = text ? squadPlayers(text) : [];
        // A page with a handful of names is a stub, not a squad list.
        if (players.length >= 40) { found = { title, players }; break; }
      }
      if (!found) { stats.missing++; continue; }
      const ids = [...new Set(found.players.map((t) => byTitle.get(t)).filter((v): v is number => v !== undefined))];
      await upsert("person_tournaments", ids.map((person_id) => ({ person_id, kind: cfg.kind, year: season.start_year, label: found!.title.replace(/ squads$/, ""), source: "wikipedia" })), "person_id,kind,year");
      await upsert("season_squads_recorded", [{ season_id: season.id, players: found.players.length, matched: ids.length, source: "wikipedia", source_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(found.title.replace(/ /g, "_"))}` }], "season_id");
      stats.editions++; stats.players += found.players.length; stats.matched += ids.length;
    }
    console.log(`squads: ${slug} done`, stats);
  }
  return stats;
});
