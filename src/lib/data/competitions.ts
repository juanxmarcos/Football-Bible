import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";

export type CompetitionListItem = {
  id: number;
  slug: string;
  name: string;
  kind: "league" | "cup" | "international";
  foundedYear: number | null;
  currentSeasonLabel: string | null;
};

/** All competitions with their current season, with names in the requested locale. */
export async function listCompetitions(locale: Locale): Promise<CompetitionListItem[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("competitions");

  const { data, error } = await supabasePublic
    .from("competitions")
    .select("id, slug, name, kind, founded_year, sort_order, seasons(label, is_current)")
    .order("sort_order");
  if (error) throw new Error(`listCompetitions: ${error.message}`);

  const translated = new Map<number, { name: string | null; slug: string | null }>();
  if (locale !== "en") {
    const { data: tr, error: trError } = await supabasePublic
      .from("translations")
      .select("entity_id, name, slug")
      .eq("entity_type", "competition")
      .eq("locale", locale);
    if (trError) throw new Error(`listCompetitions translations: ${trError.message}`);
    for (const row of tr ?? []) translated.set(row.entity_id, row);
  }

  return (data ?? []).map((c) => {
    const tr = translated.get(c.id);
    const current = (c.seasons as { label: string; is_current: boolean }[]).find((s) => s.is_current);
    return {
      id: c.id,
      slug: tr?.slug ?? c.slug,
      name: tr?.name ?? c.name,
      kind: c.kind,
      foundedYear: c.founded_year,
      currentSeasonLabel: current?.label ?? null,
    };
  });
}
