import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";
import { getTranslations, localizeTeams, resolveSlug, unwrap, type TeamRef } from "./shared";

export type CompetitionListItem = {
  id: number;
  slug: string;
  name: string;
  kind: "league" | "cup" | "international";
  foundedYear: number | null;
  currentSeasonLabel: string | null;
  currentSeasonSlug: string | null;
  logoUrl: string | null;
  /** Where it sits in the lists: a league, a domestic cup, an international club competition or a national team tournament. */
  scope: "league" | "domestic_cup" | "club_international" | "national";
};

/** All competitions with their current season, with names in the requested locale. */
/** Competitions for browsing. The results-only background ones (friendlies, qualifiers; sort order 900 and up) are left out. */
export async function listCompetitions(locale: Locale): Promise<CompetitionListItem[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("competitions");

  const data = unwrap(
    await supabasePublic.from("competitions")
      .select("id, slug, name, kind, team_kind, country_id, founded_year, sort_order, logo_url, seasons(label, slug, is_current)")
      .eq("seasons.is_current", true).eq("hidden", false).lt("sort_order", 900).order("sort_order"),
    "listCompetitions",
  );
  const tr = await getTranslations("competition", data.map((c) => c.id), locale);

  return data.map((c) => {
    const current = (c.seasons as { label: string; slug: string }[])[0];
    return {
      id: c.id,
      slug: tr.get(c.id)?.slug ?? c.slug,
      name: tr.get(c.id)?.name ?? c.name,
      kind: c.kind,
      foundedYear: c.founded_year,
      currentSeasonLabel: current?.label ?? null,
      currentSeasonSlug: current?.slug ?? null,
      logoUrl: c.logo_url,
      scope: c.team_kind === "national" ? "national" : c.kind === "league" ? "league" : c.country_id !== null ? "domestic_cup" : "club_international",
    };
  });
}

export type SeasonSummary = {
  id: number; slug: string; label: string; startYear: number; isCurrent: boolean; hasDetail: boolean;
  winner: TeamRef | null; runnerUp: TeamRef | null;
};

export type CompetitionDetail = {
  id: number; slug: string; name: string; kind: "league" | "cup" | "international"; teamKind: "club" | "national";
  foundedYear: number | null; format: string | null; country: string | null; logoUrl: string | null;
  /** Slug of this competition in each locale, for language links. */
  slugs: Record<string, string>;
  seasons: SeasonSummary[];
  /** Set when winners have been checked against the organiser's official record. */
  verified: { source: string; url: string | null; at: string; editions: number; of: number } | null;
  /** Teams ordered by number of titles. */
  mostSuccessful: { team: TeamRef; titles: number; lastTitle: string }[];
};

const TEAM = "id, slug, name, kind";

export async function getCompetition(locale: Locale, slug: string): Promise<CompetitionDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("competitions");

  const id = await resolveSlug("competition", "competitions", slug, locale);
  if (id === null) return null;

  const c = unwrap(
    await supabasePublic.from("competitions")
      .select("id, slug, name, kind, team_kind, founded_year, format_summary, logo_url, countries(id, name)").eq("id", id).single(),
    "getCompetition",
  );
  const seasonRows = unwrap(
    await supabasePublic.from("seasons")
      .select(`id, slug, label, start_year, is_current, detail_level, verified_source, verified_url, verified_at,
               winner:teams!seasons_winner_team_id_fkey(${TEAM}), runner_up:teams!seasons_runner_up_team_id_fkey(${TEAM})`)
      .eq("competition_id", id).order("start_year", { ascending: false }).order("slug"), // two tournaments in one year: later one first
    "getCompetition seasons",
  );

  // Where the roll of honour has been checked against the organiser's own record, say so.
  const checked = seasonRows.filter((s) => s.verified_at);
  const verified = checked.length ? { source: checked[0].verified_source as string, url: checked[0].verified_url as string | null, at: checked[0].verified_at as string, editions: checked.length, of: seasonRows.filter((s) => !s.is_current).length } : null;
  const seasons: SeasonSummary[] = seasonRows.map((s) => ({
    id: s.id, slug: s.slug, label: s.label, startYear: s.start_year, isCurrent: s.is_current, hasDetail: s.detail_level === "full",
    winner: s.winner as unknown as TeamRef | null, runnerUp: s.runner_up as unknown as TeamRef | null,
  }));
  // The same club appears in many seasons: share one object per team so it is translated once.
  const byId = new Map<number, TeamRef>();
  for (const s of seasons) {
    for (const key of ["winner", "runnerUp"] as const) {
      const team = s[key];
      if (!team) continue;
      if (!byId.has(team.id)) byId.set(team.id, team);
      s[key] = byId.get(team.id)!;
    }
  }
  await localizeTeams([...byId.values()], locale);

  const titles = new Map<number, { team: TeamRef; titles: number; lastTitle: string }>();
  for (const s of seasons) {
    if (!s.winner) continue;
    const entry = titles.get(s.winner.id) ?? { team: s.winner, titles: 0, lastTitle: s.label };
    entry.titles++;
    titles.set(s.winner.id, entry);
  }

  const tr = (await getTranslations("competition", [id], locale)).get(id);
  const esSlug = (await getTranslations("competition", [id], "es")).get(id)?.slug;
  const country = c.countries as unknown as { id: number; name: string } | null;
  const countryTr = country ? (await getTranslations("country", [country.id], locale)).get(country.id) : undefined;

  return {
    id, slug: tr?.slug ?? c.slug, name: tr?.name ?? c.name, kind: c.kind, teamKind: c.team_kind,
    foundedYear: c.founded_year, format: tr?.description ?? c.format_summary,
    country: countryTr?.name ?? country?.name ?? null, logoUrl: c.logo_url,
    slugs: { en: c.slug, es: esSlug ?? c.slug },
    seasons, verified,
    mostSuccessful: [...titles.values()].sort((a, b) => b.titles - a.titles || a.team.name.localeCompare(b.team.name)),
  };
}

