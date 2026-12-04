import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";
import { getTranslations, localizeTeams, unwrap, type TeamRef } from "./shared";

export type Position = "GK" | "DF" | "MF" | "FW";

function ageOn(birth: string, on: Date): number {
  const b = new Date(`${birth}T00:00:00Z`);
  let age = on.getUTCFullYear() - b.getUTCFullYear();
  if (on.getUTCMonth() < b.getUTCMonth() || (on.getUTCMonth() === b.getUTCMonth() && on.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

/** "Spain men's national football team" -> "Spain"; club labels lose their "F.C." suffix. */
function cleanTeamLabel(label: string): string {
  return label
    .replace(/\s+(men's\s+)?national\s+(association\s+)?(football|soccer)\s+team$/i, "")
    .replace(/\s+national\s+under-(\d+)\s+(association\s+)?(football|soccer)\s+team$/i, " U$1")
    .replace(/\b((?:[A-Za-z]\.){2,})/g, (m) => m.replace(/\./g, ""))
    .replace(/\s+(FC|AFC|CF)$/i, "")
    .trim();
}

export type SquadPlayer = { id: number; slug: string; name: string; position: Position | null; age: number | null; country: string | null; flag: string | null; photo: string | null; shirtNumber: number | null; since: number | null; appearances: number | null; goals: number | null };
export type ClubPeople = { manager: { slug: string; name: string; since: number | null } | null; squad: SquadPlayer[] };

/** Current manager and squad of a team. */
export async function getClubPeople(locale: Locale, teamId: number): Promise<ClubPeople> {
  "use cache";
  cacheLife("hours");
  cacheTag("people");

  const [squadRes, managerRes] = await Promise.all([
    supabasePublic.from("player_spells")
      .select("shirt_number, start_year, appearances, goals, people!inner(id, slug, name, position, birth_date, photo_url, countries!people_country_id_fkey(id, name, iso2))")
      .eq("team_id", teamId).eq("is_current", true).limit(200),
    supabasePublic.from("manager_spells").select("start_year, people!inner(slug, name)").eq("team_id", teamId).eq("is_current", true)
      .order("start_year", { ascending: false, nullsFirst: false }).limit(1),
  ]);
  const rows = unwrap(squadRes, "squad");
  type P = { id: number; slug: string; name: string; position: Position | null; birth_date: string | null; photo_url: string | null; countries: { id: number; name: string; iso2: string | null } | null };
  const countryTr = await getTranslations("country", rows.map((r) => (r.people as unknown as P).countries?.id).filter((v): v is number => Boolean(v)), locale);
  const now = new Date();
  const order = { GK: 0, DF: 1, MF: 2, FW: 3 } as const;

  // One row per player, even if Wikidata lists two open spells at the club.
  const squad = new Map<number, SquadPlayer>();
  for (const r of rows) {
    const p = r.people as unknown as P;
    if (squad.has(p.id)) continue;
    squad.set(p.id, {
      id: p.id, slug: p.slug, name: p.name, position: p.position, age: p.birth_date ? ageOn(p.birth_date, now) : null,
      country: p.countries ? countryTr.get(p.countries.id)?.name ?? p.countries.name : null, flag: p.countries?.iso2 ?? null, photo: p.photo_url,
      shirtNumber: r.shirt_number, since: r.start_year, appearances: r.appearances, goals: r.goals,
    });
  }
  const m = unwrap(managerRes, "manager")[0];
  const mp = m?.people as unknown as { slug: string; name: string } | undefined;
  return {
    manager: mp ? { slug: mp.slug, name: mp.name, since: m.start_year } : null,
    squad: [...squad.values()].sort((a, b) => (a.position ? order[a.position] : 9) - (b.position ? order[b.position] : 9) || a.name.localeCompare(b.name)),
  };
}

export type ManagerStatus = "active" | "unattached" | "retired";

/** A manager with no current job counts as retired once he has died, passed 72, or been out of work for six years. */
export function managerStatusOf(hasCurrentJob: boolean, lastYear: number | null, birthDate: string | null, deathDate: string | null): ManagerStatus {
  if (hasCurrentJob && !deathDate) return "active";
  const thisYear = new Date().getUTCFullYear();
  const age = birthDate ? thisYear - Number(birthDate.slice(0, 4)) : null;
  return deathDate || (age !== null && age >= 72) || (lastYear !== null && lastYear <= thisYear - 6) ? "retired" : "unattached";
}

export type CareerRow = { team: TeamRef | null; teamName: string; startYear: number | null; endYear: number | null; isCurrent: boolean; appearances: number | null; goals: number | null; isLoan?: boolean };

export type PersonDetail = {
  id: number; slug: string; name: string; isPlayer: boolean; isManager: boolean;
  birthDate: string | null; deathDate: string | null; age: number | null; birthPlace: string | null; country: string | null; flag: string | null;
  photo: { url: string; credit: string | null; sourceUrl: string | null } | null;
  position: Position | null; heightCm: number | null; retired: boolean;
  secondaryPositions: string[];
  /** Set when facts on the page were checked against an authoritative source. */
  verified: { source: string; url: string | null; at: string } | null;
  /** As a manager: in a job, between jobs, or retired. */
  managerStatus: ManagerStatus | null;
  currentTeam: TeamRef | null;
  /** Name of the current club when it is not one of the clubs we hold a page for. */
  currentTeamName: string | null;
  clubCareer: CareerRow[]; youthCareer: CareerRow[]; international: CareerRow[];
  managerCareer: (CareerRow & { played: number; won: number; drawn: number; lost: number })[];
  currentManagedTeam: TeamRef | null;
  /** This season's numbers per competition (only for players our source lists among the scorers). */
  seasonStats: { seasonLabel: string; startYear: number; rows: { competition: string; appearances: number | null; goals: number | null; assists: number | null }[] }[];
  marketValue: { value: number; currency: string; source: string; sourceUrl: string | null; asOf: string } | null;
  /** Club career totals in all competitions (league, cups, continental, other), where the player's article has them. */
  allCompetitions: { league: { apps: number; goals: number } | null; cup: { apps: number; goals: number } | null; continental: { apps: number; goals: number } | null; other: { apps: number; goals: number } | null; total: { apps: number; goals: number } } | null;
  /** Every team trophy in the player's honours list, by competition, with the article it was read from. */
  honours: { total: number; items: { name: string; count: number }[]; sourceUrl: string | null } | null;
};

/** A player or manager by slug. `role` checks the person really has that profile. */
export async function getPerson(locale: Locale, slug: string, role: "player" | "manager"): Promise<PersonDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("people");

  const people = unwrap(
    await supabasePublic.from("people")
      .select("id, slug, name, is_player, is_manager, birth_date, death_date, birth_place, position, height_cm, retired, wikipedia_en, secondary_positions, verified_source, verified_url, verified_at, photo_url, photo_credit, photo_source_url, countries!people_country_id_fkey(id, name, iso2)")
      .eq("slug", slug).eq(role === "player" ? "is_player" : "is_manager", true).limit(1),
    "getPerson",
  );
  const p = people[0];
  if (!p) {
    // A person whose address changed (two records merged, a name corrected) keeps answering at the old one,
    // so saved comparisons and links from elsewhere do not break.
    const moved = unwrap(await supabasePublic.from("slug_redirects").select("new_slug").in("entity_type", [role, "person"]).eq("old_slug", slug).limit(1), "person redirect");
    return moved[0] && moved[0].new_slug !== slug ? getPerson(locale, moved[0].new_slug, role) : null;
  }

  const TEAM = "teams(id, slug, name, kind)";
  const trophyRows = unwrap(await supabasePublic.from("entity_metrics").select("metric, value").eq("entity_type", role).eq("entity_id", p.id).or("metric.like.trophy:%,metric.like.career:%").limit(250), "person honours");
  const careerMetric = (key: string) => { const row = trophyRows.find((r) => r.metric === `career:${key}`); return row ? Number(row.value) : null; };
  const pairOf = (key: string) => (careerMetric(`${key}_apps`) === null ? null : { apps: careerMetric(`${key}_apps`)!, goals: careerMetric(`${key}_goals`) ?? 0 });
  const allCompetitions = pairOf("total") ? { league: pairOf("league"), cup: pairOf("cup"), continental: pairOf("continental"), other: pairOf("other"), total: pairOf("total")! } : null;
  const honourItems = trophyRows.filter((r) => (r.metric as string).startsWith("trophy:")).map((r) => ({ name: (r.metric as string).slice("trophy:".length), count: Number(r.value) })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const honours = honourItems.length ? { total: honourItems.reduce((a, h) => a + h.count, 0), items: honourItems, sourceUrl: p.wikipedia_en ? `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.wikipedia_en).replace(/ /g, "_"))}#Honours` : null } : null;
  const statsRes = await supabasePublic.from("player_season_stats").select("appearances, goals, assists, seasons!inner(label, start_year, competitions!inner(id, name, sort_order))").eq("person_id", p.id).limit(100);
  const [playerRes, managerRes, valueRes] = await Promise.all([
    supabasePublic.from("player_spells").select(`team_name, start_year, end_year, is_current, is_youth, is_national, is_loan, appearances, goals, ${TEAM}`).eq("person_id", p.id).limit(200),
    supabasePublic.from("manager_spells").select(`team_id, team_name, start_year, end_year, start_date, end_date, is_current, is_national, ${TEAM}`).eq("person_id", p.id).limit(100),
    supabasePublic.from("market_values").select("value, currency, source, source_url, as_of").eq("person_id", p.id).eq("is_current", true).limit(1),
  ]);
  const playerSpells = unwrap(playerRes, "player spells");
  const managerSpells = unwrap(managerRes, "manager spells");

  const teams = new Map<number, TeamRef>();
  const ref = (t: unknown): TeamRef | null => {
    const team = t as TeamRef | null;
    if (!team) return null;
    if (!teams.has(team.id)) teams.set(team.id, team);
    return teams.get(team.id)!;
  };
  const byStart = (a: CareerRow, b: CareerRow) => (a.startYear ?? 9999) - (b.startYear ?? 9999) || (a.endYear ?? 9999) - (b.endYear ?? 9999);
  const toRow = (s: (typeof playerSpells)[number]): CareerRow => ({
    team: ref(s.teams), teamName: cleanTeamLabel(s.team_name ?? ""), startYear: s.start_year, endYear: s.end_year, isCurrent: s.is_current,
    appearances: s.appearances, goals: s.goals, isLoan: s.is_loan,
  });

  const clubCareer = playerSpells.filter((s) => !s.is_national && !s.is_youth).map(toRow).sort(byStart);
  // A short spell that sits wholly inside a longer spell at another club is a loan from that club.
  for (const row of clubCareer) {
    if (row.isLoan || row.startYear === null || row.endYear === null || row.isCurrent) continue;
    // The parent club must have signed him first and still hold him after the spell ends; a move that simply
    // starts in the year the previous club was left (PSG 2021-2023, then Inter Miami from 2023) is not a loan.
    row.isLoan = clubCareer.some((parent) => parent !== row && parent.startYear !== null && parent.teamName !== row.teamName
      && parent.startYear < row.startYear! && (parent.isCurrent || (parent.endYear !== null && parent.endYear > row.endYear!)));
  }
  const youthCareer = playerSpells.filter((s) => s.is_youth).map(toRow).sort(byStart);
  const international = playerSpells.filter((s) => s.is_national && !s.is_youth).map(toRow).sort(byStart);

  // Win/draw/loss per managerial spell, from the league matches we hold between its start and end dates.
  const managerCareer = await Promise.all(managerSpells.map(async (s) => {
    const row = { team: ref(s.teams), teamName: cleanTeamLabel(s.team_name ?? ""), startYear: s.start_year, endYear: s.end_year, isCurrent: s.is_current, appearances: null, goals: null, played: 0, won: 0, drawn: 0, lost: 0 };
    if (s.team_id && s.start_date) {
      // Added up in the database: a long spell covers hundreds of matches.
      const record = unwrap(await supabasePublic.rpc("team_record_between", { p_team: s.team_id, p_from: s.start_date, p_to: s.end_date ?? null }), "manager record")[0] as { played: number; won: number; drawn: number; lost: number } | undefined;
      if (record) Object.assign(row, { played: record.played, won: record.won, drawn: record.drawn, lost: record.lost });
    }
    return row;
  }));
  managerCareer.sort(byStart);

  await localizeTeams([...teams.values()], locale);
  const country = p.countries as unknown as { id: number; name: string; iso2: string | null } | null;
  const countryTr = country ? (await getTranslations("country", [country.id], locale)).get(country.id) : undefined;
  const value = unwrap(valueRes, "market value")[0];
  type StatSeason = { label: string; start_year: number; competitions: { id: number; name: string; sort_order: number } };
  const statRows = unwrap(statsRes, "season stats");
  const statCompTr = await getTranslations("competition", statRows.map((r) => (r.seasons as unknown as StatSeason).competitions.id), locale);
  const seasonStats = new Map<string, PersonDetail["seasonStats"][number] & { order: number[] }>();
  for (const r of [...statRows].sort((a, b) => (a.seasons as unknown as StatSeason).competitions.sort_order - (b.seasons as unknown as StatSeason).competitions.sort_order)) {
    const se = r.seasons as unknown as StatSeason;
    // A league season "2026/27" and a tournament "2026" are different rows.
    const entry = seasonStats.get(se.label) ?? { seasonLabel: se.label, startYear: se.start_year, rows: [], order: [] };
    entry.rows.push({ competition: statCompTr.get(se.competitions.id)?.name ?? se.competitions.name, appearances: r.appearances, goals: r.goals, assists: r.assists });
    seasonStats.set(se.label, entry);
  }

  return {
    id: p.id, slug: p.slug, name: p.name, isPlayer: p.is_player, isManager: p.is_manager,
    birthDate: p.birth_date, deathDate: p.death_date, age: p.birth_date && !p.death_date ? ageOn(p.birth_date, new Date()) : null,
    birthPlace: p.birth_place, country: countryTr?.name ?? country?.name ?? null, flag: country?.iso2 ?? null, photo: p.photo_url ? { url: p.photo_url, credit: p.photo_credit, sourceUrl: p.photo_source_url } : null, position: p.position, heightCm: p.height_cm, retired: p.retired,
    secondaryPositions: (p.secondary_positions as string[] | null) ?? [], verified: p.verified_at ? { source: p.verified_source as string, url: p.verified_url as string | null, at: p.verified_at as string } : null,
    managerStatus: managerSpells.length ? managerStatusOf(managerSpells.some((x) => x.is_current), Math.max(0, ...managerSpells.map((x) => x.end_year ?? x.start_year ?? 0)) || null, p.birth_date, p.death_date) : null,
    currentTeam: clubCareer.find((s) => s.isCurrent)?.team ?? null,
    currentTeamName: clubCareer.find((s) => s.isCurrent)?.teamName ?? null,
    clubCareer, youthCareer, international, managerCareer,
    currentManagedTeam: managerCareer.find((s) => s.isCurrent)?.team ?? null,
    seasonStats: [...seasonStats.values()].map(({ seasonLabel, startYear, rows }) => ({ seasonLabel, startYear, rows })).sort((a, b) => b.startYear - a.startYear || b.seasonLabel.localeCompare(a.seasonLabel)),
    honours, allCompetitions,
    marketValue: value ? { value: Number(value.value), currency: value.currency, source: value.source, sourceUrl: value.source_url, asOf: value.as_of } : null,
  };
}

/** Slugs for the sitemap. */
export async function listPeopleSlugs(): Promise<{ slug: string; isPlayer: boolean; isManager: boolean }[]> {
  const out: { slug: string; isPlayer: boolean; isManager: boolean }[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = unwrap(await supabasePublic.from("people").select("slug, is_player, is_manager").order("id").range(from, from + 999), "people slugs");
    out.push(...rows.map((r) => ({ slug: r.slug, isPlayer: r.is_player, isManager: r.is_manager })));
    if (rows.length < 1000) return out;
  }
}

/** A few well-known people to pre-build, which also lets the build validate these routes. The rest are built on first visit. */
export async function listProminentSlugs(role: "player" | "manager", count = 20): Promise<string[]> {
  const metrics = unwrap(
    await supabasePublic.from("entity_metrics").select("entity_id").eq("entity_type", role).eq("metric", "wikipedia_languages")
      .order("value", { ascending: false }).limit(count),
    "prominent people",
  );
  const ids = metrics.map((m) => m.entity_id);
  const query = supabasePublic.from("people").select("slug").eq(role === "player" ? "is_player" : "is_manager", true);
  // Before any fame data exists, fall back to the first few people so the build still has pages to check.
  const rows = unwrap(await (ids.length > 0 ? query.in("id", ids) : query.order("id").limit(count)), "prominent slugs");
  // The build needs at least one path per route; with an empty database this placeholder simply renders "not found".
  return rows.length > 0 ? rows.map((r) => r.slug) : ["-"];
}

export type ScorerRow = { person: { slug: string; name: string }; team: TeamRef; appearances: number | null; goals: number; assists: number | null; /** Goals by competition, when the row adds several together. */ breakdown?: string };

/** Top scorers of one season, or of one team across its current seasons. */
export async function getScorers(locale: Locale, by: { seasonId: number } | { teamId: number }, limit = 10): Promise<ScorerRow[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("people");

  let query = supabasePublic.from("player_season_stats")
    .select("appearances, goals, assists, people!inner(slug, name), teams!inner(id, slug, name, kind), seasons!inner(is_current, competitions!inner(id, name, sort_order))")
    .gt("goals", 0).order("goals", { ascending: false }).order("assists", { ascending: false, nullsFirst: false }).limit("seasonId" in by ? limit : 200);
  query = "seasonId" in by ? query.eq("season_id", by.seasonId) : query.eq("team_id", by.teamId).eq("seasons.is_current", true);
  const raw = unwrap(await query, "scorers").map((r) => ({
    person: r.people as unknown as { slug: string; name: string }, team: r.teams as unknown as TeamRef,
    competition: (r.seasons as unknown as { competitions: { id: number; name: string; sort_order: number | null } }).competitions,
    appearances: r.appearances, goals: r.goals ?? 0, assists: r.assists,
  }));
  let rows: ScorerRow[];
  if ("seasonId" in by) rows = raw.map(({ person, team, appearances, goals, assists }) => ({ person, team, appearances, goals, assists }));
  else {
    // A club's scorers: one line per player for the whole season, with the split by competition kept alongside.
    const compTr = await getTranslations("competition", [...new Set(raw.map((r) => r.competition.id))], locale);
    const byPerson = new Map<string, ScorerRow & { parts: { name: string; goals: number; order: number }[] }>();
    for (const r of raw) {
      const row = byPerson.get(r.person.slug) ?? { person: r.person, team: r.team, appearances: null, goals: 0, assists: null, parts: [] };
      row.goals += r.goals;
      if (r.appearances !== null) row.appearances = (row.appearances ?? 0) + r.appearances;
      if (r.assists !== null) row.assists = (row.assists ?? 0) + r.assists;
      row.parts.push({ name: compTr.get(r.competition.id)?.name ?? r.competition.name, goals: r.goals, order: r.competition.sort_order ?? 0 });
      byPerson.set(r.person.slug, row);
    }
    rows = [...byPerson.values()].sort((a, b) => b.goals - a.goals || (b.assists ?? 0) - (a.assists ?? 0)).slice(0, limit)
      .map(({ parts, ...row }) => ({ ...row, breakdown: parts.length > 1 ? parts.sort((a, b) => a.order - b.order).map((x) => `${x.name} ${x.goals}`).join(" · ") : parts[0]?.name }));
  }
  await localizeTeams(rows.map((r) => r.team), locale);
  return rows;
}
