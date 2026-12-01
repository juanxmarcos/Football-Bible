/**
 * Imports past World Cups and European Championships in full from openfootball (public domain):
 * every match with its stage, the goalscorers, group tables and how far each nation went.
 * Editions already imported in full from the results API are left alone.
 * Usage: npm run import:archive [-- --only=world-cup]
 */
import { resolveTeamNames, upsertClubs } from "./lib/clubs";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { fetchWithRetry } from "./lib/http";
import { readScore, type OpenFootballMatch } from "./lib/openfootball";
import { slugify } from "./lib/slug";

const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];
type Source = { slug: string; repo: string; file: string; years: number[]; /** Club competition spanning two years: files live in "2018-19/" folders. */ clubs?: boolean };
const twoYear = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
const SOURCES: Source[] = [
  { slug: "world-cup", repo: "worldcup.json", file: "worldcup.json", years: [1930, 1934, 1938, 1950, 1954, 1958, 1962, 1966, 1970, 1974, 1978, 1982, 1986, 1990, 1994, 1998, 2002, 2006, 2010, 2014, 2018, 2022] },
  { slug: "european-championship", repo: "euro.json", file: "euro.json", years: [1960, 1964, 1968, 1972, 1976, 1980, 1984, 1988, 1992, 1996, 2000, 2004, 2008, 2012, 2016, 2020] },
  { slug: "champions-league", repo: "football.json", file: "uefa.cl.json", years: [2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022], clubs: true },
];
/** Source names that differ from our country names. Former states without a successor are created as their own teams. */
const ALIASES: Record<string, string> = {
  "west germany": "germany", "usa": "united states", "korea republic": "south korea", "south korea": "south korea", "ir iran": "iran", "china pr": "china",
  "republic of ireland": "ireland", "côte d'ivoire": "ivory coast", "cote d'ivoire": "ivory coast", "bosnia-herzegovina": "bosnia and herzegovina", "türkiye": "turkey",
  "czechia": "czech republic", "north korea": "north korea", "korea dpr": "north korea", "dr congo": "democratic republic of the congo", "cape verde islands": "cape verde",
  "trinidad & tobago": "trinidad and tobago", "serbia & montenegro": "serbia and montenegro", "fr yugoslavia": "yugoslavia", "ussr": "soviet union", "cis": "commonwealth of independent states",
  "dutch east indies": "dutch east indies", "zaire": "zaire", "east germany": "east germany", "holland": "netherlands",
};
/** Country codes the source appends to club names, e.g. "Chelsea FC (ENG)". */
const CLUB_COUNTRIES: Record<string, string> = {
  ENG: "england", SCO: "scotland", WAL: "wales", NIR: "northern ireland", ESP: "spain", GER: "germany", ITA: "italy", FRA: "france", POR: "portugal", NED: "netherlands", BEL: "belgium",
  RUS: "russia", UKR: "ukraine", TUR: "turkey", GRE: "greece", SUI: "switzerland", AUT: "austria", CZE: "czech republic", CRO: "croatia", SRB: "serbia", ROU: "romania", BLR: "belarus",
  CYP: "cyprus", ISR: "israel", KAZ: "kazakhstan", SWE: "sweden", DEN: "denmark", NOR: "norway", POL: "poland", BUL: "bulgaria", HUN: "hungary", SVN: "slovenia", SVK: "slovakia",
  AZE: "azerbaijan", MDA: "moldova", SCT: "scotland", IRL: "ireland", FIN: "finland", ISL: "iceland", BIH: "bosnia and herzegovina", MKD: "north macedonia", ALB: "albania", MON: "monaco",
};
const CLUB_LANGUAGES = ["en", "de", "fr", "es", "it", "pt", "nl", "tr", "cs", "sk", "nb", "da", "sv", "pl", "el", "uk", "hr", "sr", "az", "hu", "ro", "ru"];
const UK = new Set(["england", "scotland", "wales", "northern-ireland"]);
const KNOCKOUT_NAMES: Record<string, string> = {
  "round of 16": "Round of 16", "quarter-finals": "Quarter-finals", "quarterfinals": "Quarter-finals", "semi-finals": "Semi-finals", "semifinals": "Semi-finals",
  "match for third place": "Third place play-off", "third place": "Third place play-off", "third place match": "Third place play-off", "third-place play-off": "Third place play-off", "match for 3rd place": "Third place play-off", "3rd place": "Third place play-off", "round of 32": "Round of 32", "eighth-finals": "Round of 16", "final round": "Final round", "first round": "First round", "second round": "Second round", "preliminary round": "Preliminary round", "third-place match": "Third place play-off", "third place play-off": "Third place play-off", "final": "Final",
};
const RANK: Record<string, number> = { "Group stage": 1, "Round of 32": 2, "Round of 16": 3, "Quarter-finals": 4, "Semi-finals": 5, "Third place play-off": 5, "Final": 6 };

