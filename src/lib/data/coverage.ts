import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { getTranslations, unwrap } from "./shared";

export type CoverageRow = { slug: string; name: string; kind: string; seasons: number; fullSeasons: number; firstFull: number | null; lastFull: number | null; matches: number; verified: number };

/** What we hold for each competition: seasons known, seasons with every match, and editions verified. */
export async function getCoverage(locale: Locale): Promise<{ rows: CoverageRow[]; totals: { matches: number; clubs: number; people: number } }> {
  "use cache";
  cacheLife("days");
  cacheTag("competitions");
  // The summary scans every match. If the database is too busy to answer, the page is built from the season
  // records alone (no match counts) rather than failing the whole build; the next refresh fills it in.
  const [summaryResult, competitions, clubs, people] = await Promise.all([
    supabasePublic.rpc("coverage_summary"),
    supabasePublic.from("competitions").select("id, slug, name, kind, sort_order").order("sort_order"),
    supabasePublic.from("teams").select("id", { count: "exact", head: true }).eq("kind", "club"),
    supabasePublic.from("people").select("id", { count: "exact", head: true }),
  ]);
  const summary = summaryResult.error ? { data: [] as unknown[], error: null } : summaryResult;
  if (summaryResult.error) cacheLife("minutes");
  const stats = new Map((unwrap(summary, "coverage") as { competition_id: number; seasons: number; full_seasons: number; first_full: number | null; last_full: number | null; matches: number; verified: number }[]).map((r) => [r.competition_id, r]));
  const comps = unwrap(competitions, "coverage competitions");
  const tr = await getTranslations("competition", comps.map((c) => c.id), locale);
  const rows = comps.filter((c) => stats.has(c.id)).map((c) => {
    const s = stats.get(c.id)!;
    return { slug: tr.get(c.id)?.slug ?? c.slug, name: tr.get(c.id)?.name ?? c.name, kind: c.kind as string, seasons: s.seasons, fullSeasons: s.full_seasons, firstFull: s.first_full, lastFull: s.last_full, matches: Number(s.matches), verified: s.verified };
  });
  return { rows, totals: { matches: rows.reduce((a, r) => a + r.matches, 0), clubs: clubs.count ?? 0, people: people.count ?? 0 } };
}
