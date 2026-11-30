/**
 * Imports countries from Wikidata (CC0) with English and Spanish names.
 * FIFA codes and confederations are filled in by the national teams import.
 * Usage: npm run import:countries [-- --dry-run]
 */
import { db, runJob, upsert } from "./lib/db";
import { env } from "./lib/env";
import { slugify, uniqueSlugs } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";

// Every territory with an ISO 3166-1 alpha-2 code, plus the four UK home nations, which have
// their own football associations but no ISO code of their own.
const QUERY = `
SELECT ?country ?iso2 ?nameEn ?nameEs WHERE {
  {
    SELECT ?country (SAMPLE(?iso) AS ?iso2) WHERE {
      { ?country wdt:P297 ?iso . FILTER NOT EXISTS { ?country wdt:P576 ?dissolved } }
      UNION { VALUES ?country { wd:Q21 wd:Q22 wd:Q25 wd:Q26 } }
    } GROUP BY ?country
  }
  SERVICE wikibase:label {
    bd:serviceParam wikibase:language "en" .
    ?country rdfs:label ?nameEn .
  }
  SERVICE wikibase:label {
    bd:serviceParam wikibase:language "es,en" .
    ?country rdfs:label ?nameEs .
  }
}
ORDER BY ?nameEn`;

const UK_CODES: Record<string, string> = { Q21: "GB-ENG", Q22: "GB-SCT", Q25: "GB-WLS", Q26: "GB-NIR" };

// Names where the common football usage differs from the Wikidata label.
const NAME_OVERRIDES: Record<string, string> = {
  Q29999: "Netherlands", // "Kingdom of the Netherlands"
  Q148: "China", // "People's Republic of China"
};

runJob("countries", "wikidata", async () => {
  const rows = await sparql(QUERY);
  type Row = { country: string; iso2?: string; nameEn: string; nameEs?: string };
  // Wikidata has a few items sharing one ISO code (e.g. Antarctica); keep one per code.
  const seenCodes = new Set<string>();
  const items: Row[] = [];
  for (const row of rows as Row[]) {
    if (row.iso2 && seenCodes.has(row.iso2)) continue;
    if (row.iso2) seenCodes.add(row.iso2);
    items.push({ ...row, nameEn: NAME_OVERRIDES[qid(row.country)] ?? row.nameEn });
  }
  const slugs = uniqueSlugs(items, (row) => slugify(row.nameEn), (row) => qid(row.country).toLowerCase());

  const countries = items.map((row) => ({
    slug: slugs.get(row)!,
    name: row.nameEn,
    iso2: row.iso2 ?? UK_CODES[qid(row.country)] ?? null,
    wikidata_id: qid(row.country),
  }));
  await upsert("countries", countries, "wikidata_id");

  let translated = 0;
  if (env.dryRun) {
    translated = items.filter((row) => row.nameEs).length;
  } else {
    const { data, error } = await db().from("countries").select("id, wikidata_id");
    if (error) throw new Error(error.message);
    const idByQid = new Map((data ?? []).map((c) => [c.wikidata_id, c.id]));
    const esSlugs = uniqueSlugs(items, (row) => slugify(row.nameEs ?? row.nameEn), (row) => qid(row.country).toLowerCase());
    const translations = items
      .filter((row) => row.nameEs && idByQid.has(qid(row.country)))
      .map((row) => ({
        entity_type: "country",
        entity_id: idByQid.get(qid(row.country))!,
        locale: "es",
        name: row.nameEs,
        slug: esSlugs.get(row)!,
      }));
    translated = await upsert("translations", translations, "entity_type,entity_id,locale");
  }
  return { countries: countries.length, translations_es: translated };
});
