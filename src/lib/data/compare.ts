import { cacheLife, cacheTag } from "next/cache";
import { overlap, spellSpan, standing, type Overlap } from "@/lib/h2h-windows";
import { urls } from "@/lib/urls";
import { YOUTH_TROPHY } from "@/lib/grading/formulas";
import type { Locale } from "@/lib/i18n";
import { getDictionary } from "@/lib/i18n";
import { getClub } from "./clubs";
import { getEntityGrades, getGradeConfig, type EntityType, type GradeLabel } from "./grades";
import { getNationalTeam } from "./national";
import { getPerson } from "./people";
import { getPersonBanner, getTeamBanner, getTeamPhotoBanner, getTranslations, unwrap, type TeamBanner as Banner } from "./shared";
import { supabasePublic } from "@/lib/supabase/public";
import { verifiedMeetings } from "./verified-meetings";

/** One row of the comparison: a label and one value per entity. `better` says which direction wins the highlight. */
export type CompareRow = { label: string; /** Grades only: one that stands beside the headline grade, or a part of such a grade. */ standalone?: boolean; partOfStandalone?: boolean; /** Section of the table the row belongs to. */ group?: "profile" | "honours" | "h2h" | "output" | "recent"; /** Shorter name for the row where its section already says the rest. */ display?: string; values: (string | number | null)[]; /** What the numbers in the row cover, shown under the label. */ scope?: string; /** Where the figures come from, in a few words, when that limits what they can claim. */ source?: string; /** Per side: the page section or list that backs the number. */ evidence?: ({ href: string; label: string } | null)[]; /** The sides do not rest on comparable samples, so no winner is marked. */ unequal?: boolean; better: "high" | "low" | null; isGrade?: boolean; isOverall?: boolean };
const DOMESTIC_CUPS = new Set(["fa-cup", "efl-cup", "copa-del-rey", "coppa-italia", "dfb-pokal", "coupe-de-france", "taca-de-portugal", "knvb-cup", "copa-do-brasil"]);

export type Comparison = { type: EntityType; entities: { id: number; name: string; slug: string; subtitle: string | null; photo: string | null; banner: Banner | null }[]; facts: CompareRow[]; grades: CompareRow[]; labels: GradeLabel[]; /** Only when exactly two are compared. */ headToHead: HeadToHead | null };

export type H2HMatch = { id: number; date: string; competition: string; competitionSlug: string; season: string; seasonSlug: string; home: string; away: string; homeTeam: { id: number; kind: "club" | "national" }; awayTeam: { id: number; kind: "club" | "national" }; homeScore: number; awayScore: number; /** Which of the two compared sides was at home. */ homeSide: 0 | 1; /** The side that won, or null for a draw. */ winner: 0 | 1 | null; /** Level after extra time and settled on penalties. */ shootout: boolean ; /** For players: whether our scorer records show each of the two scoring in this match. */ scored?: [boolean, boolean]; /** Whether any scorer is on record for this match. */ hasScorers?: boolean };
export type HeadToHead = {
  /** The record: only matches that count (for people, ones surely inside both spells). */
  played: number; wins: [number, number]; draws: number; goals: [number, number]; matches: H2HMatch[];
  /** For people: the matches are between their teams while both were there. */
  viaTeams: boolean;
  /** For people: matches in a year one of them changed teams, where we hold only the year. Listed, never counted. */
  uncertain: H2HMatch[];
  /** For players: of the counted matches, how many have scorers on record, and in how many each (and both) scored. */
  scorerEvidence: { held: number; scored: [number, number]; both: number } | null;
  /** For players: the meetings were checked one by one, both played in each. `listed` is the checked total, of which `played` are in our results. */
  verified?: { listed: number; source: { name: string; url: string }; checked: string };
};

type Window = { a: number; b: number; span?: Overlap };

/**
 * Teams: every finished match between the two. Players and managers: every finished match between the teams
 * they were at, in the period both were surely there. A match in a year one of them moved, where only the
 * year of the move is on record, is returned apart as uncertain and is not part of the record.
 */
