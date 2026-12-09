/**
 * Recomputes every grade from the data in the database. Run it after each data import.
 * Manual overrides set in the admin area are never touched: only the computed value, its rationale and
 * its inputs are rewritten. A database trigger records each change of the effective value in grade_history.
 * Usage: npm run grades
 */
import { db, runJob, selectAll, upsert } from "../import/lib/db";
import * as F from "../../src/lib/grading/formulas";
import { keyOf, planRun, type ExistingGrade as PublishedGrade } from "./publish";

type Category = { id: number; entity_type: string; key: string; name: string; weight: number; formula_key: string; params: Record<string, number>; is_overall: boolean; measure: string };
type Team = { id: number; kind: string; name: string; gradable: boolean; stadiums: { capacity: number | null } | null };
type Season = { id: number; competition_id: number; label: string; start_year: number; end_year: number; is_current: boolean; winner_team_id: number | null; runner_up_team_id: number | null };
type Spell = { person_id: number; team_id: number | null; start_year: number | null; end_year: number | null; is_current: boolean; is_youth: boolean; is_national: boolean; appearances: number | null; goals: number | null };
type ManagerSpell = { person_id: number; team_id: number | null; team_name: string | null; start_date: string | null; end_date: string | null; start_year: number | null; end_year: number | null; is_current: boolean };

const THIS_YEAR = new Date().getUTCFullYear();
const TODAY = new Date().toISOString().slice(0, 10);

type ExistingGrade = { entity_type: string; entity_id: number; category_id: number; override_value: number | null; value: number | null };

/**
 * What is published now, as far as the recompute needs it: manual overrides (never overwritten) and the
 * headline grades (for the publish guard). Reading every grade row back would mean well over 100,000 rows.
 */
async function existingGrades(): Promise<ExistingGrade[]> {
  const out: ExistingGrade[] = [];
  const { data: overall } = await db().from("grade_categories").select("id, entity_type").eq("is_overall", true);
  const page = async (build: (from: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) => {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await build(from);
      if (error) throw new Error(`select grades: ${error.message}`);
      out.push(...((data ?? []) as ExistingGrade[]));
      if (!data || data.length < 1000) return;
    }
  };
  const columns = "entity_type, entity_id, category_id, override_value, value";
  await page((from) => db().from("grades").select(columns).not("override_value", "is", null).order("entity_id").order("category_id").range(from, from + 999));
  // Headline grades are read by walking the entity ids, which stays fast however many there are (a deep offset timed out).
  for (const c of overall ?? []) {
    for (let after = 0; ; ) {
      const { data, error } = await db().from("grades").select(columns).eq("entity_type", c.entity_type).eq("category_id", c.id).gt("entity_id", after).not("value", "is", null).order("entity_id").limit(1000);
      if (error) throw new Error(`select grades: ${error.message}`);
      out.push(...((data ?? []) as ExistingGrade[]));
      if (!data || data.length < 1000) break;
      after = data[data.length - 1].entity_id as number;
    }
  }
  // An overridden headline grade was read twice: keep one copy.
  return [...new Map(out.map((g) => [`${g.entity_type}:${g.entity_id}:${g.category_id}`, g])).values()];
}

