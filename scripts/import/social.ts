/**
 * Social media following of clubs, national teams, players and managers, as recorded on Wikidata (CC0):
 * the latest follower count per platform (X, Instagram, Facebook, YouTube, TikTok), added together.
 * Stored as the `social_followers` metric, which the fanbase and popularity grades use.
 * Usage: npm run import:social
 */
import { runJob, selectAll, upsert } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";

const PLATFORM: Record<string, string> = { P2002: "x", P6552: "x", P2003: "instagram", P2013: "facebook", P2397: "youtube", P7085: "tiktok" };

runJob("social", "wikidata", async () => {
  const [teams, people] = await Promise.all([
    selectAll<{ id: number; kind: string; wikidata_id: string | null }>("teams", "id, kind, wikidata_id"),
    selectAll<{ id: number; wikidata_id: string | null; is_player: boolean; is_manager: boolean }>("people", "id, wikidata_id, is_player, is_manager"),
  ]);
  const targets = new Map<string, { type: string; id: number }[]>();
  const add = (q: string | null, type: string, id: number) => { if (q) targets.set(q, [...(targets.get(q) ?? []), { type, id }]); };
  for (const t of teams) add(t.wikidata_id, t.kind === "club" ? "club" : "national_team", t.id);
  for (const p of people) { if (p.is_player) add(p.wikidata_id, "player", p.id); if (p.is_manager) add(p.wikidata_id, "manager", p.id); }

  const today = new Date().toISOString().slice(0, 10);
  const ids = [...targets.keys()];
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const found = await sparql(`SELECT ?item ?f ?when ?pq WHERE { VALUES ?item { ${ids.slice(i, i + 150).map((q) => `wd:${q}`).join(" ")} } ?item p:P8687 ?st . ?st ps:P8687 ?f . OPTIONAL { ?st pq:P585 ?when } OPTIONAL { VALUES ?pq { pq:P2002 pq:P6552 pq:P2003 pq:P2013 pq:P2397 pq:P7085 } ?st ?pq ?account } }`);
    // Latest figure per platform; a figure with no platform named counts as its own bucket.
    const latest = new Map<string, Map<string, { when: string; followers: number }>>();
    for (const r of found) {
      const platform = PLATFORM[(r.pq ?? "").split("/").pop() ?? ""] ?? "unspecified";
      const mine = latest.get(qid(r.item)) ?? new Map();
      latest.set(qid(r.item), mine);
      const current = mine.get(platform);
      const when = r.when ?? "";
      if (!current || when > current.when || (when === current.when && Number(r.f) > current.followers)) mine.set(platform, { when, followers: Number(r.f) });
    }
    for (const [q, platforms] of latest) {
      const named = [...platforms].filter(([k]) => k !== "unspecified");
      const total = named.length ? named.reduce((a, [, v]) => a + v.followers, 0) : platforms.get("unspecified")!.followers;
      if (!Number.isFinite(total) || total <= 0) continue;
      for (const t of targets.get(q) ?? []) rows.push({ entity_type: t.type, entity_id: t.id, metric: "social_followers", value: Math.round(total), as_of: today, source: "wikidata" });
    }
  }
  await upsert("entity_metrics", rows, "entity_type,entity_id,metric");
  return { looked_up: ids.length, with_followers: rows.length };
});
