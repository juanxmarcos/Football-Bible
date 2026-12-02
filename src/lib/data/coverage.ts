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
  // The summary scans every match, so it gets eight seconds and no more. If the database is too busy, the page
  // is built from the season records alone (cheap to read) and shown without match counts until the next refresh.
  const [summaryResult, competitions, clubs, people] = await Promise.all([
    supabasePublic.rpc("coverage_summary").abortSignal(AbortSignal.timeout(8000)),
    supabasePublic.from("competitions").select("id, slug, name, kind, sort_order").order("sort_order"),
    supabasePublic.from("teams").select("id", { count: "exact", head: true }).eq("kind", "club"),
    supabasePublic.from("people").select("id", { count: "exact", head: true }),
  ]);
  type Summary = { competition_id: number; seasons: number; full_seasons: number; first_full: number | null; last_full: number | null; matches: number; verified: number };
  let summaryRows = summaryResult.error ? null : (summaryResult.data as Summary[]);
  if (!summaryRows) {
    cacheLife("minutes");
    const seasons: { competition_id: number; start_year: number; detail_level: string; verified_at: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
      const page = unwrap(await supabasePublic.from("seasons").select("competition_id, start_year, detail_level, verified_at").order("id").range(from, from + 999), "coverage seasons");
      seasons.push(...page);
      if (page.length < 1000) break;
    }
    const by = new Map<number, Summary>();
    for (const x of seasons) {
      const row = by.get(x.competition_id) ?? { competition_id: x.competition_id, seasons: 0, full_seasons: 0, first_full: null, last_full: null, matches: 0, verified: 0 };
      row.seasons++;
      if (x.verified_at) row.verified++;
      if (x.detail_level === "full") { row.full_seasons++; row.first_full = Math.min(row.first_full ?? x.start_year, x.start_year); row.last_full = Math.max(row.last_full ?? x.start_year, x.start_year); }
      by.set(x.competition_id, row);
    }
    summaryRows = [...by.values()];
  }
  const stats = new Map(summaryRows.map((r) => [r.competition_id, r]));
  const comps = unwrap(competitions, "coverage competitions");
  const tr = await getTranslations("competition", comps.map((c) => c.id), locale);
  const rows = comps.filter((c) => stats.has(c.id)).map((c) => {
    const s = stats.get(c.id)!;
    return { slug: tr.get(c.id)?.slug ?? c.slug, name: tr.get(c.id)?.name ?? c.name, kind: c.kind as string, seasons: s.seasons, fullSeasons: s.full_seasons, firstFull: s.first_full, lastFull: s.last_full, matches: Number(s.matches), verified: s.verified };
  });
  return { rows, totals: { matches: rows.reduce((a, r) => a + r.matches, 0), clubs: clubs.count ?? 0, people: people.count ?? 0 } };
}
