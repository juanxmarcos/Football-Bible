import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { getGradeConfig, type EntityType } from "./grades";
import { getTranslations, resolveSlug, unwrap } from "./shared";

/** The little a share card needs about one entity: its name, a line under it and its headline grade. */
export async function getShareCard(locale: Locale, type: EntityType, slug: string): Promise<{ name: string; line: string | null; grade: number | null } | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");
  let id: number, name: string, line: string | null = null;
  if (type === "club" || type === "national_team") {
    const teamId = await resolveSlug("team", "teams", slug, locale, type === "club" ? "club" : "national");
    if (!teamId) return null;
    const team = unwrap(await supabasePublic.from("teams").select("id, name, confederation, countries(name)").eq("id", teamId).limit(1), "share team")[0];
    if (!team) return null;
    id = team.id;
    name = (await getTranslations("team", [team.id], locale)).get(team.id)?.name ?? team.name;
    line = type === "club" ? (team.countries as unknown as { name: string } | null)?.name ?? null : team.confederation;
  } else {
    const person = unwrap(await supabasePublic.from("people").select("id, name, countries!people_country_id_fkey(name)").eq("slug", slug).limit(1), "share person")[0];
    if (!person) return null;
    id = person.id; name = person.name;
    line = (person.countries as unknown as { name: string } | null)?.name ?? null;
  }
  const headline = (await getGradeConfig(locale)).categories.find((c) => c.entityType === type && c.isOverall);
  const grade = headline ? unwrap(await supabasePublic.from("grades").select("value").eq("entity_type", type).eq("entity_id", id).eq("category_id", headline.id).limit(1), "share grade")[0]?.value : null;
  return { name, line, grade: grade === null || grade === undefined ? null : Number(grade) };
}
