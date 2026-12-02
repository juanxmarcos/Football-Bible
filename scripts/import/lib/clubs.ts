import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db, selectAll, upsert } from "./db";
import { slugify } from "./slug";
import { qid, sparql } from "./wikidata";

const MAPPING_FILE = join(process.cwd(), "data", "mappings", "team-names.json");

/** Source team name -> Wikidata id, grouped by a scope such as "england". Committed so matches stay stable. */
type NameMap = Record<string, Record<string, string>>;

export function loadNameMap(): NameMap {
  return existsSync(MAPPING_FILE) ? (JSON.parse(readFileSync(MAPPING_FILE, "utf8")) as NameMap) : {};
}

export function saveNameMap(map: NameMap): void {
  const sorted = Object.fromEntries(
    Object.keys(map).sort().map((scope) => [scope, Object.fromEntries(Object.entries(map[scope]).sort(([a], [b]) => a.localeCompare(b)))]),
  );
  writeFileSync(MAPPING_FILE, JSON.stringify(sorted, null, 2) + "\n");
}

const NOT_FIRST_TEAM = /women|ladies|femen|féminin|frauen| B$| II$|reserve|under-|u-?\d\d|youth|academy|futsal|basket|handball|season/i;

type Candidate = { id: string; sitelinks: number; names: string[] };

/** Every football club filed under the given countries, with its English and local names and aliases. */
async function fetchCountryClubs(countries: string[], languages: string[]): Promise<Candidate[]> {
  const byId = new Map<string, Candidate>();
  for (const country of countries) {
    const rows = await sparql(`
      SELECT ?club ?sitelinks ?name WHERE {
        ?club wdt:P31/wdt:P279* wd:Q476028 ; wdt:P17 wd:${country} ; wikibase:sitelinks ?sitelinks .
        FILTER (?sitelinks >= 3)
        { ?club rdfs:label ?name } UNION { ?club skos:altLabel ?name } UNION { ?club wdt:P1448 ?name } UNION { ?club wdt:P1813 ?name }
        FILTER (lang(?name) IN (${languages.map((l) => `"${l}"`).join(", ")}))
      }`);
    for (const row of rows) {
      const id = qid(row.club);
      if (!byId.has(id)) byId.set(id, { id, sitelinks: Number(row.sitelinks), names: [] });
      byId.get(id)!.names.push(row.name);
    }
  }
  return [...byId.values()].filter((c) => !c.names.slice(0, 1).some((n) => NOT_FIRST_TEAM.test(n)));
}

const NOISE = new Set(["fc", "afc", "cf", "sc", "ac", "as", "ss", "ssc", "us", "rc", "cd", "ud", "sd", "rcd", "sv", "vfb", "vfl", "tsg", "fsv", "ogc", "bc", "calcio",
  "club", "football", "futbol", "de", "the", "and", "1", "04", "05", "1846", "1899", "1909", "1913", "1919", "sad", "balompie", "spvgg", "bsc", "losc", "stade", "olympique", "hsc", "cfc"]);

/** "1. FC Köln" and "FC Koln" both become "koln". */
function matchKey(name: string, strict: boolean): string {
  const tokens = slugify(name.replace(/\./g, " ")).split("-").filter(Boolean);
  // Loose matching also ignores founding years and numbers ("St. Pauli 1910", "Mainz 05").
  const kept = strict ? tokens : tokens.filter((t) => !NOISE.has(t) && !/^\d+$/.test(t));
  return (kept.length > 0 ? kept : tokens).join(" ");
}

/**
 * Resolves source team names to Wikidata ids. Known names come from the mapping file; new names are
 * matched against every club in the country (exact name first, then ignoring words like "FC"), and the
 * best-known club wins a tie. Returns the names that could not be resolved so they can be added by hand.
 */
export async function resolveTeamNames(
  scope: string, names: string[], countries: string[], languages: string[],
): Promise<{ resolved: Map<string, string>; unresolved: string[] }> {
  const map = loadNameMap();
  const known = (map[scope] ??= {});
  const unknown = names.filter((n) => !known[n]);
  const unresolved: string[] = [];
  if (unknown.length > 0) {
    const candidates = await fetchCountryClubs(countries, languages);
    for (const strict of [true, false]) {
      const index = new Map<string, Candidate>();
      for (const c of candidates) {
        for (const n of c.names) {
          const key = matchKey(n, strict);
          const current = index.get(key);
          if (!current || c.sitelinks > current.sitelinks) index.set(key, c);
        }
      }
      for (const name of unknown) {
        if (!known[name] && index.has(matchKey(name, strict))) known[name] = index.get(matchKey(name, strict))!.id;
      }
    }
    unresolved.push(...unknown.filter((n) => !known[n]));
  }
  saveNameMap(map);
  return { resolved: new Map(names.filter((n) => known[n]).map((n) => [n, known[n]])), unresolved };
}

