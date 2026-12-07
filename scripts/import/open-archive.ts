/**
 * Fills in history from open datasets published on GitHub:
 *  - international tournaments (Copa América, Euros, Confederations Cup, Africa Cup of Nations, Gold Cup,
 *    Asian Cup): every match and goalscorer, from martj42/international_results (CC0)
 *  - Champions League 2000/01-2010/11, FA Cup and League Cup from 2000/01, and the five big leagues from
 *    2000/01 up to where our fuller sources begin: match results from jalapic/engsoccerdata
 * Seasons already held in full from another source are left alone. Safe to run again.
 * Usage: npm run import:open-archive [-- --only=international|champions|cups|leagues] [--from=1800]
 */
import { resolveTeamNames, upsertClubs } from "./lib/clubs";
import { db, runJob, selectAll, upsert } from "./lib/db";
import { fetchWithRetry } from "./lib/http";
import { slugify } from "./lib/slug";

const SOURCE = "open-archive";
const RAW = "https://raw.githubusercontent.com";
const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];
/** Limit a run to one edition, by its slug (with --only): --edition=2024 */
const EDITION = process.argv.find((a) => a.startsWith("--edition="))?.split("=")[1];
const FROM = Number(process.argv.find((a) => a.startsWith("--from="))?.split("=")[1] ?? 1800);
const twoYear = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
const twoYearLabel = (year: number) => `${year}/${String((year + 1) % 100).padStart(2, "0")}`;

type Pair = [number, number];
type Goal = { home: boolean; name: string; minute: number | null; kind: "goal" | "penalty" | "own_goal" };
type M = { date: string; home: string; away: string; score: Pair | null; ht?: Pair; et?: Pair; pens?: Pair; stage: string | null; kind: "group" | "knockout" | null; goals?: Goal[]; venue?: string | null };
type Edition = { competition: string; slug: string; label: string; startYear: number; endYear: number; format: "league" | "knockout" | "groups_knockout"; matches: M[]; /** Points for a win in tables (2 in older seasons). */ winPoints?: number };

/** Minimal CSV reader (quoted fields, commas inside quotes). */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "", row: string[] = [], quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.filter((r) => r.length >= header.length - 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}
const csv = async (path: string) => parseCsv(await (await fetchWithRetry(`${RAW}/${path}`)).text());
const num = (v: string | undefined) => (v === undefined || v === "" || v === "NA" || Number.isNaN(Number(v)) ? null : Number(v));
const pair = (v: string | undefined): Pair | undefined => { const m = (v ?? "").match(/^(\d+)\s*-\s*(\d+)$/); return m ? [Number(m[1]), Number(m[2])] : undefined; };

/** Names the international dataset uses that differ from ours. */
const NATION_ALIASES: Record<string, string> = {
  "dr congo": "democratic republic of the congo", "republic of ireland": "ireland", "china pr": "china", "cape verde islands": "cape verde", "usa": "united states",
  "côte d'ivoire": "ivory coast", "türkiye": "turkey", "czechia": "czech republic", "korea republic": "south korea", "korea dpr": "north korea", "swaziland": "eswatini",
  "macedonia": "north macedonia", "congo": "republic of the congo", "gambia": "the gambia", "bahamas": "the bahamas", "são tomé and príncipe": "sao tome and principe", "curacao": "curaçao",
  "united states virgin islands": "u.s. virgin islands", "saint kitts and nevis": "saint kitts and nevis", "timor-leste": "timor-leste", "east timor": "timor-leste", "burma": "myanmar",
  "german dr": "east germany", "ussr": "soviet union", "zaïre": "zaire", "serbia and montenegro": "serbia and montenegro", "yugoslavia": "yugoslavia", "czechoslovakia": "czechoslovakia",
};
const CLUB_COUNTRIES: Record<string, string> = {
  ENG: "england", SCO: "scotland", WAL: "wales", NIR: "northern ireland", ESP: "spain", GER: "germany", ITA: "italy", FRA: "france", POR: "portugal", NED: "netherlands", BEL: "belgium",
  RUS: "russia", UKR: "ukraine", TUR: "turkey", GRE: "greece", SUI: "switzerland", AUT: "austria", CZE: "czech republic", CRO: "croatia", SRB: "serbia", ROU: "romania", ROM: "romania", BLR: "belarus",
  CYP: "cyprus", ISR: "israel", KAZ: "kazakhstan", SWE: "sweden", DEN: "denmark", NOR: "norway", POL: "poland", BUL: "bulgaria", HUN: "hungary", SVN: "slovenia", SVK: "slovakia", SLO: "slovenia",
  AZE: "azerbaijan", MDA: "moldova", IRL: "ireland", FIN: "finland", ISL: "iceland", BIH: "bosnia and herzegovina", MKD: "north macedonia", ALB: "albania", MON: "monaco", SCG: "serbia",
  USA: "united states", YUG: "serbia", LVA: "latvia", LTU: "lithuania", EST: "estonia", GEO: "georgia", ARM: "armenia", LUX: "luxembourg", MLT: "malta", MNE: "montenegro", KOS: "kosovo",
};
const CLUB_LANGUAGES = ["en", "de", "fr", "es", "it", "pt", "nl", "tr", "cs", "sk", "nb", "da", "sv", "pl", "el", "uk", "hr", "sr", "az", "hu", "ro", "ru"];
const UK = new Set(["england", "scotland", "wales", "northern-ireland"]);
// The 1937 Copa América kicked off on 27 December 1936.
const EDITION_SLUGS: Record<string, string> = { "copa-america:1959-03": "1959-argentina", "copa-america:1959-12": "1959-ecuador", "copa-america:1936-12": "1937" };
const EDITION_LABELS: Record<string, string> = { "1959-argentina": "1959 (Argentina)", "1959-ecuador": "1959 (Ecuador)" };
/** A club name without accents or the usual prefixes and suffixes, so "Fulham FC" and "Fulham" compare equal. */
const plainName = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\b(fc|cf|afc|sc|ac|cd|ud|as|ssc|sv|fk|pfc|club|calcio|football|de)\b/g, " ").replace(/\s+/g, " ").trim();

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const TXT_STAGES: Record<string, string> = { quarterfinals: "Quarter-finals", semifinals: "Semi-finals", playoffs: "Knockout play-offs", "knockout round play-offs": "Knockout play-offs", "round 1": "First round", "round 2": "Second round", "round 3": "Third round", "round 4": "Fourth round", "round 5": "Fifth round" };

