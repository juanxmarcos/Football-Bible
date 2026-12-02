import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { FEATURED_COMPARISONS } from "@/lib/featured";
import { supabasePublic } from "@/lib/supabase/public";
import { getGradeConfig, type EntityType, type GradeLabel } from "./grades";
import { getTranslations, unwrap } from "./shared";

export type FeaturedSide = { id: number; name: string; slug: string; photo: string | null; grade: number | null };
export type FeaturedPair = { type: EntityType; sides: [FeaturedSide, FeaturedSide] };

/**
 * The hand-picked comparisons for the home page: just names, pictures and headline grades, read in a handful of
 * queries. (Loading each full comparison instead took the home page twenty seconds after a refresh.)
 */
export async function getFeaturedComparisons(locale: Locale): Promise<{ pairs: FeaturedPair[]; labels: GradeLabel[] }> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");
  const { categories, labels } = await getGradeConfig(locale);
  const teamSlugs = [...new Set(FEATURED_COMPARISONS.filter((p) => p.type === "club" || p.type === "national_team").flatMap((p) => p.slugs))];
  const personSlugs = [...new Set(FEATURED_COMPARISONS.filter((p) => p.type === "player" || p.type === "manager").flatMap((p) => p.slugs))];
  const [teams, people] = await Promise.all([
    supabasePublic.from("teams").select("id, slug, name, kind").in("slug", teamSlugs),
    supabasePublic.from("people").select("id, slug, name, photo_url").in("slug", personSlugs),
  ]);
  const teamRows = unwrap(teams, "featured teams"), personRows = unwrap(people, "featured people");
  const tr = await getTranslations("team", teamRows.map((t) => t.id), locale);
  const headline = categories.filter((c) => c.isOverall);
  const grades = unwrap(await supabasePublic.from("grades").select("entity_type, entity_id, category_id, value").in("category_id", headline.map((c) => c.id)).in("entity_id", [...teamRows.map((t) => t.id), ...personRows.map((p) => p.id)]).limit(1000), "featured grades");
  const gradeOf = (type: EntityType, id: number) => { const c = headline.find((x) => x.entityType === type); const g = grades.find((x) => x.entity_type === type && x.entity_id === id && x.category_id === c?.id); return g?.value === null || g?.value === undefined ? null : Number(g.value); };
  const side = (type: EntityType, slug: string): FeaturedSide | null => {
    if (type === "club" || type === "national_team") {
      const t = teamRows.find((x) => x.slug === slug && x.kind === (type === "club" ? "club" : "national"));
      return t ? { id: t.id, name: tr.get(t.id)?.name ?? t.name, slug: tr.get(t.id)?.slug ?? t.slug, photo: null, grade: gradeOf(type, t.id) } : null;
    }
    const p = personRows.find((x) => x.slug === slug);
    return p ? { id: p.id, name: p.name, slug: p.slug, photo: p.photo_url, grade: gradeOf(type, p.id) } : null;
  };
  const pairs = FEATURED_COMPARISONS.map((p) => ({ type: p.type, sides: [side(p.type, p.slugs[0]), side(p.type, p.slugs[1])] }))
    .filter((p): p is FeaturedPair => p.sides[0] !== null && p.sides[1] !== null && p.sides[0].grade !== null && p.sides[1].grade !== null);
  return { pairs, labels };
}