/** "Manchester United F.C." -> "Manchester United"; "A.C. Milan" -> "AC Milan"; "FC Barcelona" -> "Barcelona". */
export function displayName(label: string): string {
  const undotted = label.replace(/\b((?:[A-Za-z]\.){2,})/g, (m) => m.replace(/\./g, ""));
  const cleaned = undotted
    .replace(/\s+(FC|AFC|CF|SAD|S\.A\.D\.)$/i, "")
    .replace(/^(FC|AFC)\s+/i, "")
    .replace(/\s+\d{4}$/, "")
    .trim();
  return cleaned || label;
}

/** Hand-picked names where neither Wikidata nor the results source gives the common one. */
const DISPLAY_OVERRIDES: Record<string, string> = { Q13385: "SPAL", Q8682: "Real Madrid", Q7156: "Barcelona" };

/**
 * Wikidata labels are sometimes the full legal name ("Real Madrid Club de Fútbol"). When the results
 * source uses a clearly shorter name for the same club, prefer that.
 */
function pickName(label: string, sourceNames: string[]): string {
  const fromLabel = displayName(label);
  const shortest = sourceNames.map(displayName).sort((a, b) => a.length - b.length)[0];
  return shortest && fromLabel.length - shortest.length >= 6 ? shortest : fromLabel;
}

type ClubFacts = {
  id: string; label: string; labelEs?: string; inception?: string; venue?: string; venueLabel?: string;
  capacity?: string; venueCity?: string; hq?: string; website?: string; enwiki?: string; eswiki?: string; country?: string;
};

async function fetchClubFacts(ids: string[]): Promise<ClubFacts[]> {
  const out = new Map<string, ClubFacts>();
  for (let i = 0; i < ids.length; i += 60) {
    const batch = ids.slice(i, i + 60);
    const rows = await sparql(`
      SELECT ?club ?label ?labelEs ?inception ?venue ?venueLabel ?capacity ?venueCity ?hq ?website ?enwiki ?eswiki ?country WHERE {
        VALUES ?club { ${batch.map((id) => `wd:${id}`).join(" ")} }
        ?club rdfs:label ?label FILTER (lang(?label) = "en")
        OPTIONAL { ?club rdfs:label ?labelEs FILTER (lang(?labelEs) = "es") }
        OPTIONAL { ?club wdt:P571 ?inception }
        OPTIONAL { ?club wdt:P17 ?country }
        OPTIONAL {
          # Current home ground only: skip former stadiums (those with an end date).
          ?club p:P115 ?venueStatement .
          ?venueStatement ps:P115 ?venue .
          FILTER NOT EXISTS { ?venueStatement pq:P582 ?venueEnd }
          FILTER NOT EXISTS { ?venue wdt:P576 ?demolished }
          ?venue rdfs:label ?venueLabel FILTER (lang(?venueLabel) = "en")
          OPTIONAL { ?venue wdt:P1083 ?capacity }
          OPTIONAL { ?venue wdt:P131 ?vc . ?vc rdfs:label ?venueCity FILTER (lang(?venueCity) = "en") }
        }
        OPTIONAL { ?club wdt:P159 ?hqItem . ?hqItem rdfs:label ?hq FILTER (lang(?hq) = "en") }
        OPTIONAL { ?club wdt:P856 ?website }
        OPTIONAL { ?enArticle schema:about ?club ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enwiki }
        OPTIONAL { ?esArticle schema:about ?club ; schema:isPartOf <https://es.wikipedia.org/> ; schema:name ?eswiki }
      }`);
    for (const row of rows) {
      const id = qid(row.club);
      const current = out.get(id);
      if (!current) {
        out.set(id, { ...(row as unknown as ClubFacts), id, venue: row.venue ? qid(row.venue) : undefined, country: row.country ? qid(row.country) : undefined });
      } else {
        // Several rows per club: keep the earliest founding date and the largest stadium.
        if (row.inception && (!current.inception || row.inception < current.inception)) current.inception = row.inception;
        if (row.capacity && Number(row.capacity) > Number(current.capacity ?? 0)) {
          Object.assign(current, { venue: qid(row.venue), venueLabel: row.venueLabel, capacity: row.capacity, venueCity: row.venueCity });
        }
      }
    }
  }
  return [...out.values()];
}

