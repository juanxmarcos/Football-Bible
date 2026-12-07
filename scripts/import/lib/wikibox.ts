/** Reading match boxes from Wikipedia articles: shared by the importers that use them. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchWithRetry } from "./http";

const API = "https://en.wikipedia.org/w/api.php";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let lastCall = 0, lastRaw = 0;
/** One request at a time, spaced out, as Wikimedia asks of automated clients. */
export async function api(params: Record<string, string>): Promise<Record<string, unknown>> {
  for (let attempt = 1; ; attempt++) {
    const wait = lastCall + 3000 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const response = await fetchWithRetry(`${API}?${new URLSearchParams({ format: "json", formatversion: "2", maxlag: "5", ...params })}`);
    const text = await response.text();
    try { const json = JSON.parse(text); if (!json.error || json.error.code !== "maxlag") return json; } catch { /* a plain-text "too many requests" notice */ }
    if (attempt >= 6) throw new Error(`Wikipedia would not answer for ${JSON.stringify(params).slice(0, 120)}`);
    await sleep(5000 * attempt);
  }
}
/** The source of an article, following a redirect; null when there is no such article. */
export async function wikitext(title: string, hops = 0): Promise<string | null> {
  const wait = lastRaw + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRaw = Date.now();
  let text: string;
  try { text = await (await fetchWithRetry(`https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title.replace(/ /g, "_"))}&action=raw`)).text(); } catch (error) { if (/^404/.test((error as Error).message)) return null; throw error; }
  const redirect = text.match(/^#REDIRECT\s*\[\[([^\]|#]+)/i);
  return redirect && hops < 3 ? wikitext(redirect[1].trim(), hops + 1) : text;
}
export const CACHE = join(process.cwd(), "data", "mappings", "wiki-items.json");
export const known: Record<string, string> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
/** Wikidata items of articles, following redirects. */
export async function itemsOf(all: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(all.filter((t) => known[t]).map((t) => [t, known[t]]));
  const titles = all.filter((t) => !known[t]);
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const json = (await api({ action: "query", prop: "pageprops", ppprop: "wikibase_item", redirects: "1", titles: batch.join("|") })) as { query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages?: { title: string; pageprops?: { wikibase_item?: string } }[] } };
    const item = new Map((json.query?.pages ?? []).map((p) => [p.title, p.pageprops?.wikibase_item]));
    const step = new Map([...(json.query?.normalized ?? []), ...(json.query?.redirects ?? [])].map((r) => [r.from, r.to]));
    for (const t of batch) {
      let end = t;
      for (let hop = 0; hop < 4 && step.has(end); hop++) end = step.get(end)!;
      const q = item.get(end);
      if (q) { out.set(t, q); known[t] = q; }
    }
  }
  if (titles.length) writeFileSync(CACHE, JSON.stringify(known, null, 1));
  return out;
}

