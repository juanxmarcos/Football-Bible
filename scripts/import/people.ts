/**
 * Imports players and managers of clubs in a current season from Wikidata (CC0):
 * personal facts, club and national-team career, current squad membership and current manager.
 * Usage: npm run import:people [-- --club=arsenal]
 */
import { db, runJob, upsert } from "./lib/db";
import { slugify } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";

const onlyClub = process.argv.find((a) => a.startsWith("--club="))?.split("=")[1];
const values = (ids: string[]) => ids.map((id) => `wd:${id}`).join(" ");
const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const year = (date?: string) => (date ? Number(date.slice(0, 4)) : null);
const day = (date?: string) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null);

const NOT_SENIOR = /\bU-?\d\d\b|under-\d\d|youth|academy|juvenil|primavera|reserve| B$| II$| C$|castilla|atlètic|olympic/i;

function position(label?: string): "GK" | "DF" | "MF" | "FW" | null {
  if (!label) return null;
  const l = label.toLowerCase();
  if (l.includes("goalkeeper")) return "GK";
  if (/back|defender|sweeper|libero/.test(l)) return "DF";
  if (l.includes("midfield")) return "MF";
  if (/forward|winger|striker|attack/.test(l)) return "FW";
  return null;
}

type Spell = { person: string; team: string; teamLabel: string; national: boolean; start?: string; end?: string; apps?: string; goals?: string; number?: string };

