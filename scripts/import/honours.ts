/**
 * Reads each player's full list of team trophies from the "Honours" section of his English Wikipedia article,
 * so totals include competitions we hold no matches for (MLS, the Saudi league, the Olympics, the Finalissima…).
 * Only the facts are taken: which competition, how many times. Stored as metrics: `trophies_total` and one
 * `trophy:<competition>` per competition. Runners-up lines and individual awards are left out.
 * The same article's career statistics table gives club totals in all competitions (`career:*` metrics).
 * One request every two seconds, pages kept in .cache/honours; each player is saved as soon as he is read.
 * Usage: npm run import:honours [-- --limit=600 --offset=1000] [-- --slug=lionel-messi] [-- --managers]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { db, runJob, upsert } from "./lib/db";

const LIMIT = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 600);
const OFFSET = Number(process.argv.find((a) => a.startsWith("--offset="))?.split("=")[1] ?? 0);
const onlySlug = process.argv.find((a) => a.startsWith("--slug="))?.split("=")[1];
const ROLE = process.argv.includes("--managers") ? "manager" : "player";
const CACHE = ".cache/honours";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Removes templates (which nest), references and comments, so only the visible list text is left. */
function strip(text: string): string {
  let out = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>/g, "").replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "");
  for (let before = ""; before !== out; ) { before = out; out = out.replace(/\{\{[^{}]*\}\}/g, ""); }
  return out;
}

/** Adds one list line ("* [[Competition]]: years") to the tally, if it is a trophy. */
/** Years of World Cup and continental championship wins seen while reading a list, by competition name. */
export const tournamentYears = new Map<string, number[]>();
const NATIONAL_TOURNAMENT = /FIFA World Cup$|Copa Am[ée]rica|European Championship|Asian Cup|Africa(?:n)? Cup of Nations|Gold Cup/i;

