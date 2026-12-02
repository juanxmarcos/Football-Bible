/** Player and manager facts and careers from Wikidata (CC0), shared by the people importers. */
import { qid, sparql } from "./wikidata";

export const values = (ids: string[]) => ids.map((id) => `wd:${id}`).join(" ");
export const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
export const year = (date?: string) => (date ? Number(date.slice(0, 4)) : null);
export const day = (date?: string) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null);

export const NOT_SENIOR = /\bU-?\d\d\b|under-\d\d|youth|academy|juvenil|primavera|reserve| B$| II$| C$|castilla|atlètic|olympic/i;

export function position(label?: string): "GK" | "DF" | "MF" | "FW" | null {
  if (!label) return null;
  const l = label.toLowerCase();
  if (l.includes("goalkeeper")) return "GK";
  if (/back|defender|sweeper|libero/.test(l)) return "DF";
  if (l.includes("midfield")) return "MF";
  if (/forward|winger|striker|attack/.test(l)) return "FW";
  return null;
}

export type Spell = { person: string; team: string; teamLabel: string; national: boolean; start?: string; end?: string; apps?: string; goals?: string; number?: string };

/** Every team a set of people played for (P54), with dates and, where recorded, appearances and goals. */
export async function playerCareers(people: string[]): Promise<Spell[]> {
  const out: Spell[] = [];
  for (const batch of chunk(people, 60)) {
    const rows = await sparql(`
      SELECT ?person ?team ?teamLabel ?national ?start ?end ?apps ?goals ?number WHERE {
        VALUES ?person { ${values(batch)} }
        ?person p:P54 ?st . ?st ps:P54 ?team .
        ?team rdfs:label ?teamLabel FILTER (lang(?teamLabel) = "en")
        BIND (EXISTS { ?team wdt:P31/wdt:P279* wd:Q6979593 } AS ?national)
        OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
        OPTIONAL { ?st pq:P1350 ?apps } OPTIONAL { ?st pq:P1351 ?goals } OPTIONAL { ?st pq:P1618 ?number }
      }`);
    for (const r of rows) out.push({ ...r, person: qid(r.person), team: qid(r.team), national: r.national === "true" } as Spell);
  }
  return out;
}

/** Roles recorded on a coaching spell that are not the head coach's: such spells are not managerial ones. */
export const NOT_HEAD_COACH = /assistant|goalkeep|fitness|conditioning|youth|academy|under-?\d\d|reserve|analyst|scout|director|technical|physio|set.?piece|interim assistant|coordinator/i;

/** Teams a set of people managed (P6087). Spells Wikidata marks as an assistant's or specialist coach's role are left out. */
export async function managerCareers(people: string[]): Promise<Spell[]> {
  const out: Spell[] = [];
  for (const batch of chunk(people, 60)) {
    const rows = await sparql(`
      SELECT ?person ?team ?teamLabel ?national ?start ?end ?role WHERE {
        VALUES ?person { ${values(batch)} }
        ?person p:P6087 ?st . ?st ps:P6087 ?team .
        ?team rdfs:label ?teamLabel FILTER (lang(?teamLabel) = "en")
        BIND (EXISTS { ?team wdt:P31/wdt:P279* wd:Q6979593 } AS ?national)
        OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
        OPTIONAL { ?st pq:P39 ?roleItem . ?roleItem rdfs:label ?role FILTER (lang(?role) = "en") }
      }`);
    for (const r of rows) {
      if (r.role && NOT_HEAD_COACH.test(r.role) && !/head coach|manager/i.test(r.role)) continue;
      out.push({ ...r, person: qid(r.person), team: qid(r.team), national: r.national === "true" } as Spell);
    }
  }
  return out;
}

export type Facts = { id: string; name: string; nameEs?: string; born?: string; died?: string; birthPlace?: string; country?: string; position?: string; height?: string; enwiki?: string; eswiki?: string; sitelinks: number };

export async function personFacts(people: string[]): Promise<Map<string, Facts>> {
  const out = new Map<string, Facts>();
  for (const batch of chunk(people, 80)) {
    const rows = await sparql(`
      SELECT ?person ?name ?nameEs ?born ?died ?birthPlace ?sportCountry ?citizenship ?positionLabel ?height ?enwiki ?eswiki ?sitelinks WHERE {
        VALUES ?person { ${values(batch)} }
        ?person rdfs:label ?name FILTER (lang(?name) = "en")
        ?person wikibase:sitelinks ?sitelinks .
        OPTIONAL { ?person rdfs:label ?nameEs FILTER (lang(?nameEs) = "es") }
        OPTIONAL { ?person wdt:P569 ?born } OPTIONAL { ?person wdt:P570 ?died }
        OPTIONAL { ?person wdt:P19 ?bp . ?bp rdfs:label ?birthPlace FILTER (lang(?birthPlace) = "en") }
        OPTIONAL { ?person wdt:P1532 ?sportCountry } OPTIONAL { ?person wdt:P27 ?citizenship }
        OPTIONAL { ?person wdt:P413 ?pos . ?pos rdfs:label ?positionLabel FILTER (lang(?positionLabel) = "en") }
        OPTIONAL { ?person wdt:P2048 ?height }
        OPTIONAL { ?en schema:about ?person ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enwiki }
        OPTIONAL { ?es schema:about ?person ; schema:isPartOf <https://es.wikipedia.org/> ; schema:name ?eswiki }
      }`);
    for (const r of rows) {
      const id = qid(r.person);
      const current = out.get(id);
      const country = r.sportCountry ? qid(r.sportCountry) : r.citizenship ? qid(r.citizenship) : undefined;
      if (!current) {
        out.set(id, { id, name: r.name, nameEs: r.nameEs, born: r.born, died: r.died, birthPlace: r.birthPlace, country, position: r.positionLabel, height: r.height, enwiki: r.enwiki, eswiki: r.eswiki, sitelinks: Number(r.sitelinks) });
      } else {
        // Several rows per person: prefer a sporting nationality and a recognised position.
        if (r.sportCountry) current.country = qid(r.sportCountry);
        if (!position(current.position) && position(r.positionLabel)) current.position = r.positionLabel;
      }
    }
  }
  return out;
}

