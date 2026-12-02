/**
 * Imports image links.
 *  - Club and national team crests and competition logos: links supplied by the football-data.org API.
 *    These are trademarks of their owners; the site can switch them all off in site.config.ts.
 *  - Player and manager photos: Wikimedia Commons, via each person's Wikidata item. Commons files are
 *    free-licensed and must be credited, so the author and licence are stored with each photo.
 * Usage: npm run import:images [-- --photos-only | --crests-only]
 */
import { CURRENT_SEASON_START } from "./config";
import { db, runJob, selectAll } from "./lib/db";
import { footballData } from "./lib/footballdata";
import { fetchWithRetry } from "./lib/http";
import { qid, sparql } from "./lib/wikidata";

const photosOnly = process.argv.includes("--photos-only");
const crestsOnly = process.argv.includes("--crests-only");
/** Only the top-up of crests and logos from Wikipedia lead images, for clubs added since the last full run. */
const wikipediaOnly = process.argv.includes("--wikipedia-only");
const COMPETITIONS: [slug: string, code: string, season: number][] = [
  ["premier-league", "PL", CURRENT_SEASON_START], ["la-liga", "PD", CURRENT_SEASON_START], ["serie-a", "SA", CURRENT_SEASON_START],
  ["bundesliga", "BL1", CURRENT_SEASON_START], ["ligue-1", "FL1", CURRENT_SEASON_START], ["champions-league", "CL", CURRENT_SEASON_START],
  ["world-cup", "WC", 2026], ["european-championship", "EC", 2024],
  ["championship", "ELC", CURRENT_SEASON_START], ["eredivisie", "DED", CURRENT_SEASON_START], ["primeira-liga", "PPL", CURRENT_SEASON_START],
  ["brasileirao", "BSA", 2026], ["copa-libertadores", "CLI", 2026],
];
const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const stripHtml = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

async function importCrests(): Promise<Record<string, number>> {
  let crests = 0, logos = 0;
  for (const [slug, code, season] of COMPETITIONS) {
    const data = await footballData<{ competition: { emblem?: string | null }; teams: { id: number; crest?: string | null }[] }>(`/competitions/${code}/teams?season=${season}`);
    if (data.competition?.emblem) { await db().from("competitions").update({ logo_url: data.competition.emblem }).eq("slug", slug); logos++; }
    for (const team of data.teams) {
      if (!team.crest) continue;
      const { data: updated } = await db().from("teams").update({ crest_url: team.crest }).eq("football_data_id", team.id).select("id");
      crests += updated?.length ?? 0;
    }
  }
  return { crest_updates: crests, competition_logos: logos };
}

/** Competitions the results API has no emblem for: the logo recorded on Wikidata (a Wikimedia Commons file). */
async function importCompetitionLogos(): Promise<Record<string, number>> {
  const competitions = ((await db().from("competitions").select("id, wikidata_id, logo_url")).data ?? []).filter((c) => c.wikidata_id && !c.logo_url);
  if (competitions.length === 0) return { wikidata_logos: 0 };
  const rows = await sparql(`SELECT ?item ?logo WHERE { VALUES ?item { ${competitions.map((c) => `wd:${c.wikidata_id}`).join(" ")} } ?item wdt:P154 ?logo }`);
  let logos = 0;
  for (const c of competitions) {
    const file = rows.find((r) => r.item.endsWith(`/${c.wikidata_id}`))?.logo.split("/Special:FilePath/")[1];
    if (!file) continue;
    await db().from("competitions").update({ logo_url: `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=128` }).eq("id", c.id);
    logos++;
  }
  return { wikidata_logos: logos };
}

/**
 * Crests and logos that neither the results API nor Wikimedia Commons has: the lead image of the English
 * Wikipedia article, kept only when its file name says it is a logo or crest (not a team photo or a stadium).
 */
