/**
 * Fills seasons that have no winner from data/verified/wikipedia-rolls.json: winners read from Wikipedia's
 * lists, given as article titles. Titles are resolved to Wikidata items, clubs we do not hold yet are added
 * with basic facts, and only seasons without a winner are touched. Safe to run again.
 * Usage: npm run import:rolls
 */
import rolls from "../../data/verified/wikipedia-rolls.json";
import { upsertClubs } from "./lib/clubs";
import { db, runJob } from "./lib/db";
import { chunk } from "./lib/wikidata-people";
import { qid, sparql } from "./lib/wikidata";

runJob("rolls", "wikipedia", async () => {
  const stats = { filled: 0, unresolved: 0, already: 0 };
  for (const roll of rolls.competitions) {
    const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", roll.competition).single();
    const { data: seasons } = await db().from("seasons").select("id, slug, winner_team_id").eq("competition_id", competition!.id).limit(1000);
    const blank = (seasons ?? []).filter((s) => s.winner_team_id === null && (roll.winners as unknown as Record<string, string>)[s.slug as string]);
    stats.already += (seasons ?? []).length - blank.length;
    const titles = [...new Set(blank.map((s) => (roll.winners as unknown as Record<string, string>)[s.slug as string]))];
    const qidByTitle = new Map<string, string>();
    for (const batch of chunk(titles, 40)) {
      const rows = await sparql(`SELECT ?article ?item WHERE { VALUES ?article { ${batch.map((t) => `<https://en.wikipedia.org/wiki/${encodeURI(t.replace(/ /g, "_")).replace(/'/g, "%27")}>`).join(" ")} } ?article schema:about ?item }`);
      for (const r of rows) qidByTitle.set(decodeURIComponent(r.article.split("/wiki/")[1]).replace(/_/g, " "), qid(r.item));
    }
    const teamByQid = await upsertClubs([...new Set(qidByTitle.values())], competition!.country_id, "basic");
    for (const s of blank) {
      const title = (roll.winners as unknown as Record<string, string>)[s.slug as string];
      const teamId = teamByQid.get(qidByTitle.get(title) ?? "");
      if (!teamId) { stats.unresolved++; console.log(`rolls: ${roll.competition} ${s.slug}: could not resolve "${title}"`); continue; }
      const { error } = await db().from("seasons").update({ winner_team_id: teamId, verified_source: "Wikipedia", verified_url: roll.url, verified_at: "2026-12-02" }).eq("id", s.id);
      if (error) throw new Error(error.message);
      stats.filled++;
    }
  }
  return stats;
});