async function getHeadToHead(locale: Locale, type: EntityType, first: { id: number; slug?: string }, second: { id: number; slug?: string }, checked: ReturnType<typeof verifiedMeetings> = null): Promise<HeadToHead | null> {
  const windows: Window[] = [];
  if (type === "club" || type === "national_team") windows.push({ a: first.id, b: second.id });
  else {
    const table = type === "player" ? "player_spells" : "manager_spells";
    const today = new Date().toISOString().slice(0, 10);
    const spells = unwrap(await supabasePublic.from(table).select(`person_id, team_id, start_date, end_date, start_year, end_year, is_current${type === "player" ? ", is_youth" : ""}`).in("person_id", [first.id, second.id]).not("team_id", "is", null).limit(400), "head to head spells") as unknown as { person_id: number; team_id: number; start_date: string | null; end_date: string | null; start_year: number | null; end_year: number | null; is_current: boolean; is_youth?: boolean }[];
    for (const x of spells.filter((sp) => sp.person_id === first.id && !sp.is_youth)) for (const y of spells.filter((sp) => sp.person_id === second.id && !sp.is_youth)) {
      const sx = spellSpan(x, today), sy = spellSpan(y, today);
      if (!sx || !sy || x.team_id === y.team_id) continue;
      const span = overlap(sx, sy);
      if (span) windows.push({ a: x.team_id, b: y.team_id, span });
    }
  }
  if (windows.length === 0) return null;
  type Row = { id: number; match_date: string; home_team_id: number; away_team_id: number; home_score: number; away_score: number; home_score_et: number | null; away_score_et: number | null; home_pens: number | null; away_pens: number | null; seasons: { label: string; slug: string; competitions: { id: number; name: string; slug: string } } };
  const found = new Map<number, Row & { side0: number; sure: boolean }>();
  for (const w of windows.slice(0, 40)) {
    let query = supabasePublic.from("matches").select("id, match_date, home_team_id, away_team_id, home_score, away_score, home_score_et, away_score_et, home_pens, away_pens, seasons!inner(label, slug, competitions!inner(id, name, slug))")
      .eq("status", "finished").eq("seasons.competitions.hidden", false).not("home_score", "is", null).not("away_score", "is", null)
      .or(`and(home_team_id.eq.${w.a},away_team_id.eq.${w.b}),and(home_team_id.eq.${w.b},away_team_id.eq.${w.a})`);
    if (w.span) query = query.gte("match_date", w.span.from).lte("match_date", w.span.to);
    for (const row of unwrap(await query.not("match_date", "is", null).order("match_date", { ascending: false }).limit(1000), "head to head matches") as unknown as Row[]) {
      const sure = !w.span || standing(row.match_date, w.span) === "sure";
      const had = found.get(row.id);
      // A match found through two readings of the spells counts if either reading is sure of it.
      if (!had) found.set(row.id, { ...row, side0: w.a, sure });
      else if (sure && !had.sure) found.set(row.id, { ...row, side0: w.a, sure });
    }
  }
  if (found.size === 0) return type === "club" || type === "national_team" ? null : { played: 0, wins: [0, 0], draws: 0, goals: [0, 0], matches: [], viaTeams: true, uncertain: [], scorerEvidence: null };
  // A checked list replaces the reading of the spells: its matches count, and no other match between the teams does.
  const listed = checked ? new Set(checked.dates) : null;
  const rows = [...found.values()].filter((r) => !listed || listed.has(r.match_date)).map((r) => (listed ? { ...r, sure: true } : r)).sort((x, y) => (x.match_date < y.match_date ? 1 : -1));
  const teamIds = [...new Set(rows.flatMap((r) => [r.home_team_id, r.away_team_id]))];
  const teams = unwrap(await supabasePublic.from("teams").select("id, name, kind").in("id", teamIds), "head to head teams");
  const kindOf = (id: number): "club" | "national" => (teams.find((x) => x.id === id)?.kind === "national" ? "national" : "club");
  const teamTr = await getTranslations("team", teamIds, locale);
  const compTr = await getTranslations("competition", [...new Set(rows.map((r) => r.seasons.competitions.id))], locale);
  const nameOf = (id: number) => teamTr.get(id)?.name ?? teams.find((x) => x.id === id)?.name ?? "";
  // Players only: a recorded goal is the one proof of taking part that we hold. It can confirm, never rule out.
  const goalRows = type === "player" ? unwrap(await supabasePublic.from("match_goals").select("match_id, person_id").in("match_id", rows.map((r) => r.id)).limit(5000), "head to head scorers") as { match_id: number; person_id: number | null }[] : [];
  const withScorers = new Set(goalRows.map((g) => g.match_id));
  const scoredIn = (person: number, match: number) => goalRows.some((g) => g.match_id === match && g.person_id === person);
  const out: HeadToHead = { played: 0, wins: [0, 0], draws: 0, goals: [0, 0], matches: [], viaTeams: !checked && (type === "player" || type === "manager"), uncertain: [], scorerEvidence: type === "player" ? { held: 0, scored: [0, 0], both: 0 } : null, verified: checked ? { listed: checked.dates.length, source: checked.source, checked: checked.checked } : undefined };
  for (const r of rows) {
    const homeSide: 0 | 1 = r.home_team_id === r.side0 ? 0 : 1;
    // Extra time counts in the score; a shoot-out decides the winner but adds no goals.
    const home = r.home_score_et ?? r.home_score, away = r.away_score_et ?? r.away_score;
    const homeWon = home > away || (home === away && r.home_pens !== null && r.away_pens !== null && r.home_pens > r.away_pens);
    const awayWon = away > home || (home === away && r.home_pens !== null && r.away_pens !== null && r.away_pens > r.home_pens);
    const winner: 0 | 1 | null = homeWon ? homeSide : awayWon ? ((1 - homeSide) as 0 | 1) : null;
    const scored: [boolean, boolean] | undefined = type === "player" ? [scoredIn(first.id, r.id), scoredIn(second.id, r.id)] : undefined;
    if (r.sure) {
      out.played++;
      if (winner === null) out.draws++; else out.wins[winner]++;
      out.goals[homeSide] += home; out.goals[(1 - homeSide) as 0 | 1] += away;
      if (out.scorerEvidence && scored) {
        if (withScorers.has(r.id)) out.scorerEvidence.held++;
        if (scored[0]) out.scorerEvidence.scored[0]++;
        if (scored[1]) out.scorerEvidence.scored[1]++;
        if (scored[0] && scored[1]) out.scorerEvidence.both++;
      }
    }
    (r.sure ? out.matches : out.uncertain).push({ scored, hasScorers: type === "player" ? withScorers.has(r.id) : undefined, id: r.id, date: r.match_date, competition: compTr.get(r.seasons.competitions.id)?.name ?? r.seasons.competitions.name, competitionSlug: compTr.get(r.seasons.competitions.id)?.slug ?? r.seasons.competitions.slug, season: r.seasons.label, seasonSlug: r.seasons.slug, shootout: home === away && winner !== null, home: nameOf(r.home_team_id), away: nameOf(r.away_team_id), homeTeam: { id: r.home_team_id, kind: kindOf(r.home_team_id) }, awayTeam: { id: r.away_team_id, kind: kindOf(r.away_team_id) }, homeScore: home, awayScore: away, homeSide, winner });
  }
  return out;
}