runJob("grades", "computed", async () => {
  const [categories, teams, competitions, seasons, standings, seasonTeams, people, spells, managerSpells, stats, squads, metrics, matches, existing, compEs, alumni] = await Promise.all([
    selectAll<Category>("grade_categories", "id, entity_type, key, name, weight, formula_key, params, is_overall, measure"),
    selectAll<Team>("teams", "id, kind, name, gradable, stadiums(capacity)"),
    selectAll<{ id: number; slug: string; kind: string; name: string; tier: number | null; team_kind: string; country_id: number | null; strength: number }>("competitions", "id, slug, kind, name, tier, team_kind, country_id, strength"),
    selectAll<Season>("seasons", "id, competition_id, label, start_year, end_year, is_current, winner_team_id, runner_up_team_id"),
    selectAll<{ season_id: number; team_id: number; position: number; played: number; goals_against: number; stage_id: number | null }>("standings", "season_id, team_id, position, played, goals_against, stage_id"),
    selectAll<{ season_id: number; team_id: number; stage_reached: string | null }>("season_teams", "season_id, team_id, stage_reached", "season_id,team_id"),
    selectAll<{ id: number; name: string; birth_date: string | null; death_date: string | null; position: string | null; is_player: boolean; retired: boolean }>("people", "id, name, birth_date, death_date, position, is_player, retired"),
    selectAll<Spell>("player_spells", "person_id, team_id, start_year, end_year, is_current, is_youth, is_national, appearances, goals"),
    selectAll<ManagerSpell>("manager_spells", "person_id, team_id, team_name, start_date, end_date, start_year, end_year, is_current"),
    selectAll<{ person_id: number; season_id: number; team_id: number | null; appearances: number | null; goals: number | null; assists: number | null }>("player_season_stats", "person_id, season_id, team_id, appearances, goals, assists", "person_id,season_id,team_id"),
    selectAll<{ season_id: number; team_id: number; person_id: number }>("season_squads", "season_id, team_id, person_id", "season_id,team_id,person_id"),
    selectAll<{ entity_type: string; entity_id: number; metric: string; value: number }>("entity_metrics", "entity_type, entity_id, metric, value", "entity_type,entity_id,metric"),
    selectAll<{ season_id: number; round: string | null; match_date: string | null; home_team_id: number; away_team_id: number; home_score: number | null; away_score: number | null; status: string }>("matches", "season_id, round, match_date, home_team_id, away_team_id, home_score, away_score, status"),
    existingGrades(),
    db().from("translations").select("entity_type, entity_id, name").in("entity_type", ["competition", "grade_category"]).eq("locale", "es").limit(1000).then((r) => r.data ?? []),
    selectAll<{ team_id: number; person_name: string; person_id: number | null; wikipedia_languages: number }>("club_alumni", "team_id, person_name, person_id, wikipedia_languages", "team_id,rank"),
  ]);

  // Career totals that cannot be true (a vandalised or mistyped source record) are treated as unknown rather than believed:
  // more than 1,000 matches or 900 goals in one club spell, far more goals than matches, or an international record
  // beyond anything on record (the limits sit above the real records, about 230 caps and 150 goals).
  // A total repeated identically across several of one player's clubs is a career total pasted onto each spell: it counts once.
  let implausible = 0;
  const seenTotals = new Set<string>();
  for (const s of [...spells].sort((x, y) => (x.start_year ?? 9999) - (y.start_year ?? 9999))) {
    const apps = s.appearances, goals = s.goals;
    const repeated = apps !== null && goals !== null && apps >= 50 && !s.is_national && seenTotals.has(`${s.person_id}:${apps}:${goals}`);
    if (apps !== null && goals !== null && apps >= 50 && !s.is_national) seenTotals.add(`${s.person_id}:${apps}:${goals}`);
    const bad = repeated || (apps !== null && apps > (s.is_national ? 280 : 1000)) || (goals !== null && goals > (s.is_national ? 200 : 900)) || (apps !== null && goals !== null && goals > 30 && goals > apps * 1.5);
    if (bad) { s.appearances = null; s.goals = null; implausible++; }
  }
  if (implausible) console.log(`grades: ignored ${implausible} career spells with implausible or repeated totals`);

  const esName = (type: string, id: number, fallback: string) => compEs.find((t) => t.entity_type === type && t.entity_id === id)?.name ?? fallback;
  const compBySlug = new Map(competitions.map((c) => [c.slug, c]));
  const compById = new Map(competitions.map((c) => [c.id, c]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const languages = (type: string, id: number) => metrics.find((m) => m.entity_type === type && m.entity_id === id && m.metric === "wikipedia_languages")?.value ?? null;
  const languagesBy = new Map(metrics.filter((m) => m.metric === "wikipedia_languages").map((m) => [`${m.entity_type}:${m.entity_id}`, Number(m.value)]));
  const lang = (type: string, id: number) => languagesBy.get(`${type}:${id}`) ?? null;
  const pageviewsBy = new Map(metrics.filter((m) => m.metric === "wikipedia_pageviews_12m").map((m) => [`${m.entity_type}:${m.entity_id}`, Number(m.value)]));
  const alumniByTeam = new Map<number, typeof alumni>();
  for (const a of alumni) alumniByTeam.set(a.team_id, [...(alumniByTeam.get(a.team_id) ?? []), a]);
  const currentSquadIds = new Set(spells.filter((x) => x.is_current && !x.is_national).map((x) => `${x.team_id}:${x.person_id}`));
  void languages;

  const leagueIds = new Set(competitions.filter((c) => c.kind === "league").map((c) => c.id));
  const cl = compBySlug.get("champions-league")!.id;
  const el = compBySlug.get("europa-league")!.id;
  const wc = compBySlug.get("world-cup")!.id;
  const idsOf = (...slugs: string[]) => new Set(slugs.map((x) => compBySlug.get(x)?.id).filter((v): v is number => v !== undefined));
  const continentalIds = idsOf("european-championship", "copa-america", "africa-cup-of-nations", "asian-cup", "gold-cup");
  // Lesser national-team trophies: worth something, well short of a continental championship.
  const minorNationalIds = idsOf("nations-league", "confederations-cup");
  const count = (list: Season[], key: "winner_team_id" | "runner_up_team_id", team: number) => list.filter((s) => s[key] === team).length;
  const seasonsOf = (ids: Set<number> | number) => seasons.filter((s) => (typeof ids === "number" ? s.competition_id === ids : ids.has(s.competition_id)));
  const leagueSeasons = seasonsOf(leagueIds);
  const minorNationalSeasons = seasonsOf(minorNationalIds);
  // Honours: top-division league titles, domestic cups, and the continental and world trophies.
  const topLeagueSeasons = seasonsOf(new Set(competitions.filter((c) => c.kind === "league" && (c.tier ?? 1) === 1).map((c) => c.id)));
  const NATIONAL_SUPER_CUPS = new Set(["supercopa-de-espana", "community-shield", "supercoppa-italiana", "trophee-des-champions"]);
  const domesticCupSeasons = seasonsOf(new Set(competitions.filter((c) => c.kind === "cup" && c.team_kind === "club" && c.country_id !== null && !NATIONAL_SUPER_CUPS.has(c.slug)).map((c) => c.id)));
  const nationalSuperCupSeasons = seasonsOf(new Set(competitions.filter((c) => NATIONAL_SUPER_CUPS.has(c.slug)).map((c) => c.id)));
  const libertadoresSeasons = seasonsOf(idsOf("copa-libertadores"));
  const secondTierSeasons = seasonsOf(idsOf("europa-league", "cup-winners-cup"));
  const superCupSeasons = seasonsOf(idsOf("uefa-super-cup"));
  const allSuperCupSeasons = seasonsOf(new Set([...idsOf("uefa-super-cup"), ...competitions.filter((c) => NATIONAL_SUPER_CUPS.has(c.slug)).map((c) => c.id)]));
  const worldSeasons = seasonsOf(idsOf("club-world-cup", "intercontinental-cup"));
  const conferenceSeasons = seasonsOf(idsOf("conference-league"));
  const clSeasons = seasonsOf(cl);
  const elSeasons = seasonsOf(el);
  const wcSeasons = seasonsOf(wc);
  const contSeasons = seasonsOf(continentalIds);

  // Results are collected here, then written in one go.
  const out = new Map<string, F.GradeResult>();
  const put = (type: string, id: number, key: string, result: F.GradeResult) => out.set(`${type}:${id}:${key}`, result);
  const got = (type: string, id: number, key: string) => out.get(`${type}:${id}:${key}`)?.value ?? null;
  const cat = (type: string, key: string) => categories.find((c) => c.entity_type === type && c.key === key);
  const params = (type: string, key: string) => cat(type, key)?.params ?? {};
  const overrides = new Map(existing.filter((g) => g.override_value !== null).map((g) => [`${g.entity_type}:${g.entity_id}:${g.category_id}`, Number(g.override_value)]));
  /** The value a reader sees: a manual override if one is set, otherwise the computed value. */
  const effective = (type: string, id: number, key: string) => {
    const c = cat(type, key);
    return (c ? overrides.get(`${type}:${id}:${c.id}`) : undefined) ?? got(type, id, key);
  };

  /** The "current" measure of an entity: the weighted average of its current-measure components. */
  const putCurrent = (type: string, id: number) => {
    const parts = categories.filter((c) => c.entity_type === type && c.measure === "current" && c.key !== "current");
    if (!cat(type, "current") || parts.length === 0) return;
    put(type, id, "current", F.overall(parts.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective(type, id, c.key) }))));
  };

  // ---------- clubs: performance, history, fanbase ----------
  const standingsBySeason = new Map<number, typeof standings>();
  for (const s of standings) standingsBySeason.set(s.season_id, [...(standingsBySeason.get(s.season_id) ?? []), s]);
  const leagueRows = standings.filter((s) => leagueIds.has(seasonById.get(s.season_id)?.competition_id ?? -1));
  const leagueByTeam = new Map<number, typeof standings>();
  for (const s of leagueRows) leagueByTeam.set(s.team_id, [...(leagueByTeam.get(s.team_id) ?? []), s]);

  const currentYear = Math.max(...leagueSeasons.filter((s) => s.is_current).map((s) => s.start_year));
  const clubs = teams.filter((t) => t.kind === "club" && t.gradable);
  const gradedClubs: Team[] = [];
  const seasonTeamsByTeam = new Map<number, typeof seasonTeams>();
  for (const st of seasonTeams) { const l = seasonTeamsByTeam.get(st.team_id); if (l) l.push(st); else seasonTeamsByTeam.set(st.team_id, [st]); }
  // Continental competitions by tier, for recent runs.
  const tierOf = new Map<number, 1 | 2 | 3>([...clSeasons, ...libertadoresSeasons].map((s) => [s.id, 1] as [number, 1 | 2 | 3]).concat(elSeasons.map((s) => [s.id, 2]), conferenceSeasons.map((s) => [s.id, 3])));
  const topSeasonIds = new Set([...clSeasons, ...libertadoresSeasons].map((s) => s.id));
  // How far each club went in each continental season, read from the matches themselves.
  const ROUND_RANK: Record<string, number> = { "Final": 9, "Semi-finals": 8, "Quarter-finals": 7, "Round of 16": 6, "Knockout play-offs": 5, "Round of 32": 5 };
  const deepest = new Map<string, string>();
  for (const m of matches) {
    if (!tierOf.has(m.season_id) || !m.round || !(m.round in ROUND_RANK)) continue;
    for (const id of [m.home_team_id, m.away_team_id]) {
      const key = `${m.season_id}:${id}`;
      if ((ROUND_RANK[m.round] ?? 0) > (ROUND_RANK[deepest.get(key) ?? ""] ?? 0)) deepest.set(key, m.round);
    }
  }
  const socialBy = new Map(metrics.filter((m) => m.metric === "social_followers").map((m) => [`${m.entity_type}:${m.entity_id}`, Number(m.value)]));
  const metricOf = (type: string, id: number, metric: string) => { const v = metrics.find((m) => m.entity_type === type && m.entity_id === id && m.metric === metric)?.value; return v === undefined ? null : Number(v); };

  for (const club of clubs) {
    const rows = leagueByTeam.get(club.id) ?? [];
    const byYear = new Map(rows.map((r) => [seasonById.get(r.season_id)!.start_year, r]));
    // Completed seasons only: a table after a few months is not a finish (the same rule as for continental runs).
    const years = Array.from({ length: 3 }, (_, i) => currentYear - 1 - i);
    const latest = rows.map((r) => seasonById.get(r.season_id)!).sort((a, b) => b.start_year - a.start_year)[0];
    const league = latest ? compById.get(latest.competition_id)!.name : "";
    const labelOf = (y: number) => { const row = byYear.get(y); return row ? seasonById.get(row.season_id)!.label : String(y); };
    const mine = seasonTeamsByTeam.get(club.id) ?? [];
    const europeYears = [currentYear - 1, currentYear - 2, currentYear - 3];
    const europeLabel = (y: number) => `${y}/${String((y + 1) % 100).padStart(2, "0")}`;
    const strength = F.clubStrength({
      league,
      seasons: years.map((y) => {
        const row = byYear.get(y);
        const season = row ? seasonById.get(row.season_id)! : null;
        const comp = season ? compById.get(season.competition_id)! : null;
        return { label: labelOf(y), position: row?.position ?? null, teams: row ? standingsBySeason.get(row.season_id)!.length : 20, strength: comp ? Number(comp.strength) : 1, league: comp?.name };
      }),
      // Continental football: the last three completed seasons only. An unfinished campaign is not a result.
      europe: mine.filter((st) => tierOf.has(st.season_id) && !seasonById.get(st.season_id)!.is_current && europeYears.includes(seasonById.get(st.season_id)!.start_year)).map((st) => {
        const season = seasonById.get(st.season_id)!;
        const comp = compById.get(season.competition_id)!;
        const reached = deepest.get(`${st.season_id}:${club.id}`) ?? st.stage_reached;
        return { label: europeLabel(season.start_year), competition: comp.name, competitionEs: esName("competition", comp.id, comp.name), tier: tierOf.get(st.season_id)!,
          result: season.winner_team_id === club.id ? "Winner" : season.runner_up_team_id === club.id || reached === "Final" ? "Runner-up" : reached };
      }),
      europeSeasons: europeYears.map(europeLabel),
    }, params("club", "strength"));
    if (strength.value === null) continue; // clubs outside the covered leagues stay ungraded for now
    gradedClubs.push(club);
    put("club", club.id, "strength", strength);
    const libertadores = count(libertadoresSeasons, "winner_team_id", club.id) + count(libertadoresSeasons, "runner_up_team_id", club.id) > 0;
    const topContinental = libertadores ? libertadoresSeasons : clSeasons;
    put("club", club.id, "history", F.clubHistory({
      leagueTitles: count(topLeagueSeasons, "winner_team_id", club.id), leagueRunnerUp: count(topLeagueSeasons, "runner_up_team_id", club.id),
      domesticCups: count(domesticCupSeasons, "winner_team_id", club.id), superCups: count(nationalSuperCupSeasons, "winner_team_id", club.id),
    }, params("club", "history")));
    put("club", club.id, "europe", F.clubEurope({
      topTitles: count(topContinental, "winner_team_id", club.id), topFinals: count(topContinental, "runner_up_team_id", club.id),
      secondTitles: count(secondTierSeasons, "winner_team_id", club.id), secondFinals: count(secondTierSeasons, "runner_up_team_id", club.id),
      worldTitles: count(worldSeasons, "winner_team_id", club.id), superCups: count(superCupSeasons, "winner_team_id", club.id),
      topSeasons: mine.filter((st) => topSeasonIds.has(st.season_id)).length,
      ...(libertadores ? { topName: { en: "Copa Libertadores", es: "Copa Libertadores" } } : {}),
    }, params("club", "europe")));
    // Prime era: the trophies of the club's best five consecutive years (a season counts in the year it ended).
    const wonBy = (list: Season[], kind: F.PrimeWin["kind"]): F.PrimeWin[] => list.filter((x) => x.winner_team_id === club.id).map((x) => ({ year: x.end_year, kind }));
    put("club", club.id, "prime", F.primeEra("club_prime", [...wonBy(topLeagueSeasons, "league"), ...wonBy(topContinental, "top"), ...wonBy(secondTierSeasons, "second"), ...wonBy(domesticCupSeasons, "cup"), ...wonBy(worldSeasons, "world")], params("club", "prime")));
    put("club", club.id, "fanbase", F.clubFanbase({ social: socialBy.get(`club:${club.id}`) ?? null, pageviews: pageviewsBy.get(`club:${club.id}`) ?? null, attendance: metricOf("club", club.id, "avg_attendance"), capacity: club.stadiums?.capacity ?? null, languages: lang("club", club.id), shirtSales: metricOf("club", club.id, "shirt_sales") }, params("club", "fanbase")));
    put("club", club.id, "legends", F.clubLegends({
      players: (alumniByTeam.get(club.id) ?? []).filter((a) => !(a.person_id && currentSquadIds.has(`${club.id}:${a.person_id}`))).map((a) => ({ name: a.person_name, languages: a.wikipedia_languages })),
    }, params("club", "legends")));
  }

  // Managers whose trophy list has been read, and the years of the national-team titles it names.
  // The senior trophies in a person's honours list: the listed total less youth, under-age and Olympic titles.
  const youthListed = new Map<string, number>();
  for (const m of metrics) if (m.metric.startsWith("trophy:") && F.YOUTH_TROPHY.test(m.metric)) youthListed.set(`${m.entity_type}:${m.entity_id}`, (youthListed.get(`${m.entity_type}:${m.entity_id}`) ?? 0) + Number(m.value));
  const seniorListed = (type: "player" | "manager", id: number) => { const total = metricOf(type, id, "trophies_total"); return total === null ? null : Math.max(0, total - (youthListed.get(`${type}:${id}`) ?? 0)); };
  const listedManagers = new Set(metrics.filter((m) => m.entity_type === "manager" && m.metric === "trophies_total").map((m) => m.entity_id));
  const nationalYears = new Set(metrics.filter((m) => m.entity_type === "manager" && m.metric.startsWith("trophy_year:")).map((m) => `${m.entity_id}:${m.metric.slice("trophy_year:".length)}`));

  // ---------- players ----------
  const personById = new Map(people.map((p) => [p.id, p]));
  const spellsByPerson = new Map<number, Spell[]>();
  for (const s of spells) spellsByPerson.set(s.person_id, [...(spellsByPerson.get(s.person_id) ?? []), s]);
  // Each player's club seasons: matches, goals and assists across the competitions of one season,
  // with the strength of those competitions weighted by matches played.
  type Line = { year: number; label: string; apps: number; goals: number; assists: number | null; strengthSum: number; teamSum: number; concededSum: number; leagueApps: number };
  const standingOf = new Map(standings.filter((x) => x.stage_id === null).map((x) => [`${x.season_id}:${x.team_id}`, x]));
  const linesByPerson = new Map<number, Map<number, Line>>();
  for (const s of stats) {
    const season = seasonById.get(s.season_id);
    const comp = season ? compById.get(season.competition_id) : undefined;
    if (!season || !comp || comp.team_kind !== "club" || !s.appearances) continue;
    const mine = linesByPerson.get(s.person_id) ?? new Map<number, Line>();
    linesByPerson.set(s.person_id, mine);
    const line = mine.get(season.start_year) ?? { year: season.start_year, label: season.label, apps: 0, goals: 0, assists: null, strengthSum: 0, teamSum: 0, concededSum: 0, leagueApps: 0 };
    // Name the season after its league ("2025/26"), not after a calendar-year competition.
    if (comp.kind === "league" && season.label.includes("/")) line.label = season.label;
    line.apps += s.appearances; line.goals += s.goals ?? 0; line.strengthSum += s.appearances * Number(comp.strength ?? 1);
    if (s.assists !== null) line.assists = (line.assists ?? 0) + s.assists;
    // The club's league finish and goals conceded that season, weighted by the player's league matches.
    const standing = comp.kind === "league" && s.team_id ? standingOf.get(`${s.season_id}:${s.team_id}`) : undefined;
    if (standing && standing.played > 0) {
      const size = standingsBySeason.get(s.season_id)!.filter((x) => x.stage_id === null).length;
      line.teamSum += s.appearances * (10 - (9 * (standing.position - 1)) / Math.max(1, size - 1)) * Number(comp.strength ?? 1);
      line.concededSum += s.appearances * (standing.goals_against / standing.played);
      line.leagueApps += s.appearances;
    }
    mine.set(season.start_year, line);
  }
  const seasonMax = new Map<number, number>();
  for (const mine of linesByPerson.values()) for (const l of mine.values()) seasonMax.set(l.year, Math.max(seasonMax.get(l.year) ?? 0, l.apps));
  const linesOf = (id: number): F.SeasonLine[] => [...(linesByPerson.get(id)?.values() ?? [])].sort((a, b) => b.year - a.year)
    .map((l) => ({ label: l.label, apps: l.apps, goals: l.goals, assists: l.assists, strength: Math.max(0.5, Math.min(1, l.strengthSum / l.apps)), seasonMax: seasonMax.get(l.year) ?? l.apps, current: l.year === currentYear,
      team: l.leagueApps ? l.teamSum / l.leagueApps : null, conceded: l.leagueApps ? Math.round((100 * l.concededSum) / l.leagueApps) / 100 : null }));
  const age = (birth: string | null) => {
    if (!birth) return null;
    const [y, m, d] = birth.split("-").map(Number);
    const now = new Date();
    return now.getUTCFullYear() - y - (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d) ? 1 : 0);
  };
  const wonDuring = (list: Season[], team: number, from: number, to: number) => list.filter((s) => s.winner_team_id === team && s.end_year > from && s.end_year <= to).length;
  const wonTournament = (list: Season[], team: number, from: number, to: number) => list.filter((s) => s.winner_team_id === team && s.start_year >= from && s.start_year <= to).length;

  // Active players in a squad we cover, plus every former player with a recorded senior career.
  const withCareer = new Set(spells.filter((s) => !s.is_youth && !s.is_national).map((s) => s.person_id));
  // Every player with a recorded senior career is graded: in a covered squad, playing elsewhere, or retired.
  const playerIds = new Set([...spells.filter((s) => s.is_current && !s.is_national).map((s) => s.person_id), ...squads.map((s) => s.person_id), ...people.filter((p) => p.is_player && withCareer.has(p.id)).map((p) => p.id)]);
  // Squad membership at final tournaments, where Wikidata records it.
  const tournamentRows = await selectAll<{ person_id: number; kind: string; year: number }>("person_tournaments", "person_id, kind, year", "person_id,kind,year");
  const tournamentsOf = new Map<number, Set<string>>();
  for (const r of tournamentRows) tournamentsOf.set(r.person_id, (tournamentsOf.get(r.person_id) ?? new Set()).add(`${r.kind}:${r.year}`));
  // How many of the winning nation's players we hold a squad record for, per edition: enough of them means the squad is on record.
  const nationsOf = new Map<number, Set<number>>();
  for (const sp of spells) if (sp.is_national && sp.team_id) nationsOf.set(sp.person_id, (nationsOf.get(sp.person_id) ?? new Set()).add(sp.team_id));
  const recorded = new Map<string, number>();
  for (const [personId, keys] of tournamentsOf) for (const team of nationsOf.get(personId) ?? []) for (const key of keys) recorded.set(`${team}:${key}`, (recorded.get(`${team}:${key}`) ?? 0) + 1);
  const SQUAD_ON_RECORD = 8;
  // Editions whose full squad lists were read are on record whatever the count.
  const fullSquads = new Set((await selectAll<{ season_id: number }>("season_squads_recorded", "season_id", "season_id")).map((r) => r.season_id));
  const squadOnRecord = (season: Season, kind: string) => fullSquads.has(season.id) || (recorded.get(`${season.winner_team_id}:${kind}:${season.start_year}`) ?? 0) >= SQUAD_ON_RECORD;
  const { data: awardRows } = await db().from("person_awards").select("person_id, award, year").limit(5000);
  const awardsOf = (id: number) => { const mine = (awardRows ?? []).filter((a) => a.person_id === id); return mine.length ? { ballonDor: mine.filter((a) => a.award === "ballon_dor").map((a) => a.year as number).sort(), goldenBall: mine.filter((a) => a.award === "world_cup_golden_ball").map((a) => a.year as number).sort(), century: mine.some((a) => a.award === "player_of_the_century") } : undefined; };
  // The headline grade is the career (all-time) measure; current and popularity are published beside it, not blended in.
  const playerCats = categories.filter((c) => c.entity_type === "player" && !c.is_overall && c.measure === "career");
  for (const id of playerIds) {
    const person = personById.get(id);
    if (!person) continue;
    const mine = spellsByPerson.get(id) ?? [];
    const senior = mine.filter((s) => !s.is_youth);
    const clubSpells = senior.filter((s) => !s.is_national);
    const national = senior.filter((s) => s.is_national);
    const currentSpell = clubSpells.find((s) => s.is_current && s.team_id);
    const club = currentSpell ? teamById.get(currentSpell.team_id!) : undefined;
    const careerApps = clubSpells.reduce((a, s) => a + (s.appearances ?? 0), 0);
    const careerGoals = clubSpells.reduce((a, s) => a + (s.goals ?? 0), 0);
    const caps = national.reduce((a, s) => a + (s.appearances ?? 0), 0);
    // Defenders and goalkeepers, and anyone with no figures of his own, are graded on the club's league record.
    const own = linesOf(id);
    const clubLines: F.SeasonLine[] = club ? [currentYear, currentYear - 1, currentYear - 2].flatMap((year) => {
      const row = (leagueByTeam.get(club.id) ?? []).find((r) => seasonById.get(r.season_id)!.start_year === year && r.stage_id === null);
      if (!row || row.played < 5) return [];
      const season = seasonById.get(row.season_id)!;
      const strength = Number(compById.get(season.competition_id)!.strength ?? 1);
      const size = standingsBySeason.get(row.season_id)!.filter((x) => x.stage_id === null).length;
      return [{ label: season.label, apps: 0, goals: 0, assists: null, strength, seasonMax: 1, current: year === currentYear, team: (10 - (9 * (row.position - 1)) / Math.max(1, size - 1)) * strength, conceded: Math.round((100 * row.goals_against) / row.played) / 100, teamOnly: true }];
    }) : [];
    const defender = person.position === "DF" || person.position === "GK";
    void defender;
    const lines = [...own, ...clubLines.filter((c) => !own.some((o) => o.label === c.label))].sort((a, b) => b.label.localeCompare(a.label));
    // A spell with no end date that is not the current one is taken as a single season, not as lasting until today.
    const endOf = (s: Spell) => s.end_year ?? (s.is_current ? THIS_YEAR + 1 : s.start_year! + 1);
    // Trophies decided at the turn of a season (super cups in August, world club titles in December) belong to
    // whoever was at the club that autumn: a player who left that summer did not win them, one who joined did.
    const wonLate = (list: Season[]) => clubSpells.reduce((a, sp) => a + (sp.team_id && sp.start_year ? list.filter((x) => x.winner_team_id === sp.team_id && x.start_year >= sp.start_year! && x.start_year < endOf(sp)).length : 0), 0);
    const mineAwards = awardsOf(id);
    // Trophies in the player's full honours list beyond the ones counted from our own seasons.
    const otherTrophiesOf = (pid: number) => {
      const listed = seniorListed("player", pid);
      if (listed === null) return 0;
      const ours = wonAtClubs(topLeagueSeasons) + wonAtClubs(clSeasons) + wonAtClubs(libertadoresSeasons) + wonAtClubs(secondTierSeasons) + wonAtClubs(domesticCupSeasons) + wonLate(worldSeasons) + wonLate(allSuperCupSeasons) + wonWithNation(wcSeasons, "world_cup") + wonWithNation(contSeasons, "continental");
      return Math.max(0, listed - ours);
    };
    const wonAtClubs = (list: Season[]) => clubSpells.reduce((a, s) => a + (s.team_id && s.start_year ? wonDuring(list, s.team_id, s.start_year, endOf(s)) : 0), 0);
    // Where the winning squad is on record, a title counts only for the players in it. Editions without squad records fall back to the dates of the international career.
    const squads = tournamentsOf.get(id);
    const wonWithNation = (list: Season[], kind: "world_cup" | "continental") => list.filter((season) => {
      if (season.winner_team_id === null) return false;
      const spellsThere = national.filter((s) => s.team_id === season.winner_team_id && s.start_year);
      if (spellsThere.length === 0) return false;
      if (squadOnRecord(season, kind)) return squads?.has(`${kind}:${season.start_year}`) ?? false;
      return spellsThere.some((s) => season.start_year >= s.start_year! && season.start_year <= (s.end_year ?? THIS_YEAR));
    }).length;
    const starts = senior.map((s) => s.start_year).filter((y): y is number => y !== null);

    put("player", id, "form", F.playerForm({ clubName: club?.name ?? null, position: person.position, seasons: lines.slice(0, 2) }, params("player", "form")));
    put("player", id, "honours", F.playerHonours({
      clubApps: careerApps, clubGoals: careerGoals, caps, intlGoals: national.reduce((a, s) => a + (s.goals ?? 0), 0),
      leagueTitles: wonAtClubs(topLeagueSeasons), clTitles: wonAtClubs(clSeasons) + wonAtClubs(libertadoresSeasons), elTitles: wonAtClubs(secondTierSeasons), domesticCups: wonAtClubs(domesticCupSeasons), clubWorld: wonLate(worldSeasons), superCups: wonLate(allSuperCupSeasons),
      otherTrophies: otherTrophiesOf(id),
      ballonsDor: mineAwards?.ballonDor.length ?? 0, goldenBalls: mineAwards?.goldenBall.length ?? 0, century: mineAwards?.century ?? false,
      worldCups: wonWithNation(wcSeasons, "world_cup"), continentalTitles: wonWithNation(contSeasons, "continental"),
    }, params("player", "honours")));
    put("player", id, "peak", F.playerPeak({ position: person.position, seasons: lines, careerApps, careerGoals, awards: awardsOf(id) }, params("player", "peak")));
    // No direct evidence of the peak: estimate it from honours, capped, rather than let honours and longevity carry the whole grade.
    const honoursNow = got("player", id, "honours");
    if (got("player", id, "peak") === null && honoursNow !== null) put("player", id, "peak", F.playerPeakEstimate(honoursNow, params("player", "peak")));
    const lastYear = person.retired ? Math.max(...senior.map((s) => s.end_year ?? s.start_year ?? 0)) : THIS_YEAR;
    put("player", id, "longevity", F.playerLongevity({ apps: careerApps + caps, years: starts.length ? Math.max(0, (lastYear || THIS_YEAR) - Math.min(...starts)) : null }, params("player", "longevity")));
    put("player", id, "popularity", F.popularity("player_popularity", { social: socialBy.get(`player:${id}`) ?? null, pageviews: pageviewsBy.get(`player:${id}`) ?? null, languages: lang("player", id) }, params("player", "popularity")));
    put("player", id, "potential", F.playerPotential({ current: effective("player", id, "form"), age: age(person.birth_date) }, params("player", "potential")));
    put("player", id, "overall", F.overall(playerCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("player", id, c.key) }))));
  }

  // ---------- clubs: squad, overall ----------
  const squadByTeam = new Map<number, number[]>();
  for (const s of spells.filter((x) => x.is_current && !x.is_national && x.team_id)) squadByTeam.set(s.team_id!, [...new Set([...(squadByTeam.get(s.team_id!) ?? []), s.person_id])]);
  const graded = (ids: number[], key: string) => ids.map((id) => ({ id, name: personById.get(id)?.name ?? "", grade: effective("player", id, key) })).filter((p): p is { id: number; name: string; grade: number } => p.grade !== null);
  // The headline grade is the career (all-time) measure; current and popularity are published beside it, not blended in.
  const clubCats = categories.filter((c) => c.entity_type === "club" && !c.is_overall && c.measure === "career");
  for (const club of gradedClubs) {
    // A squad is judged on what its players are doing now: current performance where we can observe it, the career grade otherwise.
    const squad = (squadByTeam.get(club.id) ?? []).map((id) => ({ id, name: personById.get(id)?.name ?? "", grade: effective("player", id, "form") ?? effective("player", id, "overall") }))
      .filter((p): p is { id: number; name: string; grade: number } => p.grade !== null).sort((a, b) => b.grade - a.grade);
    put("club", club.id, "squad", F.squadQuality("club_squad", { grades: squad.map((p) => p.grade), best: squad[0] ? { name: squad[0].name, grade: squad[0].grade } : null }, params("club", "squad")));
    putCurrent("club", club.id);
    put("club", club.id, "overall", F.overall(clubCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("club", club.id, c.key) }))));
  }

  // ---------- managers ----------
  const matchesByTeam = new Map<number, typeof matches>();
  for (const m of matches) {
    if (m.status !== "finished" || !m.match_date || m.home_score === null || m.away_score === null) continue;
    for (const id of [m.home_team_id, m.away_team_id]) { const l = matchesByTeam.get(id); if (l) l.push(m); else matchesByTeam.set(id, [m]); }
  }
  const managerSpellsByPerson = new Map<number, ManagerSpell[]>();
  for (const s of managerSpells) managerSpellsByPerson.set(s.person_id, [...(managerSpellsByPerson.get(s.person_id) ?? []), s]);
  // The headline grade is the career (all-time) measure; current and popularity are published beside it, not blended in.
  const managerCats = categories.filter((c) => c.entity_type === "manager" && !c.is_overall && c.measure === "career");
  const seasonEnd = (s: Season) => (compById.get(s.competition_id)!.kind === "international" ? `${s.start_year}-07-15` : `${s.end_year}-06-01`);
  const shiftYears = (date: string, years: number) => `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;
  const strengthOfSeason = (id: number) => Number(compById.get(seasonById.get(id)?.competition_id ?? -1)?.strength ?? 1);
  for (const [id, mine] of managerSpellsByPerson) {
    // Every manager with a record is graded: in a job, between jobs or retired.
    // A spell with no end date that is not the current job is taken as one season, not as lasting until today:
    // otherwise a caretaker from twenty years ago would be credited with everything the club has won since.
    const dated = mine.map((s) => ({ ...s, from: s.start_date ?? (s.start_year ? `${s.start_year}-07-01` : null), to: s.end_date ?? (s.end_year ? `${s.end_year}-06-30` : s.is_current ? TODAY : s.start_year ? `${s.start_year + 1}-06-30` : null) }));
    const record = { played: 0, won: 0, drawn: 0, lost: 0 };
    const titles = { leagueTitles: 0, clTitles: 0, elTitles: 0, domesticCups: 0, clubWorld: 0, worldCups: 0, continentalTitles: 0 };
    let strengthSum = 0, expectedSum = 0, expectedWeight = 0;
    let currentJob: { teamName: string; played: number; won: number; drawn: number; lost: number; expectedPpg: number | null } | null = null;
    const managed = new Set<number>();
    const primeWins: F.PrimeWin[] = [];
    // A trophy counts once however many overlapping spells cover it.
    const credited = new Set<number>();
    const creditedPrime = new Set<number>();
    const once = (set: Set<number>) => (x: Season) => (set.has(x.id) ? false : (set.add(x.id), true));
    for (const s of dated) {
      if (!s.team_id || !s.from || !s.to) continue;
      // The same club in the five years either side of the spell: what it averaged without this manager.
      const [windowFrom, windowTo] = [shiftYears(s.from, -5), shiftYears(s.to, 5)];
      const spell = { played: 0, points: 0, won: 0, drawn: 0, lost: 0 }, around = { played: 0, points: 0 }, before = { played: 0, points: 0 };
      for (const m of matchesByTeam.get(s.team_id) ?? []) {
        const date = m.match_date!;
        if (date < windowFrom || date > windowTo) continue;
        const own = m.home_team_id === s.team_id ? m.home_score! : m.away_score!;
        const other = m.home_team_id === s.team_id ? m.away_score! : m.home_score!;
        const points = own > other ? 3 : own === other ? 1 : 0;
        if (date < s.from || date > s.to) { around.played++; around.points += points; if (date < s.from) { before.played++; before.points += points; } continue; }
        spell.played++; spell.points += points;
        if (own > other) spell.won++; else if (own === other) spell.drawn++; else spell.lost++;
        record.played++; strengthSum += strengthOfSeason(m.season_id);
        if (own > other) record.won++; else if (own === other) record.drawn++; else record.lost++;
      }
      if (spell.played > 0) managed.add(s.team_id);
      if (s.is_current) currentJob = { teamName: teamById.get(s.team_id)?.name ?? s.team_name ?? "", played: spell.played, won: spell.won, drawn: spell.drawn, lost: spell.lost, expectedPpg: before.played >= 30 ? Math.round((100 * before.points) / before.played) / 100 : null };
      if (spell.played > 0 && around.played >= 30) { expectedSum += spell.played * (around.points / around.played); expectedWeight += spell.played; }
      const named = (kind: "world_cup" | "continental") => (x: Season) => !listedManagers.has(id) || nationalYears.has(`${id}:${kind}:${x.start_year}`) || nationalYears.has(`${id}:${kind}:${x.end_year}`);
      const during = (list: Season[]) => list.filter((x) => x.winner_team_id === s.team_id && seasonEnd(x) >= s.from! && seasonEnd(x) <= s.to!).filter(once(credited)).length;
      const wonHere = (list: Season[], kind: F.PrimeWin["kind"]) => { for (const x of list) if (x.winner_team_id === s.team_id && seasonEnd(x) >= s.from! && seasonEnd(x) <= s.to! && once(creditedPrime)(x)) primeWins.push({ year: x.end_year, kind }); };
      wonHere(topLeagueSeasons, "league"); wonHere(clSeasons, "top"); wonHere(libertadoresSeasons, "top"); wonHere(secondTierSeasons, "second"); wonHere(domesticCupSeasons, "cup"); wonHere(worldSeasons, "world"); wonHere(wcSeasons.filter(named("world_cup")), "worldCup"); wonHere(contSeasons.filter(named("continental")), "national");
      titles.leagueTitles += during(topLeagueSeasons); titles.clTitles += during(clSeasons) + during(libertadoresSeasons); titles.elTitles += during(secondTierSeasons);
      titles.domesticCups += during(domesticCupSeasons); titles.clubWorld += during(worldSeasons);
      // National-team titles: where the manager's own trophy list has been read, only the tournaments it names count.
      // (Spell dates alone credited Parreira with four World Cups.)
      const duringNamed = (list: Season[], kind: "world_cup" | "continental") => list.filter((x) => x.winner_team_id === s.team_id && seasonEnd(x) >= s.from! && seasonEnd(x) <= s.to! && named(kind)(x)).filter(once(credited)).length;
      titles.worldCups += duringNamed(wcSeasons, "world_cup"); titles.continentalTitles += duringNamed(contSeasons, "continental");
    }
    put("manager", id, "results", F.managerResults({ ...record, expectedPpg: expectedWeight >= record.played / 2 && expectedWeight > 0 ? Math.round((100 * expectedSum) / expectedWeight) / 100 : null }, params("manager", "results")));
    put("manager", id, "prime", F.primeEra("manager_prime", primeWins, params("manager", "prime")));
    const listedTrophies = seniorListed("manager", id);
    const countedTrophies = titles.leagueTitles + titles.clTitles + titles.elTitles + titles.domesticCups + titles.clubWorld + titles.worldCups + titles.continentalTitles;
    put("manager", id, "trophies", F.managerTrophies({ ...titles, otherTrophies: listedTrophies === null ? 0 : Math.max(0, listedTrophies - countedTrophies) }, params("manager", "trophies")));
    put("manager", id, "record", F.managerRecord({ played: record.played, won: record.won, strength: record.played ? Math.max(0.5, Math.min(1, strengthSum / record.played)) : 1, teams: managed.size }, params("manager", "record")));
    put("manager", id, "popularity", F.popularity("manager_popularity", { social: socialBy.get(`manager:${id}`) ?? null, pageviews: pageviewsBy.get(`manager:${id}`) ?? null, languages: lang("manager", id) }, params("manager", "popularity")));
    const job = currentJob as { teamName: string; played: number; won: number; drawn: number; lost: number; expectedPpg: number | null } | null;
    put("manager", id, "current", F.managerCurrent(job ?? { teamName: null, played: 0, won: 0, drawn: 0, lost: 0, expectedPpg: null }, params("manager", "current")));
    put("manager", id, "overall", F.overall(managerCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("manager", id, c.key) }))));
  }

  // ---------- national teams ----------
  const wcCurrent = wcSeasons.find((s) => s.is_current);
  const contCurrent = contSeasons.filter((s) => s.is_current);
  const reached = (seasonId: number, team: number) => seasonTeams.find((st) => st.season_id === seasonId && st.team_id === team)?.stage_reached ?? null;
  // Every national team that has played at a World Cup or a continental championship we hold has a history to grade.
  const majorIds = new Set([...wcSeasons, ...contSeasons].map((s) => s.id));
  const nationalIds = new Set(seasonTeams.filter((st) => majorIds.has(st.season_id)).map((st) => st.team_id));
  for (const s of contCurrent) { if (s.winner_team_id) nationalIds.add(s.winner_team_id); if (s.runner_up_team_id) nationalIds.add(s.runner_up_team_id); }
  // The headline grade is the career (all-time) measure; current and popularity are published beside it, not blended in.
  const contWeighted = (key: "winner_team_id" | "runner_up_team_id", team: number) => contSeasons.filter((x) => x[key] === team).reduce((sum, x) => sum + (F.CONFEDERATION_WEIGHT[compById.get(x.competition_id)!.slug] ?? 0.5), 0);
  const wcSeasonIds = new Set(wcSeasons.map((s) => s.id));
  const wcRows = seasonTeams.filter((st) => wcSeasonIds.has(st.season_id));
  const wcReached = (team: number, stage: string) => wcRows.filter((st) => st.team_id === team && st.stage_reached === stage).length;
  const wcPlayed = (team: number) => wcRows.filter((st) => st.team_id === team).length;
  const nationalCats = categories.filter((c) => c.entity_type === "national_team" && !c.is_overall && c.measure === "career");
  for (const id of nationalIds) {
    if (teamById.get(id)?.kind !== "national") continue;
    const cont = contCurrent.map((s) => ({ season: s, result: reached(s.id, id) ?? (s.winner_team_id === id ? "Winner" : s.runner_up_team_id === id ? "Runner-up" : null) })).find((x) => x.result);
    put("national_team", id, "performance", F.nationalPerformance({
      worldCup: { label: wcCurrent?.label ?? "", result: wcCurrent ? reached(wcCurrent.id, id) : null },
      continental: cont ? { name: compById.get(cont.season.competition_id)!.name, nameEs: esName("competition", cont.season.competition_id, compById.get(cont.season.competition_id)!.name), label: cont.season.label, result: cont.result! } : null,
    }, params("national_team", "performance")));
    put("national_team", id, "history", F.nationalHistory({
      worldCupTitles: count(wcSeasons, "winner_team_id", id), worldCupFinals: count(wcSeasons, "runner_up_team_id", id),
      worldCupThirds: wcReached(id, "Third place"), worldCupFourths: wcReached(id, "Fourth place"), worldCupAppearances: wcPlayed(id),
      continentalTitlesWeighted: contWeighted("winner_team_id", id), continentalFinalsWeighted: contWeighted("runner_up_team_id", id),
      continentalTitles: count(contSeasons, "winner_team_id", id), continentalFinals: count(contSeasons, "runner_up_team_id", id),
      minorTitles: count(minorNationalSeasons, "winner_team_id", id),
    }, params("national_team", "history")));
    const squad = graded(squads.filter((s) => s.team_id === id && s.season_id === wcCurrent?.id).map((s) => s.person_id), "overall").sort((a, b) => b.grade - a.grade);
    put("national_team", id, "squad", F.squadQuality("national_squad", { grades: squad.map((p) => p.grade), best: squad[0] ? { name: squad[0].name, grade: squad[0].grade } : null }, params("national_team", "squad")));
    put("national_team", id, "fanbase", F.nationalFanbase({ languages: lang("national_team", id) }, params("national_team", "fanbase")));
    putCurrent("national_team", id);
    put("national_team", id, "overall", F.overall(nationalCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("national_team", id, c.key) }))));
  }

  // ---------- publish guard ----------
  // A recompute that suddenly grades far fewer entities than are published means an import went wrong upstream.
  // Stop before writing, so the previous grades stay up. Pass --force after checking the cause.
  const overallIds = new Set(categories.filter((c) => c.is_overall).map((c) => c.id));
  for (const type of ["club", "player", "manager", "national_team"]) {
    const published = existing.filter((g) => g.entity_type === type && overallIds.has(g.category_id) && g.value !== null).length;
    const fresh = [...out].filter(([key, r]) => key.startsWith(`${type}:`) && key.endsWith(":overall") && r.value !== null).length;
    if (published >= 20 && fresh < published * 0.75 && !process.argv.includes("--force")) {
      throw new Error(`publish guard: ${type} overall grades would drop from ${published} to ${fresh}. Nothing was written; the published grades are unchanged.`);
    }
  }

  // ---------- write ----------
  const now = new Date().toISOString();
  const rows = [...out].map(([key, result]) => {
    const [type, id, catKey] = key.split(":");
    const category = cat(type, catKey);
    return category ? { entity_type: type, entity_id: Number(id), category_id: category.id, computed_value: result.value, computed_rationale: result.rationale, inputs: result.inputs, computed_at: now } : null;
  }).filter((r): r is NonNullable<typeof r> => r !== null);
  // Publication is all-or-nothing (see publish.ts and the grade_publication migration): what changed is staged
  // where no page reads it, then the database applies it, removes stale grades and records the run in one
  // transaction. If anything fails before or during that, the last complete version stays live.
  const before = new Map<string, PublishedGrade>();
  for (let after = 0; ; ) {
    const { data, error } = await db().from("grades").select("id, entity_type, entity_id, category_id, computed_value, override_value, text:computed_rationale->>en").gt("id", after).order("id").limit(1000);
    if (error) throw new Error(`select grades for comparison: ${error.message}`);
    for (const g of data ?? []) before.set(`${g.entity_type}:${g.entity_id}:${g.category_id}`, { id: g.id as number, value: g.computed_value === null ? null : Number(g.computed_value), text: (g as unknown as { text: string | null }).text, overridden: g.override_value !== null });
    if (!data || data.length < 1000) break;
    after = data[data.length - 1].id as number;
  }
  const fingerprints = new Map((await selectAll<{ entity_type: string; entity_id: number; category_id: number; fingerprint: string }>("grade_fingerprints", "entity_type, entity_id, category_id, fingerprint", "entity_type,entity_id,category_id")).map((f) => [keyOf(f), f.fingerprint]));
  const plan = planRun(rows.map((r) => ({ entity_type: r.entity_type, entity_id: r.entity_id, category_id: r.category_id, computed_value: r.computed_value, computed_rationale: r.computed_rationale, inputs: r.inputs })), before, fingerprints, { rewrite: process.argv.includes("--rewrite") });
  void now;

  const withOverallCount = (type: string) => rows.filter((r) => r.entity_type === type && r.computed_value !== null && overallIds.has(r.category_id)).length;
  const counts = { grades: rows.length, clubs: withOverallCount("club"), players: withOverallCount("player"), managers: withOverallCount("manager"), national_teams: withOverallCount("national_team") };
  // The data cutoff the site shows: the last finished match this run saw.
  const cutoff = matches.reduce((max, m) => (m.status === "finished" && m.match_date && m.match_date > max && m.match_date <= TODAY ? m.match_date : max), "");

  const { data: runId, error: beginError } = await db().rpc("begin_grade_run", { p_model: F.MODEL_VERSION, p_cutoff: cutoff || null });
  if (beginError) throw new Error(`could not start a grade run: ${beginError.message}`);
  try {
    // A fingerprint-only row carries no content: the published grade is not touched.
    for (let i = 0; i < plan.staged.length; i += 500) {
      const { error } = await db().from("grade_staging").insert(plan.staged.slice(i, i + 500).map((r) => (r.fingerprint_only ? { run_id: runId, entity_type: r.entity_type, entity_id: r.entity_id, category_id: r.category_id, computed_value: r.computed_value, fingerprint: r.fingerprint, fingerprint_only: true } : { run_id: runId, ...r })));
      if (error) throw new Error(`staging grades: ${error.message}`);
    }
    for (let i = 0; i < plan.stale.length; i += 1000) {
      const { error } = await db().from("grade_staging_stale").insert(plan.stale.slice(i, i + 1000).map((grade_id) => ({ run_id: runId, grade_id })));
      if (error) throw new Error(`staging removals: ${error.message}`);
    }
    if (process.env.GRADES_FAIL_BEFORE_PUBLISH) throw new Error("stopped before publishing (GRADES_FAIL_BEFORE_PUBLISH is set)");
    const { data: published, error: publishError } = await db().rpc("publish_grade_run", { p_run: runId, p_expected_staged: plan.staged.length, p_expected_stale: plan.stale.length, p_counts: counts, p_force: process.argv.includes("--force") });
    if (publishError) throw new Error(`publish: ${publishError.message}`);
    // Clubs added by imports since the last run are shown only once they have played in a competition the site covers.
    const { data: shown, error: shownError } = await db().rpc("refresh_team_visibility");
    if (shownError) console.warn(`grades: club visibility not refreshed: ${shownError.message}`);
    else console.log(`grades: club visibility refreshed (${shown} changed)`);
    console.log(`grades: run ${runId} published: ${(published as { changed: number }).changed} of ${rows.length} written, ${(published as { removed: number }).removed} stale removed, ${plan.staged.length - plan.changed} fingerprints recorded`);
  } catch (error) {
    // Nothing was published. Clear the staging rows so the next run starts clean, and say so.
    await db().rpc("fail_grade_run", { p_run: runId, p_reason: error instanceof Error ? error.message : String(error) });
    throw new Error(`${error instanceof Error ? error.message : String(error)}. Nothing was published; the previous grades are still live.`);
  }

  // Report entities that received an overall grade, not rows written: many people are listed but lack the data for one.
  const withOverall = (type: string) => rows.filter((r) => r.entity_type === type && r.computed_value !== null && overallIds.has(r.category_id)).length;
  return { grades: rows.length, clubs: withOverall("club"), players: withOverall("player"), managers: withOverall("manager"), national_teams: withOverall("national_team") };
});
