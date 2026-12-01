/**
 * Page backdrops that show the subject itself (photos from Wikimedia Commons, credited on the page):
 *  - competitions: the trophy or a final (Wikidata image, otherwise a Commons search for the trophy)
 *  - national teams, and clubs without a stadium photo: a squad photo (Wikidata image)
 *  - players and managers: a wide photo from their own Commons category
 *  - a few neutral football photos for pages that are about no one in particular
 * Only links and credits are stored; nothing is downloaded. Resumable: people already checked are skipped.
 * Hand-checked competition photos live in data/mappings/competition-banners.json.
 * Usage: npm run import:banners [-- --people-only | --skip-people | --competitions-pinned-only] [--limit=500]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db, runJob, selectAll } from "./lib/db";
import { fetchWithRetry } from "./lib/http";
import { qid, sparql } from "./lib/wikidata";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const flag = (name: string) => process.argv.includes(`--${name}`);
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const stripHtml = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

type Info = { thumburl?: string; descriptionurl?: string; width?: number; height?: number; mime?: string; extmetadata?: Record<string, { value: string }> };
type Picked = { url: string; credit: string; source: string | null };
const API = "https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&iiextmetadatafilter=Artist|LicenseShortName|Credit";
const BAD_NAME = /logo|crest|badge|kit|map|diagram|chart|signature|autograph|stamp|coat of arms|escudo|flag|ticket|poster|\.svg/i;

function credit(info: Info): string {
  const author = stripHtml(info.extmetadata?.Artist?.value ?? info.extmetadata?.Credit?.value ?? "").slice(0, 80);
  const licence = stripHtml(info.extmetadata?.LicenseShortName?.value ?? "");
  return [author || "Wikimedia Commons", licence].filter(Boolean).join(" · ");
}
const toPicked = (info: Info): Picked => ({ url: info.thumburl!, credit: credit(info), source: info.descriptionurl ?? null });
const isPhoto = (title: string, info: Info | undefined) => Boolean(info?.thumburl && info.mime === "image/jpeg" && !BAD_NAME.test(title));

async function pages(url: string): Promise<{ title: string; info: Info }[]> {
  const json = (await (await fetchWithRetry(url)).json()) as { query?: { pages?: Record<string, { title: string; imageinfo?: Info[] }> } };
  return Object.values(json.query?.pages ?? {}).filter((p) => p.imageinfo?.[0]).map((p) => ({ title: p.title, info: p.imageinfo![0] }));
}

/** Wikidata "image" values for a set of items, each resolved to a Commons photo; `prefer` ranks several. */
async function wikidataImages(qids: string[], prefer: RegExp): Promise<Map<string, Picked>> {
  const filesByItem = new Map<string, string[]>();
  for (let i = 0; i < qids.length; i += 150) {
    const rows = await sparql(`SELECT ?item ?image WHERE { VALUES ?item { ${qids.slice(i, i + 150).map((q) => `wd:${q}`).join(" ")} } ?item wdt:P18 ?image }`);
    for (const r of rows) {
      const file = decodeURIComponent(r.image.split("/Special:FilePath/")[1] ?? "").replace(/_/g, " ");
      if (file) filesByItem.set(qid(r.item), [...(filesByItem.get(qid(r.item)) ?? []), file]);
    }
  }
  const files = [...new Set([...filesByItem.values()].flat())];
  const infoByFile = new Map<string, Info>();
  for (let i = 0; i < files.length; i += 40) {
    const url = `${API}&titles=${encodeURIComponent(files.slice(i, i + 40).map((f) => `File:${f}`).join("|"))}`;
    const json = (await (await fetchWithRetry(url)).json()) as { query?: { normalized?: { from: string; to: string }[]; pages?: Record<string, { title: string; imageinfo?: Info[] }> } };
    const original = new Map((json.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const page of Object.values(json.query?.pages ?? {})) if (page.imageinfo?.[0]) infoByFile.set((original.get(page.title) ?? page.title).replace(/^File:/, ""), page.imageinfo[0]);
    await sleep(1000);
  }
  const out = new Map<string, Picked>();
  for (const [item, list] of filesByItem) {
    const usable = list.filter((f) => isPhoto(f, infoByFile.get(f))).sort((a, b) => Number(prefer.test(b)) - Number(prefer.test(a)));
    if (usable[0]) out.set(item, toPicked(infoByFile.get(usable[0])!));
  }
  return out;
}

/** The best wide photograph among Commons results: landscape, large, close to a banner shape. */
function bestWide(list: { title: string; info: Info }[], prefer?: RegExp): Picked | null {
  const scored = list.filter(({ title, info }) => isPhoto(title, info) && (info.width ?? 0) >= 1000 && (info.width ?? 0) / (info.height ?? 1) >= 1.25 && (info.width ?? 0) / (info.height ?? 1) <= 3)
    .map(({ title, info }) => ({ info, score: Math.min(info.width!, 3000) / 3000 - Math.abs(info.width! / info.height! - 1.7) * 0.3 + (prefer?.test(title) ? 1 : 0) }))
    .sort((a, b) => b.score - a.score);
  return scored[0] ? toPicked(scored[0].info) : null;
}
const search = (query: string, limit = 12) => pages(`${API}&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}`);

/** Resolves the hand-picked neutral photos (data/mappings/generic-banners.json) and writes them for the site. */
async function writeGeneric(): Promise<number> {
  const files = JSON.parse(readFileSync(join(process.cwd(), "data", "mappings", "generic-banners.json"), "utf8")) as string[];
  const json = (await (await fetchWithRetry(`${API}&titles=${encodeURIComponent(files.map((f) => `File:${f}`).join("|"))}`)).json()) as { query?: { normalized?: { from: string; to: string }[]; pages?: Record<string, { title: string; imageinfo?: Info[] }> } };
  const original = new Map((json.query?.normalized ?? []).map((n) => [n.to, n.from]));
  const byFile = new Map(Object.values(json.query?.pages ?? {}).filter((p) => p.imageinfo?.[0]?.thumburl).map((p) => [(original.get(p.title) ?? p.title).replace(/^File:/, ""), toPicked(p.imageinfo![0])]));
  const out = files.flatMap((f) => { const p = byFile.get(f); return p ? [{ url: p.url, credit: p.credit, sourceUrl: p.source, caption: null }] : []; });
  if (out.length) writeFileSync(join(process.cwd(), "src", "lib", "data", "generic-banners.json"), JSON.stringify(out, null, 2) + "\n");
  return out.length;
}

runJob("banners", "commons", async () => {
  if (flag("generic-only")) return { generic: await writeGeneric() };
  const stats: Record<string, number> = {};

  if (!flag("people-only")) {
    // Competitions: trophy first.
    const trophy = /troph|trofeo|troféu|pokal|coupe|copa|cup|final|winner|champion|celebrat|lift/i;
    // Hand-checked choices win: a file name pins that photo, null means "use a neutral photo instead".
    const overrides = JSON.parse(readFileSync(join(process.cwd(), "data", "mappings", "competition-banners.json"), "utf8")) as Record<string, string | null>;
    const pinned = new Map<string, Picked>();
    const pinnedFiles = Object.values(overrides).filter((f): f is string => Boolean(f));
    if (pinnedFiles.length) {
      const json = (await (await fetchWithRetry(`${API}&titles=${encodeURIComponent(pinnedFiles.map((f) => `File:${f}`).join("|"))}`)).json()) as { query?: { normalized?: { from: string; to: string }[]; pages?: Record<string, { title: string; imageinfo?: Info[] }> } };
      const original = new Map((json.query?.normalized ?? []).map((n) => [n.to, n.from]));
      for (const page of Object.values(json.query?.pages ?? {})) if (page.imageinfo?.[0]?.thumburl) pinned.set((original.get(page.title) ?? page.title).replace(/^File:/, ""), toPicked(page.imageinfo[0]));
    }
    const competitions = await selectAll<{ id: number; slug: string; name: string; wikidata_id: string | null; banner_url: string | null }>("competitions", "id, slug, name, wikidata_id, banner_url");
    const auto = flag("competitions-pinned-only") ? new Map<string, Picked>() : await wikidataImages(competitions.flatMap((c) => (c.wikidata_id && !(c.slug in overrides) ? [c.wikidata_id] : [])), trophy);
    stats.competitions = 0;
    for (const c of competitions) {
      let picked: Picked | null = null;
      if (c.slug in overrides) {
        picked = overrides[c.slug] ? pinned.get(overrides[c.slug]!) ?? null : null;
        if (!picked) { await db().from("competitions").update({ banner_url: null, banner_credit: null, banner_source_url: null }).eq("id", c.id); continue; }
      } else if (flag("competitions-pinned-only")) {
        continue;
      } else {
        picked = (c.wikidata_id ? auto.get(c.wikidata_id) : null) ?? null;
        if (!picked && !c.banner_url) {
          picked = bestWide(await search(`"${c.name}" trophy`), trophy);
          await sleep(1500);
        }
        if (!picked) continue;
      }
      await db().from("competitions").update({ banner_url: picked.url, banner_credit: picked.credit, banner_source_url: picked.source }).eq("id", c.id);
      stats.competitions++;
    }
    if (flag("competitions-pinned-only")) return stats;

    // National teams, and clubs whose stadium has no photo: a photo of the team itself.
    const squad = /team|squad|xi\b|line.?up|starting|equipo|selecci|mannschaft|world cup|v |vs/i;
    const teams = await selectAll<{ id: number; kind: string; wikidata_id: string | null; stadiums: { image_url: string | null } | null }>("teams", "id, kind, wikidata_id, stadiums(image_url)");
    const wanted = teams.filter((t) => t.wikidata_id && (t.kind === "national" || !t.stadiums?.image_url));
    const teamImages = await wikidataImages(wanted.map((t) => t.wikidata_id!), squad);
    stats.teams = 0;
    for (const t of wanted) {
      const picked = teamImages.get(t.wikidata_id!);
      if (!picked) continue;
      await db().from("teams").update({ banner_url: picked.url, banner_credit: picked.credit, banner_source_url: picked.source }).eq("id", t.id);
      stats.teams++;
    }

    // Neutral photos for pages about no one in particular: hand-picked big-match stadium shots.
    // The first one is the home page's.
    stats.generic = await writeGeneric();
  }

  if (!flag("skip-people")) {
    // People: a wide photo from their own Commons category. Those with a portrait first (the better known).
    const limit = Number(arg("limit") ?? 100000);
    const people = (await selectAll<{ id: number; wikidata_id: string | null; photo_url: string | null; banner_checked_at: string | null }>("people", "id, wikidata_id, photo_url, banner_checked_at"))
      .filter((p) => p.wikidata_id && !p.banner_checked_at).sort((a, b) => Number(Boolean(b.photo_url)) - Number(Boolean(a.photo_url))).slice(0, limit);
    const category = new Map<string, string>();
    for (let i = 0; i < people.length; i += 200) {
      const rows = await sparql(`SELECT ?item ?cat WHERE { VALUES ?item { ${people.slice(i, i + 200).map((p) => `wd:${p.wikidata_id}`).join(" ")} } ?item wdt:P373 ?cat }`);
      for (const r of rows) category.set(qid(r.item), r.cat);
    }
    stats.people = 0; stats.people_checked = 0;
    for (const person of people) {
      const cat = category.get(person.wikidata_id!);
      let picked: Picked | null = null;
      if (cat) {
        try {
          picked = bestWide(await pages(`${API}&generator=categorymembers&gcmtype=file&gcmlimit=80&gcmtitle=${encodeURIComponent(`Category:${cat}`)}`));
        } catch { continue; }
        await sleep(700);
      }
      await db().from("people").update({ banner_checked_at: new Date().toISOString(), ...(picked ? { banner_url: picked.url, banner_credit: picked.credit, banner_source_url: picked.source } : {}) }).eq("id", person.id);
      stats.people_checked++;
      if (picked) stats.people++;
    }
  }
  return stats;
});
