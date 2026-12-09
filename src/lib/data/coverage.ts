import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { supabasePublic } from "@/lib/supabase/public";
import { getTranslations, unwrap } from "./shared";

export type CoverageRow = { /** The competition's own key, the same in every language. */ key: string; slug: string; name: string; kind: string; seasons: number; /** Seasons by what we hold: every match, some matches, only the winner, nothing. */ fullSeasons: number; partialSeasons: number; winnersOnly: number; noData: number; /** Seasons the organiser's roll confirms had no champion. */ notAwarded: number; /** Matches with goalscorers on record, and the years they span. */ scorerMatches: number; scorerFirst: number | null; scorerLast: number | null; firstYear: number | null; lastYear: number | null; firstFull: number | null; lastFull: number | null; matches: number; verified: number };

/** What we hold for each competition: seasons known, seasons with every match, and editions verified. */
export async function getCoverage(locale: Locale): Promise<{ rows: CoverageRow[]; totals: { matches: number; clubs: number; people: number } }> {
  "use cache";
  cacheLife("days");
  cacheTag("competitions");
  // The summary scans every match, so it gets eight seconds and no more. If the database is too busy, the page
  // is built from the season records alone (cheap to read) and shown without match counts until the next refresh.
  const [summaryResult, competitions, clubs, people] = await Promise.all([
    supabasePublic.rpc("coverage_tiers_v2").abortSignal(AbortSignal.timeout(8000)),
    supabasePublic.from("competitions").select("id, slug, name, kind, sort_order").eq("hidden", false).order("sort_order"),
    supabasePublic.from("teams").select("id", { count: "exact", head: true }).eq("kind", "club").eq("hidden", false),
    supabasePublic.from("people").select("id", { count: "exact", head: true }),
  ]);
  type Summary = { competition_id: number; seasons: number; full_results: number; partial_results: number; winners_only: number; no_data: number; not_awarded: number; scorer_matches: number; scorer_first: number | null; scorer_last: number | null; first_year: number | null; last_year: number | null; first_full: number | null; last_full: number | null; matches: number; verified: number };
  let summaryRows = summaryResult.error ? null : (summaryResult.data as Summary[]);
  if (!summaryRows) {
    cacheLife("minutes");
    const seasons: { competition_id: number; start_year: number; detail_level: string; verified_at: string | null; winner_team_id: number | null; is_current: boolean }[] = [];
    for (let from = 0; ; from += 1000) {
      const page = unwrap(await supabasePublic.from("seasons").select("competition_id, start_year, detail_level, verified_at, winner_team_id, is_current").order("id").range(from, from + 999), "coverage seasons");
      seasons.push(...page);
      if (page.length < 1000) break;
    }
    const by = new Map<number, Summary>();
    // Without match counts, a season marked full is taken as full and the rest by whether a winner is on record.
    for (const x of seasons.filter((y) => !y.is_current)) {
      const row = by.get(x.competition_id) ?? { competition_id: x.competition_id, seasons: 0, full_results: 0, partial_results: 0, winners_only: 0, no_data: 0, not_awarded: 0, scorer_matches: 0, scorer_first: null, scorer_last: null, first_year: null, last_year: null, first_full: null, last_full: null, matches: 0, verified: 0 };
      row.seasons++;
      row.first_year = Math.min(row.first_year ?? x.start_year, x.start_year); row.last_year = Math.max(row.last_year ?? x.start_year, x.start_year);
      if (x.verified_at) row.verified++;
      if (x.detail_level === "full") { row.full_results++; row.first_full = Math.min(row.first_full ?? x.start_year, x.start_year); row.last_full = Math.max(row.last_full ?? x.start_year, x.start_year); }
      else if (x.winner_team_id) row.winners_only++; else if (!x.verified_at) row.no_data++;
      if (x.verified_at && !x.winner_team_id) row.not_awarded++;
      by.set(x.competition_id, row);
    }
    summaryRows = [...by.values()];
  }
  const stats = new Map(summaryRows.map((r) => [r.competition_id, r]));
  const comps = unwrap(competitions, "coverage competitions");
  const tr = await getTranslations("competition", comps.map((c) => c.id), locale);
  const rows = comps.filter((c) => stats.has(c.id)).map((c) => {
    const s = stats.get(c.id)!;
    return { key: c.slug as string, slug: tr.get(c.id)?.slug ?? c.slug, name: tr.get(c.id)?.name ?? c.name, kind: c.kind as string, seasons: s.seasons, fullSeasons: s.full_results, partialSeasons: s.partial_results, winnersOnly: s.winners_only, noData: s.no_data, notAwarded: s.not_awarded, scorerMatches: Number(s.scorer_matches), scorerFirst: s.scorer_first, scorerLast: s.scorer_last, firstYear: s.first_year, lastYear: s.last_year, firstFull: s.first_full, lastFull: s.last_full, matches: Number(s.matches), verified: s.verified };
  });
  return { rows, totals: { matches: rows.reduce((a, r) => a + r.matches, 0), clubs: clubs.count ?? 0, people: people.count ?? 0 } };
}