async function importWikipediaEmblems(): Promise<Record<string, number>> {
  const competitions = ((await db().from("competitions").select("id, wikidata_id, logo_url").limit(1000)).data ?? []).filter((c) => c.wikidata_id && !c.logo_url);
  const teams = (await selectAll<{ id: number; kind: string; wikidata_id: string | null; crest_url: string | null }>("teams", "id, kind, wikidata_id, crest_url")).filter((t) => t.kind === "club" && t.wikidata_id && !t.crest_url);
  const wanted = new Map<string, { table: "competitions" | "teams"; column: "logo_url" | "crest_url"; id: number }>();
  for (const c of competitions) wanted.set(c.wikidata_id as string, { table: "competitions", column: "logo_url", id: c.id as number });
  for (const t of teams) wanted.set(t.wikidata_id!, { table: "teams", column: "crest_url", id: t.id });
  const titleOf = new Map<string, string>();
  for (const batch of chunk([...wanted.keys()], 200)) {
    const rows = await sparql(`SELECT ?item ?title WHERE { VALUES ?item { ${batch.map((q) => `wd:${q}`).join(" ")} } ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title }`);
    for (const r of rows) titleOf.set(qid(r.item), r.title);
  }
  const EMBLEM = /logo|crest|badge|emblem|escudo|wappen|shield|\.svg/i;
  let logos = 0, crests = 0;
  const entries = [...titleOf];
  for (const batch of chunk(entries, 50)) {
    const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=thumbnail|name&pithumbsize=240&pilicense=any&redirects=1&titles=${encodeURIComponent(batch.map(([, title]) => title).join("|"))}`;
    const json = (await (await fetchWithRetry(url)).json()) as { query?: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages?: Record<string, { title: string; pageimage?: string; thumbnail?: { source: string } }> } };
    const back = new Map<string, string>();
    for (const n of [...(json.query?.normalized ?? []), ...(json.query?.redirects ?? [])]) back.set(n.to, back.get(n.from) ?? n.from);
    for (const page of Object.values(json.query?.pages ?? {})) {
      if (!page.thumbnail?.source || !page.pageimage || !EMBLEM.test(page.pageimage)) continue;
      const original = back.get(page.title) ?? page.title;
      const item = batch.find(([, title]) => title === original || title === page.title)?.[0];
      const target = item ? wanted.get(item) : undefined;
      if (!target) continue;
      await db().from(target.table).update({ [target.column]: page.thumbnail.source }).eq("id", target.id);
      if (target.table === "teams") crests++; else logos++;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return { wikipedia_logos: logos, wikipedia_crests: crests, looked_up: entries.length };
}

async function importPhotos(): Promise<Record<string, number>> {
  // --missing-only looks only at people without a photo, which is what a top-up after adding people needs.
  const missingOnly = process.argv.includes("--missing-only");
  const people = (await selectAll<{ id: number; wikidata_id: string | null; photo_remote_url: string | null; photo_url: string | null }>("people", "id, wikidata_id, photo_remote_url, photo_url")).filter((p) => p.wikidata_id && (!missingOnly || !p.photo_url));
  // Photos we already hold our own copy of (see photo-copies.ts) are left alone unless the source image changed.
  const copiedFrom = new Map(people.map((p) => [p.id, p.photo_remote_url]));
  const idByQid = new Map(people.map((p) => [p.wikidata_id!, p.id]));

  // 1. Each person's main image on Wikidata (property P18): a file on Wikimedia Commons.
  const fileByPerson = new Map<number, string>();
  for (const batch of chunk([...idByQid.keys()], 200)) {
    const rows = await sparql(`SELECT ?person ?image WHERE { VALUES ?person { ${batch.map((q) => `wd:${q}`).join(" ")} } ?person wdt:P18 ?image }`);
    for (const r of rows) {
      const id = idByQid.get(qid(r.person))!;
      if (!fileByPerson.has(id)) fileByPerson.set(id, decodeURIComponent(r.image.split("/Special:FilePath/")[1] ?? "").replace(/_/g, " "));
    }
  }

  // 2. Thumbnail link, author and licence for each file, from the Commons API. Each batch is saved as soon as
  //    it is read, so a run that is cut short keeps what it found.
  type Info = { thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value: string }> };
  const peopleByFile = new Map<string, number[]>();
  for (const [id, file] of fileByPerson) if (file) peopleByFile.set(file, [...(peopleByFile.get(file) ?? []), id]);
  let photos = 0;
  for (const batch of chunk([...peopleByFile.keys()], 40)) {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=320&iiextmetadatafilter=Artist|LicenseShortName|Credit&titles=${encodeURIComponent(batch.map((f) => `File:${f}`).join("|"))}`;
    let json: { query?: { normalized?: { from: string; to: string }[]; pages?: Record<string, { title: string; imageinfo?: Info[] }> } };
    try { json = (await (await fetchWithRetry(url)).json()) as typeof json; } catch (error) { console.log(`photos: stopped early (${(error as Error).message.slice(0, 60)}); ${photos} saved`); break; }
    const original = new Map((json.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const page of Object.values(json.query?.pages ?? {})) {
      const info = page.imageinfo?.[0];
      if (!info?.thumburl) continue;
      const file = (original.get(page.title) ?? page.title).replace(/^File:/, "");
      const author = stripHtml(info.extmetadata?.Artist?.value ?? info.extmetadata?.Credit?.value ?? "").slice(0, 80);
      const licence = stripHtml(info.extmetadata?.LicenseShortName?.value ?? "");
      const credit = [author || "Wikimedia Commons", licence].filter(Boolean).join(" · ");
      for (const id of peopleByFile.get(file) ?? []) {
        if (copiedFrom.get(id) === info.thumburl) continue;
        const { error } = await db().from("people").update({ photo_url: info.thumburl, photo_credit: credit, photo_source_url: info.descriptionurl ?? null }).eq("id", id);
        if (!error) photos++;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { people_with_wikidata: people.length, photos };
}

runJob("images", "football-data+commons", async () => ({
  ...(photosOnly || wikipediaOnly ? {} : await importCrests()),
  ...(photosOnly || wikipediaOnly ? {} : await importCompetitionLogos()),
  ...(photosOnly || process.argv.includes("--no-wikipedia") ? {} : await importWikipediaEmblems()),
  ...(crestsOnly || wikipediaOnly ? {} : await importPhotos()),
}));