export type Scorer = { home: boolean; title: string | null; name: string; minute: number | null; added: number | null; kind: "goal" | "penalty" | "own_goal" };
/** Scorers of one side, as the match box lists them: a name, then {{goal|minute|note|minute|note…}}. */
export function scorers(raw: string | undefined, home: boolean): Scorer[] {
  const out: Scorer[] = [];
  for (const entry of clean(raw ?? "").split(/<br\s*\/?>|\n\*|\{\{\s*(?:ubl|unbulleted list|plainlist)\s*\|/i)) {
    const tpl = entry.match(/\{\{\s*goal\s*\|([^}]*)\}\}/i);
    if (!tpl) continue;
    const who = parseTeam(entry.slice(0, tpl.index));
    const name = who.label.replace(/^[\s*|]+|[\s*|]+$/g, "").trim();
    if (!name || name.length > 60) continue;
    const parts = tpl[1].split("|").map((x) => x.trim());
    for (let i = 0; i < parts.length; i += 2) {
      const m = parts[i].match(/^(\d+)(?:\+(\d+))?/);
      if (!m) continue;
      const note = (parts[i + 1] ?? "").toLowerCase();
      out.push({ home, title: who.title, name, minute: Number(m[1]), added: m[2] ? Number(m[2]) : null, kind: /o\.?g/.test(note) ? "own_goal" : /pen/.test(note) ? "penalty" : "goal" });
    }
  }
  return out;
}

export type Box = { goals: Scorer[]; date: string | null; home: { title: string | null; label: string }; away: { title: string | null; label: string }; score: [number, number] | null; aet: boolean; pens: [number, number] | null; round: string; leg: number | null; venue: string | null };

/** Splits template source at the bars that separate its parameters, leaving nested templates and links whole. */
export function params(body: string): Map<string, string> {
  const parts: string[] = [];
  let depth = 0, current = "";
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === "{{" || two === "[[") { depth++; current += two; i++; } else if (two === "}}" || two === "]]") { depth--; current += two; i++; } else if (body[i] === "|" && depth === 0) { parts.push(current); current = ""; } else current += body[i];
  }
  parts.push(current);
  const out = new Map<string, string>();
  for (const p of parts.slice(1)) { const eq = p.indexOf("="); if (eq > 0) out.set(p.slice(0, eq).trim().toLowerCase(), p.slice(eq + 1).trim()); }
  return out;
}
export const clean = (v: string) => v.replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>/g, "").replace(/<ref[\s\S]*?<\/ref>/g, "").replace(/'''?/g, "").replace(/&ndash;|&minus;|&mdash;/g, "–").replace(/&nbsp;/g, " ").trim();
export const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export function parseDate(raw: string): string | null {
  const v = clean(raw);
  const iso = (y: number, m: number, d: number) => (y > 1850 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);
  const tpl = v.match(/\{\{\s*(?:start ?date|dts|date)[^|}]*\|\s*(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/i);
  if (tpl) return iso(Number(tpl[1]), Number(tpl[2]), Number(tpl[3]));
  const dmy = v.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (dmy && MONTHS.includes(dmy[2].toLowerCase())) return iso(Number(dmy[3]), MONTHS.indexOf(dmy[2].toLowerCase()) + 1, Number(dmy[1]));
  const mdy = v.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdy && MONTHS.includes(mdy[1].toLowerCase())) return iso(Number(mdy[3]), MONTHS.indexOf(mdy[1].toLowerCase()) + 1, Number(mdy[2]));
  const plain = v.match(/(\d{4})-(\d{2})-(\d{2})/);
  return plain ? iso(Number(plain[1]), Number(plain[2]), Number(plain[3])) : null;
}
export function parseTeam(raw: string): { title: string | null; label: string } {
  const v = clean(raw);
  const link = v.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/);
  if (link) return { title: link[1].trim().replace(/_/g, " "), label: (link[2] ?? link[1]).trim() };
  return { title: null, label: v.replace(/\{\{[^}]*\}\}/g, "").trim() };
}
export const pairOf = (raw: string | undefined): [number, number] | null => {
  const m = clean(raw ?? "").replace(/\{\{\s*score link\s*\|([^}]*)\}\}/gi, (_, inner: string) => inner.split("|").find((x) => /^\s*\d+\s*[–—−-]\s*\d+\s*$/.test(x)) ?? "").replace(/\[\[[^\]|]*\|/g, "").match(/(\d+)\s*[–—−-]\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
};
export const IGNORED_HEADINGS = /^(match(es)?( details| summary)?|details|summary|road to the final|background|venue|teams|qualified teams|officials|format|results?|overview|fixtures?|bracket|report|first leg|second leg|replay|notes|references)$/i;

export function boxes(text: string, defaultRound: string): Box[] {
  const out: Box[] = [];
  const headings = [...text.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map((h) => ({ at: h.index!, name: h[2].replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'''?/g, "").trim() }));
  const starts = [...text.matchAll(/\{\{\s*(?:#invoke:\s*)?foot ?ball ?box[^|}\n]*/gi)];
  for (const s of starts) {
    let depth = 0, end = -1;
    for (let i = s.index!; i < text.length - 1; i++) {
      const two = text.slice(i, i + 2);
      if (two === "{{") { depth++; i++; } else if (two === "}}") { depth--; i++; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) continue;
    const p = params(text.slice(s.index! + 2, end - 2));
    if (!p.has("team1") || !p.has("team2")) continue;
    const before = headings.filter((h) => h.at < s.index!);
    const leg = /second leg/i.test(before.at(-1)?.name ?? "") ? 2 : /first leg/i.test(before.at(-1)?.name ?? "") ? 1 : null;
    const named = clean(p.get("round") ?? "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/^(match|game|tie)\s*\d+.*$/i, "");
    const round = named || [...before].reverse().find((h) => !IGNORED_HEADINGS.test(h.name))?.name || defaultRound;
    const scoreRaw = p.get("score") ?? "";
    out.push({
      goals: [...scorers(p.get("goals1"), true), ...scorers(p.get("goals2"), false)],
      date: parseDate(p.get("date") ?? ""), home: parseTeam(p.get("team1")!), away: parseTeam(p.get("team2")!), score: pairOf(scoreRaw),
      aet: /^(y|yes|true|1)/i.test(clean(p.get("aet") ?? "")) || /a\.e\.t|\{\{\s*aet/i.test(scoreRaw), pens: pairOf(p.get("penaltyscore")),
      round: /^(match(es)?|details)$/i.test(round) ? defaultRound : round.slice(0, 80), leg, venue: clean(p.get("stadium") ?? "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^}]*\}\}/g, "").trim().slice(0, 120) || null,
    });
  }
  return out;
}