/**
 * Reads openfootball's plain-text fixtures ("Football.TXT"): "▪ Stage" headings, date lines, then either
 * "Home v Away 2-1 (1-0)" or "Home 2-1 (1-0) Away". Extra time and shoot-outs read "4-1 pen. 1-1 a.e.t. (1-1, 0-1)".
 */
function parseFootballTxt(text: string, startYear: number, code: string | null): M[] {
  const out: M[] = [];
  let stage: string | null = null, kind: "group" | "knockout" | null = null, year = startYear, month = 0, date = "";
  const SCORE = /(?:(\d+)-(\d+)\s+pen\.?\s+)?(\d+)-(\d+)(\s+a\.e\.t\.)?(?:\s+\(([\d\-, ]+)\))?/;
  const team = (name: string) => { const n = name.trim().replace(/\s+/g, " "); return /\([A-Z]{3}\)$/.test(n) || !code ? n : `${n} (${code})`; };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim() || /^\s*[#=]/.test(line)) continue;
    const heading = line.match(/^\s*[▪»]\s*(.+)$/);
    if (heading) {
      const name = heading[1].trim().replace(/^Gruppe /, "Group ");
      stage = TXT_STAGES[name.toLowerCase()] ?? name;
      kind = /^Group |^League (phase|stage)/i.test(stage) ? "group" : "knockout";
      continue;
    }
    const day = line.match(/^\s*\[?(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?,?\s+([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\]?\s*$/);
    if (day) {
      const m = MONTHS[day[1].toLowerCase()];
      if (day[3]) year = Number(day[3]); else if (month && m < month - 5) year++;
      month = m;
      date = `${year}-${String(m).padStart(2, "0")}-${day[2].padStart(2, "0")}`;
      continue;
    }
    if (!date) continue;
    const body = line.trim().replace(/^\d{1,2}[:.]\d{2}\s+/, "");
    const score = body.match(SCORE);
    let home: string, away: string;
    if (/\s+v\s+/.test(body)) {
      const [h, rest] = body.split(/\s+v\s+/);
      home = h; away = score ? rest.slice(0, rest.indexOf(score[0])) : rest;
    } else if (score) {
      home = body.slice(0, body.indexOf(score[0])); away = body.slice(body.indexOf(score[0]) + score[0].length);
    } else continue;
    home = home.replace(/\s{2,}.*$/, "").trim(); away = away.replace(/\s{2,}.*$/, "").replace(/\s+\[.*$/, "").trim();
    if (!home || !away) continue;
    const m: M = { date, home: team(home), away: team(away), score: null, stage, kind };
    if (score) {
      const main: Pair = [Number(score[3]), Number(score[4])];
      const inner = (score[6] ?? "").split(",").map((x) => pair(x.trim())).filter((x): x is Pair => Boolean(x));
      if (score[5] || score[1]) { m.score = inner[0] ?? main; m.et = main; m.ht = inner[1]; } else { m.score = main; m.ht = inner[0]; }
      if (score[1]) m.pens = [Number(score[1]), Number(score[2])];
    }
    out.push(m);
  }
  return out;
}

runJob("open-archive", "github-datasets", async () => {
  const stats: Record<string, number> = { editions: 0, matches: 0, goals: 0, new_teams: 0, skipped: 0 };
  const created: string[] = [];
  const countries = await selectAll<{ id: number; slug: string; name: string; wikidata_id: string }>("countries", "id, slug, name, wikidata_id");
  const teams = await selectAll<{ id: number; kind: string; name: string; slug: string; country_id: number | null }>("teams", "id, kind, name, slug, country_id");
  const slugs = new Set(teams.map((t) => t.slug));
  const nationByName = new Map(teams.filter((t) => t.kind === "national").map((t) => [t.name.toLowerCase(), t.id]));
  const clubBySource = new Map<string, number>();

  async function nation(source: string): Promise<number> {
    const key = NATION_ALIASES[source.toLowerCase()] ?? source.toLowerCase();
    const known = nationByName.get(key);
    if (known) return known;
    const name = source;
    let slug = slugify(name);
    if (slugs.has(slug)) slug = `${slug}-national-team`;
    slugs.add(slug);
    const { data, error } = await db().from("teams").insert({ kind: "national", slug, name, official_name: `${name} national football team`, country_id: countries.find((c) => c.name.toLowerCase() === key)?.id ?? null, detail_level: "basic", gradable: false, source: SOURCE }).select("id").single();
    if (error) throw new Error(`insert national team ${name}: ${error.message}`);
    nationByName.set(key, data.id as number);
    stats.new_teams++; created.push(name);
    return data.id as number;
  }

  /** Resolves "Club name (ENG)" style names country by country; clubs we cannot place get a basic page. */
  async function resolveClubs(names: string[]): Promise<void> {
    const todo = names.filter((n) => !clubBySource.has(n));
    const byCode = new Map<string, string[]>();
    for (const n of todo) { const code = n.match(/\(([A-Z]{3})\)$/)?.[1] ?? ""; byCode.set(code, [...(byCode.get(code) ?? []), n]); }
    const bare = (n: string) => n.replace(/\s*\([A-Z]{3}\)$/, "");
    for (const [code, list] of byCode) {
      const country = countries.find((c) => c.name.toLowerCase() === CLUB_COUNTRIES[code]);
      let resolved = new Map<string, string>();
      let ids = new Map<string, number>();
      if (country) {
        const wikidataCountries = UK.has(country.slug) ? ["Q145", country.wikidata_id] : country.wikidata_id === "Q29999" ? ["Q55", "Q29999"] : [country.wikidata_id];
        ({ resolved } = await resolveTeamNames(country.slug, [...new Set(list.map(bare))], wikidataCountries, CLUB_LANGUAGES));
        const sourceNames = new Map<string, string[]>();
        for (const [name, id] of resolved) sourceNames.set(id, [...(sourceNames.get(id) ?? []), name]);
        // If Wikidata's version of a club clashes with a page we already hold, fall back to matching by name below.
        try { ids = await upsertClubs([...resolved.values()], country.id, "basic", sourceNames); } catch { resolved = new Map(); }
      }
      for (const n of list) {
        const id = resolved.get(bare(n)) ? ids.get(resolved.get(bare(n))!) : undefined;
        if (id) { clubBySource.set(n, id); continue; }
        const existing = teams.find((t) => t.kind === "club" && plainName(t.name) === plainName(bare(n)) && (!country || t.country_id === country.id));
        if (existing) { clubBySource.set(n, existing.id); continue; }
        let slug = slugify(bare(n));
        // A club of that exact slug may have been created moments ago by the Wikidata lookup: it is the same club.
        const { data: same } = await db().from("teams").select("id").eq("kind", "club").eq("slug", slug).maybeSingle();
        if (same) { clubBySource.set(n, same.id as number); continue; }
        if (slugs.has(slug)) slug = `${slug}-${code.toLowerCase() || "club"}`;
        if (slugs.has(slug)) slug = `${slug}-${Date.now() % 100000}`;
        slugs.add(slug);
        const { data, error } = await db().from("teams").insert({ kind: "club", slug, name: bare(n), official_name: bare(n), country_id: country?.id ?? null, detail_level: "basic", source: SOURCE }).select("id").single();
        if (error) throw new Error(`insert club ${n}: ${error.message}`);
        teams.push({ id: data.id as number, kind: "club", name: bare(n), slug, country_id: country?.id ?? null });
        clubBySource.set(n, data.id as number);
        stats.new_teams++; created.push(n);
      }
    }
  }

  async function importEdition(e: Edition, clubs: boolean): Promise<void> {
    const { data: competition } = await db().from("competitions").select("id").eq("slug", e.competition).single();
    if (!competition) { stats.skipped++; return; }
    const { data: before } = await db().from("seasons").select("id, detail_level, source").eq("competition_id", competition.id).eq("slug", e.slug).maybeSingle();
    if (EDITION && e.slug !== EDITION) return;
    // A season another source holds in full is left alone, unless it was marked complete without a single match.
    if (before?.detail_level === "full" && before.source !== SOURCE) {
      const { count } = await db().from("matches").select("id", { count: "exact", head: true }).eq("season_id", before.id);
      if (count) { stats.skipped++; return; }
    }
    if (clubs) await resolveClubs([...new Set(e.matches.flatMap((m) => [m.home, m.away]))]);
    const teamOf = async (name: string) => (clubs ? clubBySource.get(name)! : nation(name));

    const dates = e.matches.map((m) => m.date).sort();
    await upsert("seasons", [{ competition_id: competition.id, slug: e.slug, label: e.label, start_year: e.startYear, end_year: e.endYear, start_date: dates[0], end_date: dates.at(-1), is_current: false, format: e.format, detail_level: "full", source: SOURCE }], "competition_id,slug");
    const { data: season } = await db().from("seasons").select("id, winner_team_id, runner_up_team_id").eq("competition_id", competition.id).eq("slug", e.slug).single();
    const seasonId = season!.id as number;

    const prepared: { m: M; key: string; home: number; away: number }[] = [];
    for (const m of e.matches) prepared.push({ m, key: `oa/${e.competition}/${e.slug}/${m.date}/${slugify(m.home)}-${slugify(m.away)}`, home: await teamOf(m.home), away: await teamOf(m.away) });

    // The international dataset has no round names: mark the final when it is the last meeting of the recorded finalists.
    if (!clubs && season!.winner_team_id && season!.runner_up_team_id) {
      const finalists = new Set([season!.winner_team_id, season!.runner_up_team_id]);
      const last = [...prepared].sort((a, b) => a.m.date.localeCompare(b.m.date)).filter((p) => finalists.has(p.home) && finalists.has(p.away)).at(-1);
      if (last && last.m.date >= dates.at(-1)!.slice(0, 8) + "00" && dates.at(-1)! === last.m.date) { last.m.stage = "Final"; last.m.kind = "knockout"; }
    }

    const stageInfo = new Map<string, { kind: string; first: string }>();
    for (const { m } of prepared) {
      if (!m.stage) continue;
      const info = stageInfo.get(m.stage);
      if (!info) stageInfo.set(m.stage, { kind: m.kind ?? "knockout", first: m.date }); else if (m.date < info.first) info.first = m.date;
    }
    const ordered = [...stageInfo].sort(([, a], [, b]) => (a.kind === b.kind ? a.first.localeCompare(b.first) : a.kind === "group" ? -1 : 1));
    if (ordered.length) await upsert("stages", ordered.map(([name, info], i) => ({ season_id: seasonId, slug: slugify(name), name, kind: info.kind, sort_order: i + 1 })), "season_id,slug");
    const { data: stageRows } = await db().from("stages").select("id, slug").eq("season_id", seasonId);
    const stageId = (name: string | null) => (name ? (stageRows ?? []).find((s) => s.slug === slugify(name))?.id ?? null : null);

    await db().from("matches").delete().eq("season_id", seasonId).neq("source", SOURCE);
    const rows = prepared.map(({ m, key, home, away }) => {
      const final = m.et ?? m.score;
      return {
        season_id: seasonId, stage_id: stageId(m.stage), round: m.stage, match_date: m.date, home_team_id: home, away_team_id: away, status: final ? "finished" : "scheduled",
        home_score: final?.[0] ?? null, away_score: final?.[1] ?? null, home_score_ht: m.ht?.[0] ?? null, away_score_ht: m.ht?.[1] ?? null, home_score_et: m.et?.[0] ?? null, away_score_et: m.et?.[1] ?? null,
        home_pens: m.pens?.[0] ?? null, away_pens: m.pens?.[1] ?? null, venue: m.venue ?? null, source: SOURCE, source_key: key,
      };
    });
    stats.matches += await upsert("matches", [...new Map(rows.map((r) => [r.source_key, r])).values()], "source,source_key");

    if (prepared.some((p) => p.m.goals?.length)) {
      const stored = ((await db().from("matches").select("id, source_key").eq("season_id", seasonId).limit(1000)).data ?? []) as { id: number; source_key: string }[];
      const matchId = new Map(stored.map((r) => [r.source_key, r.id]));
      const goalRows = prepared.flatMap(({ m, key, home, away }) => (m.goals ?? []).map((g) => ({ match_id: matchId.get(key)!, team_id: g.home ? home : away, player_name: g.name, minute: g.minute, added_minute: null, kind: g.kind })).filter((g) => g.match_id));
      if (matchId.size) for (const ids of chunk([...matchId.values()], 200)) await db().from("match_goals").delete().in("match_id", ids);
      for (const part of chunk(goalRows, 500)) { const { error } = await db().from("match_goals").insert(part); if (error) throw new Error(`match_goals: ${error.message}`); }
      stats.goals += goalRows.length;
    }

    // Tables: the league itself, or each group.
    const table = (list: typeof prepared) => {
      const t = new Map<number, { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }>();
      const row = (id: number) => t.get(id) ?? t.set(id, { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }).get(id)!;
      for (const p of list) {
        const [h, a] = [row(p.home), row(p.away)];
        if (!p.m.score) continue;
        const [hs, as] = p.m.score;
        h.played++; a.played++; h.gf += hs; h.ga += as; a.gf += as; a.ga += hs;
        if (hs > as) { h.won++; a.lost++; h.points += e.winPoints ?? 3; } else if (hs < as) { a.won++; h.lost++; a.points += e.winPoints ?? 3; } else { h.drawn++; a.drawn++; h.points++; a.points++; }
      }
      return [...t].sort(([, x], [, y]) => y.points - x.points || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf);
    };
    const standing = (stage: string | null) => ([id, r]: [number, { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }], i: number) => ({
      season_id: seasonId, stage_id: stageId(stage), team_id: id, position: i + 1, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, goals_for: r.gf, goals_against: r.ga, points: r.points, source: "computed" });
    const tableRows = e.format === "league" ? table(prepared).map(standing(null)) : ordered.filter(([, i]) => i.kind === "group").flatMap(([name]) => table(prepared.filter((p) => p.m.stage === name)).map(standing(name)));
    await db().from("standings").delete().eq("season_id", seasonId);
    for (const part of chunk(tableRows, 500)) { const { error } = await db().from("standings").insert(part); if (error) throw new Error(`standings: ${error.message}`); }

    // Who took part and how far they went.
    const participants = [...new Set(prepared.flatMap((p) => [p.home, p.away]))];
    let patch: Record<string, number> = {};
    let seasonTeams: Record<string, unknown>[];
    if (e.format === "league") {
      const order = table(prepared).map(([id]) => id);
      seasonTeams = order.map((id, i) => ({ season_id: seasonId, team_id: id, final_position: i + 1 }));
      patch = { ...(!season!.winner_team_id ? { winner_team_id: order[0] } : {}), ...(!season!.runner_up_team_id ? { runner_up_team_id: order[1] } : {}), third_team_id: order[2] };
    } else {
      const rank = new Map(ordered.map(([name, info], i) => [name, info.kind === "group" ? 0 : i + 1]));
      const reached = new Map<number, string>();
      for (const p of prepared) {
        const label = !p.m.stage || stageInfo.get(p.m.stage)?.kind === "group" ? "Group stage" : p.m.stage;
        for (const id of [p.home, p.away]) if ((rank.get(label) ?? 0) >= (rank.get(reached.get(id) ?? "") ?? -1)) reached.set(id, label);
      }
      const finalMatch = prepared.filter((p) => p.m.stage === "Final" && p.m.score).sort((a, b) => a.m.date.localeCompare(b.m.date)).at(-1);
      let winner: number | null = null, loser: number | null = null;
      if (finalMatch) {
        const [hs, as] = finalMatch.m.et ?? finalMatch.m.score!;
        const homeWon = hs > as || (hs === as && finalMatch.m.pens ? finalMatch.m.pens[0] > finalMatch.m.pens[1] : false);
        const awayWon = hs < as || (hs === as && finalMatch.m.pens ? finalMatch.m.pens[1] > finalMatch.m.pens[0] : false);
        if (homeWon || awayWon) { winner = homeWon ? finalMatch.home : finalMatch.away; loser = homeWon ? finalMatch.away : finalMatch.home; }
      }
      // A winner recorded earlier (from the roll of honour) is trusted over a drawn final with no shoot-out on file.
      winner = (season!.winner_team_id as number | null) ?? winner;
      loser = (season!.runner_up_team_id as number | null) ?? loser;
      const hasStages = ordered.length > 0;
      seasonTeams = participants.map((id) => ({ season_id: seasonId, team_id: id, stage_reached: id === winner ? "Winner" : id === loser ? "Runner-up" : hasStages && clubs ? reached.get(id) ?? null : null }));
      patch = { ...(winner && !season!.winner_team_id ? { winner_team_id: winner } : {}), ...(loser && !season!.runner_up_team_id ? { runner_up_team_id: loser } : {}) };
    }
    await db().from("season_teams").delete().eq("season_id", seasonId);
    await upsert("season_teams", seasonTeams, "season_id,team_id");
    if (Object.keys(patch).length) await db().from("seasons").update(patch).eq("id", seasonId);
    stats.editions++;
    console.log(`open-archive: ${e.competition} ${e.label} (${prepared.length} matches)`);
  }

  // ---------- Goalscorers for tournaments imported from other sources (World Cup, Euros) ----------
  // Those sources list scorers for only some matches. The international dataset is complete, so each match's
  // goals are replaced from it, but only when they add up to the recorded score; anything else is reported.
  if (only === "tournament-goals") {
    const NAMES: Record<string, string> = { "FIFA World Cup": "world-cup", "UEFA Euro": "european-championship" };
    const results = (await csv("martj42/international_results/master/results.csv")).filter((r) => NAMES[r.tournament]);
    const scorers = (await csv("martj42/international_results/master/goalscorers.csv"));
    const goalsByKey = new Map<string, typeof scorers>();
    for (const g of scorers) { if (!g.scorer || g.scorer === "NA") continue; const k = `${g.date}|${g.home_team}|${g.away_team}`; goalsByKey.set(k, [...(goalsByKey.get(k) ?? []), g]); }
    const fixed: Record<string, number> = { replaced: 0, already_complete: 0, no_source_goals: 0, sum_mismatch: 0, match_not_found: 0 };
    for (const [tournament, slug] of Object.entries(NAMES)) {
      const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
      const seasonIds = (((await db().from("seasons").select("id").eq("competition_id", competition!.id).limit(1000)).data ?? []) as { id: number }[]).map((x) => x.id);
      const matches: { id: number; match_date: string; home_team_id: number; away_team_id: number; home_score: number | null; away_score: number | null; home_score_et: number | null; away_score_et: number | null }[] = [];
      for (const part of chunk(seasonIds, 20)) matches.push(...((((await db().from("matches").select("id, match_date, home_team_id, away_team_id, home_score, away_score, home_score_et, away_score_et").in("season_id", part).eq("status", "finished").limit(2000)).data ?? [])) as typeof matches));
      const byKey = new Map(matches.map((m) => [`${m.match_date}|${m.home_team_id}|${m.away_team_id}`, m]));
      const existing = new Map<number, number>();
      for (const part of chunk(matches.map((m) => m.id), 150)) for (const g of ((await db().from("match_goals").select("match_id").in("match_id", part).limit(5000)).data ?? []) as { match_id: number }[]) existing.set(g.match_id, (existing.get(g.match_id) ?? 0) + 1);
      for (const r of results.filter((x) => x.tournament === tournament && x.home_score !== "NA" && x.home_score !== "")) {
        const [home, away] = [await nation(r.home_team), await nation(r.away_team)];
        // The source may list the fixture the other way round at a neutral venue.
        // Sources disagree by a day when a match kicked off around midnight UTC.
        const shift = (days: number) => new Date(Date.parse(`${r.date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
        const m = [0, -1, 1].flatMap((d) => [byKey.get(`${shift(d)}|${home}|${away}`), byKey.get(`${shift(d)}|${away}|${home}`)]).find(Boolean);
        if (!m) { fixed.match_not_found++; continue; }
        const total = (m.home_score_et ?? m.home_score ?? 0) + (m.away_score_et ?? m.away_score ?? 0);
        const goals = goalsByKey.get(`${r.date}|${r.home_team}|${r.away_team}`) ?? [];
        // Goals are rewritten even when the count was already right: another source may spell a scorer differently
        // ("Mbappé" / "Kylian Mbappé"), which splits one player's total in two.
        if (goals.length === 0 && total > 0) { fixed.no_source_goals++; continue; }
        if (total === 0) { fixed.already_complete++; continue; }
        if (goals.length !== total) { fixed.sum_mismatch++; console.log(`open-archive: goals do not add up for ${r.date} ${r.home_team} v ${r.away_team}: ${goals.length} listed, score total ${total}`); continue; }
        const teamOfGoal = async (g: Record<string, string>) => { const own = g.own_goal === "TRUE"; const scoringSide = (g.team === r.home_team) !== own ? r.home_team : r.away_team; return nation(scoringSide); };
        const rows = [];
        for (const g of goals) rows.push({ match_id: m.id, team_id: await teamOfGoal(g), player_name: g.scorer, minute: num(g.minute), added_minute: null, kind: g.own_goal === "TRUE" ? "own_goal" : g.penalty === "TRUE" ? "penalty" : "goal" });
        await db().from("match_goals").delete().eq("match_id", m.id);
        const { error } = await db().from("match_goals").insert(rows);
        if (error) throw new Error(`match_goals: ${error.message}`);
        fixed.replaced++;
      }
    }
    return fixed;
  }

  // ---------- International tournaments ----------
  if (!only || only === "international") {
    const TOURNAMENTS: Record<string, string> = { "Copa América": "copa-america", "UEFA Euro": "european-championship", "Confederations Cup": "confederations-cup", "African Cup of Nations": "africa-cup-of-nations", "Gold Cup": "gold-cup", "AFC Asian Cup": "asian-cup" };
    const results = (await csv("martj42/international_results/master/results.csv")).filter((r) => TOURNAMENTS[r.tournament] && r.home_score !== "NA" && r.home_score !== "");
    const scorers = await csv("martj42/international_results/master/goalscorers.csv");
    const shootouts = await csv("martj42/international_results/master/shootouts.csv");
    const goalsByMatch = new Map<string, Goal[]>();
    for (const g of scorers) {
      const key = `${g.date}|${g.home_team}|${g.away_team}`;
      if (!g.scorer || g.scorer === "NA") continue;
      const own = g.own_goal === "TRUE";
      goalsByMatch.set(key, [...(goalsByMatch.get(key) ?? []), { home: (g.team === g.home_team) !== own ? true : false, name: g.scorer, minute: num(g.minute), kind: own ? "own_goal" : g.penalty === "TRUE" ? "penalty" : "goal" }]);
    }
    const shootoutWinner = new Map(shootouts.map((s) => [`${s.date}|${s.home_team}|${s.away_team}`, s.winner]));
    for (const [tournament, slug] of Object.entries(TOURNAMENTS)) {
      const { data: competition } = await db().from("competitions").select("id").eq("slug", slug).single();
      if (!competition) continue;
      const known = new Set((((await db().from("seasons").select("slug").eq("competition_id", competition.id).limit(1000)).data ?? []) as { slug: string }[]).map((s) => s.slug));
      const list = results.filter((r) => r.tournament === tournament).sort((a, b) => a.date.localeCompare(b.date));
      // Split into editions wherever play stops for four months.
      const editions: (typeof list)[] = [];
      for (const r of list) {
        const current = editions.at(-1);
        if (current && (Date.parse(r.date) - Date.parse(current.at(-1)!.date)) / 86400000 < 120) current.push(r); else editions.push([r]);
      }
      for (const edition of editions) {
        const first = Number(edition[0].date.slice(0, 4));
        const last = Number(edition.at(-1)!.date.slice(0, 4));
        if (last < FROM) continue;
        // An edition played in January is often named after the year before (Africa Cup of Nations 2021, played 2022).
        const year = slug === "european-championship" && first === 2021 ? 2020 : known.has(String(first)) ? first : known.has(String(first - 1)) ? first - 1 : first;
        // Two editions in one calendar year get a slug of their own each (the 1959 Copa América was played twice).
        const editionSlug = EDITION_SLUGS[`${slug}:${edition[0].date.slice(0, 7)}`] ?? String(year);
        await importEdition({
          competition: slug, slug: editionSlug, label: EDITION_LABELS[editionSlug] ?? (/^\d{4}$/.test(editionSlug) ? editionSlug : String(year)), startYear: /^\d{4}$/.test(editionSlug) ? Number(editionSlug) : year, endYear: last, format: "groups_knockout",
          matches: edition.map((r) => {
            const key = `${r.date}|${r.home_team}|${r.away_team}`;
            const winner = shootoutWinner.get(key);
            // The dataset records who won a shoot-out but not its score: store 1-0 so the winner is clear.
            return { date: r.date, home: r.home_team, away: r.away_team, score: [Number(r.home_score), Number(r.away_score)] as Pair, pens: winner ? (winner === r.home_team ? [1, 0] : [0, 1]) as Pair : undefined, stage: null, kind: null, goals: goalsByMatch.get(key), venue: r.city || null };
          }),
        }, false);
      }
    }
  }

  // ---------- Every other international: friendlies, qualifiers and smaller tournaments ----------
  // Stored as three background competitions with one season per calendar year, results only (no tables or
  // "stage reached"), so head-to-head records between national teams are complete. Run on request:
  //   npm run import:open-archive -- --only=all-internationals
  if (only === "all-internationals") {
    const HELD = new Set(["FIFA World Cup", "Copa América", "UEFA Euro", "Confederations Cup", "African Cup of Nations", "Gold Cup", "AFC Asian Cup"]);
    const BUCKETS = [
      { slug: "international-friendlies", name: "International friendlies", es: "Amistosos internacionales", sort: 900, test: (t: string) => t === "Friendly" },
      { slug: "international-qualifiers", name: "International qualifiers", es: "Fases de clasificación", sort: 901, test: (t: string) => /qualification/i.test(t) },
      { slug: "other-internationals", name: "Other international tournaments", es: "Otros torneos internacionales", sort: 902, test: (t: string) => t !== "Friendly" && !/qualification/i.test(t) && !HELD.has(t) },
    ];
    const results = (await csv("martj42/international_results/master/results.csv")).filter((r) => r.home_score !== "NA" && r.home_score !== "" && Number(r.date.slice(0, 4)) >= FROM);
    const shootouts = await csv("martj42/international_results/master/shootouts.csv");
    const shootoutWinner = new Map(shootouts.map((x) => [`${x.date}|${x.home_team}|${x.away_team}`, x.winner]));
    // Only teams we already hold: the dataset also has island, regional and unrecognised sides, which would each need a page.
    const known = (name: string) => nationByName.get(NATION_ALIASES[name.toLowerCase()] ?? name.toLowerCase());
    // UEFA Nations League matches go to that competition's own editions, by the cycle their date falls in.
    const { data: nationsLeague } = await db().from("competitions").select("id").eq("slug", "nations-league").maybeSingle();
    const cycles = new Map((nationsLeague ? ((await db().from("seasons").select("id, slug").eq("competition_id", nationsLeague.id)).data ?? []) as { id: number; slug: string }[] : []).map((x) => [x.slug, x.id]));
    const cycleOf = (date: string) => cycles.get(date < "2019-07-01" ? "2018-19" : date < "2022-01-01" ? "2020-21" : date < "2024-07-01" ? "2022-23" : date < "2026-08-01" ? "2024-25" : "2026-27");
    // The CONCACAF Championship (1963-1989) is the Gold Cup's earlier name: its matches go to those editions.
    const { data: goldCup } = await db().from("competitions").select("id").eq("slug", "gold-cup").maybeSingle();
    const goldEditions = new Map((goldCup ? ((await db().from("seasons").select("id, slug").eq("competition_id", goldCup.id)).data ?? []) as { id: number; slug: string }[] : []).map((x) => [x.slug, x.id]));
    const ownEdition = (r: Record<string, string>) => (r.tournament === "UEFA Nations League" ? cycleOf(r.date) : r.tournament === "CONCACAF Championship" && ["1963", "1965", "1967", "1969", "1971", "1985", "1989"].includes(r.date.slice(0, 4)) ? goldEditions.get(r.date.slice(0, 4)) : undefined);
    for (const bucket of BUCKETS) {
      await upsert("competitions", [{ slug: bucket.slug, name: bucket.name, kind: "international", team_kind: "national", sort_order: bucket.sort, format_summary: "Results only." }], "slug");
      const { data: competition } = await db().from("competitions").select("id").eq("slug", bucket.slug).single();
      await upsert("translations", [{ entity_type: "competition", entity_id: competition!.id, locale: "es", name: bucket.es, slug: bucket.slug }], "entity_type,entity_id,locale");
      const mine = results.filter((r) => bucket.test(r.tournament) && known(r.home_team) && known(r.away_team));
      const years = [...new Set(mine.map((r) => Number(r.date.slice(0, 4))))].sort();
      await upsert("seasons", years.map((year) => ({ competition_id: competition!.id, slug: String(year), label: String(year), start_year: year, end_year: year, start_date: `${year}-01-01`, end_date: `${year}-12-31`, is_current: false, format: "knockout", detail_level: "full", source: SOURCE })), "competition_id,slug");
      const seasonId = new Map((((await db().from("seasons").select("id, start_year").eq("competition_id", competition!.id).limit(1000)).data ?? []) as { id: number; start_year: number }[]).map((x) => [x.start_year, x.id]));
      const rows = mine.map((r) => {
        const winner = shootoutWinner.get(`${r.date}|${r.home_team}|${r.away_team}`);
        return {
          season_id: ownEdition(r) ?? seasonId.get(Number(r.date.slice(0, 4)))!, stage_id: null, round: r.tournament === "Friendly" || ownEdition(r) ? null : r.tournament, match_date: r.date, home_team_id: known(r.home_team)!, away_team_id: known(r.away_team)!, status: "finished",
          home_score: Number(r.home_score), away_score: Number(r.away_score), home_pens: winner ? (winner === r.home_team ? 1 : 0) : null, away_pens: winner ? (winner === r.home_team ? 0 : 1) : null,
          venue: r.city ? `${r.city}, ${r.country}` : null, source: SOURCE, source_key: `oa/${bucket.slug}/${r.date}/${slugify(r.home_team)}-${slugify(r.away_team)}`,
        };
      });
      stats.matches += await upsert("matches", [...new Map(rows.map((r) => [r.source_key, r])).values()], "source,source_key");
      stats.seasons += years.length;
      console.log(`open-archive: ${bucket.slug} ${rows.length} matches in ${years.length} years`);
    }
  }

  // ---------- Champions League ----------
  if (!only || only === "champions") {
    const rows = (await csv("jalapic/engsoccerdata/master/data-raw/champs.csv")).filter((r) => Number(r.Season) >= FROM && !/^Q-/.test(r.round));
    const stage = (round: string): { stage: string; kind: "group" | "knockout" } => {
      const group = round.match(/^Group([A-H])(-prelim|-inter)?$/);
      if (group) return { stage: group[2] === "-inter" ? `Second group stage ${group[1]}` : `Group ${group[1]}`, kind: "group" };
      return { stage: ({ R16: "Round of 16", QF: "Quarter-finals", SF: "Semi-finals", final: "Final", "1": "First round", Round1: "First round", Round2: "Second round", prelim: "Preliminary round", PrelimF: "Preliminary round" } as Record<string, string>)[round] ?? round, kind: "knockout" };
    };
    for (const year of [...new Set(rows.map((r) => Number(r.Season)))].sort()) {
      await importEdition({
        competition: "champions-league", slug: twoYear(year), label: twoYearLabel(year), startYear: year, endYear: year + 1, format: year >= 1991 ? "groups_knockout" : "knockout", winPoints: year >= 1995 ? 3 : 2,
        matches: rows.filter((r) => Number(r.Season) === year).map((r) => {
          const total: Pair | null = num(r.tothgoal) !== null && num(r.totvgoal) !== null ? [num(r.tothgoal)!, num(r.totvgoal)!] : null;
          const ft: Pair | null = num(r.hgoal) !== null ? [num(r.hgoal)!, num(r.vgoal)!] : null;
          const extra = r.aet && r.aet !== "NA" && total && ft && (total[0] !== ft[0] || total[1] !== ft[1] || r.pens !== "NA");
          return { date: r.Date, home: `${r.home} (${r.hcountry})`, away: `${r.visitor} (${r.vcountry})`, score: ft, ht: pair(r.HT), et: extra ? total! : undefined, pens: pair(r.pens), ...stage(r.round) };
        }),
      }, true);
    }
  }

  // ---------- English cups ----------
  if (!only || only === "cups") {
    const FA: Record<string, string> = { "3": "Third round", "4": "Fourth round", "5": "Fifth round", "6": "Quarter-finals", "Quarter-final": "Quarter-finals", s: "Semi-finals", "Semi-final": "Semi-finals", f: "Final", Final: "Final" };
    const LC: Record<string, string> = { "1": "First round", "2": "Second round", "3": "Third round", "4": "Fourth round", "5": "Quarter-finals", semi: "Semi-finals", "Semi-final": "Semi-finals", final: "Final", Final: "Final" };
    for (const [file, slug, names] of [["facup", "fa-cup", FA], ["leaguecup", "efl-cup", LC]] as const) {
      const rows = (await csv(`jalapic/engsoccerdata/master/data-raw/${file}.csv`)).filter((r) => Number(r.Season) >= FROM && (names[r.round] || (file === "facup" && Number(r.Season) < 1925 && /^\d+$/.test(r.round))) && num(r.hgoal) !== null && r.nonmatch !== "yes");
      for (const year of [...new Set(rows.map((r) => Number(r.Season)))].sort()) {
        await importEdition({
          competition: slug, slug: twoYear(year), label: twoYearLabel(year), startYear: year, endYear: year + 1, format: "knockout",
          matches: rows.filter((r) => Number(r.Season) === year).map((r) => ({
            date: r.Date, home: `${r.home} (ENG)`, away: `${r.visitor} (ENG)`, score: [num(r.hgoal)!, num(r.vgoal)!] as Pair,
            pens: num(r.hp) !== null && num(r.vp) !== null ? [num(r.hp)!, num(r.vp)!] as Pair : pair(r.pens), stage: names[r.round] && !(file === "facup" && Number(r.Season) < 1925 && /^\d+$/.test(r.round)) ? names[r.round] : `Round ${r.round}`, kind: "knockout" as const, venue: r.Venue && r.Venue !== "NA" ? r.Venue : null,
          })),
        }, true);
      }
    }
  }

  // ---------- The five big leagues ----------
  if (!only || only === "leagues") {
    const onlyLeague = process.argv.find((x) => x.startsWith("--league="))?.split("=")[1];
    const LEAGUE_FILES = [["england", "premier-league", "ENG", 1981], ["spain", "la-liga", "ESP", 1995], ["italy", "serie-a", "ITA", 1994], ["germany", "bundesliga", "GER", 1995], ["france", "ligue-1", "FRA", 1994],
      ["holland", "eredivisie", "NED", 1995], ["portugal", "primeira-liga", "POR", 1995],
      ["scotland", "scottish-premiership", "SCO", 1994], ["belgium", "belgian-pro-league", "BEL", 1995], ["turkey", "super-lig", "TUR", 1987], ["greece", "super-league-greece", "GRE", 1992]] as const;
    for (const [file, slug, code, threeFrom] of LEAGUE_FILES.filter((l) => !onlyLeague || l[1] === onlyLeague)) {
      const rows = (await csv(`jalapic/engsoccerdata/master/data-raw/${file}.csv`)).filter((r) => Number(r.Season) >= FROM && String(r.tier) === "1" && (!r.round || r.round === "league" || r.round === "NA") && num(r.hgoal) !== null);
      for (const year of [...new Set(rows.map((r) => Number(r.Season)))].sort()) {
        await importEdition({
          competition: slug, slug: twoYear(year), label: twoYearLabel(year), startYear: year, endYear: year + 1, format: "league", winPoints: year >= threeFrom ? 3 : 2,
          matches: rows.filter((r) => Number(r.Season) === year).map((r) => ({ date: r.Date, home: `${r.home} (${code})`, away: `${r.visitor} (${code})`, score: [num(r.hgoal)!, num(r.vgoal)!] as Pair, ht: pair(r.HT), stage: null, kind: null })),
        }, true);
      }
    }
  }

  // ---------- Major League Soccer 2000-2016: regular season and play-offs ----------
  //   npm run import:open-archive -- --only=mls
  // Seasons before 2000 settled drawn matches by a shoot-out worth one point; they are left out until a table can say so.
  if (only === "mls") {
    const ROUNDS: Record<string, string> = { play_in: "Play-in round", conf_semi: "Conference semi-finals", conf_final: "Conference finals", mls_final: "Final" };
    const rows = (await csv("jalapic/engsoccerdata/master/data-raw/mls.csv")).filter((r) => Number(r.Season) >= Math.max(FROM, 2000) && num(r.hgoal) !== null && (r.round === "regular" || ROUNDS[r.round]));
    const both = (x: string, y: string): Pair | undefined => (num(x) !== null && num(y) !== null ? [num(x)!, num(y)!] : undefined);
    for (const year of [...new Set(rows.map((r) => Number(r.Season)))].sort()) {
      await importEdition({
        competition: "mls", slug: String(year), label: String(year), startYear: year, endYear: year, format: "groups_knockout", winPoints: 3,
        matches: rows.filter((r) => Number(r.Season) === year).map((r) => ({ date: r.Date, home: `${r.home} (USA)`, away: `${r.visitor} (USA)`, score: [num(r.hgoal)!, num(r.vgoal)!] as Pair,
          et: r.round === "regular" ? undefined : both(r.hgoalaet, r.vgoalaet), pens: r.round === "regular" ? undefined : both(r.hpen, r.vpen),
          stage: r.round === "regular" ? "Regular season" : ROUNDS[r.round], kind: r.round === "regular" ? ("group" as const) : ("knockout" as const) })),
      }, true);
      console.log(`open-archive: mls ${year}`);
    }
  }

  // ---------- Brazilian league 2003-2022: every match with its date, from adaoduque/Brasileirao_Dataset ----------
  //   npm run import:open-archive -- --only=brasileirao
  if (only === "brasileirao") {
    const NAMES: Record<string, string> = {
      "America-MG": "América", "America-RN": "América de Natal", "Athletico-PR": "CA Paranaense", "Atletico-GO": "AC Goianiense", "Atletico-MG": "CA Mineiro", Avai: "Avaí FC", Bahia: "EC Bahia", Barueri: "Grêmio Barueri",
      "Botafogo-RJ": "Botafogo FR", Bragantino: "RB Bragantino", Brasiliense: "Brasiliense Futebol Clube", CSA: "Centro Sportivo Alagoano", Ceara: "Ceará SC", Chapecoense: "Chapecoense", Corinthians: "SC Corinthians Paulista",
      Coritiba: "Coritiba", Criciuma: "Criciúma EC", Cruzeiro: "Cruzeiro EC", Cuiaba: "Cuiabá EC", Figueirense: "Figueirense Futebol Clube", Flamengo: "CR Flamengo", Fluminense: "Fluminense", Fortaleza: "Fortaleza EC", Goias: "Goiás EC",
      Gremio: "Grêmio FBPA", "Gremio Prudente": "Grêmio Barueri", Guarani: "Guarani Futebol Clube", Internacional: "SC Internacional", Ipatinga: "Ipatinga Futebol Clube", Joinville: "Joinville Esporte Clube", Juventude: "EC Juventude",
      Nautico: "Clube Náutico Capibaribe", Palmeiras: "SE Palmeiras", Parana: "Paraná Clube", Paysandu: "Paysandu Sport Club", "Ponte Preta": "Associação Atlética Ponte Preta", Portuguesa: "Associação Portuguesa de Desportos",
      "Santa Cruz": "Santa Cruz Futebol Clube", "Santo Andre": "Esporte Clube Santo André", Santos: "Santos", "Sao Caetano": "Associação Desportiva São Caetano", "Sao Paulo": "São Paulo", Sport: "SC Recife", Vasco: "CR Vasco da Gama", Vitoria: "EC Vitória",
    };
    const brazil = countries.find((c) => c.name === "Brazil")!;
    const rows = (await csv("adaoduque/Brasileirao_Dataset/master/campeonato-brasileiro-full.csv")).filter((r) => NAMES[r.mandante] && NAMES[r.visitante] && num(r.mandante_Placar) !== null && num(r.visitante_Placar) !== null);
    // Clubs are matched by the exact name we hold; one we do not hold gets a basic page under its full name.
    for (const full of new Set(Object.values(NAMES))) {
      let club = teams.find((t) => t.kind === "club" && t.country_id === brazil.id && t.name === full);
      if (!club && !process.argv.includes("--dry-run")) {
        const { data, error } = await db().from("teams").insert({ kind: "club", slug: slugify(full), name: full, official_name: full, country_id: brazil.id, detail_level: "basic", source: SOURCE }).select("id").single();
        if (error) throw new Error(`insert club ${full}: ${error.message}`);
        club = { id: data.id as number, kind: "club", name: full, slug: slugify(full), country_id: brazil.id };
        teams.push(club); stats.clubs = (stats.clubs ?? 0) + 1;
      }
      if (club) clubBySource.set(`${full} (BRA)`, club.id);
    }
    const iso = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
    // The 2020 season ran into February 2021.
    const seasonOf = (r: Record<string, string>) => { const y = Number(r.data.slice(6, 10)), m = Number(r.data.slice(3, 5)); return y === 2021 && m <= 2 ? 2020 : y; };
    for (const year of [...new Set(rows.map(seasonOf))].sort().filter((y) => y >= Math.max(FROM, 2003) && y <= 2022)) {
      await importEdition({
        competition: "brasileirao", slug: String(year), label: String(year), startYear: year, endYear: year, format: "league", winPoints: 3,
        matches: rows.filter((r) => seasonOf(r) === year).map((r) => ({ date: iso(r.data), home: `${NAMES[r.mandante]} (BRA)`, away: `${NAMES[r.visitante]} (BRA)`, score: [num(r.mandante_Placar)!, num(r.visitante_Placar)!] as Pair, stage: null, kind: null, venue: r.arena?.trim() || null })),
      }, true);
      console.log(`open-archive: brasileirao ${year}`);
    }
  }

  // ---------- Recent European and domestic cups (openfootball text files) ----------
  if (!only || only === "txt") {
    const SETS: { competition: string; path: (season: string) => string; years: number[]; code: string | null; format: Edition["format"]; skip?: RegExp }[] = [
      { competition: "champions-league", path: (s) => `champions-league/master/${s}/cl.txt`, years: [2020, 2021, 2022], code: null, format: "groups_knockout" },
      { competition: "europa-league", path: (s) => `champions-league/master/${s}/el.txt`, years: [2020, 2021, 2022, 2023, 2024, 2025, 2026], code: null, format: "groups_knockout" },
      { competition: "conference-league", path: (s) => `champions-league/master/${s}/conf.txt`, years: [2021, 2022, 2023, 2024, 2025, 2026], code: null, format: "groups_knockout" },
      { competition: "fa-cup", path: (s) => `england/master/${s}/facup.txt`, years: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], code: "ENG", format: "knockout", skip: /^(First|Second) round$|Qualif|Prelim/i },
      { competition: "efl-cup", path: (s) => `england/master/${s}/eflcup.txt`, years: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], code: "ENG", format: "knockout" },
      { competition: "dfb-pokal", path: (s) => `deutschland/master/${s}/cup.txt`, years: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026], code: "GER", format: "knockout" },
      { competition: "copa-del-rey", path: (s) => `espana/master/${s}/cup.txt`, years: [2020, 2021, 2022, 2023, 2024, 2025, 2026], code: "ESP", format: "knockout", skip: /^First round$|Prelim/i },
      { competition: "coppa-italia", path: (s) => `italy/master/${s}/cup.txt`, years: [2020, 2021, 2022, 2023, 2024, 2025, 2026], code: "ITA", format: "knockout", skip: /Prelim/i },
    ];
    for (const set of SETS) {
      for (const year of set.years.filter((y) => y >= FROM)) {
        let text: string;
        try { text = await (await fetchWithRetry(`${RAW}/openfootball/${set.path(twoYear(year))}`, {}, 2)).text(); } catch { continue; }
        const matches = parseFootballTxt(text, year, set.code).filter((m) => m.score && !(set.skip && m.stage && set.skip.test(m.stage)));
        // Only finished competitions: a season still being played belongs to the live results feed.
        if (matches.length < 5 || !matches.some((m) => m.stage === "Final")) { stats.skipped++; continue; }
        await importEdition({ competition: set.competition, slug: twoYear(year), label: twoYearLabel(year), startYear: year, endYear: year + 1, format: set.format, matches }, true);
      }
    }
  }

  if (created.length) console.log(`open-archive: new basic team pages (${created.length}): ${created.join(" | ")}`);
  await db().rpc("merge_archive_duplicates");
  await db().rpc("maintain_teams");
  const { error } = await db().rpc("refresh_search_index");
  if (error) throw new Error(`refresh_search_index: ${error.message}`);
  return stats;
});

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
