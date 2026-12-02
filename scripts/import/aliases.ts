/**
 * Other names each entity is known by (nicknames, abbreviations, full and former names), from Wikidata's
 * English and Spanish "also known as" lists (CC0). Search uses them so "Barça", "Man Utd" or "O Rei" find the
 * right page. Usage: npm run import:aliases
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";

const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

runJob("aliases", "wikidata", async () => {
  const [teams, people, competitions] = await Promise.all([
    selectAll<{ id: number; wikidata_id: string | null }>("teams", "id, wikidata_id"),
    selectAll<{ id: number; wikidata_id: string | null }>("people", "id, wikidata_id"),
    selectAll<{ id: number; wikidata_id: string | null }>("competitions", "id, wikidata_id"),
  ]);
  const targets = new Map<string, { type: string; id: number }>();
  for (const [type, list] of [["team", teams], ["person", people], ["competition", competitions]] as const) for (const e of list) if (e.wikidata_id) targets.set(e.wikidata_id, { type, id: e.id });

  const rows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const batch of process.argv.includes("--manual-only") ? [] : chunk([...targets.keys()], 250)) {
    const found = await sparql(`SELECT ?item ?alias WHERE { VALUES ?item { ${batch.map((q) => `wd:${q}`).join(" ")} } ?item skos:altLabel ?alias FILTER (lang(?alias) IN ("en", "es")) }`);
    for (const r of found) {
      const target = targets.get(qid(r.item))!;
      const alias = r.alias.trim();
      // Very short strings and long descriptive phrases are not names people type.
      if (alias.length < 3 || alias.length > 60) continue;
      const key = `${target.type}:${target.id}:${alias.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ entity_type: target.type, entity_id: target.id, alias });
    }
  }
  // Everyday nicknames Wikidata does not list (Barça, PSG, CR7...), from data/mappings/aliases.json.
  const manual = JSON.parse(readFileSync(join(process.cwd(), "data", "mappings", "aliases.json"), "utf8")) as Record<string, Record<string, string[]>>;
  const slugs: Record<string, Map<string, number>> = {
    team: new Map((await selectAll<{ id: number; slug: string; kind: string }>("teams", "id, slug, kind")).filter((t) => t.kind === "club").map((t) => [t.slug, t.id])),
    person: new Map((await selectAll<{ id: number; slug: string }>("people", "id, slug")).map((p) => [p.slug, p.id])),
    competition: new Map((await selectAll<{ id: number; slug: string }>("competitions", "id, slug")).map((c) => [c.slug, c.id])),
  };
  let missing = 0;
  for (const type of ["team", "person", "competition"]) {
    for (const [slug, list] of Object.entries(manual[type] ?? {})) {
      const id = slugs[type].get(slug);
      if (!id) { missing++; console.log(`aliases: no ${type} with slug ${slug}`); continue; }
      for (const alias of list) { const key = `${type}:${id}:${alias.toLowerCase()}`; if (!seen.has(key)) { seen.add(key); rows.push({ entity_type: type, entity_id: id, alias }); } }
    }
  }
  if (process.argv.includes("--manual-only")) rows.splice(0, rows.length, ...rows.filter((r) => Object.values(manual[r.entity_type as string] ?? {}).some((list) => list.includes(r.alias as string))));
  await upsert("search_aliases", rows, "entity_type,entity_id,alias");
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return { entities: targets.size, aliases: rows.length, manual_slugs_not_found: missing };
});
