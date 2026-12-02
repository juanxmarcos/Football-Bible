/**
 * Publication checks: known records that must hold before grades are recomputed and published.
 * Each one started life as a mistake found on the live site, so it doubles as a regression test.
 * Exits with an error (and so stops `npm run grades`) if any check fails, leaving the published grades as they were.
 * Usage: npm run check:data
 */
import { db } from "../import/lib/db";

type Check = { name: string; source: string; /** Too slow to run after every import; still runs before grades are published. */ slow?: boolean; run: () => Promise<string | null> };
const seasonId = async (competition: string, slug: string) => {
  const { data: c } = await db().from("competitions").select("id").eq("slug", competition).single();
  const { data: s } = await db().from("seasons").select("id").eq("competition_id", c!.id).eq("slug", slug).maybeSingle();
  return s?.id as number | undefined;
};
async function scorers(competition: string, slug: string): Promise<Map<string, number>> {
  const id = await seasonId(competition, slug);
  const { data: matches } = await db().from("matches").select("id").eq("season_id", id!).limit(1000);
  const out = new Map<string, number>();
  const ids = (matches ?? []).map((m) => m.id as number);
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await db().from("match_goals").select("player_name, kind").in("match_id", ids.slice(i, i + 150)).limit(5000);
    for (const g of data ?? []) if (g.kind !== "own_goal") out.set(g.player_name as string, (out.get(g.player_name as string) ?? 0) + 1);
  }
  return out;
}
async function titles(competition: string, from = 0): Promise<Map<string, number>> {
  const { data: c } = await db().from("competitions").select("id").eq("slug", competition).single();
  const { data } = await db().from("seasons").select("teams!seasons_winner_team_id_fkey(name)").eq("competition_id", c!.id).gte("start_year", from).not("winner_team_id", "is", null).limit(1000);
  const out = new Map<string, number>();
  for (const s of data ?? []) { const n = (s.teams as unknown as { name: string }).name; out.set(n, (out.get(n) ?? 0) + 1); }
  return out;
}
const expect = (label: string, got: unknown, want: unknown) => (got === want ? null : `${label}: expected ${want}, found ${got}`);
const first = (...problems: (string | null)[]) => problems.find(Boolean) ?? null;

