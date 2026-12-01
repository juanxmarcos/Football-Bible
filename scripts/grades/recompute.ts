/**
 * Recomputes every grade from the data in the database. Run it after each data import.
 * Manual overrides set in the admin area are never touched: only the computed value, its rationale and
 * its inputs are rewritten. A database trigger records each change of the effective value in grade_history.
 * Usage: npm run grades
 */
import { db, runJob, selectAll, upsert } from "../import/lib/db";
import * as F from "../../src/lib/grading/formulas";

type Category = { id: number; entity_type: string; key: string; name: string; weight: number; formula_key: string; params: Record<string, number>; is_overall: boolean };
type Team = { id: number; kind: string; name: string; gradable: boolean; stadiums: { capacity: number | null } | null };
type Season = { id: number; competition_id: number; label: string; start_year: number; end_year: number; is_current: boolean; winner_team_id: number | null; runner_up_team_id: number | null };
type Spell = { person_id: number; team_id: number | null; start_year: number | null; end_year: number | null; is_current: boolean; is_youth: boolean; is_national: boolean; appearances: number | null; goals: number | null };
type ManagerSpell = { person_id: number; team_id: number | null; team_name: string | null; start_date: string | null; end_date: string | null; start_year: number | null; end_year: number | null; is_current: boolean };

const THIS_YEAR = new Date().getUTCFullYear();
const TODAY = new Date().toISOString().slice(0, 10);

