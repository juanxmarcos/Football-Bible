/**
 * Gives each stadium a banner photo: its main image on Wikidata (a Wikimedia Commons file), copied once
 * into our storage as a wide, compressed picture. Author and licence are stored and shown as the credit.
 * Usage: npm run import:stadium-images
 */
import sharp from "sharp";
import { db, runJob, selectAll } from "./lib/db";
import { env } from "./lib/env";
import { fetchWithRetry } from "./lib/http";
import { qid, sparql } from "./lib/wikidata";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const stripHtml = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

runJob("stadium-images", "commons", async () => {
  const stadiums = (await selectAll<{ id: number; wikidata_id: string | null; image_url: string | null; image_remote_url: string | null }>("stadiums", "id, wikidata_id, image_url, image_remote_url")).filter((s) => s.wikidata_id);
  const byQid = new Map(stadiums.map((s) => [s.wikidata_id!, s]));

  const fileByStadium = new Map<number, string>();
  const ids = [...byQid.keys()];
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await sparql(`SELECT ?item ?image WHERE { VALUES ?item { ${ids.slice(i, i + 150).map((q) => `wd:${q}`).join(" ")} } ?item wdt:P18 ?image }`);
    for (const r of rows) {
      const stadium = byQid.get(qid(r.item))!;
      if (!fileByStadium.has(stadium.id)) fileByStadium.set(stadium.id, decodeURIComponent(r.image.split("/Special:FilePath/")[1] ?? "").replace(/_/g, " "));
    }
  }

  type Info = { thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value: string }> };
  const infoByFile = new Map<string, Info>();
  const files = [...new Set(fileByStadium.values())].filter(Boolean);
  for (let i = 0; i < files.length; i += 40) {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1280&iiextmetadatafilter=Artist|LicenseShortName|Credit&titles=${encodeURIComponent(files.slice(i, i + 40).map((f) => `File:${f}`).join("|"))}`;
    const json = (await (await fetchWithRetry(url)).json()) as { query?: { normalized?: { from: string; to: string }[]; pages?: Record<string, { title: string; imageinfo?: Info[] }> } };
    const original = new Map((json.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const page of Object.values(json.query?.pages ?? {})) {
      const info = page.imageinfo?.[0];
      if (info) infoByFile.set((original.get(page.title) ?? page.title).replace(/^File:/, ""), info);
    }
    await sleep(1000);
  }

  const publicBase = `${env.supabaseUrl}/storage/v1/object/public/photos/`;
  const credit = (info: Info) => {
    const author = stripHtml(info.extmetadata?.Artist?.value ?? info.extmetadata?.Credit?.value ?? "").slice(0, 80);
    const licence = stripHtml(info.extmetadata?.LicenseShortName?.value ?? "");
    return [author || "Wikimedia Commons", licence].filter(Boolean).join(" · ");
  };
  // Photographs only: diagrams, maps and logos make poor backdrops.
  const usable = (info: Info | undefined): info is Info & { thumburl: string } => Boolean(info?.thumburl && /\.(jpe?g|webp)(\?|$)/i.test(info.thumburl));

  // Phase 1 (fast): every stadium gets a link to its photo straight away, so pages have a backdrop today.
  let linked = 0;
  for (const stadium of stadiums) {
    const info = infoByFile.get(fileByStadium.get(stadium.id) ?? "");
    if (!usable(info) || stadium.image_url) continue;
    await db().from("stadiums").update({ image_url: info.thumburl, image_source_url: info.descriptionurl ?? null, image_credit: credit(info) }).eq("id", stadium.id);
    stadium.image_url = info.thumburl;
    linked++;
  }

  // Phase 2 (slow, resumable): replace each link with our own compressed copy.
  let copied = 0, failed = 0, skipped = 0;
  for (const stadium of stadiums) {
    const info = infoByFile.get(fileByStadium.get(stadium.id) ?? "");
    if (!usable(info)) continue;
    if (stadium.image_url?.startsWith(publicBase) && stadium.image_remote_url === info.thumburl) { skipped++; continue; }
    try {
      const response = await fetchWithRetry(info.thumburl, {}, 3);
      // Wide crop; pages darken it, so moderate quality is enough.
      const banner = await sharp(Buffer.from(await response.arrayBuffer())).resize(1600, 700, { fit: "cover", position: "attention" }).webp({ quality: 68 }).toBuffer();
      const path = `stadiums/${stadium.id}.webp`;
      const { error } = await db().storage.from("photos").upload(path, banner, { contentType: "image/webp", upsert: true, cacheControl: "31536000" });
      if (error) throw new Error(error.message);
      await db().from("stadiums").update({ image_url: `${publicBase}${path}?v=2`, image_remote_url: info.thumburl, image_source_url: info.descriptionurl ?? null, image_credit: credit(info) }).eq("id", stadium.id);
      copied++;
    } catch {
      failed++;
    }
    await sleep(800);
  }
  return { stadiums: stadiums.length, with_image: fileByStadium.size, linked, copied, skipped, failed };
});