export type StandingRow = {
  position: number; team: TeamRef; played: number; won: number; drawn: number; lost: number;
  goalsFor: number; goalsAgainst: number; points: number; pointsDeducted: number;
  /** Group or phase this row belongs to; null for a plain league table. */
  stage: { name: string; kind: string; order: number } | null;
};

export type MatchRow = {
  id: number; date: string | null; round: string | null; matchday: number | null;
  home: TeamRef; away: TeamRef; homeScore: number | null; awayScore: number | null; finished: boolean;
  /** Penalty shoot-out score, when one decided the tie. */
  homePens: number | null; awayPens: number | null;
};

export type SeasonDetail = {
  id: number; slug: string; label: string; isCurrent: boolean; hasDetail: boolean;
  standings: StandingRow[]; matches: MatchRow[];
  /** Date of the most recent result in our data, so readers can see how fresh the table is. */
  lastResultDate: string | null;
  winner: TeamRef | null;
};

export async function getSeason(locale: Locale, competitionId: number, seasonSlug: string): Promise<SeasonDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("competitions");

  const rows = unwrap(
    await supabasePublic.from("seasons")
      .select(`id, slug, label, is_current, detail_level, winner:teams!seasons_winner_team_id_fkey(${TEAM})`)
      .eq("competition_id", competitionId).eq("slug", seasonSlug).limit(1),
    "getSeason",
  );
  const season = rows[0];
  if (!season) return null;

  const [standingRows, matchRows] = await Promise.all([
    supabasePublic.from("standings")
      .select(`position, played, won, drawn, lost, goals_for, goals_against, points, points_deducted, team:teams(${TEAM}), stage:stages(name, kind, sort_order)`)
      .eq("season_id", season.id).order("position"),
    supabasePublic.from("matches")
      .select(`id, match_date, round, matchday, home_score, away_score, home_pens, away_pens, status,
               home:teams!matches_home_team_id_fkey(${TEAM}), away:teams!matches_away_team_id_fkey(${TEAM})`)
      .eq("season_id", season.id).order("match_date").order("id").limit(1000),
  ]);

  const standings: StandingRow[] = unwrap(standingRows, "standings").map((r) => ({
    position: r.position, team: r.team as unknown as TeamRef, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost,
    goalsFor: r.goals_for, goalsAgainst: r.goals_against, points: r.points, pointsDeducted: r.points_deducted,
    stage: r.stage ? (({ name, kind, sort_order }) => ({ name, kind, order: sort_order }))(r.stage as unknown as { name: string; kind: string; sort_order: number }) : null,
  }));
  const matches: MatchRow[] = unwrap(matchRows, "matches").map((m) => ({
    id: m.id, date: m.match_date, round: m.round, matchday: m.matchday,
    home: m.home as unknown as TeamRef, away: m.away as unknown as TeamRef,
    homeScore: m.home_score, awayScore: m.away_score, finished: m.status === "finished", homePens: m.home_pens, awayPens: m.away_pens,
  }));

  const winner = season.winner as unknown as TeamRef | null;
  const names = new Map<number, TeamRef>();
  for (const t of [...standings.map((s) => s.team), ...matches.flatMap((m) => [m.home, m.away]), winner]) if (t && !names.has(t.id)) names.set(t.id, t);
  for (const s of standings) s.team = names.get(s.team.id)!;
  await localizeTeams([...names.values()], locale);
  for (const m of matches) {
    m.home = names.get(m.home.id) ?? m.home;
    m.away = names.get(m.away.id) ?? m.away;
  }

  return {
    id: season.id, slug: season.slug, label: season.label, isCurrent: season.is_current, hasDetail: season.detail_level === "full",
    standings, matches, winner: winner ? names.get(winner.id) ?? winner : null,
    lastResultDate: matches.filter((m) => m.finished && m.date).map((m) => m.date!).sort().at(-1) ?? null,
  };
}

