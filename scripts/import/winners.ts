/**
 * Imports every season of each league from Wikidata (CC0) with its champion, so competitions list
 * all editions. Seasons that already have full results keep the champion computed from them.
 * Usage: npm run import:winners [-- --league=serie-a]
 */
import { HISTORIC_LEAGUES, LEAGUES, seasonSlug } from "./config";
import { upsertClubs } from "./lib/clubs";
import { db, runJob, upsert } from "./lib/db";
import { qid, sparql } from "./lib/wikidata";

const only = process.argv.find((a) => a.startsWith("--league="))?.split("=")[1];

runJob("winners", "wikidata", async () => {
  const stats: Record<string, number> = {};
  // Leagues whose matches come from the results API still need their roll of honour from Wikidata.
  const MORE: { slug: string; wikidata: string; calendarYear?: boolean }[] = [
    { slug: "primeira-liga", wikidata: "Q182994" }, { slug: "eredivisie", wikidata: "Q167541" }, { slug: "brasileirao", wikidata: "Q206813", calendarYear: true },
  ];
  const sources: { slug: string; wikidata: string; untilYear?: number; calendarYear?: boolean }[] = [...LEAGUES, ...HISTORIC_LEAGUES, ...MORE];
  for (const league of sources.filter((l) => !only || l.slug === only)) {
    const { data: competition } = await db().from("competitions").select("id, country_id").eq("slug", league.slug).single();
    const rows = await sparql(`
      SELECT ?season ?label ?start ?winner WHERE {
        ?season wdt:P3450 wd:${league.wikidata} ; rdfs:label ?label FILTER (lang(?label) = "en")
        OPTIONAL { ?season wdt:P580 ?start }
        OPTIONAL { ?season wdt:P1346 ?winner . ?winner wdt:P31/wdt:P279* wd:Q476028 }
      }`);

    // One entry per season start year.
    const byYear = new Map<number, { label: string; wikidata: string; winner?: string }>();
    for (const row of rows) {
      const fromLabel = row.label.match(/(1[89]\d\d|20\d\d)/);
      const year = fromLabel ? Number(fromLabel[1]) : row.start ? Number(row.start.slice(0, 4)) : NaN;
      if (!Number.isInteger(year) || (league.untilYear !== undefined && year > league.untilYear)) continue;
      const current = byYear.get(year);
      if (!current || (!current.winner && row.winner)) {
        byYear.set(year, { label: row.label, wikidata: qid(row.season), winner: row.winner ? qid(row.winner) : undefined });
      }
    }

    const winnerIds = [...new Set([...byYear.values()].map((s) => s.winner).filter((w): w is string => Boolean(w)))];
    const teamIdByQid = await upsertClubs(winnerIds, competition!.country_id);

    const { data: existing } = await db().from("seasons").select("id, slug, winner_team_id, wikidata_id").eq("competition_id", competition!.id);
    const existingBySlug = new Map((existing ?? []).map((s) => [s.slug as string, s]));

    const inserts: Record<string, unknown>[] = [];
    let filled = 0;
    for (const [year, season] of byYear) {
      const slug = league.calendarYear ? String(year) : seasonSlug(year);
      const winnerTeamId = season.winner ? teamIdByQid.get(season.winner) ?? null : null;
      const before = existingBySlug.get(slug);
      if (!before) {
        inserts.push({
          competition_id: competition!.id, slug, label: league.calendarYear ? String(year) : `${year}/${String((year + 1) % 100).padStart(2, "0")}`,
          start_year: year, end_year: league.calendarYear ? year : year + 1, is_current: false, format: "league", detail_level: "summary",
          winner_team_id: winnerTeamId, wikidata_id: season.wikidata, source: "wikidata",
        });
      } else {
        const patch: Record<string, unknown> = {};
        if (!before.wikidata_id) patch.wikidata_id = season.wikidata;
        if (!before.winner_team_id && winnerTeamId) { patch.winner_team_id = winnerTeamId; filled++; }
        if (Object.keys(patch).length > 0) await db().from("seasons").update(patch).eq("id", before.id);
      }
    }
    await upsert("seasons", inserts, "competition_id,slug");
    stats[`${league.slug}_seasons_added`] = (stats[`${league.slug}_seasons_added`] ?? 0) + inserts.length;
    stats[`${league.slug}_winners_filled`] = (stats[`${league.slug}_winners_filled`] ?? 0) + filled;
  }
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
