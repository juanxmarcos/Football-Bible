import { cacheLife, cacheTag } from "next/cache";
import { managerStatusOf, type ManagerStatus } from "./people";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";
import { getTranslations, unwrap } from "./shared";

export type EntityType = "club" | "national_team" | "player" | "manager";
export type GradeLabel = { minScore: number; label: string; tone: string };
export type GradeCategory = { id: number; entityType: EntityType; key: string; name: string; description: string | null; weight: number; formulaKey: string; params: Record<string, number>; isOverall: boolean; /** Which published number the category belongs to. */ measure: Measure };
export type Measure = "career" | "current" | "popularity" | "info";

/** Categories, weights and labels as configured in the database, with names in the requested locale. */
export async function getGradeConfig(locale: Locale): Promise<{ categories: GradeCategory[]; labels: GradeLabel[] }> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const [catRes, labelRes] = await Promise.all([
    supabasePublic.from("grade_categories").select("id, entity_type, key, name, description, weight, formula_key, params, is_overall, measure").eq("is_active", true).order("sort_order"),
    supabasePublic.from("grade_labels").select("id, min_score, label, tone").order("min_score", { ascending: false }),
  ]);
  const cats = unwrap(catRes, "grade categories");
  const labels = unwrap(labelRes, "grade labels");
  const [catTr, labelTr] = await Promise.all([getTranslations("grade_category", cats.map((c) => c.id), locale), getTranslations("grade_label", labels.map((l) => l.id), locale)]);
  return {
    categories: cats.map((c) => ({
      id: c.id, entityType: c.entity_type, key: c.key, name: catTr.get(c.id)?.name ?? c.name, description: catTr.get(c.id)?.description ?? c.description,
      weight: Number(c.weight), formulaKey: c.formula_key, params: c.params ?? {}, isOverall: c.is_overall, measure: c.measure as Measure,
    })),
    labels: labels.map((l) => ({ minScore: Number(l.min_score), label: labelTr.get(l.id)?.name ?? l.label, tone: l.tone })),
  };
}

export function labelFor(value: number | null, labels: GradeLabel[]): GradeLabel | null {
  if (value === null) return null;
  return labels.find((l) => value >= l.minScore) ?? null;
}

export type EntityGrade = { key: string; name: string; weight: number; measure: Measure; isOverall: boolean; value: number | null; isOverride: boolean; rationale: string | null; date: string | null; /** What kind of evidence the grade rests on, where the formula records it ("awards", "seasons", "career rate", "estimate"). */ basis: string | null; formulaKey: string };
export type EntityGrades = { overall: EntityGrade | null; categories: EntityGrade[]; labels: GradeLabel[]; history: { date: string; value: number }[] };

/** All grades of one entity, with the overall grade's history for the chart. */
export async function getEntityGrades(locale: Locale, type: EntityType, id: number): Promise<EntityGrades | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const { categories, labels } = await getGradeConfig(locale);
  const mine = categories.filter((c) => c.entityType === type);
  const rows = unwrap(
    await supabasePublic.from("grades").select("category_id, value, is_override, computed_rationale, override_rationale, computed_at, overridden_at, basis:inputs->>basis").eq("entity_type", type).eq("entity_id", id),
    "entity grades",
  );
  if (rows.length === 0) return null;
  const grades: EntityGrade[] = mine.map((c) => {
    const g = rows.find((r) => r.category_id === c.id);
    const rationale = (g?.is_override ? g.override_rationale : g?.computed_rationale) as Record<string, string> | null | undefined;
    return {
      key: c.key, name: c.name, weight: c.weight, measure: c.measure, isOverall: c.isOverall, value: g?.value === null || g?.value === undefined ? null : Number(g.value), isOverride: g?.is_override ?? false,
      basis: g?.is_override ? null : ((g as unknown as { basis?: string | null } | undefined)?.basis ?? null), formulaKey: c.formulaKey,
      rationale: rationale?.[locale] ?? rationale?.en ?? null, date: ((g?.is_override ? g.overridden_at : g?.computed_at) as string | null | undefined)?.slice(0, 10) ?? null,
    };
  });
  const overall = grades.find((g) => g.isOverall) ?? null;
  if (!overall || overall.value === null) return null;
  const overallCat = mine.find((c) => c.isOverall)!;
  const history = unwrap(
    await supabasePublic.from("grade_history").select("recorded_on, value").eq("entity_type", type).eq("entity_id", id).eq("category_id", overallCat.id).order("recorded_on").limit(400),
    "grade history",
  ).map((h) => ({ date: h.recorded_on, value: Number(h.value) }));
  return { overall, categories: grades.filter((g) => !g.isOverall), labels, history };
}

