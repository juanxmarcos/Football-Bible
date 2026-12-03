/**
 * Makes our own copy of the page banners (the neutral ones in src/lib/data/generic-banners.json, and the
 * stadium, trophy and squad photographs on competitions, teams and stadiums), so pages do not depend on
 * Wikimedia's image servers. Each is downloaded once, reduced to 1600px wide and stored in the public
 * "photos" bucket under banners/. Credit and source stay where they are. Safe to run again.
 * Usage: npm run import:banner-copies [-- --limit=200]
 */
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { db, runJob, selectAll } from "./lib/db";
import { env } from "./lib/env";
import { fetchWithRetry } from "./lib/http";

const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const GENERIC = "src/lib/data/generic-banners.json";

runJob("banner-copies", "copies", async () => {
  const publicBase = `${env.supabaseUrl}/storage/v1/object/public/photos/`;
  const copy = async (url: string, path: string): Promise<string> => {
    const response = await fetchWithRetry(url, {}, 3);
    const image = await sharp(Buffer.from(await response.arrayBuffer())).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
    const { error } = await db().storage.from("photos").upload(path, image, { contentType: "image/webp", upsert: true, cacheControl: "31536000" });
    if (error) throw new Error(`upload: ${error.message}`);
    return `${publicBase}${path}`;
  };
  const stats = { generic: 0, rows: 0, failed: 0 };

  // The neutral banners live in a file that ships with the site.
  const generic = JSON.parse(readFileSync(GENERIC, "utf8")) as { url: string }[];
  for (const [i, banner] of generic.entries()) {
    if (banner.url.startsWith(publicBase)) continue;
    try { banner.url = await copy(banner.url, `banners/generic-${i}.webp`); stats.generic++; } catch (error) { stats.failed++; console.log(`banner-copies: generic ${i}: ${(error as Error).message.slice(0, 80)}`); }
    await sleep(1500);
  }
  writeFileSync(GENERIC, JSON.stringify(generic, null, 2) + "\n");

  // Competitions and teams keep theirs in banner_url, people too; stadium photographs are in image_url.
  const pending: { table: string; column: string; id: number; url: string }[] = [];
  for (const [table, column] of [["competitions", "banner_url"], ["teams", "banner_url"], ["stadiums", "image_url"], ["people", "banner_url"]] as const) {
    const rows = await selectAll<Record<string, unknown>>(table, `id, ${column}`);
    pending.push(...rows.filter((r) => typeof r[column] === "string" && !(r[column] as string).startsWith(publicBase)).map((r) => ({ table, column, id: r.id as number, url: r[column] as string })));
  }
  for (const item of pending.slice(0, limit)) {
    try {
      const copied = await copy(item.url, `banners/${item.table}-${item.id}.webp`);
      const { error } = await db().from(item.table).update({ [item.column]: copied }).eq("id", item.id);
      if (error) throw new Error(error.message);
      stats.rows++;
    } catch { stats.failed++; }
    if (stats.rows % 40 === 0) console.log("banner-copies:", stats, "of", pending.length);
    await sleep(1500);
  }
  return stats;
});
