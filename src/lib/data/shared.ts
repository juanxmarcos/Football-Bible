import { cacheLife, cacheTag } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { Locale } from "@/lib/i18n";

export type TeamRef = { id: number; slug: string; name: string; kind: "club" | "national" };

/** Throws on a database error so a failed query is never rendered as an empty page. */
export function unwrap<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  if (result.data === null || result.data === undefined) throw new Error(`${what}: no data`);
  return result.data as NonNullable<T>;
}

/** Translated names and slugs for a set of rows; empty for the default locale. */
export async function getTranslations(
  entityType: string, ids: number[], locale: Locale,
): Promise<Map<number, { name: string | null; slug: string | null; description: string | null }>> {
  const out = new Map<number, { name: string | null; slug: string | null; description: string | null }>();
  if (locale === "en" || ids.length === 0) return out;
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 200) {
    const rows = unwrap(
      await supabasePublic.from("translations").select("entity_id, name, slug, description")
        .eq("entity_type", entityType).eq("locale", locale).in("entity_id", unique.slice(i, i + 200)),
      "translations",
    );
    for (const row of rows) out.set(row.entity_id, row);
  }
  return out;
}

/** Applies translated team names in place and returns the same refs. */
export async function localizeTeams<T extends TeamRef | null>(teams: T[], locale: Locale): Promise<T[]> {
  const present = teams.filter((t): t is NonNullable<T> => t !== null);
  const tr = await getTranslations("team", present.map((t) => t.id), locale);
  for (const team of present) {
    const row = tr.get(team.id);
    if (row?.name) team.name = row.name;
    if (row?.slug) team.slug = row.slug;
  }
  return teams;
}

/** Finds a row id by its slug in the given locale: translated slug first, then the default one. */
export async function resolveSlug(entityType: "competition" | "team", table: "competitions" | "teams", slug: string, locale: Locale, kind?: string): Promise<number | null> {
  if (locale !== "en") {
    const tr = unwrap(
      await supabasePublic.from("translations").select("entity_id").eq("entity_type", entityType).eq("locale", locale).eq("slug", slug).limit(1),
      "resolveSlug",
    );
    if (tr.length > 0) return tr[0].entity_id;
  }
  let query = supabasePublic.from(table).select("id").eq("slug", slug);
  if (kind) query = query.eq("kind", kind);
  const rows = unwrap(await query.limit(1), "resolveSlug");
  return rows[0]?.id ?? null;
}

/** Flag code (countries.iso2) of every national team, keyed by team id. Small and cached, so any component can use it. */
export async function getNationalFlags(): Promise<Record<number, string>> {
  "use cache";
  cacheLife("days");
  cacheTag("national");
  const rows = unwrap(await supabasePublic.from("teams").select("id, countries(iso2)").eq("kind", "national").limit(1000), "national flags");
  return Object.fromEntries(rows.map((r) => [r.id, (r.countries as unknown as { iso2: string | null } | null)?.iso2 ?? ""]).filter(([, code]) => code));
}

/** Crest link of every team that has one, keyed by team id. Small and cached, so any component can use it. */
export async function getTeamCrests(): Promise<Record<number, string>> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const rows = unwrap(await supabasePublic.from("teams").select("id, crest_url").not("crest_url", "is", null).limit(1000), "team crests");
  return Object.fromEntries(rows.map((r) => [r.id, r.crest_url as string]));
}

/** Photo links for a set of people, keyed by person id. */
export async function getPersonPhotos(ids: number[]): Promise<Record<number, string>> {
  "use cache";
  cacheLife("hours");
  cacheTag("people");
  if (ids.length === 0) return {};
  const rows = unwrap(await supabasePublic.from("people").select("id, photo_url").in("id", ids).not("photo_url", "is", null), "person photos");
  return Object.fromEntries(rows.map((r) => [r.id, r.photo_url as string]));
}

export type TeamBanner = { url: string; credit: string | null; sourceUrl: string | null; caption: string | null };

/** The stadium photo of a team, used as the banner on its own page and on its players' pages. */
export async function getTeamBanner(teamId: number): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const rows = unwrap(await supabasePublic.from("teams").select("stadiums(name, image_url, image_credit, image_source_url)").eq("id", teamId).limit(1), "team banner");
  const stadium = rows[0]?.stadiums as unknown as { name: string; image_url: string | null; image_credit: string | null; image_source_url: string | null } | null;
  return stadium?.image_url ? { url: stadium.image_url, credit: stadium.image_credit, sourceUrl: stadium.image_source_url, caption: stadium.name } : null;
}

/**
 * A stadium photo for pages that are not about one club: picked from the largest stadiums we hold a photo
 * of, and always the same one for the same seed, so each page keeps its own picture.
 */
export async function getDefaultBanner(seed: string): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const rows = unwrap(await supabasePublic.from("stadiums").select("name, image_url, image_credit, image_source_url").not("image_url", "is", null).not("capacity", "is", null).order("capacity", { ascending: false }).limit(16), "default banner");
  if (rows.length === 0) return null;
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const pick = rows[hash % rows.length];
  return { url: pick.image_url as string, credit: pick.image_credit, sourceUrl: pick.image_source_url, caption: pick.name };
}

/** Backdrop for a competition: the stadium of its most recent winner, otherwise a stadium picked for it. */
export async function getCompetitionBanner(competitionId: number, slug: string): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("competitions");
  const rows = unwrap(await supabasePublic.from("seasons").select("winner_team_id").eq("competition_id", competitionId).not("winner_team_id", "is", null).order("start_year", { ascending: false }).limit(3), "competition banner");
  for (const row of rows) {
    const banner = await getTeamBanner(row.winner_team_id as number);
    if (banner) return banner;
  }
  return getDefaultBanner(slug);
}

/** The largest stadium we hold a photo of in a country (by country id or ISO code). */
export async function getCountryBanner(country: { id?: number | null; iso2?: string | null }): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  let countryId = country.id ?? null;
  if (!countryId && country.iso2) {
    const found = unwrap(await supabasePublic.from("countries").select("id").eq("iso2", country.iso2).limit(1), "banner country");
    countryId = found[0]?.id ?? null;
  }
  if (!countryId) return null;
  const rows = unwrap(await supabasePublic.from("stadiums").select("name, image_url, image_credit, image_source_url").eq("country_id", countryId).not("image_url", "is", null).order("capacity", { ascending: false, nullsFirst: false }).limit(1), "country banner");
  const pick = rows[0];
  return pick ? { url: pick.image_url as string, credit: pick.image_credit, sourceUrl: pick.image_source_url, caption: pick.name } : null;
}

/** Backdrop for a national team: its own stadium, otherwise the biggest stadium in its country. */
export async function getNationalBanner(teamId: number, slug: string): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const own = await getTeamBanner(teamId);
  if (own) return own;
  const rows = unwrap(await supabasePublic.from("teams").select("country_id").eq("id", teamId).limit(1), "national banner");
  return (await getCountryBanner({ id: rows[0]?.country_id ?? null })) ?? getDefaultBanner(slug);
}
