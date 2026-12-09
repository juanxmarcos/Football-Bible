import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";
import { getTranslations, localizeTeams, resolveSlug, unwrap, type TeamRef } from "./shared";
import type { Position } from "./people";

export type NationalListGroup = { confederation: string | null; teams: (TeamRef & { code: string | null; flag: string | null })[] };

/** All national teams grouped by confederation. */
export async function listNationalTeams(locale: Locale): Promise<NationalListGroup[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("national");

  const rows = unwrap(await supabasePublic.from("teams").select("id, slug, name, kind, short_name, confederation, countries(iso2)").eq("kind", "national").order("name").limit(1000), "listNationalTeams");
  const teams = rows.map((r) => ({ id: r.id, slug: r.slug, name: r.name, kind: r.kind, code: r.short_name, flag: (r.countries as unknown as { iso2: string | null } | null)?.iso2 ?? null, confederation: r.confederation as string | null }));
  await localizeTeams(teams, locale);
  const order = ["UEFA", "CONMEBOL", "CONCACAF", "CAF", "AFC", "OFC", null];
  return order
    .map((c) => ({ confederation: c, teams: teams.filter((t) => t.confederation === c).sort((a, b) => a.name.localeCompare(b.name, locale)) }))
    .filter((g) => g.teams.length > 0);
}

export type NationalDetail = {
  id: number; slug: string; slugs: Record<string, string>; name: string; code: string | null; flag: string | null; confederation: string | null;
  manager: { slug: string; name: string } | null;
  titles: { competition: { slug: string; name: string }; won: string[]; runnerUp: string[] }[];
  tournaments: { competition: { slug: string; name: string }; seasonSlug: string; label: string; year: number; result: string | null; hasDetail: boolean }[];
  squad: { label: string; competition: string; players: { id: number; slug: string; name: string; position: Position | null; club: string | null; caps: number | null; goals: number | null }[] } | null;
  topScorers: { slug: string; name: string; caps: number | null; goals: number }[];
  mostCapped: { slug: string; name: string; caps: number; goals: number | null }[];
};

