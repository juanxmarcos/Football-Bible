import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { getDictionary } from "@/lib/i18n";
import { getClub } from "./clubs";
import { getEntityGrades, getGradeConfig, type EntityType, type GradeLabel } from "./grades";
import { getNationalTeam } from "./national";
import { getPerson } from "./people";
import { getPersonBanner, getTeamBanner, getTeamPhotoBanner, unwrap, type TeamBanner as Banner } from "./shared";
import { supabasePublic } from "@/lib/supabase/public";

/** One row of the comparison: a label and one value per entity. `better` says which direction wins the highlight. */
export type CompareRow = { label: string; /** Section of the table the row belongs to. */ group?: "profile" | "honours" | "h2h" | "output"; values: (string | number | null)[]; better: "high" | "low" | null; isGrade?: boolean; isOverall?: boolean };
const DOMESTIC_CUPS = new Set(["fa-cup", "efl-cup", "copa-del-rey", "coppa-italia", "dfb-pokal", "coupe-de-france", "taca-de-portugal", "knvb-cup", "copa-do-brasil"]);

export type Comparison = { type: EntityType; entities: { id: number; name: string; slug: string; subtitle: string | null; photo: string | null; banner: Banner | null }[]; facts: CompareRow[]; grades: CompareRow[]; labels: GradeLabel[] };