export type RankingRow = { rank: number; /** Others in the table have the same grade and share this rank. */ tied: boolean; id: number; name: string; slug: string; subtitle: string | null; /** Players only. */ retired?: boolean; /** Managers only. */ managerStatus?: ManagerStatus; values: Record<string, number | null> };
export type PlayerFilter = { status: "active" | "retired" | null; position: "GK" | "DF" | "MF" | "FW" | null; era: string | null };
export type Ranking = { categories: GradeCategory[]; sortKey: string; labels: GradeLabel[]; rows: RankingRow[]; competitions: { slug: string; name: string }[]; competition: string | null; /** Players only: the status, position and generation the table is narrowed to. */ playerFilter?: PlayerFilter };

const POSITION_TOKENS = { goalkeepers: "GK", defenders: "DF", midfielders: "MF", forwards: "FW" } as const;
/** Generations by year of birth: the only date every player record has. */
export const ERAS: Record<string, [number | null, number | null]> = { "born-before-1945": [null, 1944], "born-1945-1964": [1945, 1964], "born-1965-1984": [1965, 1984], "born-1985-on": [1985, null] };

/** Reads "retired.forwards.born-1945-1964" from the URL slot the competition filter also uses. Null when it is not a player filter. */
export function parsePlayerFilter(slot: string | null): PlayerFilter | null {
  if (!slot) return null;
  const f: PlayerFilter = { status: null, position: null, era: null };
  for (const token of slot.split(".")) {
    if ((token === "active" || token === "retired") && !f.status) f.status = token;
    else if (token in POSITION_TOKENS && !f.position) f.position = POSITION_TOKENS[token as keyof typeof POSITION_TOKENS];
    else if (token in ERAS && !f.era) f.era = token;
    else return null;
  }
  return f;
}

/** The URL slot for a player filter, in one fixed order so each view has one address. */
export function playerFilterSlot(f: PlayerFilter): string | null {
  const position = f.position ? Object.entries(POSITION_TOKENS).find(([, v]) => v === f.position)![0] : null;
  return [f.status, position, f.era].filter(Boolean).join(".") || null;
}

const TEAM_KIND: Record<string, string> = { club: "club", national_team: "national" };

/** Ids of the entities of one type that take part in a competition's current season. */
async function entitiesInCompetition(type: EntityType, competitionSlug: string): Promise<number[] | null> {
  const season = unwrap(
    await supabasePublic.from("seasons").select("id, competitions!inner(slug, team_kind)").eq("competitions.slug", competitionSlug).eq("is_current", true).limit(1),
    "ranking season",
  )[0];
  if (!season) return null;
  const teamIds = unwrap(await supabasePublic.from("season_teams").select("team_id").eq("season_id", season.id).limit(200), "ranking teams").map((r) => r.team_id as number);
  if (type === "club" || type === "national_team") return teamIds;
  if (teamIds.length === 0) return [];
  if (type === "manager") return unwrap(await supabasePublic.from("manager_spells").select("person_id").in("team_id", teamIds).eq("is_current", true).limit(500), "ranking managers").map((r) => r.person_id as number);
  const national = (season.competitions as unknown as { team_kind: string }).team_kind === "national";
  const rows = national
    ? unwrap(await supabasePublic.from("season_squads").select("person_id").eq("season_id", season.id).limit(1000).range(0, 1999), "ranking squads")
    : unwrap(await supabasePublic.from("player_spells").select("person_id").in("team_id", teamIds).eq("is_current", true).eq("is_national", false).limit(1000).range(0, 1999), "ranking players");
  return [...new Set(rows.map((r) => r.person_id as number))];
}

