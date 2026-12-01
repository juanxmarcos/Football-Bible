import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { getDictionary } from "@/lib/i18n";
import { getClub } from "./clubs";
import { getEntityGrades, getGradeConfig, type EntityType, type GradeLabel } from "./grades";
import { getNationalTeam } from "./national";
import { getPerson } from "./people";

/** One row of the comparison: a label and one value per entity. `better` says which direction wins the highlight. */
export type CompareRow = { label: string; values: (string | number | null)[]; better: "high" | "low" | null; isGrade?: boolean; isOverall?: boolean };
export type Comparison = { type: EntityType; entities: { id: number; name: string; slug: string; subtitle: string | null; photo: string | null }[]; facts: CompareRow[]; grades: CompareRow[]; labels: GradeLabel[] };

export async function getComparison(locale: Locale, type: EntityType, slugs: string[]): Promise<Comparison | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const t = getDictionary(locale);
  const { categories, labels } = await getGradeConfig(locale);
  const cats = categories.filter((c) => c.entityType === type);
  type Loaded = { id: number; name: string; slug: string; subtitle: string | null; photo?: string | null; facts: Record<string, string | number | null> };
  const sum = (list: { won: string[] }[], test: (slug: string) => boolean, rows: { competition: { slug: string }; won: string[] }[]) => rows.filter((r) => test(r.competition.slug)).reduce((a, r) => a + r.won.length, 0) + list.length * 0;

  const loaded: (Loaded | null)[] = await Promise.all(slugs.map(async (slug): Promise<Loaded | null> => {
    if (type === "club") {
      const c = await getClub(locale, slug);
      if (!c) return null;
      const current = c.seasons.find((s) => s.isCurrent);
      const isLeague = (s: string) => !["champions-league", "liga-de-campeones", "europa-league", "liga-europa"].includes(s);
      return { id: c.id, name: c.name, slug: c.slug, subtitle: c.country, facts: {
        [t.common.country]: c.country, [t.common.founded]: c.foundedYear, [t.common.stadium]: c.stadium?.name ?? null, [t.common.capacity]: c.stadium?.capacity ?? null,
        [t.compareRows.leagueTitles]: sum([], isLeague, c.titles), [t.compareRows.clTitles]: sum([], (s) => s === "champions-league" || s === "liga-de-campeones", c.titles),
        [t.compareRows.leaguePosition]: current?.position ?? null, [t.table.pointsLong]: current?.points ?? null,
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
      return { id: p.id, name: p.name, slug: p.slug, subtitle: p.currentTeam?.name ?? null, photo: p.photo?.url, facts: {
        [t.person.age]: p.age, [t.person.nationality]: p.country, [t.person.position]: p.position ? t.person.positions[p.position] : null, [t.person.currentClub]: p.currentTeam?.name ?? null,
        [t.person.height]: p.heightCm ? `${(p.heightCm / 100).toFixed(2)} m` : null,
        [t.compareRows.leagueApps]: total(p.clubCareer, "appearances"), [t.compareRows.leagueGoals]: total(p.clubCareer, "goals"),
        [t.person.caps]: total(p.international, "appearances"), [t.compareRows.intlGoals]: total(p.international, "goals"),
      } };
    }
    const played = p.managerCareer.reduce((a, r) => a + r.played, 0);
    const won = p.managerCareer.reduce((a, r) => a + r.won, 0);
    return { id: p.id, name: p.name, slug: p.slug, subtitle: p.currentManagedTeam?.name ?? null, photo: p.photo?.url, facts: {
      [t.person.age]: p.age, [t.person.nationality]: p.country, [t.person.currentTeam]: p.currentManagedTeam?.name ?? null,
      [t.compareRows.matches]: played || null, [t.person.winPct]: played ? Math.round((1000 * won) / played) / 10 : null, [t.compareRows.teamsManaged]: p.managerCareer.length || null,
    } };
  }));
  if (loaded.some((e) => e === null)) return null;
  const entities = loaded as Loaded[];

  // Rows where a lower number is the better one.
  const lowerWins = new Set([t.compareRows.leaguePosition]);
  const neutral = new Set([t.common.founded, t.person.age, t.compareRows.teamsManaged]);
  const facts: CompareRow[] = Object.keys(entities[0].facts).map((label) => {
    const values = entities.map((e) => e.facts[label] ?? null);
    const numeric = values.some((v) => typeof v === "number");
    return { label, values, better: !numeric || neutral.has(label) ? null : lowerWins.has(label) ? "low" : "high" };
  });

  const all = await Promise.all(entities.map((e) => getEntityGrades(locale, type, e.id)));
  const grades: CompareRow[] = [...cats.filter((c) => c.isOverall), ...cats.filter((c) => !c.isOverall)].map((c) => ({
    label: c.name, isGrade: true, isOverall: c.isOverall, better: "high",
    values: all.map((g) => (c.isOverall ? g?.overall?.value : g?.categories.find((x) => x.key === c.key)?.value) ?? null),
  }));
  return { type, entities: entities.map(({ id, name, slug, subtitle, photo }) => ({ id, name, slug, subtitle, photo: photo ?? null })), facts, grades, labels };
}