/** Every team a set of people played for (P54), with dates and, where recorded, appearances and goals. */
async function playerCareers(people: string[]): Promise<Spell[]> {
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

/** Teams a set of people coached (P6087). */
async function managerCareers(people: string[]): Promise<Spell[]> {
  const out: Spell[] = [];
  for (const batch of chunk(people, 60)) {
    const rows = await sparql(`
      SELECT ?person ?team ?teamLabel ?national ?start ?end WHERE {
        VALUES ?person { ${values(batch)} }
        ?person p:P6087 ?st . ?st ps:P6087 ?team .
        ?team rdfs:label ?teamLabel FILTER (lang(?teamLabel) = "en")
        BIND (EXISTS { ?team wdt:P31/wdt:P279* wd:Q6979593 } AS ?national)
        OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
      }`);
    for (const r of rows) out.push({ ...r, person: qid(r.person), team: qid(r.team), national: r.national === "true" } as Spell);
  }
  return out;
}

type Facts = { id: string; name: string; nameEs?: string; born?: string; died?: string; birthPlace?: string; country?: string; position?: string; height?: string; enwiki?: string; eswiki?: string; sitelinks: number };

async function personFacts(people: string[]): Promise<Map<string, Facts>> {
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

runJob("people", "wikidata", async () => {
  // Clubs playing in a current season.
  const { data: seasonTeams, error } = await db().from("season_teams")
    .select("teams!inner(id, slug, wikidata_id, kind), seasons!inner(is_current)").eq("seasons.is_current", true).eq("teams.kind", "club");
  if (error) throw new Error(error.message);
  const clubs = [...new Map((seasonTeams ?? []).map((r) => r.teams as unknown as { id: number; slug: string; wikidata_id: string }).map((t) => [t.wikidata_id, t])).values()]
    .filter((c) => !onlyClub || c.slug === onlyClub);
  const clubQids = clubs.map((c) => c.wikidata_id);

  // 1. Candidate squad members: an open-ended membership of the club.
  const candidates = new Set<string>();
  for (const batch of chunk(clubQids, 12)) {
    const rows = await sparql(`
      SELECT DISTINCT ?person WHERE {
        VALUES ?club { ${values(batch)} }
        ?person p:P54 ?st . ?st ps:P54 ?club . FILTER NOT EXISTS { ?st pq:P582 ?end }
        ?person wdt:P31 wd:Q5 ; wdt:P21 wd:Q6581097 ; wdt:P569 ?born . FILTER (YEAR(?born) >= 1984)
        FILTER NOT EXISTS { ?person wdt:P570 ?died }
      }`);
    for (const r of rows) candidates.add(qid(r.person));
  }

  // 2. Current managers: the most recent open-ended head coach statement per club.
  const managerByClub = new Map<string, { person: string; start?: string }>();
  for (const batch of chunk(clubQids, 40)) {
    const rows = await sparql(`
      SELECT ?club ?person ?start WHERE {
        VALUES ?club { ${values(batch)} }
        ?club p:P286 ?st . ?st ps:P286 ?person . FILTER NOT EXISTS { ?st pq:P582 ?end }
        ?person wdt:P31 wd:Q5 . OPTIONAL { ?st pq:P580 ?start }
      }`);
    for (const r of rows) {
      const club = qid(r.club);
      const current = managerByClub.get(club);
      if (!current || (r.start ?? "") > (current.start ?? "")) managerByClub.set(club, { person: qid(r.person), start: r.start });
    }
  }
  const managers = new Set([...managerByClub.values()].map((m) => m.person));

  // 3. Careers decide who is really in a squad today: the open-ended club spell must be the player's latest.
  const careers = await playerCareers([...new Set([...candidates, ...managers])]);
  const byPerson = new Map<string, Spell[]>();
  for (const s of careers) byPerson.set(s.person, [...(byPerson.get(s.person) ?? []), s]);

  const clubSet = new Set(clubQids);
  const squad = new Map<string, string>(); // person -> club
  for (const person of candidates) {
    const senior = (byPerson.get(person) ?? []).filter((s) => !s.national && !NOT_SENIOR.test(s.teamLabel));
    const open = senior.filter((s) => !s.end && clubSet.has(s.team)).sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
    if (!open) continue;
    const others = senior.filter((s) => s !== open);
    // With a start date: nothing may have started later. Without one: every other spell must have ended.
    const isLatest = open.start
      ? others.every((s) => (s.start ?? "") <= open.start!)
      : others.every((s) => Boolean(s.end));
    if (isLatest) squad.set(person, open.team);
  }

  const people = [...new Set([...squad.keys(), ...managers])];
  const facts = await personFacts(people);
  const coaching = await managerCareers([...managers]);

  // 4. People rows. Existing slugs never change.
  const [{ data: countries }, { data: existing }, { data: teams }] = await Promise.all([
    db().from("countries").select("id, wikidata_id"),
    db().from("people").select("id, slug, wikidata_id, is_player, is_manager").limit(100000),
    db().from("teams").select("id, wikidata_id").limit(10000),
  ]);
  const countryByQid = new Map((countries ?? []).map((c) => [c.wikidata_id as string, c.id as number]));
  const teamByQid = new Map((teams ?? []).map((t) => [t.wikidata_id as string, t.id as number]));
  const before = new Map((existing ?? []).map((p) => [p.wikidata_id as string, p]));
  const usedSlugs = new Set((existing ?? []).map((p) => p.slug as string));

  const rows = people.filter((id) => facts.has(id)).map((id) => {
    const f = facts.get(id)!;
    let slug = before.get(id)?.slug as string | undefined;
    if (!slug) {
      slug = slugify(f.name) || id.toLowerCase();
      if (usedSlugs.has(slug) && f.born) slug = `${slug}-${f.born.slice(0, 4)}`;
      if (usedSlugs.has(slug)) slug = `${slug}-${id.toLowerCase()}`;
      usedSlugs.add(slug);
    }
    const hadPlayingCareer = (byPerson.get(id) ?? []).length > 0;
    const heightCm = f.height ? Math.round(Number(f.height) * (Number(f.height) < 3 ? 100 : 1)) : null;
    return {
      slug, name: f.name, birth_date: day(f.born), death_date: day(f.died), birth_place: f.birthPlace ?? null,
      country_id: f.country ? countryByQid.get(f.country) ?? null : null,
      is_player: squad.has(id) || hadPlayingCareer || Boolean(before.get(id)?.is_player),
      is_manager: managers.has(id) || Boolean(before.get(id)?.is_manager),
      position: position(f.position), position_detail: f.position ?? null,
      height_cm: heightCm && heightCm > 140 && heightCm < 230 ? heightCm : null,
      retired: !squad.has(id) && hadPlayingCareer,
      wikidata_id: id, wikipedia_en: f.enwiki ?? null, wikipedia_es: f.eswiki ?? null, source: "wikidata",
    };
  });
  await upsert("people", rows, "wikidata_id");

  const { data: after } = await db().from("people").select("id, wikidata_id").limit(100000);
  const personId = new Map((after ?? []).map((p) => [p.wikidata_id as string, p.id as number]));
  const ids = people.map((q) => personId.get(q)).filter((v): v is number => v !== undefined);

  // 5. Spells: replace this run's people wholesale so removed statements disappear too.
  for (const batch of chunk(ids, 200)) {
    await db().from("player_spells").delete().in("person_id", batch).eq("source", "wikidata");
    await db().from("manager_spells").delete().in("person_id", batch).eq("source", "wikidata");
  }
  const num = (v?: string) => (v !== undefined && Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
  const playerSpells = careers.filter((s) => personId.has(s.person) && facts.has(s.person)).map((s, i) => ({
    person_id: personId.get(s.person)!, team_id: teamByQid.get(s.team) ?? null, team_name: s.teamLabel, team_wikidata_id: s.team,
    is_national: s.national, start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end),
    is_current: squad.get(s.person) === s.team && !s.end, is_youth: NOT_SENIOR.test(s.teamLabel),
    shirt_number: num(s.number), appearances: num(s.apps), goals: num(s.goals), source: "wikidata", source_key: `p:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
  }));
  await upsert("player_spells", playerSpells, "source,source_key");

  type ManagerSpellRow = {
    person_id: number; team_id: number | null; team_name: string; team_wikidata_id: string; is_national: boolean;
    start_year: number | null; end_year: number | null; start_date: string | null; end_date: string | null; is_current: boolean; source: string; source_key: string;
  };
  const managerSpells: ManagerSpellRow[] = coaching.filter((s) => personId.has(s.person)).map((s, i) => ({
    person_id: personId.get(s.person)!, team_id: teamByQid.get(s.team) ?? null, team_name: s.teamLabel, team_wikidata_id: s.team,
    is_national: s.national, start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end),
    is_current: managerByClub.get(s.team)?.person === s.person && !s.end, source: "wikidata", source_key: `m:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
  }));
  // A club's current manager is known from the club's own statement even if the person's career list lacks it.
  for (const [club, m] of managerByClub) {
    if (!personId.has(m.person) || managerSpells.some((s) => s.is_current && s.team_wikidata_id === club)) continue;
    managerSpells.push({
      person_id: personId.get(m.person)!, team_id: teamByQid.get(club) ?? null, team_name: "", team_wikidata_id: club, is_national: false,
      start_year: year(m.start), end_year: null, start_date: day(m.start), end_date: null, is_current: true, source: "wikidata", source_key: `m:${m.person}:${club}:current`,
    });
  }
  await upsert("manager_spells", managerSpells, "source,source_key");

  // 6. Wikipedia language count: a simple fame signal used later by the grade formulas.
  const today = new Date().toISOString().slice(0, 10);
  const metrics = people.filter((q) => personId.has(q) && facts.has(q)).flatMap((q) => {
    const base = { entity_id: personId.get(q)!, metric: "wikipedia_languages", value: facts.get(q)!.sitelinks, as_of: today, source: "wikidata" };
    return [...(squad.has(q) || (byPerson.get(q) ?? []).length > 0 ? [{ ...base, entity_type: "player" }] : []), ...(managers.has(q) ? [{ ...base, entity_type: "manager" }] : [])];
  });
  await upsert("entity_metrics", metrics, "entity_type,entity_id,metric");

  const refreshed = await db().rpc("refresh_search_index");
  if (refreshed.error) throw new Error(`refresh_search_index: ${refreshed.error.message}`);
  return { clubs: clubs.length, squad_players: squad.size, managers: managers.size, people: rows.length, player_spells: playerSpells.length, manager_spells: managerSpells.length };
});