export type GoalLeader = { name: string; team: TeamRef; goals: number };

/** Top scorers of a season counted from the goals recorded on its matches (used for tournaments in the archive). */
export async function getSeasonGoalLeaders(locale: Locale, seasonId: number, limit = 10): Promise<GoalLeader[]> {
  "use cache";
  cacheLife("days");
  cacheTag("competitions");

  const matchIds = unwrap(await supabasePublic.from("matches").select("id").eq("season_id", seasonId).limit(1000), "goal leader matches").map((m) => m.id as number);
  const goals: { player_name: string; team: TeamRef; kind: string }[] = [];
  for (let i = 0; i < matchIds.length; i += 150) {
    const rows = unwrap(await supabasePublic.from("match_goals").select(`player_name, kind, team:teams(${TEAM})`).in("match_id", matchIds.slice(i, i + 150)).limit(1000), "goal leaders");
    goals.push(...rows.map((r) => ({ player_name: r.player_name, kind: r.kind, team: r.team as unknown as TeamRef })));
  }
  const tally = new Map<string, GoalLeader>();
  for (const g of goals) {
    if (g.kind === "own_goal") continue; // own goals are recorded against the scorer's opponents
    const key = `${g.player_name}|${g.team.id}`;
    const entry = tally.get(key) ?? { name: g.player_name, team: g.team, goals: 0 };
    entry.goals++;
    tally.set(key, entry);
  }
  const leaders = [...tally.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name)).slice(0, limit);
  await localizeTeams([...new Map(leaders.map((l) => [l.team.id, l.team])).values()], locale);
  return leaders;
}

export type EditionSummary = {
  slug: string; label: string; winner: TeamRef | null; runnerUp: TeamRef | null;
  teams: number; matches: number; goals: number; draws: number; shootouts: number;
  biggestWin: MatchRow | null; highestScoring: MatchRow | null; final: MatchRow | null;
  /** Everyone level on the highest goal tally, then the next few. */
  scorers: GoalLeader[];
};

/** What one edition of a tournament amounted to, counted from its recorded matches. Null when no matches are held. */
export async function getEditionSummary(locale: Locale, competitionId: number, seasonSlug: string, runnerUp: TeamRef | null): Promise<EditionSummary | null> {
  const season = await getSeason(locale, competitionId, seasonSlug);
  if (!season) return null;
  const played = season.matches.filter((m) => m.finished && m.homeScore !== null && m.awayScore !== null);
  if (played.length === 0) return null;
  const total = (m: MatchRow) => m.homeScore! + m.awayScore!;
  const margin = (m: MatchRow) => Math.abs(m.homeScore! - m.awayScore!);
  // Ties go to the later round, so a final outranks a group match with the same score.
  const best = (score: (m: MatchRow) => number) => played.reduce<MatchRow | null>((top, m) => (!top || score(m) >= score(top) ? m : top), null);
  const wide = best(margin);
  const leaders = await getSeasonGoalLeaders(locale, season.id, 5);
  return {
    slug: season.slug, label: season.label, winner: season.winner, runnerUp,
    teams: new Set(played.flatMap((m) => [m.home.id, m.away.id])).size,
    matches: played.length, goals: played.reduce((n, m) => n + total(m), 0),
    draws: played.filter((m) => m.homeScore === m.awayScore).length,
    shootouts: played.filter((m) => m.homePens !== null && m.awayPens !== null).length,
    biggestWin: wide && margin(wide) > 0 ? wide : null, highestScoring: best(total),
    // Some archives carry no round names: there the final is the last match, provided the champion and the runner-up played it.
    final: played.filter((m) => m.round === "Final").at(-1) ?? (() => {
      const last = played.at(-1);
      const sides = last ? [last.home.id, last.away.id] : [];
      return last && season.winner && runnerUp && sides.includes(season.winner.id) && sides.includes(runnerUp.id) ? last : null;
    })(),
    scorers: leaders,
  };
}
