/**
 * Imports players and managers of clubs in the current league seasons.
 *  - Who is at each club now, the head coach and this season's scorers: football-data.org API.
 *  - Career history, birthplace, height: Wikidata (CC0), matched by date of birth and name.
 * Needs FOOTBALL_DATA_API_KEY in .env.local.
 * Usage: npm run import:people [-- --league=premier-league]
 */
import { CURRENT_SEASON_START, LEAGUES, seasonSlug } from "./config";
import { resolveTeamNames } from "./lib/clubs";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { fetchWithRetry } from "./lib/http";
import { slugify } from "./lib/slug";
import { qid, sparql } from "./lib/wikidata";

const onlyLeague = process.argv.find((a) => a.startsWith("--league="))?.split("=")[1];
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

// ---------- football-data.org ----------
type ApiPerson = { id: number; name: string; position?: string | null; dateOfBirth?: string | null; nationality?: string | null };
type ApiTeam = { id: number; name: string; coach?: ApiPerson | null; squad?: ApiPerson[] };
type ApiScorer = { player: ApiPerson; team: { id: number; name: string }; playedMatches: number | null; goals: number | null; assists: number | null };

let lastCall = 0;
async function api<T>(path: string): Promise<T> {
  const wait = lastCall + 6500 - Date.now(); // free tier: 10 calls per minute
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
  const response = await fetchWithRetry(`https://api.football-data.org/v4${path}`, { headers: { "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY ?? "" } });
  return (await response.json()) as T;
}

function apiPosition(label?: string | null): "GK" | "DF" | "MF" | "FW" | null {
  if (!label) return null;
  const l = label.toLowerCase();
  if (l.includes("keeper")) return "GK";
  if (/defen|back/.test(l)) return "DF";
  if (l.includes("midfield")) return "MF";
  if (/offen|forward|wing|striker|attack/.test(l)) return "FW";
  return null;
}

// ---------- matching API people to Wikidata ----------
const tokens = (name: string) => slugify(name).split("-").filter((t) => t.length >= 3);

/** Finds the Wikidata item for each person: a footballer or manager born on the same day who shares a name. */
async function matchToWikidata(people: ApiPerson[]): Promise<Map<number, string>> {
  const withDob = people.filter((p) => p.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(p.dateOfBirth));
  const byDob = new Map<string, { id: string; names: string[] }[]>();
  for (const batch of chunk([...new Set(withDob.map((p) => p.dateOfBirth!))], 40)) {
    const rows = await sparql(`
      SELECT ?person ?dob ?name WHERE {
        VALUES ?dob { ${batch.map((d) => `"${d}T00:00:00Z"^^xsd:dateTime`).join(" ")} }
        ?person wdt:P569 ?dob ; wdt:P106 ?job . VALUES ?job { wd:Q937857 wd:Q628099 }
        { ?person rdfs:label ?name } UNION { ?person skos:altLabel ?name }
        FILTER (lang(?name) IN ("en", "es", "de", "fr", "it", "pt"))
      }`);
    const byPerson = new Map<string, { id: string; dob: string; names: string[] }>();
    for (const r of rows) {
      const id = qid(r.person);
      if (!byPerson.has(id)) byPerson.set(id, { id, dob: r.dob.slice(0, 10), names: [] });
      byPerson.get(id)!.names.push(r.name);
    }
    for (const c of byPerson.values()) byDob.set(c.dob, [...(byDob.get(c.dob) ?? []), c]);
  }

  const out = new Map<number, string>();
  for (const p of withDob) {
    const mine = new Set(tokens(p.name));
    const scored = (byDob.get(p.dateOfBirth!) ?? [])
      .map((c) => ({ id: c.id, score: Math.max(...c.names.map((n) => tokens(n).filter((t) => mine.has(t)).length)) }))
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score);
    // Accept a clear winner only: one candidate, or one that shares more of the name than any other.
    if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) out.set(p.id, scored[0].id);
  }
  return out;
}

runJob("people", "football-data+wikidata", async () => {
  const slug = seasonSlug(CURRENT_SEASON_START);
  const [countries, teamsInDb, existing] = await Promise.all([
    selectAll<{ id: number; name: string; wikidata_id: string }>("countries", "id, name, wikidata_id"),
    selectAll<{ id: number; wikidata_id: string }>("teams", "id, wikidata_id"),
    selectAll<{ id: number; slug: string; wikidata_id: string | null; football_data_id: number | null; is_player: boolean; is_manager: boolean; locked_fields: string[] } & Record<string, unknown>>(
      "people", "id, slug, wikidata_id, football_data_id, is_player, is_manager, locked_fields, name, birth_date, birth_place, position, height_cm"),
  ]);
  const countryByName = new Map(countries.map((c) => [c.name.toLowerCase(), c.id]));
  const countryByQid = new Map(countries.map((c) => [c.wikidata_id, c.id]));
  const teamByQid = new Map(teamsInDb.map((t) => [t.wikidata_id, t.id]));

  // 1. Squads, coaches and scorers from the API.
  type Member = { person: ApiPerson; teamId: number; role: "player" | "manager" };
  const members: Member[] = [];
  const scorers: { scorer: ApiScorer; seasonId: number; teamId: number }[] = [];
  for (const league of LEAGUES.filter((l) => !onlyLeague || l.slug === onlyLeague)) {
    const { data: season } = await db().from("seasons").select("id, competitions!inner(slug)").eq("competitions.slug", league.slug).eq("slug", slug).single();
    if (!season) throw new Error(`${league.slug}: season ${slug} is missing; run import:current first`);
    const { teams } = await api<{ teams: ApiTeam[] }>(`/competitions/${league.footballData}/teams?season=${CURRENT_SEASON_START}`);
    const { resolved, unresolved } = await resolveTeamNames(league.countrySlug, teams.map((t) => t.name), league.clubCountries, league.languages);
    if (unresolved.length > 0) throw new Error(`Unresolved team names for ${league.slug}: ${unresolved.join(" | ")}`);
    const teamId = (name: string) => teamByQid.get(resolved.get(name)!)!;

    for (const t of teams) await db().from("teams").update({ football_data_id: t.id }).eq("wikidata_id", resolved.get(t.name)!);
    for (const team of teams) {
      for (const player of team.squad ?? []) members.push({ person: player, teamId: teamId(team.name), role: "player" });
      if (team.coach?.id && team.coach.name) members.push({ person: team.coach, teamId: teamId(team.name), role: "manager" });
    }
    const top = await api<{ scorers: ApiScorer[] }>(`/competitions/${league.footballData}/scorers?season=${CURRENT_SEASON_START}&limit=100`);
    const teamIdByApiId = new Map(teams.map((t) => [t.id, teamId(t.name)]));
    for (const scorer of top.scorers) {
      const id = teamIdByApiId.get(scorer.team.id);
      if (id) scorers.push({ scorer, seasonId: season.id as number, teamId: id });
    }
  }

  // Every other club competition with a football-data code (more leagues, Champions League, Copa Libertadores):
  // squads and coaches of clubs not covered above, plus each competition's scorers.
  if (!onlyLeague) {
    const withApiId = await selectAll<{ id: number; football_data_id: number | null }>("teams", "id, football_data_id");
    const teamIdByApiId = new Map(withApiId.filter((t) => t.football_data_id).map((t) => [t.football_data_id!, t.id]));
    const covered = new Set(LEAGUES.map((l) => l.slug));
    const others = (await selectAll<{ slug: string; team_kind: string; external_ids: Record<string, string> }>("competitions", "slug, team_kind, external_ids"))
      .filter((c) => c.team_kind === "club" && c.external_ids?.football_data && !covered.has(c.slug));
    for (const competition of others) {
      const code = competition.external_ids.football_data;
      const { data: season } = await db().from("seasons").select("id, start_year, competitions!inner(slug)").eq("competitions.slug", competition.slug).eq("is_current", true).maybeSingle();
      if (!season) continue;
      const alreadyCovered = new Set(members.map((m) => m.teamId));
      const { teams } = await api<{ teams: ApiTeam[] }>(`/competitions/${code}/teams?season=${season.start_year}`);
      for (const team of teams) {
        const id = teamIdByApiId.get(team.id);
        if (!id || alreadyCovered.has(id)) continue;
        for (const player of team.squad ?? []) members.push({ person: player, teamId: id, role: "player" });
        if (team.coach?.id && team.coach.name) members.push({ person: team.coach, teamId: id, role: "manager" });
      }
      const top = await api<{ scorers: ApiScorer[] }>(`/competitions/${code}/scorers?season=${season.start_year}&limit=100`);
      for (const scorer of top.scorers) {
        const id = teamIdByApiId.get(scorer.team.id);
        if (id) scorers.push({ scorer, seasonId: season.id as number, teamId: id });
      }
    }
  }

  // World Cup squads and national team coaches.
  const tournamentSquads: { person: ApiPerson; teamId: number; seasonId: number }[] = [];
  if (!onlyLeague) {
    const withApiId = await selectAll<{ id: number; kind: string; football_data_id: number | null }>("teams", "id, kind, football_data_id");
    const nationalByApiId = new Map(withApiId.filter((t) => t.football_data_id && t.kind === "national").map((t) => [t.football_data_id!, t.id]));
    const { data: season } = await db().from("seasons").select("id, slug, competitions!inner(slug)").eq("competitions.slug", "world-cup").eq("is_current", true).maybeSingle();
    if (season) {
      const { teams } = await api<{ teams: ApiTeam[] }>(`/competitions/WC/teams?season=${season.slug}`);
      for (const team of teams) {
        const id = nationalByApiId.get(team.id);
        if (!id) continue;
        for (const player of team.squad ?? []) tournamentSquads.push({ person: player, teamId: id, seasonId: season.id as number });
        if (team.coach?.id && team.coach.name) members.push({ person: team.coach, teamId: id, role: "manager" });
      }
      const top = await api<{ scorers: ApiScorer[] }>(`/competitions/WC/scorers?season=${season.slug}&limit=100`);
      for (const scorer of top.scorers) {
        const id = nationalByApiId.get(scorer.team.id);
        if (id) scorers.push({ scorer, seasonId: season.id as number, teamId: id });
      }
    }
  }

  // 2. Match to Wikidata, then fetch facts and careers for everyone matched.
  const apiPeople = [...new Map([...tournamentSquads.map((m) => m.person), ...scorers.map((s) => s.scorer.player), ...members.map((m) => m.person)].map((p) => [p.id, p])).values()];
  const qidByApiId = await matchToWikidata(apiPeople);
  // A link made earlier (by an earlier run, the re-link pass or by hand) stands when the matcher finds nothing.
  for (const p of existing) if (p.wikidata_id && p.football_data_id && !qidByApiId.has(p.football_data_id) && ![...qidByApiId.values()].includes(p.wikidata_id)) qidByApiId.set(p.football_data_id, p.wikidata_id);
  const matched = [...new Set(qidByApiId.values())];
  const facts = await personFacts(matched);
  const careers = await playerCareers(matched);
  const managerApiIds = new Set(members.filter((m) => m.role === "manager").map((m) => m.person.id));
  const coaching = await managerCareers([...new Set([...managerApiIds].map((id) => qidByApiId.get(id)).filter((q): q is string => Boolean(q)))]);
  const hasCareer = new Set(careers.map((s) => s.person));

  // 3. People rows. Existing slugs never change.
  const beforeByQid = new Map(existing.filter((p) => p.wikidata_id).map((p) => [p.wikidata_id!, p]));
  const beforeByApi = new Map(existing.filter((p) => p.football_data_id).map((p) => [p.football_data_id!, p]));
  const usedSlugs = new Set(existing.map((p) => p.slug));
  const playerApiIds = new Set([...members.filter((m) => m.role === "player").map((m) => m.person.id), ...scorers.map((s) => s.scorer.player.id), ...tournamentSquads.map((m) => m.person.id)]);

  // A person first seen without a Wikidata match and matched later would collide on the API id: drop the old row.
  const stale = existing.filter((p) => !p.wikidata_id && p.football_data_id && qidByApiId.has(p.football_data_id)).map((p) => p.id);
  for (const batch of chunk(stale, 200)) await db().from("people").delete().in("id", batch);

  const usedQids = new Set<string>();
  const withQid: Record<string, unknown>[] = [];
  const withoutQid: Record<string, unknown>[] = [];
  for (const p of apiPeople) {
    let q = qidByApiId.get(p.id);
    if (q && usedQids.has(q)) q = undefined; // two API people matched one item: keep the first
    if (q) usedQids.add(q);
    const f = q ? facts.get(q) : undefined;
    // Reuse an existing row found by API id only if it is the same person (same Wikidata item, or none yet).
    const byApi = beforeByApi.get(p.id);
    const before = (q ? beforeByQid.get(q) : undefined) ?? (byApi && (!byApi.wikidata_id || byApi.wikidata_id === q) ? byApi : undefined);
    let personSlug: string | undefined = before?.slug;
    if (!personSlug) {
      personSlug = slugify(p.name) || `person-${p.id}`;
      if (usedSlugs.has(personSlug) && p.dateOfBirth) personSlug = `${personSlug}-${p.dateOfBirth.slice(0, 4)}`;
      if (usedSlugs.has(personSlug)) personSlug = `${personSlug}-${p.id}`;
      usedSlugs.add(personSlug);
    }
    const heightCm = f?.height ? Math.round(Number(f.height) * (Number(f.height) < 3 ? 100 : 1)) : null;
    const row: Record<string, unknown> = {
      slug: personSlug, name: p.name, birth_date: day(p.dateOfBirth ?? undefined), birth_place: f?.birthPlace ?? null,
      country_id: (p.nationality ? countryByName.get(p.nationality.toLowerCase()) : undefined) ?? (f?.country ? countryByQid.get(f.country) ?? null : null),
      is_player: playerApiIds.has(p.id) || (q ? hasCareer.has(q) : false) || Boolean(before?.is_player),
      is_manager: managerApiIds.has(p.id) || Boolean(before?.is_manager),
      position: apiPosition(p.position) ?? position(f?.position), position_detail: p.position ?? f?.position ?? null,
      height_cm: heightCm && heightCm > 140 && heightCm < 230 ? heightCm : null,
      retired: !playerApiIds.has(p.id) && Boolean(q && hasCareer.has(q)),
      wikidata_id: q ?? null, football_data_id: p.id, wikipedia_en: f?.enwiki ?? null, wikipedia_es: f?.eswiki ?? null,
      source: q ? "football-data+wikidata" : "football-data",
    };
    // Facts edited in the admin area are locked: keep the stored value.
    for (const field of before?.locked_fields ?? []) if (field in row) row[field] = before![field];
    (q ? withQid : withoutQid).push(row);
  }
  // An API id that now belongs to a different Wikidata item must be released from its old row first.
  const moving = withQid
    .filter((r) => { const b = beforeByApi.get(r.football_data_id as number); return b && b.wikidata_id && b.wikidata_id !== r.wikidata_id; })
    .map((r) => r.football_data_id as number);
  for (const batch of chunk(moving, 300)) await db().from("people").update({ football_data_id: null }).in("football_data_id", batch);
  await upsert("people", withQid, "wikidata_id");
  await upsert("people", withoutQid, "football_data_id");

  const after = await selectAll<{ id: number; wikidata_id: string | null; football_data_id: number | null }>("people", "id, wikidata_id, football_data_id");
  const idByApi = new Map(after.filter((p) => p.football_data_id).map((p) => [p.football_data_id!, p.id]));
  const idByQid = new Map(after.filter((p) => p.wikidata_id).map((p) => [p.wikidata_id!, p.id]));
  const touched = apiPeople.map((p) => idByApi.get(p.id)).filter((v): v is number => v !== undefined);

  // 4. Spells: replace wholesale for the people in this run.
  for (const batch of chunk(touched, 200)) {
    await db().from("player_spells").delete().in("person_id", batch);
    await db().from("manager_spells").delete().in("person_id", batch);
  }
  const num = (v?: string) => (v !== undefined && Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
  const currentTeamOf = new Map(members.filter((m) => m.role === "player").map((m) => [idByApi.get(m.person.id)!, m.teamId]));
  const playerSpells: Record<string, unknown>[] = careers.filter((s) => idByQid.has(s.person)).map((s, i) => {
    const personId = idByQid.get(s.person)!;
    const teamId = teamByQid.get(s.team) ?? null;
    return {
      person_id: personId, team_id: teamId, team_name: s.teamLabel, team_wikidata_id: s.team, is_national: s.national,
      start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end),
      is_current: !s.end && teamId !== null && currentTeamOf.get(personId) === teamId, is_youth: NOT_SENIOR.test(s.teamLabel),
      shirt_number: num(s.number), appearances: num(s.apps), goals: num(s.goals), source: "wikidata", source_key: `p:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
    };
  });
  // Squad members whose career on Wikidata does not (yet) show the current club still belong to the squad.
  for (const [personId, teamId] of currentTeamOf) {
    const current = playerSpells.filter((s) => s.person_id === personId && s.is_current);
    // Keep only the most recent matching spell as the current one.
    current.sort((a, b) => Number(b.start_year ?? 0) - Number(a.start_year ?? 0)).slice(1).forEach((s) => { s.is_current = false; });
    if (current.length === 0) {
      playerSpells.push({
        person_id: personId, team_id: teamId, team_name: null, team_wikidata_id: null, is_national: false, start_year: null, end_year: null, start_date: null, end_date: null,
        is_current: true, is_youth: false, shirt_number: null, appearances: null, goals: null, source: "football-data", source_key: `fd:${personId}:${teamId}`,
      });
    }
  }
  await upsert("player_spells", playerSpells, "source,source_key");

  const currentManagerTeam = new Map(members.filter((m) => m.role === "manager").map((m) => [idByApi.get(m.person.id)!, m.teamId]));
  const managerSpells: Record<string, unknown>[] = coaching.filter((s) => idByQid.has(s.person)).map((s, i) => {
    const personId = idByQid.get(s.person)!;
    const teamId = teamByQid.get(s.team) ?? null;
    return {
      person_id: personId, team_id: teamId, team_name: s.teamLabel, team_wikidata_id: s.team, is_national: s.national,
      start_year: year(s.start), end_year: year(s.end), start_date: day(s.start), end_date: day(s.end),
      is_current: !s.end && teamId !== null && currentManagerTeam.get(personId) === teamId, source: "wikidata", source_key: `m:${s.person}:${s.team}:${s.start ?? ""}:${i}`,
    };
  });
  for (const [personId, teamId] of currentManagerTeam) {
    if (managerSpells.some((s) => s.person_id === personId && s.is_current)) continue;
    managerSpells.push({
      person_id: personId, team_id: teamId, team_name: null, team_wikidata_id: null, is_national: false, start_year: null, end_year: null, start_date: null, end_date: null,
      is_current: true, source: "football-data", source_key: `fd:m:${personId}:${teamId}`,
    });
  }
  await upsert("manager_spells", managerSpells, "source,source_key");

  // Tournament squads.
  const squadRows = tournamentSquads.filter((m) => idByApi.has(m.person.id)).map((m) => ({
    season_id: m.seasonId, team_id: m.teamId, person_id: idByApi.get(m.person.id)!, position: apiPosition(m.person.position),
  }));
  for (const seasonId of new Set(squadRows.map((r) => r.season_id))) await db().from("season_squads").delete().eq("season_id", seasonId);
  await upsert("season_squads", [...new Map(squadRows.map((r) => [`${r.season_id}:${r.team_id}:${r.person_id}`, r])).values()], "season_id,team_id,person_id");

  // 5. This season's scorers.
  const stats = scorers.filter((s) => idByApi.has(s.scorer.player.id)).map((s) => ({
    person_id: idByApi.get(s.scorer.player.id)!, season_id: s.seasonId, team_id: s.teamId,
    appearances: s.scorer.playedMatches, goals: s.scorer.goals ?? 0, assists: s.scorer.assists, source: "football-data",
  }));
  for (const seasonId of new Set(stats.map((s) => s.season_id))) await db().from("player_season_stats").delete().eq("season_id", seasonId).eq("source", "football-data");
  await upsert("player_season_stats", [...new Map(stats.map((s) => [`${s.person_id}:${s.season_id}:${s.team_id}`, s])).values()], "person_id,season_id,team_id");

  // 6. Wikipedia language count: a simple fame signal used later by the grade formulas.
  const today = new Date().toISOString().slice(0, 10);
  const metrics = apiPeople.flatMap((p) => {
    const q = qidByApiId.get(p.id);
    const personId = idByApi.get(p.id);
    if (!q || !personId || !facts.has(q) || idByQid.get(q) !== personId) return [];
    const base = { entity_id: personId, metric: "wikipedia_languages", value: facts.get(q)!.sitelinks, as_of: today, source: "wikidata" };
    return [...(playerApiIds.has(p.id) || hasCareer.has(q) ? [{ ...base, entity_type: "player" }] : []), ...(managerApiIds.has(p.id) ? [{ ...base, entity_type: "manager" }] : [])];
  });
  await upsert("entity_metrics", metrics, "entity_type,entity_id,metric");

  const refreshed = await db().rpc("refresh_search_index");
  if (refreshed.error) throw new Error(`refresh_search_index: ${refreshed.error.message}`);
  return {
    squad_players: members.filter((m) => m.role === "player").length, tournament_squad_players: squadRows.length, managers: managerApiIds.size, matched_to_wikidata: usedQids.size,
    people: withQid.length + withoutQid.length, player_spells: playerSpells.length, manager_spells: managerSpells.length, scorers: stats.length,
  };
});
