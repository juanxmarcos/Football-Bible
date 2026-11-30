/**
 * Lists Wikidata football clubs whose name contains some text, to fill data/mappings/team-names.json by hand.
 * Usage: npm run import:find-club -- Q29 coru     (country Wikidata id, text)
 */
import { qid, sparql } from "./lib/wikidata";

const [country, ...text] = process.argv.slice(2);
const rows = await sparql(`
  SELECT ?club ?clubLabel ?sitelinks WHERE {
    ?club wdt:P31/wdt:P279* wd:Q476028 ; wdt:P17 wd:${country} ; wikibase:sitelinks ?sitelinks ; rdfs:label ?name .
    FILTER (CONTAINS(LCASE(?name), "${text.join(" ").toLowerCase()}"))
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  } GROUP BY ?club ?clubLabel ?sitelinks ORDER BY DESC(?sitelinks) LIMIT 8`);
for (const row of rows) console.log(qid(row.club), row.clubLabel, `(${row.sitelinks} sitelinks)`);
