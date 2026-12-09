import { cacheLife, cacheTag } from "next/cache";
import flagCodes from "./flag-codes.json";
import genericBanners from "./generic-banners.json";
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

/** Finds a row id by its slug in the given locale: translated slug first, then the default one, then a merged entity's old one, then another language's. */
/** Competitions and clubs outside the site's scope are kept in the database but do not resolve. */
export async function resolveSlug(entityType: "competition" | "team", table: "competitions" | "teams", slug: string, locale: Locale, kind?: string): Promise<number | null> {
  const id = await resolveAnySlug(entityType, table, slug, locale, kind);
  if (id === null) return null;
  const row = unwrap(await supabasePublic.from(table).select("hidden").eq("id", id).limit(1), "resolveSlug hidden")[0];
  return row && !row.hidden ? id : null;
}

async function resolveAnySlug(entityType: "competition" | "team", table: "competitions" | "teams", slug: string, locale: Locale, kind?: string): Promise<number | null> {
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
  if (rows[0]) return rows[0].id;
  // An entity that was merged into another keeps answering at its old address.
  const redirectType = entityType === "competition" ? "competition" : kind === "national" ? "national_team" : "club";
  const moved = unwrap(await supabasePublic.from("slug_redirects").select("new_slug").eq("entity_type", redirectType).eq("old_slug", slug).limit(1), "slug redirect");
  if (!moved[0]) {
    // Last, the name in another language: an address copied from the Spanish site still opens in English.
    const other = unwrap(await supabasePublic.from("translations").select("entity_id").eq("entity_type", entityType).eq("slug", slug).limit(5), "resolveSlug other locale");
    if (other.length === 0) return null;
    let match = supabasePublic.from(table).select("id").in("id", other.map((o) => o.entity_id));
    if (kind) match = match.eq("kind", kind);
    return unwrap(await match.limit(1), "resolveSlug other locale target")[0]?.id ?? null;
  }
  let target = supabasePublic.from(table).select("id").eq("slug", moved[0].new_slug);
  if (kind) target = target.eq("kind", kind);
  return unwrap(await target.limit(1), "slug redirect target")[0]?.id ?? null;
}

/** Flag code (countries.iso2) of every national team, keyed by team id. Small and cached, so any component can use it. */
export async function getNationalFlags(): Promise<Record<number, string>> {
  "use cache";
  cacheLife("days");
  cacheTag("national");
  const rows = unwrap(await supabasePublic.from("teams").select("id, countries(iso2)").eq("kind", "national").limit(1000), "national flags");
  // Only codes we hold a flag file for: a territory without one shows no flag rather than a broken image.
  const held = new Set(flagCodes as string[]);
  return Object.fromEntries(rows.map((r) => [r.id, ((r.countries as unknown as { iso2: string | null } | null)?.iso2 ?? "").toLowerCase()]).filter(([, code]) => code && held.has(code as string)));
}

/** Ids of the clubs kept in the database but outside the site's scope: their names show without a link. Cached, so any component can use it. */
export async function getHiddenTeamIds(): Promise<number[]> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const ids: number[] = [];
  for (let from = 0; ; from += 1000) {
    const page = unwrap(await supabasePublic.from("teams").select("id").eq("hidden", true).order("id").range(from, from + 999), "hidden teams");
    ids.push(...page.map((r) => r.id as number));
    if (page.length < 1000) break;
  }
  return ids;
}

/** Crest link of every team that has one, keyed by team id. Small and cached, so any component can use it. */
export async function getTeamCrests(): Promise<Record<number, string>> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  // In pages: the API returns at most 1,000 rows and there are about that many crests.
  const rows: { id: number; crest_url: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const page = unwrap(await supabasePublic.from("teams").select("id, crest_url").not("crest_url", "is", null).order("id").range(from, from + 999), "team crests");
    rows.push(...page);
    if (page.length < 1000) break;
  }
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

export type TeamBanner = { url: string; credit: string | null; sourceUrl: string | null; caption: string | null; blur?: boolean };

/** The stadium photo of a team, used as the banner on its own page and on its players' pages. */
export async function getTeamBanner(teamId: number): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const rows = unwrap(await supabasePublic.from("teams").select("stadiums(name, image_url, image_credit, image_source_url)").eq("id", teamId).limit(1), "team banner");
  const stadium = rows[0]?.stadiums as unknown as { name: string; image_url: string | null; image_credit: string | null; image_source_url: string | null } | null;
  return stadium?.image_url ? { url: stadium.image_url, credit: stadium.image_credit, sourceUrl: stadium.image_source_url, caption: stadium.name } : null;
}

/** A neutral football photo for pages about no one in particular; the same seed always gets the same one. */
export function getDefaultBanner(seed: string): TeamBanner | null {
  const list = genericBanners as TeamBanner[];
  if (list.length === 0) return null;
  if (seed === "home") return list[0];
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return list[hash % list.length];
}

/** Backdrop for a competition: its trophy or a final, otherwise a neutral photo. Never a club's ground. */
export async function getCompetitionBanner(competitionId: number, slug: string): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("competitions");
  const rows = unwrap(await supabasePublic.from("competitions").select("banner_url, banner_credit, banner_source_url").eq("id", competitionId).limit(1), "competition banner");
  const row = rows[0];
  return row?.banner_url ? { url: row.banner_url, credit: row.banner_credit, sourceUrl: row.banner_source_url, caption: null } : getDefaultBanner(slug);
}

/** A photo of the team itself (squad photo), when we hold one. */
export async function getTeamPhotoBanner(teamId: number): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("clubs");
  const rows = unwrap(await supabasePublic.from("teams").select("banner_url, banner_credit, banner_source_url").eq("id", teamId).limit(1), "team photo banner");
  const row = rows[0];
  return row?.banner_url ? { url: row.banner_url, credit: row.banner_credit, sourceUrl: row.banner_source_url, caption: null } : null;
}

/** Backdrop for a player or manager: a wide photo of the person, otherwise their portrait softly blurred. */
export async function getPersonBanner(personId: number, slug: string, portrait: { url: string; credit: string | null; sourceUrl: string | null } | null): Promise<TeamBanner | null> {
  "use cache";
  cacheLife("days");
  cacheTag("people");
  const rows = unwrap(await supabasePublic.from("people").select("banner_url, banner_credit, banner_source_url").eq("id", personId).limit(1), "person banner");
  const row = rows[0];
  if (row?.banner_url) return { url: row.banner_url, credit: row.banner_credit, sourceUrl: row.banner_source_url, caption: null };
  if (portrait) return { ...portrait, caption: null, blur: true };
  return getDefaultBanner(slug);
}