runJob("grades", "computed", async () => {
  const [categories, teams, competitions, seasons, standings, seasonTeams, people, spells, managerSpells, stats, squads, metrics, matches, existing, compEs, alumni] = await Promise.all([
    selectAll<Category>("grade_categories", "id, entity_type, key, name, weight, formula_key, params, is_overall"),
    selectAll<Team>("teams", "id, kind, name, gradable, stadiums(capacity)"),
    selectAll<{ id: number; slug: string; kind: string; name: string; tier: number | null; team_kind: string; country_id: number | null; strength: number }>("competitions", "id, slug, kind, name, tier, team_kind, country_id, strength"),
    selectAll<Season>("seasons", "id, competition_id, label, start_year, end_year, is_current, winner_team_id, runner_up_team_id"),
    selectAll<{ season_id: number; team_id: number; position: number; played: number; stage_id: number | null }>("standings", "season_id, team_id, position, played, stage_id"),
    selectAll<{ season_id: number; team_id: number; stage_reached: string | null }>("season_teams", "season_id, team_id, stage_reached", "season_id,team_id"),
    selectAll<{ id: number; name: string; birth_date: string | null; position: string | null }>("people", "id, name, birth_date, position"),
    selectAll<Spell>("player_spells", "person_id, team_id, start_year, end_year, is_current, is_youth, is_national, appearances, goals"),
    selectAll<ManagerSpell>("manager_spells", "person_id, team_id, team_name, start_date, end_date, start_year, end_year, is_current"),
    selectAll<{ person_id: number; season_id: number; appearances: number | null; goals: number | null; assists: number | null }>("player_season_stats", "person_id, season_id, appearances, goals, assists", "person_id,season_id,team_id"),
    selectAll<{ season_id: number; team_id: number; person_id: number }>("season_squads", "season_id, team_id, person_id", "season_id,team_id,person_id"),
    selectAll<{ entity_type: string; entity_id: number; metric: string; value: number }>("entity_metrics", "entity_type, entity_id, metric, value", "entity_type,entity_id,metric"),
    selectAll<{ match_date: string | null; home_team_id: number; away_team_id: number; home_score: number | null; away_score: number | null; status: string }>("matches", "match_date, home_team_id, away_team_id, home_score, away_score, status"),
    selectAll<{ entity_type: string; entity_id: number; category_id: number; override_value: number | null }>("grades", "entity_type, entity_id, category_id, override_value"),
    db().from("translations").select("entity_type, entity_id, name").in("entity_type", ["competition", "grade_category"]).eq("locale", "es").limit(1000).then((r) => r.data ?? []),
    selectAll<{ team_id: number; person_name: string; person_id: number | null; wikipedia_languages: number }>("club_alumni", "team_id, person_name, person_id, wikipedia_languages", "team_id,rank"),
  ]);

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
  const count = (list: Season[], key: "winner_team_id" | "runner_up_team_id", team: number) => list.filter((s) => s[key] === team).length;
  const seasonsOf = (ids: Set<number> | number) => seasons.filter((s) => (typeof ids === "number" ? s.competition_id === ids : ids.has(s.competition_id)));
  const leagueSeasons = seasonsOf(leagueIds);
  // Honours: top-division league titles, domestic cups, and the continental and world trophies.
  const topLeagueSeasons = seasonsOf(new Set(competitions.filter((c) => c.kind === "league" && (c.tier ?? 1) === 1).map((c) => c.id)));
  const domesticCupSeasons = seasonsOf(new Set(competitions.filter((c) => c.kind === "cup" && c.team_kind === "club" && c.country_id !== null).map((c) => c.id)));
  const libertadoresSeasons = seasonsOf(idsOf("copa-libertadores"));
  const secondTierSeasons = seasonsOf(idsOf("europa-league", "cup-winners-cup"));
  const otherContinentalSeasons = seasonsOf(idsOf("conference-league", "uefa-super-cup"));
  const worldSeasons = seasonsOf(idsOf("club-world-cup"));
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

  // ---------- clubs: performance, history, fanbase ----------
  const standingsBySeason = new Map<number, typeof standings>();
  for (const s of standings) standingsBySeason.set(s.season_id, [...(standingsBySeason.get(s.season_id) ?? []), s]);
  const leagueRows = standings.filter((s) => leagueIds.has(seasonById.get(s.season_id)?.competition_id ?? -1));
  const leagueByTeam = new Map<number, typeof standings>();
  for (const s of leagueRows) leagueByTeam.set(s.team_id, [...(leagueByTeam.get(s.team_id) ?? []), s]);

  const currentYear = Math.max(...leagueSeasons.filter((s) => s.is_current).map((s) => s.start_year));
  const tenYearsAgo = THIS_YEAR - 10;
  const clRecent = clSeasons.filter((s) => s.end_year > tenYearsAgo);
  const clCurrent = clSeasons.find((s) => s.is_current);
  const inCl = new Set(seasonTeams.filter((st) => st.season_id === clCurrent?.id).map((st) => st.team_id));
  const clubs = teams.filter((t) => t.kind === "club" && t.gradable);
  const gradedClubs: Team[] = [];

  for (const club of clubs) {
    const rows = leagueByTeam.get(club.id) ?? [];
    const byYear = new Map(rows.map((r) => [seasonById.get(r.season_id)!.start_year, r]));
    const current = byYear.get(currentYear);
    const years = [...(current && current.played >= 10 ? [currentYear] : []), ...Array.from({ length: 6 }, (_, i) => currentYear - 1 - i)].slice(0, 5);
    const latest = rows.map((r) => seasonById.get(r.season_id)!).sort((a, b) => b.start_year - a.start_year)[0];
    const league = latest ? compById.get(latest.competition_id)!.name : "";
    const performance = F.clubPerformance({
      league,
      seasons: years.map((y) => {
        const row = byYear.get(y);
        const season = row ? seasonById.get(row.season_id)! : null;
        const comp = season ? compById.get(season.competition_id)! : null;
        return { label: season?.label ?? String(y), position: row?.position ?? null, teams: row ? standingsBySeason.get(row.season_id)!.length : 20, strength: comp ? Number(comp.strength) : 1, league: comp?.name };
      }),
      clTitles: count(clRecent, "winner_team_id", club.id), clFinals: count(clRecent, "runner_up_team_id", club.id),
    }, params("club", "performance"));
    if (performance.value === null) continue; // clubs outside the covered leagues stay ungraded for now
    gradedClubs.push(club);
    put("club", club.id, "performance", performance);
    const libertadores = count(libertadoresSeasons, "winner_team_id", club.id) + count(libertadoresSeasons, "runner_up_team_id", club.id) > 0;
    const topContinental = libertadores ? libertadoresSeasons : clSeasons;
    put("club", club.id, "history", F.clubHistory({
      leagueTitles: count(topLeagueSeasons, "winner_team_id", club.id), leagueRunnerUp: count(topLeagueSeasons, "runner_up_team_id", club.id),
      clTitles: count(topContinental, "winner_team_id", club.id), clFinals: count(topContinental, "runner_up_team_id", club.id),
      elTitles: count(secondTierSeasons, "winner_team_id", club.id), elFinals: count(secondTierSeasons, "runner_up_team_id", club.id),
      domesticCups: count(domesticCupSeasons, "winner_team_id", club.id), otherContinental: count(otherContinentalSeasons, "winner_team_id", club.id), worldTitles: count(worldSeasons, "winner_team_id", club.id),
      ...(libertadores ? { topTrophyName: { en: "Copa Libertadores", es: "Copa Libertadores" } } : {}),
    }, params("club", "history")));
    put("club", club.id, "fanbase", F.clubFanbase({ pageviews: pageviewsBy.get(`club:${club.id}`) ?? null, capacity: club.stadiums?.capacity ?? null, languages: lang("club", club.id) }, params("club", "fanbase")));
    put("club", club.id, "legends", F.clubLegends({
      players: (alumniByTeam.get(club.id) ?? []).filter((a) => !(a.person_id && currentSquadIds.has(`${club.id}:${a.person_id}`))).map((a) => ({ name: a.person_name, languages: a.wikipedia_languages })),
    }, params("club", "legends")));
  }

  // ---------- players ----------
  const personById = new Map(people.map((p) => [p.id, p]));
  const spellsByPerson = new Map<number, Spell[]>();
  for (const s of spells) spellsByPerson.set(s.person_id, [...(spellsByPerson.get(s.person_id) ?? []), s]);
  const currentSeasonIds = new Set(seasons.filter((s) => s.is_current).map((s) => s.id));
  const statsByPerson = new Map<number, { apps: number; goals: number; assists: number | null }>();
  for (const s of stats.filter((x) => currentSeasonIds.has(x.season_id) && compById.get(seasonById.get(x.season_id)!.competition_id)!.kind !== "international")) {
    const e = statsByPerson.get(s.person_id) ?? { apps: 0, goals: 0, assists: null };
    e.apps += s.appearances ?? 0; e.goals += s.goals ?? 0;
    if (s.assists !== null) e.assists = (e.assists ?? 0) + s.assists;
    statsByPerson.set(s.person_id, e);
  }
  const age = (birth: string | null) => {
    if (!birth) return null;
    const [y, m, d] = birth.split("-").map(Number);
    const now = new Date();
    return now.getUTCFullYear() - y - (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d) ? 1 : 0);
  };
  const wonDuring = (list: Season[], team: number, from: number, to: number) => list.filter((s) => s.winner_team_id === team && s.end_year > from && s.end_year <= to).length;
  const wonTournament = (list: Season[], team: number, from: number, to: number) => list.filter((s) => s.winner_team_id === team && s.start_year >= from && s.start_year <= to).length;

  const playerIds = new Set([...spells.filter((s) => s.is_current && !s.is_national).map((s) => s.person_id), ...squads.map((s) => s.person_id)]);
  const playerCats = categories.filter((c) => c.entity_type === "player" && !c.is_overall);
  for (const id of playerIds) {
    const person = personById.get(id);
    if (!person) continue;
    const mine = spellsByPerson.get(id) ?? [];
    const senior = mine.filter((s) => !s.is_youth);
    const clubSpells = senior.filter((s) => !s.is_national);
    const national = senior.filter((s) => s.is_national);
    const currentSpell = clubSpells.find((s) => s.is_current && s.team_id);
    const club = currentSpell ? teamById.get(currentSpell.team_id!) : undefined;
    const season = statsByPerson.get(id);
    const careerApps = clubSpells.reduce((a, s) => a + (s.appearances ?? 0), 0);

    put("player", id, "current", F.playerCurrent({
      clubName: club?.name ?? null, clubPerformance: club ? effective("club", club.id, "performance") : null, position: person.position,
      apps: season?.apps ?? null, goals: season?.goals ?? null, assists: season?.assists ?? null, careerApps,
    }, params("player", "current")));
    put("player", id, "career", F.playerCareer({
      clubApps: careerApps, clubGoals: clubSpells.reduce((a, s) => a + (s.goals ?? 0), 0),
      caps: national.reduce((a, s) => a + (s.appearances ?? 0), 0), intlGoals: national.reduce((a, s) => a + (s.goals ?? 0), 0),
      leagueTitles: clubSpells.reduce((a, s) => a + (s.team_id && s.start_year ? wonDuring(leagueSeasons, s.team_id, s.start_year, s.end_year ?? THIS_YEAR + 1) : 0), 0),
      clTitles: clubSpells.reduce((a, s) => a + (s.team_id && s.start_year ? wonDuring(clSeasons, s.team_id, s.start_year, s.end_year ?? THIS_YEAR + 1) : 0), 0),
      worldCups: national.reduce((a, s) => a + (s.team_id && s.start_year ? wonTournament(wcSeasons, s.team_id, s.start_year, s.end_year ?? THIS_YEAR) : 0), 0),
      continentalTitles: national.reduce((a, s) => a + (s.team_id && s.start_year ? wonTournament(contSeasons, s.team_id, s.start_year, s.end_year ?? THIS_YEAR) : 0), 0),
    }, params("player", "career")));
    put("player", id, "marketability", F.playerMarketability({ languages: lang("player", id) }, params("player", "marketability")));
    put("player", id, "potential", F.playerPotential({ current: effective("player", id, "current"), age: age(person.birth_date) }, params("player", "potential")));
    put("player", id, "overall", F.overall(playerCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("player", id, c.key) }))));
  }

  // ---------- clubs: squad, marketability, overall ----------
  const squadByTeam = new Map<number, number[]>();
  for (const s of spells.filter((x) => x.is_current && !x.is_national && x.team_id)) squadByTeam.set(s.team_id!, [...new Set([...(squadByTeam.get(s.team_id!) ?? []), s.person_id])]);
  const graded = (ids: number[], key: string) => ids.map((id) => ({ id, name: personById.get(id)?.name ?? "", grade: effective("player", id, key) })).filter((p): p is { id: number; name: string; grade: number } => p.grade !== null);
  const clubCats = categories.filter((c) => c.entity_type === "club" && !c.is_overall);
  for (const club of gradedClubs) {
    const squad = graded(squadByTeam.get(club.id) ?? [], "overall").sort((a, b) => b.grade - a.grade);
    put("club", club.id, "squad", F.squadQuality("club_squad", { grades: squad.map((p) => p.grade), best: squad[0] ? { name: squad[0].name, grade: squad[0].grade } : null }, params("club", "squad")));
    const stars = graded(squadByTeam.get(club.id) ?? [], "marketability").sort((a, b) => b.grade - a.grade).slice(0, 3);
    put("club", club.id, "marketability", F.clubMarketability({
      languages: lang("club", club.id), inChampionsLeague: inCl.has(club.id),
      clTitles: count(clRecent, "winner_team_id", club.id), clFinals: count(clRecent, "runner_up_team_id", club.id), stars: stars.map((s) => ({ name: s.name, grade: s.grade })),
    }, params("club", "marketability")));
    put("club", club.id, "overall", F.overall(clubCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("club", club.id, c.key) }))));
  }

  // ---------- managers ----------
  const matchesByTeam = new Map<number, typeof matches>();
  for (const m of matches) {
    if (m.status !== "finished" || !m.match_date) continue;
    for (const id of [m.home_team_id, m.away_team_id]) matchesByTeam.set(id, [...(matchesByTeam.get(id) ?? []), m]);
  }
  const managerSpellsByPerson = new Map<number, ManagerSpell[]>();
  for (const s of managerSpells) managerSpellsByPerson.set(s.person_id, [...(managerSpellsByPerson.get(s.person_id) ?? []), s]);
  const managerCats = categories.filter((c) => c.entity_type === "manager" && !c.is_overall);
  const seasonEnd = (s: Season) => (compById.get(s.competition_id)!.kind === "international" ? `${s.start_year}-07-15` : `${s.end_year}-06-01`);
  for (const [id, mine] of managerSpellsByPerson) {
    if (!mine.some((s) => s.is_current)) continue;
    const dated = mine.map((s) => ({ ...s, from: s.start_date ?? (s.start_year ? `${s.start_year}-07-01` : null), to: s.end_date ?? (s.end_year ? `${s.end_year}-06-30` : s.is_current || !s.end_year ? TODAY : null) }));
    const record = { played: 0, won: 0, drawn: 0, lost: 0 };
    const titles = { leagueTitles: 0, clTitles: 0, elTitles: 0, worldCups: 0, continentalTitles: 0 };
    for (const s of dated) {
      if (!s.team_id || !s.from || !s.to) continue;
      for (const m of matchesByTeam.get(s.team_id) ?? []) {
        if (m.match_date! < s.from || m.match_date! > s.to) continue;
        const own = m.home_team_id === s.team_id ? m.home_score! : m.away_score!;
        const other = m.home_team_id === s.team_id ? m.away_score! : m.home_score!;
        record.played++;
        if (own > other) record.won++; else if (own === other) record.drawn++; else record.lost++;
      }
      const during = (list: Season[]) => list.filter((x) => x.winner_team_id === s.team_id && seasonEnd(x) >= s.from! && seasonEnd(x) <= s.to!).length;
      titles.leagueTitles += during(leagueSeasons); titles.clTitles += during(clSeasons); titles.elTitles += during(elSeasons);
      titles.worldCups += during(wcSeasons); titles.continentalTitles += during(contSeasons);
    }
    const starts = mine.map((s) => s.start_year).filter((y): y is number => y !== null);
    const tenures = mine.filter((s) => s.start_year !== null).map((s) => ({ years: (s.end_year ?? THIS_YEAR) - s.start_year!, team: (s.team_id ? teamById.get(s.team_id)?.name : null) ?? s.team_name ?? "" })).sort((a, b) => b.years - a.years);
    const currentClub = mine.find((s) => s.is_current && s.team_id && teamById.get(s.team_id)?.kind === "club");
    const young = currentClub ? spells.filter((s) => s.is_current && s.team_id === currentClub.team_id && !s.is_national && (s.appearances ?? 0) >= (params("manager", "development").minApps ?? F.DEFAULTS.manager_development.minApps))
      .map((s) => personById.get(s.person_id)).filter((p) => p && age(p.birth_date) !== null && age(p.birth_date)! <= (params("manager", "development").maxAge ?? F.DEFAULTS.manager_development.maxAge)).map((p) => p!.name) : [];

    put("manager", id, "results", F.managerResults(record, params("manager", "results")));
    put("manager", id, "trophies", F.managerTrophies(titles, params("manager", "trophies")));
    put("manager", id, "longevity", F.managerLongevity({ careerYears: starts.length ? THIS_YEAR - Math.min(...starts) : null, longestTenureYears: tenures[0]?.years ?? null, longestTenureTeam: tenures[0]?.team || null }, params("manager", "longevity")));
    put("manager", id, "development", F.managerDevelopment({ teamName: currentClub ? teamById.get(currentClub.team_id!)!.name : null, youngRegulars: [...new Set(young)] }, params("manager", "development")));
    put("manager", id, "overall", F.overall(managerCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("manager", id, c.key) }))));
  }

  // ---------- national teams ----------
  const wcCurrent = wcSeasons.find((s) => s.is_current);
  const contCurrent = contSeasons.filter((s) => s.is_current);
  const reached = (seasonId: number, team: number) => seasonTeams.find((st) => st.season_id === seasonId && st.team_id === team)?.stage_reached ?? null;
  const nationalIds = new Set(seasonTeams.filter((st) => st.season_id === wcCurrent?.id || contCurrent.some((s) => s.id === st.season_id)).map((st) => st.team_id));
  for (const s of contCurrent) { if (s.winner_team_id) nationalIds.add(s.winner_team_id); if (s.runner_up_team_id) nationalIds.add(s.runner_up_team_id); }
  const nationalCats = categories.filter((c) => c.entity_type === "national_team" && !c.is_overall);
  for (const id of nationalIds) {
    if (teamById.get(id)?.kind !== "national") continue;
    const cont = contCurrent.map((s) => ({ season: s, result: reached(s.id, id) ?? (s.winner_team_id === id ? "Winner" : s.runner_up_team_id === id ? "Runner-up" : null) })).find((x) => x.result);
    put("national_team", id, "performance", F.nationalPerformance({
      worldCup: { label: wcCurrent?.label ?? "", result: wcCurrent ? reached(wcCurrent.id, id) : null },
      continental: cont ? { name: compById.get(cont.season.competition_id)!.name, nameEs: esName("competition", cont.season.competition_id, compById.get(cont.season.competition_id)!.name), label: cont.season.label, result: cont.result! } : null,
    }, params("national_team", "performance")));
    put("national_team", id, "history", F.nationalHistory({
      worldCupTitles: count(wcSeasons, "winner_team_id", id), worldCupFinals: count(wcSeasons, "runner_up_team_id", id),
      continentalTitles: count(contSeasons, "winner_team_id", id), continentalFinals: count(contSeasons, "runner_up_team_id", id),
    }, params("national_team", "history")));
    const squad = graded(squads.filter((s) => s.team_id === id && s.season_id === wcCurrent?.id).map((s) => s.person_id), "overall").sort((a, b) => b.grade - a.grade);
    put("national_team", id, "squad", F.squadQuality("national_squad", { grades: squad.map((p) => p.grade), best: squad[0] ? { name: squad[0].name, grade: squad[0].grade } : null }, params("national_team", "squad")));
    put("national_team", id, "fanbase", F.nationalFanbase({ languages: lang("national_team", id) }, params("national_team", "fanbase")));
    put("national_team", id, "overall", F.overall(nationalCats.map((c) => ({ name: { en: c.name, es: esName("grade_category", c.id, c.name) }, weight: Number(c.weight), value: effective("national_team", id, c.key) }))));
  }

  // ---------- write ----------
  const now = new Date().toISOString();
  const rows = [...out].map(([key, result]) => {
    const [type, id, catKey] = key.split(":");
    const category = cat(type, catKey);
    return category ? { entity_type: type, entity_id: Number(id), category_id: category.id, computed_value: result.value, computed_rationale: result.rationale, inputs: result.inputs, computed_at: now } : null;
  }).filter((r): r is NonNullable<typeof r> => r !== null);
  await upsert("grades", rows, "entity_type,entity_id,category_id");

  const byType = (type: string) => new Set(rows.filter((r) => r.entity_type === type).map((r) => r.entity_id)).size;
  return { grades: rows.length, clubs: byType("club"), players: byType("player"), managers: byType("manager"), national_teams: byType("national_team") };
});