export async function getNationalTeam(locale: Locale, slug: string): Promise<NationalDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("national");

  const id = await resolveSlug("team", "teams", slug, locale, "national");
  if (id === null) return null;

  type Comp = { id: number; slug: string; name: string; sort_order: number };
  const [teamRes, managerRes, wonRes, runnerRes, playedRes, squadSeasonRes, scorersRes, cappedRes] = await Promise.all([
    supabasePublic.from("teams").select("id, slug, name, kind, short_name, confederation, countries(iso2)").eq("id", id).eq("kind", "national").single(),
    supabasePublic.from("manager_spells").select("people!inner(slug, name)").eq("team_id", id).eq("is_current", true).limit(1),
    supabasePublic.from("seasons").select("label, start_year, competitions!inner(id, slug, name, sort_order)").eq("winner_team_id", id).eq("competitions.hidden", false),
    supabasePublic.from("seasons").select("label, start_year, competitions!inner(id, slug, name, sort_order)").eq("runner_up_team_id", id).eq("competitions.hidden", false),
    supabasePublic.from("season_teams").select("stage_reached, seasons!inner(slug, label, start_year, detail_level, competitions!inner(id, slug, name, sort_order))").eq("team_id", id).eq("seasons.competitions.hidden", false),
    supabasePublic.from("season_squads").select("season_id, seasons!inner(label, start_year, competitions!inner(id, name))").eq("team_id", id).order("season_id", { ascending: false }).limit(1),
    supabasePublic.from("player_spells").select("appearances, goals, people!inner(slug, name)").eq("team_id", id).eq("is_national", true).eq("is_youth", false).gt("goals", 0).order("goals", { ascending: false }).limit(10),
    supabasePublic.from("player_spells").select("appearances, goals, people!inner(slug, name)").eq("team_id", id).eq("is_national", true).eq("is_youth", false).gt("appearances", 0).order("appearances", { ascending: false }).limit(10),
  ]);
  const team = unwrap(teamRes, "getNationalTeam");
  const won = unwrap(wonRes, "titles");
  const runner = unwrap(runnerRes, "finals");
  const played = unwrap(playedRes, "tournaments");
  const squadSeason = unwrap(squadSeasonRes, "squad season")[0];

  const compOf = (row: { competitions: unknown }) => row.competitions as Comp;
  const seasonOf = (row: { seasons: unknown }) => row.seasons as { slug: string; label: string; start_year: number; detail_level: string; competitions: Comp };
  const compTr = await getTranslations("competition", [...won, ...runner].map((r) => compOf(r).id).concat(played.map((r) => seasonOf(r).competitions.id)), locale);
  const comp = (c: Comp) => ({ slug: compTr.get(c.id)?.slug ?? c.slug, name: compTr.get(c.id)?.name ?? c.name });

  const titles = new Map<number, { order: number; competition: { slug: string; name: string }; won: [number, string][]; runnerUp: [number, string][] }>();
  for (const [rows, key] of [[won, "won"], [runner, "runnerUp"]] as const) {
    for (const s of rows) {
      const c = compOf(s);
      if (!titles.has(c.id)) titles.set(c.id, { order: c.sort_order, competition: comp(c), won: [], runnerUp: [] });
      titles.get(c.id)![key].push([s.start_year, s.label]);
    }
  }
  const labels = (list: [number, string][]) => list.sort((a, b) => a[0] - b[0]).map(([, label]) => label);

  // Squad at the most recent tournament we hold, with each player's caps and goals for this team.
  let squad: NationalDetail["squad"] = null;
  if (squadSeason) {
    const members = unwrap(
      await supabasePublic.from("season_squads").select("position, people!inner(id, slug, name, position)").eq("team_id", id).eq("season_id", squadSeason.season_id).limit(60),
      "squad",
    );
    const ids = members.map((m) => (m.people as unknown as { id: number }).id);
    const spells = ids.length === 0 ? [] : unwrap(
      await supabasePublic.from("player_spells").select("person_id, team_id, is_current, is_national, is_youth, appearances, goals, teams(name)").in("person_id", ids).or(`is_current.eq.true,team_id.eq.${id}`).limit(1000),
      "squad spells",
    );
    const order = { GK: 0, DF: 1, MF: 2, FW: 3 } as const;
    const info = squadSeason.seasons as unknown as { label: string; competitions: { id: number; name: string } };
    const infoTr = await getTranslations("competition", [info.competitions.id], locale);
    squad = {
      label: info.label, competition: infoTr.get(info.competitions.id)?.name ?? info.competitions.name,
      players: members.map((m) => {
        const p = m.people as unknown as { id: number; slug: string; name: string; position: Position | null };
        const mine = spells.filter((s) => s.person_id === p.id);
        const national = mine.find((s) => s.team_id === id && s.is_national && !s.is_youth);
        const club = mine.find((s) => s.is_current && !s.is_national);
        return { id: p.id, slug: p.slug, name: p.name, position: (m.position as Position | null) ?? p.position, club: (club?.teams as unknown as { name: string } | null)?.name ?? null, caps: national?.appearances ?? null, goals: national?.goals ?? null };
      }).sort((a, b) => (a.position ? order[a.position] : 9) - (b.position ? order[b.position] : 9) || a.name.localeCompare(b.name)),
    };
  }

  const person = (row: { people: unknown }) => row.people as { slug: string; name: string };
  const manager = unwrap(managerRes, "manager")[0];
  const tr = (await getTranslations("team", [id], locale)).get(id);
  const esSlug = (await getTranslations("team", [id], "es")).get(id)?.slug;

  return {
    id, slug: tr?.slug ?? team.slug, slugs: { en: team.slug, es: esSlug ?? team.slug }, name: tr?.name ?? team.name, code: team.short_name, flag: (team.countries as unknown as { iso2: string | null } | null)?.iso2 ?? null, confederation: team.confederation,
    manager: manager ? person(manager) : null,
    titles: [...titles.values()].sort((a, b) => a.order - b.order).map((t) => ({ competition: t.competition, won: labels(t.won), runnerUp: labels(t.runnerUp) })),
    tournaments: played.map((r) => {
      const s = seasonOf(r);
      return { competition: comp(s.competitions), seasonSlug: s.slug, label: s.label, year: s.start_year, result: r.stage_reached, hasDetail: s.detail_level === "full" };
    }).sort((a, b) => b.year - a.year),
    squad,
    topScorers: unwrap(scorersRes, "top scorers").map((r) => ({ ...person(r), caps: r.appearances, goals: r.goals ?? 0 })),
    mostCapped: unwrap(cappedRes, "most capped").map((r) => ({ ...person(r), caps: r.appearances ?? 0, goals: r.goals })),
  };
}