const CHECKS: Check[] = [
  { name: "2022 World Cup top scorers", source: "FIFA", run: async () => { const s = await scorers("world-cup", "2022"); return first(expect("Kylian Mbappé", s.get("Kylian Mbappé"), 8), expect("Lionel Messi", s.get("Lionel Messi"), 7)); } },
  { name: "1958 World Cup: Just Fontaine", source: "FIFA", run: async () => expect("Just Fontaine", (await scorers("world-cup", "1958")).get("Just Fontaine"), 13) },
  { name: "Copa América titles by country", source: "CONMEBOL", run: async () => { const t = await titles("copa-america"); return first(expect("Argentina", t.get("Argentina"), 16), expect("Uruguay", t.get("Uruguay"), 15), expect("Brazil", t.get("Brazil"), 9)); } },
  { name: "Portuguese league titles by club", source: "Wikipedia", run: async () => { const t = await titles("primeira-liga"); return first(expect("SL Benfica", t.get("SL Benfica"), 38), expect("Porto", t.get("Porto"), 31), expect("Sporting CP", t.get("Sporting CP"), 21)); } },
  { name: "Brazilian league titles since 1971", source: "Wikipedia", run: async () => { const t = await titles("brasileirao", 1971); return first(expect("CR Flamengo", t.get("CR Flamengo"), 8), expect("SC Corinthians Paulista", t.get("SC Corinthians Paulista"), 7), expect("São Paulo", t.get("São Paulo"), 6)); } },
  { name: "European Championship titles by country", source: "UEFA", run: async () => { const t = await titles("european-championship"); return first(expect("Spain", t.get("Spain"), 4), expect("Germany", t.get("Germany"), 3), expect("Soviet Union", t.get("Soviet Union"), 1), expect("Czechoslovakia", t.get("Czechoslovakia"), 1)); } },
  { name: "Club titles that were once wrong", source: "UEFA, FIGC, LFP, CONMEBOL", run: async () => { const [el, sa, l1, lib] = await Promise.all([titles("europa-league"), titles("serie-a"), titles("ligue-1"), titles("copa-libertadores")]); return first(expect("Atlético Madrid Europa Leagues", el.get("Atlético Madrid"), 3), expect("Fulham Europa Leagues", el.get("Fulham"), undefined), expect("Juventus league titles", sa.get("Juventus"), 36), expect("Marseille league titles", l1.get("Olympique de Marseille"), 9), expect("Boca Juniors Libertadores", lib.get("CA Boca Juniors"), 6)); } },
  { name: "Copa América 1959 was played twice", source: "CONMEBOL", run: async () => first(expect("1959-argentina exists", Boolean(await seasonId("copa-america", "1959-argentina")), true), expect("1959-ecuador exists", Boolean(await seasonId("copa-america", "1959-ecuador")), true), expect("merged 1959 edition gone", Boolean(await seasonId("copa-america", "1959")), false)) },
  { name: "World Cup titles by country", source: "FIFA", run: async () => { const t = await titles("world-cup"); return first(expect("Brazil", t.get("Brazil"), 5), expect("Germany", t.get("Germany"), 4), expect("Italy", t.get("Italy"), 4)); } },
  { name: "José Mourinho: Chelsea 2013-2015, never Barcelona head coach", source: "Chelsea FC", run: async () => {
    const { data: p } = await db().from("people").select("id").eq("slug", "jose-mourinho").maybeSingle();
    if (!p) return "person not found";
    const { data: spells } = await db().from("manager_spells").select("team_name, team_wikidata_id, start_date, end_date").eq("person_id", p.id);
    return first(expect("Barcelona spells", (spells ?? []).filter((s) => s.team_wikidata_id === "Q7156").length, 0), expect("second Chelsea spell", (spells ?? []).some((s) => s.start_date === "2013-06-03" && s.end_date === "2015-12-17"), true));
  } },
  { name: "Lionel Messi: forward, at Inter Miami, not on loan", source: "Inter Miami CF", run: async () => {
    const { data: p } = await db().from("people").select("id, position").eq("slug", "lionel-messi").maybeSingle();
    if (!p) return "person not found";
    const { data: current } = await db().from("player_spells").select("team_name, is_loan").eq("person_id", p.id).eq("is_current", true).eq("is_national", false);
    return first(expect("position", p.position, "FW"), expect("current clubs", (current ?? []).length, 1), expect("current club", current?.[0]?.team_name, "Inter Miami CF"), expect("loan flag", current?.[0]?.is_loan, false));
  } },
  { name: "Tournament goals add up to the score", source: "internal", slow: true, run: async () => {
    // Every World Cup and Euros match that lists scorers must list exactly as many goals as were scored.
    const problems: string[] = [];
    for (const competition of ["world-cup", "european-championship"]) {
      const { data: c } = await db().from("competitions").select("id").eq("slug", competition).single();
      const { data: seasons } = await db().from("seasons").select("id, slug").eq("competition_id", c!.id).limit(200);
      for (const s of seasons ?? []) {
        const { data: matches } = await db().from("matches").select("id, home_score, away_score, home_score_et, away_score_et").eq("season_id", s.id).eq("status", "finished").limit(1000);
        const ids = (matches ?? []).map((m) => m.id as number);
        const goals = new Map<number, number>();
        for (let i = 0; i < ids.length; i += 150) for (const g of (await db().from("match_goals").select("match_id").in("match_id", ids.slice(i, i + 150)).limit(5000)).data ?? []) goals.set(g.match_id as number, (goals.get(g.match_id as number) ?? 0) + 1);
        const bad = (matches ?? []).filter((m) => goals.has(m.id as number) && goals.get(m.id as number) !== ((m.home_score_et ?? m.home_score ?? 0) as number) + ((m.away_score_et ?? m.away_score ?? 0) as number)).length;
        if (bad) problems.push(`${competition} ${s.slug}: ${bad}`);
      }
    }
    return problems.length ? `matches whose listed goals differ from the score: ${problems.join(", ")}` : null;
  } },
];

/** Runs the checks and returns the ones that failed. */
export async function runChecks(options: { quick?: boolean; log?: boolean } = {}): Promise<{ name: string; problem: string }[]> {
  const failures: { name: string; problem: string }[] = [];
  for (const check of CHECKS.filter((c) => !options.quick || !c.slow)) {
    let problem: string | null;
    try { problem = await check.run(); } catch (error) { problem = `could not run: ${(error as Error).message}`; }
    if (options.log) console.log(`${problem ? "FAIL" : "ok  "}  ${check.name} [${check.source}]${problem ? ` - ${problem}` : ""}`);
    if (problem) failures.push({ name: check.name, problem });
  }
  return failures;
}

if (require.main === module) {
  (async () => {
    const failures = await runChecks({ log: true });
    console.log(failures.length ? `\n${failures.length} of ${CHECKS.length} checks failed. Grades were not recomputed; the published grades are unchanged.` : `\nAll ${CHECKS.length} checks passed.`);
    process.exit(failures.length ? 1 : 0);
  })();
}
