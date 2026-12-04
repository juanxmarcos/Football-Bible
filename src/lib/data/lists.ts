import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { getEntityGrades, type EntityType } from "./grades";
import { localizeTeams, resolveSlug, unwrap, type TeamRef } from "./shared";

export type ListEntry = { id: number; name: string; slug: string; photo: string | null; grade: number | null; kind: "club" | "national" | null };

/** A reader's list can hold this many. */
export const LIST_MAX = 10;

/**
 * The entities behind a reader's list, in the order given. A name that has moved to a new address is followed
 * there; one that matches nothing is left out and counted, so the page can say so; repeats are dropped.
 */
export async function getListEntries(locale: Locale, type: EntityType, slugs: string[]): Promise<{ entries: ListEntry[]; missing: number }> {
  "use cache";
  cacheLife("hours");
  cacheTag("grades");

  const wanted = [...new Set(slugs)].slice(0, LIST_MAX);
  const found: (Omit<ListEntry, "grade"> | null)[] = [];
  if (type === "player" || type === "manager") {
    const rows = unwrap(await supabasePublic.from("people").select("id, slug, name, photo_url").in("slug", wanted).eq(type === "player" ? "is_player" : "is_manager", true), "list people");
    const bySlug = new Map(rows.map((r) => [r.slug as string, r]));
    // An old address (two records merged, a name corrected) still leads to the same person.
    const lost = wanted.filter((slug) => !bySlug.has(slug));
    if (lost.length > 0) {
      const moved = unwrap(await supabasePublic.from("slug_redirects").select("old_slug, new_slug").in("entity_type", [type, "person"]).in("old_slug", lost), "list redirects") as { old_slug: string; new_slug: string }[];
      const targets = moved.length === 0 ? [] : unwrap(await supabasePublic.from("people").select("id, slug, name, photo_url").in("slug", moved.map((m) => m.new_slug)).eq(type === "player" ? "is_player" : "is_manager", true), "list moved people");
      for (const m of moved) { const person = targets.find((r) => r.slug === m.new_slug); if (person) bySlug.set(m.old_slug, person); }
    }
    for (const slug of wanted) {
      const r = bySlug.get(slug);
      found.push(r ? { id: r.id, name: r.name, slug: r.slug, photo: r.photo_url, kind: null } : null);
    }
  } else {
    const kind = type === "club" ? "club" : "national";
    const ids = await Promise.all(wanted.map((slug) => resolveSlug("team", "teams", slug, locale, kind)));
    const present = ids.filter((id): id is number => id !== null);
    const rows = present.length ? unwrap(await supabasePublic.from("teams").select("id, slug, name, kind").in("id", present), "list teams") as TeamRef[] : [];
    await localizeTeams(rows, locale);
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of ids) {
      const r = id === null ? undefined : byId.get(id);
      found.push(r ? { id: r.id, name: r.name, slug: r.slug, photo: null, kind: r.kind } : null);
    }
  }
  const entries = found.filter((e): e is Omit<ListEntry, "grade"> => e !== null).filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i);
  const grades = await Promise.all(entries.map((e) => getEntityGrades(locale, type, e.id)));
  return { entries: entries.map((e, i) => ({ ...e, grade: grades[i]?.overall?.value ?? null })), missing: found.filter((e) => e === null).length };
}
