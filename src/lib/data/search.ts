import { getDictionary, type Locale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { getTranslations } from "./shared";

export type SearchKind = "club" | "national_team" | "player" | "manager" | "competition";
const norm = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim();

export type SearchRow = { entity_type: SearchKind; entity_id: number; name: string; slug: string; subtitle: string | null };

/**
 * Search results, the same wherever they are shown (header search, results page, comparison picker).
 * People get a line that tells namesakes apart: nationality, position, year of birth and club.
 */
export async function searchEntities(q: string, locale: Locale, maxPerType: number): Promise<SearchRow[] | null> {
  const { data, error } = await supabasePublic.rpc("search_entities", { q, loc: locale, max_per_type: maxPerType });
  if (error) return null;
  const rows = (data ?? []) as SearchRow[];
  const peopleIds = [...new Set(rows.filter((r) => r.entity_type === "player" || r.entity_type === "manager").map((r) => r.entity_id))];
  const t = getDictionary(locale);
  if (peopleIds.length === 0) return rows;
  const { data: people } = await supabasePublic.from("people").select("id, birth_date, position, countries!people_country_id_fkey(id, name)").in("id", peopleIds);
  const facts = new Map((people ?? []).map((p) => [p.id as number, p]));
  const countryTr = await getTranslations("country", (people ?? []).map((p) => (p.countries as unknown as { id: number } | null)?.id).filter((v): v is number => Boolean(v)), locale);
  return rows.map((row) => {
    const p = facts.get(row.entity_id);
    if (!p || (row.entity_type !== "player" && row.entity_type !== "manager")) return row;
    const country = p.countries as unknown as { id: number; name: string } | null;
    const parts = [
      country ? countryTr.get(country.id)?.name ?? country.name : null,
      row.entity_type === "player" && p.position ? t.person.positions[p.position as keyof typeof t.person.positions] : null,
      p.birth_date ? t.searchPage.born(String(p.birth_date).slice(0, 4)) : null,
      row.subtitle,
    ].filter(Boolean);
    return { ...row, subtitle: parts.length ? parts.join(" · ") : null };
  }).map((row) => {
    // A result found through a nickname says so, or the reader cannot tell why it is there.
    const words = norm(q).split(" ").filter(Boolean);
    const byAlias = words.length > 0 && !words.every((w) => norm(row.name).includes(w)) && !norm(row.subtitle ?? "").includes(norm(q));
    return byAlias ? { ...row, subtitle: [t.searchPage.knownAs(q.trim()), row.subtitle].filter(Boolean).join(" · ") } : row;
  });
}