export async function getComparison(locale: Locale, type: EntityType, slugs: string[]): Promise<Comparison | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const t = getDictionary(locale);
  const { categories, labels } = await getGradeConfig(locale);
  const cats = categories.filter((c) => c.entityType === type);
  type Loaded = { id: number; name: string; slug: string; subtitle: string | null; photo?: string | null; photoRef?: { url: string; credit: string | null; sourceUrl: string | null } | null; /** Clubs: the competitions behind "other trophies". National teams: the address of the World Cup winners page. */ otherNames?: string[]; worldCupSlug?: string; /** Players: the competitions their recent statistics come from. */ recentIn?: string[]; facts: Record<string, string | number | null> };

  const loaded: (Loaded | null)[] = await Promise.all(slugs.map(async (slug): Promise<Loaded | null> => {
    if (type === "club") {
      const c = await getClub(locale, slug);
      if (!c) return null;
      const count = (test: (c: { key?: string; kind?: string }) => boolean) => c.titles.filter((r) => test(r.competition)).reduce((a, r) => a + r.won.length, 0);
      const is = (key: string) => (x: { key?: string }) => x.key === key;
      const listedKeys = new Set(["champions-league", "europa-league", "club-world-cup", "intercontinental-cup"]);
      const other = (x: { key?: string; kind?: string }) => x.kind !== "league" && !DOMESTIC_CUPS.has(x.key ?? "") && !listedKeys.has(x.key ?? "");
      return { id: c.id, name: c.name, slug: c.slug, subtitle: c.country, otherNames: c.titles.filter((r) => other(r.competition) && r.won.length > 0).map((r) => r.competition.name), facts: {
        [t.common.country]: c.country, [t.common.founded]: c.foundedYear, [t.common.stadium]: c.stadium?.name ?? null, [t.common.capacity]: c.stadium?.capacity ?? null,
        [t.compareRows.leagueTitles]: count((x) => x.kind === "league"), [t.compareRows.domesticCups]: count((x) => DOMESTIC_CUPS.has(x.key ?? "")),
        [t.compareRows.clTitles]: count(is("champions-league")), [t.compareRows.elTitles]: count(is("europa-league")),
        [t.compareRows.clubWorldCups]: count(is("club-world-cup")), [t.compareRows.intercontinental]: count(is("intercontinental-cup")),
        [t.compareRows.otherTrophies]: count(other), [t.compareRows.totalTrophies]: count(() => true),
        [t.club.socialFollowers]: c.figures.social_followers?.value ?? null, [t.club.avgAttendance]: c.figures.avg_attendance?.value ?? null, [t.club.valuation]: c.figures.valuation_eur?.value ?? null,
      } };
    }
    if (type === "national_team") {
      const n = await getNationalTeam(locale, slug);
      if (!n) return null;
      const titles = (test: (s: string) => boolean) => n.titles.filter((r) => test(r.competition.slug)).reduce((a, r) => a + r.won.length, 0);
      const isWc = (s: string) => s === "world-cup" || s === "copa-mundial";
      const latest = n.tournaments.find((x) => isWc(x.competition.slug));
      return { id: n.id, name: n.name, slug: n.slug, subtitle: n.confederation, worldCupSlug: n.titles.find((r) => isWc(r.competition.slug))?.competition.slug ?? latest?.competition.slug, otherNames: n.titles.filter((r) => !isWc(r.competition.slug) && r.won.length > 0).map((r) => r.competition.name), facts: {
        [t.national.confederation]: n.confederation, [t.compareRows.worldCups]: titles(isWc), [t.compareRows.continentalTitles]: titles((s) => !isWc(s)),
        [t.compareRows.lastWorldCup]: latest?.result ? t.national.results[latest.result] ?? latest.result : null,
      } };
    }
    const p = await getPerson(locale, slug, type);
    if (!p) return null;
    if (type === "player") {
      const total = (rows: { appearances: number | null; goals: number | null }[], key: "appearances" | "goals") => (rows.some((r) => r[key] !== null) ? rows.reduce((a, r) => a + (r[key] ?? 0), 0) : null);
      return { id: p.id, name: p.name, slug: p.slug, subtitle: p.currentTeam?.name ?? p.currentTeamName ?? null, photo: p.photo?.url, photoRef: p.photo, recentIn: [...new Set(p.seasonStats.flatMap((x) => x.rows.map((row) => row.competition)))].sort(), facts: {
        [t.person.age]: p.age, [t.person.nationality]: p.country, [t.person.position]: p.position ? t.person.positions[p.position] : null, [t.person.currentClub]: p.currentTeam?.name ?? p.currentTeamName ?? null,
        [t.person.height]: p.heightCm ? `${(p.heightCm / 100).toFixed(2)} m` : null,
        [t.compareRows.leagueApps]: total(p.clubCareer, "appearances"), [t.compareRows.leagueGoals]: total(p.clubCareer, "goals"),
        [t.person.caps]: total(p.international, "appearances"), [t.compareRows.intlGoals]: total(p.international, "goals"),
        ...(() => {
          // Career goals are league plus international. Assists and minutes are only in the seasons our statistics cover (2023/24 on), so those rows say so.
          const leagueGoals = total(p.clubCareer, "goals"), intlGoals = total(p.international, "goals");
          const recent = p.seasonStats.flatMap((x) => x.rows);
          const sum = (key: "appearances" | "goals" | "assists") => (recent.some((r) => r[key] !== null) ? recent.reduce((a, r) => a + (r[key] ?? 0), 0) : null);
          // Assists exist only in the seasons our statistics cover, so the matches behind them are shown too: the reader can see the size of the sample.
          const apps = sum("appearances"), goals = sum("goals"), assists = sum("assists");
          const all = p.allCompetitions;
          return {
            ...(all ? { [t.compareRows.clubApps]: all.total.apps, [t.compareRows.clubGoals]: all.total.goals, [t.compareRows.continentalGoals]: all.continental?.goals ?? null, [t.compareRows.allGoals]: all.total.goals + (intlGoals ?? 0) } : { [t.compareRows.clubApps]: null, [t.compareRows.clubGoals]: null, [t.compareRows.continentalGoals]: null, [t.compareRows.allGoals]: null }),
            [t.compareRows.recentApps]: apps,
            [t.compareRows.recentGoals]: goals, [t.compareRows.recentAssists]: assists,
            [t.compareRows.recentContributions]: goals === null && assists === null ? null : (goals ?? 0) + (assists ?? 0),
            [t.compareRows.recentPerMatch]: apps && (goals !== null || assists !== null) ? Math.round((100 * ((goals ?? 0) + (assists ?? 0))) / apps) / 100 : null,
          };
        })(),
      } };
    }
    const played = p.managerCareer.reduce((a, r) => a + r.played, 0);
    const won = p.managerCareer.reduce((a, r) => a + r.won, 0);
    return { id: p.id, name: p.name, slug: p.slug, subtitle: p.currentManagedTeam?.name ?? null, photo: p.photo?.url, photoRef: p.photo, facts: {
      [t.person.age]: p.age, [t.person.nationality]: p.country, [t.person.currentTeam]: p.currentManagedTeam?.name ?? null,
      [t.compareRows.matches]: played || null, [t.person.winPct]: played ? Math.round((1000 * won) / played) / 10 : null, [t.compareRows.teamsManaged]: p.managerCareer.length || null,
    } };
  }));
  if (loaded.some((e) => e === null)) return null;
  const entities = loaded as Loaded[];

  // Head to head: every match between the two sides that we hold, and the record they add up to.
  const h2h = entities.length === 2 ? await getHeadToHead(locale, type, entities[0], entities[1], type === "player" ? verifiedMeetings(entities[0].slug, entities[1].slug) : null) : null;

  // Honours of players and managers: the same counts the grades use, plus Ballons d'Or from the verified list.
  if (type === "player" || type === "manager") {
    const ids = entities.map((e) => e.id);
    const category = cats.find((c) => c.key === (type === "player" ? "honours" : "trophies"));
    const rows = category ? unwrap(await supabasePublic.from("grades").select("entity_id, inputs").eq("entity_type", type).eq("category_id", category.id).in("entity_id", ids), "compare honours") : [];
    // The full count of team trophies from each player's own honours list, which includes competitions we hold no matches for.
    const full = unwrap(await supabasePublic.from("entity_metrics").select("entity_id, value").eq("entity_type", type).eq("metric", "trophies_total").in("entity_id", ids), "compare trophies");
    // Youth and Olympic titles sit in the same honours lists; they are counted apart so a senior total can be read on its own.
    const listedItems = unwrap(await supabasePublic.from("entity_metrics").select("entity_id, metric, value").eq("entity_type", type).like("metric", "trophy:%").in("entity_id", ids).limit(1000), "compare honours list") as { entity_id: number; metric: string; value: number }[];
    const awards = type === "player" ? unwrap(await supabasePublic.from("person_awards").select("person_id").eq("award", "ballon_dor").in("person_id", ids), "compare awards") : [];
    for (const e of entities) {
      const i = (rows.find((x) => x.entity_id === e.id)?.inputs ?? null) as Record<string, number> | null;
      const n = (key: string) => (i && typeof i[key] === "number" ? i[key] : null);
      const honoursFacts: Record<string, number | null> = {
        ...(type === "player" ? { [t.compareRows.ballonDor]: awards.filter((a) => a.person_id === e.id).length } : {}),
        [t.compareRows.worldCups]: n("worldCups"), [t.compareRows.continentalTitles]: n("continentalTitles"), [t.compareRows.clTitles]: n("clTitles"),
        [t.compareRows.leagueTitles]: n("leagueTitles"), [t.compareRows.domesticCups]: n("domesticCups"), [t.compareRows.elTitles]: n("elTitles"), [t.compareRows.clubWorldCups]: n("clubWorld"),
        ...(type === "player" ? { [t.compareRows.superCups]: n("superCups") } : {}),
      };
      const counted = Object.entries(honoursFacts).filter(([k]) => k !== t.compareRows.ballonDor).map(([, v]) => v);
      const ours = counted.some((v) => v !== null) ? counted.reduce((a: number, v) => a + (v ?? 0), 0) : null;
      const listed = full.find((x) => x.entity_id === e.id)?.value;
      const total = listed === undefined ? ours : Math.max(Number(listed), ours ?? 0);
      const youth = listed === undefined ? null : listedItems.filter((x) => x.entity_id === e.id && YOUTH_TROPHY.test(x.metric)).reduce((a, x) => a + Number(x.value), 0);
      e.facts = { ...e.facts, ...honoursFacts, [t.compareRows.otherTrophies]: listed === undefined || total === null ? null : total - (ours ?? 0),
        [t.compareRows.seniorTrophies]: total === null ? null : total - (youth ?? 0), [t.compareRows.youthTrophies]: youth, [t.compareRows.totalTrophies]: total };
    }
  }

  const banners = await Promise.all(entities.map(async (e): Promise<Banner | null> =>
    type === "club" ? (await getTeamBanner(e.id)) ?? (await getTeamPhotoBanner(e.id)) : type === "national_team" ? getTeamPhotoBanner(e.id) : getPersonBanner(e.id, e.slug, e.photoRef ?? null)));

  const lowerWins = new Set<string>();
  const r = t.compareRows;
  const honours = new Set([r.leagueTitles, r.domesticCups, r.clTitles, r.elTitles, r.clubWorldCups, r.intercontinental, r.totalTrophies, r.worldCups, r.continentalTitles, r.ballonDor, r.superCups, r.otherTrophies, r.seniorTrophies, r.youthTrophies]);
  const headToHead = new Set([r.winsAgainst, r.drawsAgainst]);
  const output = new Set([r.clubApps, r.clubGoals, r.continentalGoals, r.allGoals, r.careerGoals, r.leagueGoals, r.intlGoals]);
  const recent = new Map<string, string>([[r.recentApps, r.recentShort.apps], [r.recentGoals, r.recentShort.goals], [r.recentAssists, r.recentShort.assists], [r.recentContributions, r.recentShort.contributions], [r.recentPerMatch, r.recentShort.perMatch]]);
  const neutral = new Set([t.common.founded, t.compareRows.clubApps, t.compareRows.recentApps, t.person.age, t.person.height, t.compareRows.teamsManaged, t.compareRows.drawsAgainst]);
  // Scope of each statistic, so a league-only total is never read as a career total.
  const sc = t.compareRows.scopes;
  const scopes = new Map<string, string>([
    [r.leagueApps, sc.league], [r.leagueGoals, sc.league], [t.person.caps, sc.international], [r.intlGoals, sc.international],
    [r.clubApps, sc.allClub], [r.clubGoals, sc.allClub], [r.continentalGoals, sc.allClub], [r.allGoals, sc.allClubPlusInternational],
    [r.matches, sc.managerMatches], [t.person.winPct, sc.managerMatches], [r.winsAgainst, sc.managerMatches],
  ]);
  const person = type === "player" || type === "manager";
  const anyYouth = entities.some((e) => Number(e.facts[r.youthTrophies] ?? 0) > 0);
  if (person) { scopes.set(r.seniorTrophies, sc.seniorOnly); scopes.set(r.youthTrophies, sc.youthOnly); scopes.set(r.totalTrophies, anyYouth ? sc.withYouth : sc.allTeamTrophies); scopes.set(r.otherTrophies, sc.otherListed); }
  // "Continental titles" names the tournaments it counts, so a Confederations Cup is not read as a continental championship.
  if (type === "national_team") { const names = [...new Set(entities.flatMap((e) => e.otherNames ?? []))]; if (names.length) scopes.set(r.continentalTitles, names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "")); }
  if (type === "club") { const names = [...new Set(entities.flatMap((e) => e.otherNames ?? []))]; if (names.length) scopes.set(r.otherTrophies, names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "")); }
  // Where each figure comes from, said beside it when the source is secondary or the record partial.
  const src = t.compareRows.sources;
  // Rows counted from our own season records need no caveat here: the note at the head of the section says how they are counted.
  const sources = new Map<string, string>(
    person ? [[r.otherTrophies, src.honoursList], [r.seniorTrophies, src.honoursList], [r.youthTrophies, src.honoursList], [r.totalTrophies, src.honoursList], [r.ballonDor, src.awards],
      [r.leagueApps, src.wikidata], [r.leagueGoals, src.wikidata], [t.person.caps, src.wikidata], [r.intlGoals, src.wikidata], [r.clubApps, src.careerTable], [r.clubGoals, src.careerTable], [r.continentalGoals, src.careerTable], [r.allGoals, src.careerPlusWikidata]]
    : type === "club" ? [[r.totalTrophies, src.seasons]] : [[r.worldCups, src.fifa], [r.continentalTitles, src.fifa]]);
  // The list or section behind the headline numbers, one link per side.
  const ev = t.compareRows.evidence;
  const profile = (e: Loaded, anchor: string) => `${urls.entity(locale, type, e.slug)}#${anchor}`;
  const evidenceOf = new Map<string, (e: Loaded) => { href: string; label: string } | null>(
    person ? [...[r.totalTrophies, r.seniorTrophies].map((l) => [l, (e: Loaded) => ({ href: profile(e, "honours"), label: ev.honoursList })] as [string, (e: Loaded) => { href: string; label: string }]),
      ...(type === "player" ? [r.allGoals, r.clubGoals, r.leagueGoals].map((l) => [l, (e: Loaded) => ({ href: profile(e, "club-career"), label: ev.careerTable })] as [string, (e: Loaded) => { href: string; label: string }]) : []),
      ...(type === "player" ? [[r.intlGoals, (e: Loaded) => ({ href: profile(e, "international"), label: ev.international })] as [string, (e: Loaded) => { href: string; label: string }]] : [])]
    : type === "club" ? [r.totalTrophies, r.leagueTitles, r.clTitles].map((l) => [l, (e: Loaded) => ({ href: profile(e, "honours"), label: ev.titles })] as [string, (e: Loaded) => { href: string; label: string }])
    : [[r.worldCups, (e: Loaded) => (e.worldCupSlug ? { href: urls.competitionWinners(locale, e.worldCupSlug), label: ev.winners } : { href: profile(e, "honours"), label: ev.titles })], [r.continentalTitles, (e: Loaded) => ({ href: profile(e, "honours"), label: ev.titles })]]);
  const sampleRow = new Map<string, string>([[r.recentGoals, r.recentApps], [r.recentAssists, r.recentApps], [r.recentContributions, r.recentApps], [r.recentPerMatch, r.recentApps], [t.person.winPct, r.matches]]);
  const facts: CompareRow[] = Object.keys(entities[0].facts).map((label) => {
    const values = entities.map((e) => e.facts[label] ?? null);
    const numeric = values.some((v) => typeof v === "number");
    const group = honours.has(label) ? "honours" : headToHead.has(label) ? "h2h" : output.has(label) ? "output" : recent.has(label) ? "recent" : "profile";
    // Recent goal figures and manager win rates rest on however many matches we hold for each side. When one
    // sample is small, or less than half the other, the row shows the numbers without picking a winner.
    const samples = sampleRow.has(label) ? entities.map((e) => e.facts[sampleRow.get(label)!]).filter((v): v is number => typeof v === "number") : [];
    // The same holds when the figures come from different competitions: a rate in one league is not a rate in another.
    const recentRow = sampleRow.get(label) === r.recentApps;
    const otherCompetitions = recentRow && new Set(entities.map((e) => (e.recentIn ?? []).join("|"))).size > 1;
    const unequal = sampleRow.has(label) && (otherCompetitions || samples.length < entities.length || Math.min(...samples) < 20 || Math.min(...samples) * 2 < Math.max(...samples));
    const link = evidenceOf.get(label);
    return { label, display: recent.get(label), values, group, scope: scopes.get(label), source: sources.get(label), evidence: link ? entities.map((e, i) => (values[i] === null ? null : link(e))) : undefined, unequal: unequal || undefined, better: !numeric || neutral.has(label) || unequal ? null : lowerWins.has(label) ? "low" : "high" };
  });

  // A goals-and-assists row nobody has a figure for is left out.
  const shown = facts.filter((f) => (f.group !== "output" && f.group !== "recent" && f.label !== r.otherTrophies && f.label !== r.seniorTrophies && f.label !== r.youthTrophies) || f.values.some((v) => v !== null))
    // The split into senior and youth titles is shown only where it changes something.
    .filter((f) => (f.label !== r.seniorTrophies && f.label !== r.youthTrophies) || anyYouth);
  const all = await Promise.all(entities.map((e) => getEntityGrades(locale, type, e.id)));
  // A side-by-side of careers: what a player might become, and how his current season is going, are left to the profiles.
  const leftOut = type === "player" ? new Set(["potential", "form"]) : type === "manager" ? new Set(["current"]) : new Set<string>();
  const grades: CompareRow[] = [...cats.filter((c) => c.isOverall), ...cats.filter((c) => !c.isOverall && !leftOut.has(c.key))].map((c) => ({
    // Popularity is shown for interest only: it is not a contest and counts for nobody.
    label: c.name, isGrade: true, isOverall: c.isOverall, better: c.measure === "popularity" ? null : "high",
    standalone: !c.isOverall && c.measure === "current" && c.key === "current" ? true : undefined, partOfStandalone: c.measure === "current" && c.key !== "current" ? true : undefined,
    values: all.map((g) => (c.isOverall ? g?.overall?.value : g?.categories.find((x) => x.key === c.key)?.value) ?? null),
  }));
  // Under Prime, say what each player's Prime rests on: awards, measured seasons, scoring rate or an estimate.
  if (type === "player") {
    const at = grades.findIndex((g) => g.label === cats.find((c) => c.key === "peak")?.name);
    const basisOf = (g: (typeof all)[number]) => { const b = g?.categories.find((x) => x.key === "peak")?.basis; return b ? t.grades.basis[b as keyof typeof t.grades.basis] ?? null : null; };
    if (at >= 0) grades.splice(at + 1, 0, { label: t.compareRows.primeBasis, values: all.map(basisOf), better: null });
  }
  return { type, entities: entities.map(({ id, name, slug, subtitle, photo }, i) => ({ id, name, slug, subtitle, photo: photo ?? null, banner: banners[i] })), facts: shown, grades, labels, headToHead: h2h };
}

/** Each entity's address name in both languages (teams are translated; people use one name everywhere). */
export async function getEntitySlugs(type: EntityType, entities: { id: number; slug: string }[]): Promise<Map<number, Record<Locale, string>>> {
  "use cache";
  cacheLife("hours");
  cacheTag("teams");
  const out = new Map(entities.map((e) => [e.id, { en: e.slug, es: e.slug } as Record<Locale, string>]));
  if (type !== "club" && type !== "national_team") return out;
  const ids = entities.map((e) => e.id);
  const base = unwrap(await supabasePublic.from("teams").select("id, slug").in("id", ids), "entity slugs");
  const es = await getTranslations("team", ids, "es");
  for (const row of base) out.set(row.id, { en: row.slug, es: es.get(row.id)?.slug ?? row.slug });
  return out;
}