/**
 * Creates or refreshes clubs (and their stadiums) from Wikidata. Existing slugs never change, and any
 * column named in a team's locked_fields keeps its current value. Returns Wikidata id -> teams.id.
 */
export async function upsertClubs(
  ids: string[], defaultCountryId: number | null, detailLevel: "full" | "basic" = "full", sourceNames: Map<string, string[]> = new Map(),
): Promise<Map<string, number>> {
  const unique = [...new Set(ids)];
  const facts = await fetchClubFacts(unique);

  const { data: countries } = await db().from("countries").select("id, wikidata_id");
  const countryByQid = new Map((countries ?? []).map((c) => [c.wikidata_id as string, c.id as number]));

  const stadiums = facts.filter((f) => f.venue).map((f) => ({
    wikidata_id: f.venue!, name: f.venueLabel!, city: f.venueCity ?? null,
    capacity: f.capacity ? Math.round(Number(f.capacity)) : null, source: "wikidata",
  }));
  await upsert("stadiums", [...new Map(stadiums.map((s) => [s.wikidata_id, s])).values()], "wikidata_id");
  const { data: stadiumRows } = await db().from("stadiums").select("id, wikidata_id");
  const stadiumByQid = new Map((stadiumRows ?? []).map((s) => [s.wikidata_id as string, s.id as number]));

  // Read in pages: the API returns at most 1,000 rows, and there are more clubs than that.
  const existingRows = (await selectAll<Record<string, unknown>>("teams", "*")).filter((t) => t.kind === "club");
  const existing = new Map((existingRows ?? []).map((t) => [t.wikidata_id as string, t]));
  const usedSlugs = new Set((existingRows ?? []).map((t) => t.slug as string));

  const rows = facts.map((f) => {
    const before = existing.get(f.id);
    // A known club keeps its name unless this run brings names from a results source.
    const name = DISPLAY_OVERRIDES[f.id] ?? (before && !sourceNames.has(f.id) ? (before.name as string) : pickName(f.label, sourceNames.get(f.id) ?? []));
    let slug = before?.slug as string | undefined;
    if (!slug) {
      slug = slugify(name);
      if (usedSlugs.has(slug)) slug = slugify(f.label);
      if (usedSlugs.has(slug)) slug = `${slug}-${f.id.toLowerCase()}`;
      usedSlugs.add(slug);
    }
    const row: Record<string, unknown> = {
      kind: "club", slug, name, official_name: f.label,
      // Monaco plays in France but is its own country; everything else takes the league's country.
      country_id: (f.country === "Q235" ? countryByQid.get("Q235") : undefined) ?? defaultCountryId ?? (before?.country_id as number | null | undefined) ?? (f.country ? countryByQid.get(f.country) ?? null : null),
      city: f.venueCity ?? f.hq ?? null,
      founded_year: f.inception ? Number(f.inception.slice(0, 4)) : null,
      stadium_id: f.venue ? stadiumByQid.get(f.venue) ?? null : null,
      website: f.website ?? null, wikidata_id: f.id, wikipedia_en: f.enwiki ?? null, wikipedia_es: f.eswiki ?? null,
      detail_level: before?.detail_level === "full" ? "full" : detailLevel, source: "wikidata",
    };
    for (const field of (before?.locked_fields as string[] | undefined) ?? []) row[field] = before![field];
    return row;
  });
  await upsert("teams", rows, "wikidata_id");

  const after = (await selectAll<{ id: number; wikidata_id: string | null; name: string; kind: string }>("teams", "id, wikidata_id, name, kind")).filter((t) => t.kind === "club");
  const idByQid = new Map((after ?? []).map((t) => [t.wikidata_id as string, t.id as number]));

  // Spanish name only where it differs from the English one and is not the long legal name
  // ("Bayern de Múnich" is kept, "Fútbol Club Barcelona" is not).
  const nameById = new Map((after ?? []).map((t) => [t.id as number, t.name as string]));
  const translations = facts
    .filter((f) => f.labelEs && idByQid.has(f.id))
    .map((f) => ({ entity_type: "team", entity_id: idByQid.get(f.id)!, locale: "es", name: displayName(f.labelEs!) }))
    .filter((tr) => tr.name !== nameById.get(tr.entity_id) && tr.name.length <= nameById.get(tr.entity_id)!.length + 4);
  await upsert("translations", translations, "entity_type,entity_id,locale");

  return idByQid;
}