/** Entities of one type ordered by one category (or the overall grade), optionally limited to a competition. */
export async function getRanking(locale: Locale, type: EntityType, sortKey: string, competitionSlug: string | null, limit = 200): Promise<Ranking | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const { categories, labels } = await getGradeConfig(locale);
  const mine = categories.filter((c) => c.entityType === type);
  const sortCat = mine.find((c) => c.key === sortKey);
  if (!sortCat) return null;

  // Competitions this type can be filtered by.
  const comps = unwrap(await supabasePublic.from("competitions").select("id, slug, name, team_kind, sort_order, seasons!inner(is_current)").eq("seasons.is_current", true).eq("hidden", false).order("sort_order"), "ranking competitions")
    .filter((c) => (type === "national_team" ? c.team_kind === "national" : type === "club" || type === "manager" ? c.team_kind === "club" : true));
  const compTr = await getTranslations("competition", comps.map((c) => c.id), locale);
  const competitions = comps.map((c) => ({ slug: c.slug, name: compTr.get(c.id)?.name ?? c.name }));
  // Players can also be narrowed to active or retired; the same URL slot as the competition carries it.
  const parsed = type === "player" ? parsePlayerFilter(competitionSlug) : null;
  const playerFilter: PlayerFilter | undefined = type === "player" ? parsed ?? { status: null, position: null, era: null } : undefined;
  const competition = parsed ? playerFilterSlot(parsed) : competitionSlug && comps.some((c) => c.slug === competitionSlug) ? competitionSlug : null;

  let top: { entity_id: number; value: number | null }[];
  if (parsed) {
    // Narrowed in the database, so a filter still fills the table.
    const [from, to] = parsed.era ? ERAS[parsed.era] : [null, null];
    top = unwrap(await supabasePublic.rpc("ranked_players", { p_category: sortCat.id, p_position: parsed.position, p_retired: parsed.status ? parsed.status === "retired" : null, p_born_from: from, p_born_to: to, p_limit: limit }), "ranking players");
  } else if (type === "club") {
    // Clubs outside the site's scope keep their grades but are left out of the table, in the database so the table still fills.
    const ids = competition ? await entitiesInCompetition(type, competition) : null;
    if (competition && (!ids || ids.length === 0)) return { categories: mine, sortKey, labels, rows: [], competitions, competition, playerFilter };
    top = unwrap(await supabasePublic.rpc("ranked_clubs", { p_category: sortCat.id, p_ids: ids, p_limit: limit }), "ranking clubs");
  } else {
    let query = supabasePublic.from("grades").select("entity_id, value").eq("entity_type", type).eq("category_id", sortCat.id).not("value", "is", null)
      .order("value", { ascending: false }).order("entity_id").limit(limit);
    if (competition) {
      const ids = await entitiesInCompetition(type, competition);
      if (!ids || ids.length === 0) return { categories: mine, sortKey, labels, rows: [], competitions, competition, playerFilter };
      query = query.in("entity_id", ids);
    }
    top = unwrap(await query, "ranking");
  }
  const retiredIds = new Set<number>();
  if (type === "player") {
    for (let i = 0; i < top.length; i += 200) {
      const flagged = unwrap(await supabasePublic.from("people").select("id").in("id", top.slice(i, i + 200).map((r) => r.entity_id as number)).eq("retired", true), "ranking status");
      for (const p of flagged) retiredIds.add(p.id);
    }
  }
  const ids = top.map((r) => r.entity_id as number);
  if (ids.length === 0) return { categories: mine, sortKey, labels, rows: [], competitions, competition, playerFilter };

  const all: { entity_id: number; category_id: number; value: number | null }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    all.push(...unwrap(await supabasePublic.from("grades").select("entity_id, category_id, value").eq("entity_type", type).in("entity_id", ids.slice(i, i + 100)).limit(1000), "ranking values"));
  }
  const keyById = new Map(mine.map((c) => [c.id, c.key]));

  const names = new Map<number, { name: string; slug: string; subtitle: string | null }>();
  const managerStatus = new Map<number, ManagerStatus>();
  if (type === "club" || type === "national_team") {
    const teams = unwrap(await supabasePublic.from("teams").select("id, name, slug, kind, countries(id, name), confederation").in("id", ids).eq("kind", TEAM_KIND[type]), "ranking team names");
    const tr = await getTranslations("team", ids, locale);
    const countryTr = await getTranslations("country", teams.map((t) => (t.countries as unknown as { id: number } | null)?.id).filter((v): v is number => Boolean(v)), locale);
    for (const t of teams) {
      const country = t.countries as unknown as { id: number; name: string } | null;
      names.set(t.id, { name: tr.get(t.id)?.name ?? t.name, slug: tr.get(t.id)?.slug ?? t.slug, subtitle: type === "club" ? (country ? countryTr.get(country.id)?.name ?? country.name : null) : t.confederation });
    }
  } else {
    const people: { id: number; name: string; slug: string }[] = [];
    const teamOf = new Map<number, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      people.push(...unwrap(await supabasePublic.from("people").select("id, name, slug").in("id", batch), "ranking people"));
      const spells = unwrap(await supabasePublic.from(type === "player" ? "player_spells" : "manager_spells").select("person_id, teams!inner(name)").in("person_id", batch).eq("is_current", true).limit(500), "ranking spells");
      for (const s of spells) if (!teamOf.has(s.person_id)) teamOf.set(s.person_id, (s.teams as unknown as { name: string }).name);
    }
    for (const p of people) names.set(p.id, { name: p.name, slug: p.slug, subtitle: teamOf.get(p.id) ?? null });
    if (type === "manager") {
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const facts = unwrap(await supabasePublic.from("people").select("id, birth_date, death_date").in("id", batch), "ranking manager facts");
        const spells = unwrap(await supabasePublic.from("manager_spells").select("person_id, start_year, end_year, is_current").in("person_id", batch).limit(1000), "ranking manager spells");
        for (const f of facts) {
          const mine = spells.filter((x) => x.person_id === f.id);
          managerStatus.set(f.id, managerStatusOf(mine.some((x) => x.is_current), Math.max(0, ...mine.map((x) => (x.end_year ?? x.start_year ?? 0) as number)) || null, f.birth_date, f.death_date));
        }
      }
    }
  }

  // Tie policy: grades are published to one decimal, so equal grades share a rank (1, 1, 3…) and are listed
  // alphabetically within it. The order is the same on every page and every run.
  const listed = top.filter((r) => names.has(r.entity_id)).sort((x, y) => Number(y.value) - Number(x.value) || names.get(x.entity_id)!.name.localeCompare(names.get(y.entity_id)!.name, "en") || x.entity_id - y.entity_id);
  const rankOf = (value: number | null) => 1 + listed.findIndex((r) => Number(r.value) === Number(value));
  const rows: RankingRow[] = listed.map((r) => ({
    rank: rankOf(r.value), tied: listed.filter((x) => Number(x.value) === Number(r.value)).length > 1, id: r.entity_id, ...names.get(r.entity_id)!, ...(type === "player" ? { retired: retiredIds.has(r.entity_id) } : {}), ...(type === "manager" && managerStatus.has(r.entity_id) ? { managerStatus: managerStatus.get(r.entity_id) } : {}),
    values: Object.fromEntries(all.filter((g) => g.entity_id === r.entity_id).map((g) => [keyById.get(g.category_id) ?? "", g.value === null ? null : Number(g.value)])),
  }));
  return { categories: mine, sortKey, labels, rows, competitions, competition, playerFilter };
}

export type GradeRun = { modelVersion: string; dataCutoff: string | null; publishedAt: string };

/** The grade snapshot currently published: model version, the last match it saw and when it went out. */
export async function getGradeRun(): Promise<GradeRun | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");
  const rows = unwrap(await supabasePublic.from("grade_runs").select("model_version, data_cutoff, published_at").eq("status", "published").order("published_at", { ascending: false }).limit(1), "grade run");
  return rows[0] ? { modelVersion: rows[0].model_version, dataCutoff: rows[0].data_cutoff, publishedAt: rows[0].published_at } : null;
}