function count(line: string, out: Map<string, number>): void {
  if (!line.startsWith("*") || /runner|third|fourth|finalist|bronze|silver/i.test(line.split(":")[0])) return;
  // "[[Competition]]: years" or, without a link, "Competition: years".
  const linked = line.match(/^\*+\s*\[\[(?:[^\]|]*\|)?([^\]]+)\]\]\s*:?\s*(.*)$/);
  const plain = linked ? null : line.match(/^\*+\s*([^:[]+?)\s*:\s*(.*)$/);
  const m = linked ? [linked[0], linked[1], "", linked[2]] : plain ? [plain[0], plain[1], "", plain[2]] : null;
  if (!m) return;
  const name = m[1].replace(/'{2,3}/g, "").trim();
  // Each win is a season or year; a line with no years at all is one win.
  // Years listed after "runner-up" on the same line are not wins.
  const wins = (m[3].split(/runner|third place|finalist/i)[0].replace(/\[\[[^\]|]*\|/g, "").match(/(?:18|19|20)\d\d(?:[–-]\d{2,4})?/g) ?? []).length || 1;
  // A line that reads like a record ("Most goals in…") is not a trophy.
  if (name && name.length < 80 && !/^(?:the )?(?:most|best|longest|first|only|fastest|youngest|oldest|highest|record)\b/i.test(name)) {
    out.set(name, (out.get(name) ?? 0) + wins);
    if (NATIONAL_TOURNAMENT.test(name)) tournamentYears.set(name, [...(tournamentYears.get(name) ?? []), ...(m[3].split(/runner|third place|finalist/i)[0].replace(/\[\[[^\]|]*\|/g, "").match(/(?:18|19|20)\d\d/g) ?? []).map(Number)]);
  }
}

/** Team trophies listed in an article: competition name and number of wins, summed over all teams. */
export function parseHonours(wikitext: string, role: "player" | "manager" = "player"): Map<string, number> {
  const out = new Map<string, number>();
  const start = wikitext.search(/^==\s*Honours\s*==\s*$/m);
  if (start < 0) return out;
  const rest = wikitext.slice(start).replace(/^==[^\n]*\n/, "");
  const end = rest.search(/^==[^=]/m);
  // Sections that are not the player's own team trophies: individual awards and records, and anything won as a manager or official.
  const NOT_TEAM = /individual|orders|records|decorations|performances|awards|special|state honours|other/i;
  const NOT_PLAYER = /manager|coach|executive|president|director|chairman/i;
  const HEADING = /^(?:'{3}|;)/;
  const body = strip(end < 0 ? rest : rest.slice(0, end));
  if (role === "manager") {
    // The part of the list headed "Manager" (or "Coach"). An article with no such heading and no "Player" heading is a
    // manager who never played at this level, so the whole list is his.
    const hasManager = /^(?:=+|'{3}|;)[^\n]*(?:manager|coach)/im.test(body), hasPlayer = /^(?:=+|'{3}|;)\s*(?:as (?:a )?)?player/im.test(body);
    let inManager = !hasManager && !hasPlayer, individual = false, managerLevel = 99;
    for (const raw of body.split("\n")) {
      const line = raw.trim();
      const heading = /^=+/.test(line) || HEADING.test(line);
      if (heading) {
        // Trophies won as somebody's assistant are not his.
        if (/assistant/i.test(line)) inManager = false;
        else if (/manager|coach/i.test(line) && !NOT_TEAM.test(line)) { inManager = true; if (/^=+/.test(line)) { individual = false; managerLevel = line.match(/^=+/)![0].length; } }
        // A heading at the same level as "Manager" (or above it) ends that part; deeper ones ("Club", "International") are inside it.
        else if (/^(?:=+|'{3}|;)\s*(?:as (?:a )?)?player/i.test(line) || (/^=+/.test(line) && hasManager && line.match(/^=+/)![0].length <= managerLevel)) inManager = false;
        // Once individual honours start, nothing counts until a new "=" section.
        if (NOT_TEAM.test(line)) individual = true; else if (/^=+/.test(line) && !/manager|coach/i.test(line)) individual = false;
        continue;
      }
      if (!inManager || individual) continue;
      count(line, out);
    }
    return out;
  }
  let sectionSkip = false, blockSkip = false, roleSkip = false;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    // "===Manager===" starts a section that lasts until the next such heading; a bold line names a team or a block within it.
    if (/^=+/.test(line)) { sectionSkip = NOT_TEAM.test(line) || NOT_PLAYER.test(line); blockSkip = false; roleSkip = false; continue; }
    if (HEADING.test(line)) {
      if (NOT_PLAYER.test(line) && !/\bplayer\b/i.test(line)) { sectionSkip = true; roleSkip = true; }
      else if (roleSkip && /^(?:'{3}|;)\s*(?:as (?:a )?)?player/i.test(line)) { sectionSkip = false; roleSkip = false; }
      // Team trophies always come before individual honours, so once those start nothing after them counts until a new section.
      blockSkip = blockSkip || NOT_TEAM.test(line);
      continue;
    }
    if (sectionSkip || blockSkip) continue;
    count(line, out);
  }
  return out;
}

export type CareerTotals = { league: [number, number] | null; cup: [number, number] | null; continental: [number, number] | null; other: [number, number] | null; total: [number, number] };

/**
 * Club career totals in all competitions, from the "Career total" row of the article's career statistics table:
 * appearances and goals in the league, the cups, continental competitions and overall.
 */
export function parseCareerTotals(wikitext: string): CareerTotals | null {
  const end = wikitext.search(/!\s*colspan\s*=\s*"?3"?\s*\|\s*Career total/i);
  if (end < 0) return null;
  const start = wikitext.lastIndexOf("{|", end);
  if (start < 0) return null;
  const table = strip(wikitext.slice(start, end));
  // Column groups in order: "League" spans three columns (division, apps, goals), the others two.
  const groups = [...table.slice(0, table.search(/Apps/i)).matchAll(/colspan\s*=\s*"?(\d)"?\s*\|\s*(?:\[\[(?:[^\]|]*\|)?)?([A-Za-z][A-Za-z .'-]*)/g)].map((m) => m[2].trim().toLowerCase());
  const row = strip(wikitext.slice(end, wikitext.indexOf("\n|}", end) < 0 ? end + 400 : wikitext.indexOf("\n|}", end))).replace(/^[^\n]*Career total/i, "");
  const numbers = (row.match(/\d[\d,]*|—|–/g) ?? []).map((n) => (/\d/.test(n) ? Number(n.replace(/,/g, "")) : 0));
  if (groups.length < 2 || numbers.length !== groups.length * 2) return null;
  const out: CareerTotals = { league: null, cup: null, continental: null, other: null, total: [0, 0] };
  const add = (key: "league" | "cup" | "continental" | "other", pair: [number, number]) => { const b = out[key]; out[key] = b ? [b[0] + pair[0], b[1] + pair[1]] : pair; };
  groups.forEach((g, i) => {
    const pair: [number, number] = [numbers[i * 2], numbers[i * 2 + 1]];
    if (/^total/.test(g)) out.total = pair;
    else if (/league cup|cup/.test(g)) add("cup", pair);
    else if (/league/.test(g)) add("league", pair);
    else if (/continental|europe|international|conmebol|uefa/.test(g)) add("continental", pair);
    else add("other", pair);
  });
  // The parts must add up to the total, or the table was not read correctly.
  const parts = [out.league, out.cup, out.continental, out.other].filter((x): x is [number, number] => x !== null);
  // (Wikipedia's own rows are sometimes one or two out, so a small gap is allowed; the stated total is what we keep.)
  const near = (sum: number, total: number) => Math.abs(sum - total) <= Math.max(3, total * 0.01);
  if (out.total[0] === 0 || !near(parts.reduce((a, x) => a + x[0], 0), out.total[0]) || !near(parts.reduce((a, x) => a + x[1], 0), out.total[1])) return null;
  return out;
}

async function article(title: string): Promise<string | null> {
  const file = `${CACHE}/${title.replace(/[^\p{L}\p{N}]+/gu, "_")}.txt`;
  if (existsSync(file)) return readFileSync(file, "utf8") || null;
  await sleep(2000);
  const res = await fetch(`https://en.wikipedia.org/w/index.php?action=raw&title=${encodeURIComponent(title.replace(/ /g, "_"))}`, { headers: { "User-Agent": "FootballBible/1.0 (https://football-bible.vercel.app)" } });
  if (res.status === 429) throw new Error("Wikipedia asked us to slow down; run again later (what was read is kept).");
  const text = res.ok ? await res.text() : "";
  writeFileSync(file, text);
  return text || null;
}

if (require.main === module) runJob("honours", "wikipedia", async () => {
  mkdirSync(CACHE, { recursive: true });
  const stats = { players: 0, with_honours: 0, with_career: 0, trophies: 0 };
  let people: { id: number; wikipedia_en: string | null }[];
  if (onlySlug) {
    people = (await db().from("people").select("id, wikipedia_en").eq("slug", onlySlug)).data ?? [];
  } else {
    const { data: headline } = await db().from("grade_categories").select("id").eq("entity_type", ROLE).eq("is_overall", true).single();
    const { data: top, error: topError } = await db().from("grades").select("entity_id").eq("entity_type", ROLE).eq("category_id", headline!.id).not("value", "is", null).order("value", { ascending: false }).order("entity_id").range(OFFSET, OFFSET + Math.min(LIMIT, 1000) - 1);
    if (topError) throw new Error(`could not list who to read: ${topError.message}`);
    const ids = (top ?? []).map((g) => g.entity_id as number);
    people = [];
    for (let i = 0; i < ids.length; i += 200) people.push(...((await db().from("people").select("id, wikipedia_en").in("id", ids.slice(i, i + 200))).data ?? []));
    people.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const p of people.filter((x) => x.wikipedia_en)) {
    let text: string | null;
    try { text = await article(p.wikipedia_en!); } catch (error) { console.log(`honours: stopped early (${(error as Error).message})`); break; }
    stats.players++;
    const career = text && ROLE === "player" ? parseCareerTotals(text) : null;
    if (career) {
      const rows = (["league", "cup", "continental", "other", "total"] as const).flatMap((key) => { const pair = career[key]; return pair ? [{ metric: `career:${key}_apps`, value: pair[0] }, { metric: `career:${key}_goals`, value: pair[1] }] : []; });
      await upsert("entity_metrics", rows.map((r) => ({ entity_type: "player", entity_id: p.id, ...r, as_of: today, source: "wikipedia" })), "entity_type,entity_id,metric");
      stats.with_career++;
    }
    tournamentYears.clear();
    const honours = text ? parseHonours(text, ROLE) : new Map<string, number>();
    // What an earlier reading stored is cleared first, so a corrected reading never leaves old rows behind.
    await db().from("entity_metrics").delete().eq("entity_type", ROLE).eq("entity_id", p.id).or("metric.like.trophy:%,metric.like.trophy_year:%,metric.eq.trophies_total");
    if (honours.size === 0) continue;
    const total = [...honours.values()].reduce((a, n) => a + n, 0);
    await upsert("entity_metrics", [
      { entity_type: ROLE, entity_id: p.id, metric: "trophies_total", value: total, as_of: today, source: "wikipedia" },
      ...[...honours].map(([name, n]) => ({ entity_type: ROLE, entity_id: p.id, metric: `trophy:${name}`, value: n, as_of: today, source: "wikipedia" })),
      // For managers, the year of each national-team title, so the grades credit exactly those tournaments.
      ...(ROLE === "manager" ? [...tournamentYears].flatMap(([name, years]) => [...new Set(years)].map((year) => ({ entity_type: ROLE, entity_id: p.id, metric: `trophy_year:${/World Cup/i.test(name) ? "world_cup" : "continental"}:${year}`, value: 1, as_of: today, source: "wikipedia" }))) : []),
    ], "entity_type,entity_id,metric");
    stats.with_honours++; stats.trophies += total;
  }
  return stats;
});