type Goal = { name: string; minute?: string | number; penalty?: boolean; owngoal?: boolean };
type Match = OpenFootballMatch & { goals1?: Goal[]; goals2?: Goal[]; ground?: string };

runJob("tournament-archive", "openfootball", async () => {
  const stats: Record<string, number> = { editions: 0, matches: 0, goals: 0, new_teams: 0, skipped: 0 };
  const countries = await selectAll<{ id: number; name: string }>("countries", "id, name");
  const countryByName = new Map(countries.map((c) => [c.name.toLowerCase(), c.id]));
  const national = (await selectAll<{ id: number; kind: string; name: string; slug: string; country_id: number | null }>("teams", "id, kind, name, slug, country_id")).filter((t) => t.kind === "national");
  const teamByName = new Map(national.map((t) => [t.name.toLowerCase(), t.id]));
  const usedSlugs = new Set(national.map((t) => t.slug));

  const clubBySource = new Map<string, number>();
  /** Resolves every club named in a competition's files, country by country, creating basic pages as needed. */
  async function resolveClubs(names: string[]): Promise<void> {
    const fullCountries = await selectAll<{ id: number; slug: string; name: string; wikidata_id: string }>("countries", "id, slug, name, wikidata_id");
    const clubs = (await selectAll<{ id: number; kind: string; name: string; slug: string; country_id: number | null }>("teams", "id, kind, name, slug, country_id")).filter((t) => t.kind === "club");
    const clubSlugs = new Set(clubs.map((t) => t.slug));
    const byCode = new Map<string, string[]>();
    for (const n of names) { const code = n.match(/\(([A-Z]{3})\)$/)?.[1] ?? ""; byCode.set(code, [...(byCode.get(code) ?? []), n]); }
    for (const [code, list] of byCode) {
      const country = fullCountries.find((c) => c.name.toLowerCase() === CLUB_COUNTRIES[code]);
      const bare = (n: string) => n.replace(/\s*\([A-Z]{3}\)$/, "");
      let resolved = new Map<string, string>();
      let ids = new Map<string, number>();
      if (country) {
        const wikidataCountries = UK.has(country.slug) ? ["Q145", country.wikidata_id] : country.wikidata_id === "Q29999" ? ["Q55", "Q29999"] : [country.wikidata_id];
        ({ resolved } = await resolveTeamNames(country.slug, [...new Set(list.map(bare))], wikidataCountries, CLUB_LANGUAGES));
        const sourceNames = new Map<string, string[]>();
        for (const [name, id] of resolved) sourceNames.set(id, [...(sourceNames.get(id) ?? []), name]);
        ids = await upsertClubs([...resolved.values()], country.id, "basic", sourceNames);
      }
      for (const n of list) {
        const id = resolved.get(bare(n)) ? ids.get(resolved.get(bare(n))!) : undefined;
        if (id) { clubBySource.set(n, id); continue; }
        // Not on Wikidata under this name: reuse a club of that name, otherwise create a basic page.
        const existing = clubs.find((t) => t.name.toLowerCase() === bare(n).toLowerCase() && (!country || t.country_id === country.id));
        if (existing) { clubBySource.set(n, existing.id); continue; }
        let slug = slugify(bare(n));
        if (clubSlugs.has(slug)) slug = `${slug}-${code.toLowerCase() || "club"}`;
        clubSlugs.add(slug);
        const { data, error } = await db().from("teams").insert({ kind: "club", slug, name: bare(n), official_name: bare(n), country_id: country?.id ?? null, detail_level: "basic", source: "openfootball" }).select("id").single();
        if (error) throw new Error(`insert club ${n}: ${error.message}`);
        clubs.push({ id: data.id as number, kind: "club", name: bare(n), slug, country_id: country?.id ?? null });
        clubBySource.set(n, data.id as number);
        stats.new_teams++;
      }
    }
  }

  async function teamId(source: string): Promise<number> {
    const club = clubBySource.get(source);
    if (club) return club;
    const key = ALIASES[source.toLowerCase()] ?? source.toLowerCase();
    const known = teamByName.get(key);
    if (known) return known;
    // A nation we have no team for (usually a former state): create a basic page for it.
    const name = key.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/ And /g, " and ");
    let slug = slugify(name);
    if (usedSlugs.has(slug)) slug = `${slug}-national-team`;
    usedSlugs.add(slug);
    const { data, error } = await db().from("teams").insert({ kind: "national", slug, name, official_name: `${name} national football team`, country_id: countryByName.get(key) ?? null, detail_level: "basic", gradable: false, source: "openfootball" }).select("id").single();
    if (error) throw new Error(`insert national team ${name}: ${error.message}`);
    teamByName.set(key, data.id as number);
    stats.new_teams++;
    return data.id as number;
  }

  for (const source of SOURCES.filter((s) => !only || s.slug === only)) {
    const { data: competition } = await db().from("competitions").select("id").eq("slug", source.slug).single();
    if (!competition) continue;
    for (const year of source.years) {
      const slug = source.clubs ? twoYear(year) : String(year);
      const label = source.clubs ? `${year}/${String((year + 1) % 100).padStart(2, "0")}` : slug;
      const { data: before } = await db().from("seasons").select("id, detail_level, source, winner_team_id, runner_up_team_id").eq("competition_id", competition.id).eq("slug", slug).maybeSingle();
      if (before?.detail_level === "full" && before.source !== "openfootball") { stats.skipped++; continue; }
      let file: { matches: Match[] };
      try {
        file = (await (await fetchWithRetry(`https://raw.githubusercontent.com/openfootball/${source.repo}/master/${source.clubs ? twoYear(year) : year}/${source.file}`, {}, 2)).json()) as { matches: Match[] };
      } catch { stats.skipped++; continue; }
      if (!file.matches?.length) { stats.skipped++; continue; }
      if (source.clubs) {
        await resolveClubs([...new Set(file.matches.flatMap((m) => [m.team1, m.team2]))].filter((n) => !clubBySource.has(n)));
        // The source writes "Group A" as the round of a club match.
        for (const m of file.matches) if (!m.group && /^Group /i.test(m.round ?? "")) m.group = m.round;
      }

      const dates = file.matches.map((m) => m.date).sort();
      await upsert("seasons", [{ competition_id: competition.id, slug, label, start_year: year, end_year: Number(dates.at(-1)!.slice(0, 4)), start_date: dates[0], end_date: dates.at(-1), is_current: false,
        format: "groups_knockout", detail_level: "full", source: "openfootball" }], "competition_id,slug");
      const { data: season } = await db().from("seasons").select("id, winner_team_id, runner_up_team_id").eq("competition_id", competition.id).eq("slug", slug).single();
      const seasonId = season!.id as number;

      // Stage of each match: its group if it has one, otherwise the round name (matchday labels are not stages).
      const stageNameOf = (m: Match) => m.group ?? (/^matchday/i.test(m.round ?? "") ? null : KNOCKOUT_NAMES[(m.round ?? "").toLowerCase()] ?? m.round ?? null);
      const stageInfo = new Map<string, { kind: string; first: string }>();
      for (const m of file.matches) {
        const name = stageNameOf(m);
        if (!name) continue;
        const info = stageInfo.get(name);
        if (!info) stageInfo.set(name, { kind: m.group ? "group" : "knockout", first: m.date });
        else if (m.date < info.first) info.first = m.date;
      }
      const ordered = [...stageInfo].sort(([, a], [, b]) => (a.kind === b.kind ? a.first.localeCompare(b.first) : a.kind === "group" ? -1 : 1));
      await upsert("stages", ordered.map(([name, info], i) => ({ season_id: seasonId, slug: slugify(name), name, kind: info.kind, sort_order: i + 1 })), "season_id,slug");
      const { data: stageRows } = await db().from("stages").select("id, slug").eq("season_id", seasonId);
      const stageId = (name: string | null) => (name ? (stageRows ?? []).find((s) => s.slug === slugify(name))?.id ?? null : null);

      // Matches.
      const prepared: { m: Match; key: string; home: number; away: number; stage: string | null; hs: number | null; as: number | null }[] = [];
      for (const m of file.matches) {
        const score = readScore(m);
        const final = score.et ?? score.ft;
        prepared.push({ m, key: `${source.slug}/${year}/${m.date}/${slugify(m.team1)}-${slugify(m.team2)}`, home: await teamId(m.team1), away: await teamId(m.team2), stage: stageNameOf(m), hs: final?.[0] ?? null, as: final?.[1] ?? null });
      }
      await db().from("matches").delete().eq("season_id", seasonId).neq("source", "openfootball");
      stats.matches += await upsert("matches", prepared.map(({ m, key, home, away, stage, hs, as }) => {
        const score = readScore(m);
        return {
          season_id: seasonId, stage_id: stageId(stage), round: stage ?? m.round ?? null, match_date: m.date, home_team_id: home, away_team_id: away, status: hs !== null ? "finished" : "scheduled",
          home_score: hs, away_score: as, home_score_ht: score.ht?.[0] ?? null, away_score_ht: score.ht?.[1] ?? null, home_score_et: score.et?.[0] ?? null, away_score_et: score.et?.[1] ?? null,
          home_pens: score.p?.[0] ?? null, away_pens: score.p?.[1] ?? null, venue: m.ground ?? null, source: "openfootball", source_key: key,
        };
      }), "source,source_key");

      // Goals, attached to their matches.
      const { data: stored } = await db().from("matches").select("id, source_key").eq("season_id", seasonId).limit(1000);
      const matchId = new Map((stored ?? []).map((r) => [r.source_key as string, r.id as number]));
      const goalRows = prepared.flatMap(({ m, key, home, away }) => {
        const id = matchId.get(key);
        if (!id) return [];
        const rows = (goals: Goal[] | undefined, team: number) => (goals ?? []).map((g) => {
          const [minute, added] = String(g.minute ?? "").split("+").map((x) => (x === "" || Number.isNaN(Number(x)) ? null : Number(x)));
          return { match_id: id, team_id: team, player_name: g.name, minute, added_minute: added ?? null, kind: g.owngoal ? "own_goal" : g.penalty ? "penalty" : "goal" };
        });
        return [...rows(m.goals1, home), ...rows(m.goals2, away)];
      });
      if (matchId.size > 0) await db().from("match_goals").delete().in("match_id", [...matchId.values()]);
      for (let i = 0; i < goalRows.length; i += 500) {
        const { error } = await db().from("match_goals").insert(goalRows.slice(i, i + 500));
        if (error) throw new Error(`match_goals: ${error.message}`);
      }
      stats.goals += goalRows.length;

      // Group tables: two points for a win until 1994, three since.
      const winPoints = year >= 1994 ? 3 : 2;
      const tableRows: Record<string, unknown>[] = [];
      for (const [name, info] of ordered.filter(([, i]) => i.kind === "group")) {
        const rows = new Map<number, { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }>();
        const row = (id: number) => rows.get(id) ?? rows.set(id, { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }).get(id)!;
        void info;
        for (const p of prepared.filter((x) => x.stage === name && x.hs !== null)) {
          const [h, a] = [row(p.home), row(p.away)];
          h.played++; a.played++; h.gf += p.hs!; h.ga += p.as!; a.gf += p.as!; a.ga += p.hs!;
          if (p.hs! > p.as!) { h.won++; a.lost++; h.points += winPoints; } else if (p.hs! < p.as!) { a.won++; h.lost++; a.points += winPoints; } else { h.drawn++; a.drawn++; h.points++; a.points++; }
        }
        [...rows].sort(([, x], [, y]) => y.points - x.points || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf).forEach(([id, r], i) => tableRows.push({
          season_id: seasonId, stage_id: stageId(name), team_id: id, position: i + 1, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, goals_for: r.gf, goals_against: r.ga, points: r.points, source: "computed",
        }));
      }
      await db().from("standings").delete().eq("season_id", seasonId);
      if (tableRows.length > 0) {
        const { error } = await db().from("standings").insert(tableRows);
        if (error) throw new Error(`standings: ${error.message}`);
      }

      // How far each nation went.
      const decided = (stage: string) => {
        const p = prepared.filter((x) => x.stage === stage && x.hs !== null).at(-1);
        if (!p) return null;
        const pens = readScore(p.m).p;
        const homeWon = p.hs! > p.as! || (p.hs === p.as && pens ? pens[0] > pens[1] : false);
        return homeWon ? { winner: p.home, loser: p.away } : p.hs! < p.as! || pens ? { winner: p.away, loser: p.home } : null;
      };
      const final = decided("Final");
      const third = decided("Third place play-off");
      const reached = new Map<number, string>();
      for (const p of prepared) {
        const label = p.stage === null || stageInfo.get(p.stage)?.kind === "group" ? "Group stage" : p.stage;
        for (const id of [p.home, p.away]) if ((RANK[label] ?? 2) >= (RANK[reached.get(id) ?? ""] ?? 0)) reached.set(id, label);
      }
      const result = (id: number, stage: string) => final?.winner === id ? "Winner" : final?.loser === id ? "Runner-up" : third?.winner === id ? "Third place" : third?.loser === id ? "Fourth place" : stage === "Third place play-off" ? "Semi-finals" : stage;
      await db().from("season_teams").delete().eq("season_id", seasonId);
      await upsert("season_teams", [...reached].map(([id, stage]) => ({ season_id: seasonId, team_id: id, stage_reached: result(id, stage) })), "season_id,team_id");
      // Keep a winner already recorded (some early editions had no single final); fill what is missing.
      const patch = { ...(final && !season!.winner_team_id ? { winner_team_id: final.winner } : {}), ...(final && !season!.runner_up_team_id ? { runner_up_team_id: final.loser } : {}), ...(third ? { third_team_id: third.winner } : {}) };
      if (Object.keys(patch).length > 0) await db().from("seasons").update(patch).eq("id", seasonId);
      stats.editions++;
      console.log(`archive: ${source.slug} ${year} done (${prepared.length} matches, ${goalRows.length} goals)`);
    }
  }
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});