export async function getComparison(locale: Locale, type: EntityType, slugs: string[]): Promise<Comparison | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const t = getDictionary(locale);
  const { categories, labels } = await getGradeConfig(locale);
  const cats = categories.filter((c) => c.entityType === type);
  type Loaded = { id: number; name: string; slug: string; subtitle: string | null; photo?: string | null; photoRef?: { url: string; credit: string | null; sourceUrl: string | null } | null; facts: Record<string, string | number | null> };

  const loaded: (Loaded | null)[] = await Promise.all(slugs.map(async (slug): Promise<Loaded | null> => {
    if (type === "club") {
      const c = await getClub(locale, slug);
      if (!c) return null;
      const count = (test: (c: { key?: string; kind?: string }) => boolean) => c.titles.filter((r) => test(r.competition)).reduce((a, r) => a + r.won.length, 0);
      const is = (key: string) => (x: { key?: string }) => x.key === key;
      return { id: c.id, name: c.name, slug: c.slug, subtitle: c.country, facts: {
        [t.common.country]: c.country, [t.common.founded]: c.foundedYear, [t.common.stadium]: c.stadium?.name ?? null, [t.common.capacity]: c.stadium?.capacity ?? null,
        [t.compareRows.leagueTitles]: count((x) => x.kind === "league"), [t.compareRows.domesticCups]: count((x) => DOMESTIC_CUPS.has(x.key ?? "")),
        [t.compareRows.clTitles]: count(is("champions-league")), [t.compareRows.elTitles]: count(is("europa-league")),
        [t.compareRows.clubWorldCups]: count(is("club-world-cup")), [t.compareRows.intercontinental]: count(is("intercontinental-cup")),
        [t.compareRows.totalTrophies]: count(() => true),
        [t.club.socialFollowers]: c.figures.social_followers?.value ?? null, [t.club.avgAttendance]: c.figures.avg_attendance?.value ?? null, [t.club.valuation]: c.figures.valuation_eur?.value ?? null,
      } };
    }
    if (type === "national_team") {
      const n = await getNationalTeam(locale, slug);
      if (!n) return null;
      const titles = (test: (s: string) => boolean) => n.titles.filter((r) => test(r.competition.slug)).reduce((a, r) => a + r.won.length, 0);
      const isWc = (s: string) => s === "world-cup" || s === "copa-mundial";
      const latest = n.tournaments.find((x) => isWc(x.competition.slug));
      return { id: n.id, name: n.name, slug: n.slug, subtitle: n.confederation, facts: {
        [t.national.confederation]: n.confederation, [t.compareRows.worldCups]: titles(isWc), [t.compareRows.continentalTitles]: titles((s) => !isWc(s)),
        [t.compareRows.lastWorldCup]: latest?.result ? t.national.results[latest.result] ?? latest.result : null,
      } };
    }
    const p = await getPerson(locale, slug, type);
    if (!p) return null;
    if (type === "player") {
      const total = (rows: { appearances: number | null; goals: number | null }[], key: "appearances" | "goals") => (rows.some((r) => r[key] !== null) ? rows.reduce((a, r) => a + (r[key] ?? 0), 0) : null);
      return { id: p.id, name: p.name, slug: p.slug, subtitle: p.currentTeam?.name ?? p.currentTeamName ?? null, photo: p.photo?.url, photoRef: p.photo, facts: {
        [t.person.age]: p.age, [t.person.nationality]: p.country, [t.person.position]: p.position ? t.person.positions[p.position] : null, [t.person.currentClub]: p.currentTeam?.name ?? p.currentTeamName ?? null,
        [t.person.height]: p.heightCm ? `${(p.heightCm / 100).toFixed(2)} m` : null,
        [t.compareRows.leagueApps]: total(p.clubCareer, "appearances"), [t.compareRows.leagueGoals]: total(p.clubCareer, "goals"),
        [t.person.caps]: total(p.international, "appearances"), [t.compareRows.intlGoals]: total(p.international, "goals"),
        ...(() => {
          // Career goals are league plus international. Assists and minutes are only in the seasons our statistics cover (2023/24 on), so those rows say so.
          const leagueGoals = total(p.clubCareer, "goals"), intlGoals = total(p.international, "goals");
          const recent = p.seasonStats.flatMap((x) => x.rows);
          const sum = (key: "appearances" | "goals" | "assists") => (recent.some((r) => r[key] !== null) ? recent.reduce((a, r) => a + (r[key] ?? 0), 0) : null);
          // Fewer than 20 recorded matches is not a sample worth comparing (his league may simply not be one we cover).
          const enough = (sum("appearances") ?? 0) >= 20;
          const apps = enough ? sum("appearances") : null, goals = enough ? sum("goals") : null, assists = enough ? sum("assists") : null;
          const all = p.allCompetitions;
          return {
            ...(all ? { [t.compareRows.clubApps]: all.total.apps, [t.compareRows.clubGoals]: all.total.goals, [t.compareRows.continentalGoals]: all.continental?.goals ?? null, [t.compareRows.allGoals]: all.total.goals + (intlGoals ?? 0) } : { [t.compareRows.clubApps]: null, [t.compareRows.clubGoals]: null, [t.compareRows.continentalGoals]: null, [t.compareRows.allGoals]: null }),
            [t.compareRows.careerGoals]: leagueGoals === null && intlGoals === null ? null : (leagueGoals ?? 0) + (intlGoals ?? 0),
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

  // Head to head: how often each side has beaten the other(s) in the matches we hold.
  if (type === "club" || type === "national_team") {
    const ids = entities.map((e) => e.id);
    const wins = new Map(ids.map((id) => [id, 0]));
    let draws = 0, games = 0;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const r = unwrap(await supabasePublic.rpc("head_to_head", { p_a: ids[i], p_b: ids[j] }), "head to head")[0] as { a_wins: number; b_wins: number; draws: number } | undefined;
      if (!r) continue;
      wins.set(ids[i], wins.get(ids[i])! + r.a_wins); wins.set(ids[j], wins.get(ids[j])! + r.b_wins); draws += r.draws; games += r.a_wins + r.b_wins + r.draws;
    }
    for (const e of entities) { e.facts[t.compareRows.winsAgainst] = games ? wins.get(e.id)! : null; e.facts[t.compareRows.drawsAgainst] = games ? draws : null; }
  }

  // Honours of players and managers: the same counts the grades use, plus Ballons d'Or from the verified list.
  if (type === "player" || type === "manager") {
    const ids = entities.map((e) => e.id);
    const category = cats.find((c) => c.key === (type === "player" ? "honours" : "trophies"));
    const rows = category ? unwrap(await supabasePublic.from("grades").select("entity_id, inputs").eq("entity_type", type).eq("category_id", category.id).in("entity_id", ids), "compare honours") : [];
    // The full count of team trophies from each player's own honours list, which includes competitions we hold no matches for.
    const full = type === "player" ? unwrap(await supabasePublic.from("entity_metrics").select("entity_id, value").eq("entity_type", "player").eq("metric", "trophies_total").in("entity_id", ids), "compare trophies") : [];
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
      e.facts = { ...e.facts, ...honoursFacts, ...(type === "player" ? { [t.compareRows.otherTrophies]: listed === undefined || total === null ? null : total - (ours ?? 0) } : {}), [t.compareRows.totalTrophies]: total };
    }
  }

  const banners = await Promise.all(entities.map(async (e): Promise<Banner | null> =>
    type === "club" ? (await getTeamBanner(e.id)) ?? (await getTeamPhotoBanner(e.id)) : type === "national_team" ? getTeamPhotoBanner(e.id) : getPersonBanner(e.id, e.slug, e.photoRef ?? null)));

  const lowerWins = new Set<string>();
  const r = t.compareRows;
  const honours = new Set([r.leagueTitles, r.domesticCups, r.clTitles, r.elTitles, r.clubWorldCups, r.intercontinental, r.totalTrophies, r.worldCups, r.continentalTitles, r.ballonDor, r.superCups, r.otherTrophies]);
  const headToHead = new Set([r.winsAgainst, r.drawsAgainst]);
  const output = new Set([r.clubApps, r.clubGoals, r.continentalGoals, r.allGoals, r.careerGoals, r.leagueGoals, r.intlGoals, r.recentGoals, r.recentAssists, r.recentContributions, r.recentPerMatch]);
  const neutral = new Set([t.common.founded, t.compareRows.clubApps, t.person.age, t.person.height, t.compareRows.teamsManaged, t.compareRows.drawsAgainst]);
  const facts: CompareRow[] = Object.keys(entities[0].facts).map((label) => {
    const values = entities.map((e) => e.facts[label] ?? null);
    const numeric = values.some((v) => typeof v === "number");
    const group = honours.has(label) ? "honours" : headToHead.has(label) ? "h2h" : output.has(label) ? "output" : "profile";
    return { label, values, group, better: !numeric || neutral.has(label) ? null : lowerWins.has(label) ? "low" : "high" };
  });

  // A goals-and-assists row nobody has a figure for is left out.
  const shown = facts.filter((f) => (f.group !== "output" && f.label !== r.otherTrophies) || f.values.some((v) => v !== null));
  const all = await Promise.all(entities.map((e) => getEntityGrades(locale, type, e.id)));
  const grades: CompareRow[] = [...cats.filter((c) => c.isOverall), ...cats.filter((c) => !c.isOverall)].map((c) => ({
    label: c.name, isGrade: true, isOverall: c.isOverall, better: "high",
    values: all.map((g) => (c.isOverall ? g?.overall?.value : g?.categories.find((x) => x.key === c.key)?.value) ?? null),
  }));
  return { type, entities: entities.map(({ id, name, slug, subtitle, photo }, i) => ({ id, name, slug, subtitle, photo: photo ?? null, banner: banners[i] })), facts: shown, grades, labels };
}
