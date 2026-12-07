/**
 * Makes our own copy of the page banners (the neutral ones in src/lib/data/generic-banners.json, and the
 * stadium, trophy and squad photographs on competitions, teams and stadiums), so pages do not depend on
 * Wikimedia's image servers. Each is downloaded once, reduced to 1600px wide and stored in the public
 * "photos" bucket under banners/, with an 800px version for phones under banners/sm/ (written first, so every
 * banner address in our storage has its phone version). Credit and source stay where they are. Safe to run again.
 * Usage: npm run import:banner-copies [-- --limit=200] [--small-only]
 *   --small-only  makes the phone version of banners that were copied before phone versions existed
 */
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { db, runJob, selectAll } from "./lib/db";
import { env } from "./lib/env";
import { userAgent } from "./lib/env";

const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);
const smallOnly = process.argv.includes("--small-only");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const GENERIC = "src/lib/data/generic-banners.json";

runJob("banner-copies", "copies", async () => {
  const publicBase = `${env.supabaseUrl}/storage/v1/object/public/photos/`;
  const copy = async (url: string, path: string): Promise<string> => {
    // One attempt: when the image host asks us to slow down, the loop below pauses for everyone rather than retrying one image.
    const response = await fetch(url, { headers: { "User-Agent": userAgent() } });
    if (!response.ok) throw new Error(`${response.status} for ${url.slice(0, 80)}`);
    const source = Buffer.from(await response.arrayBuffer());
    const small = await sharp(source).resize(800, 800, { fit: "inside", withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
    const smallUpload = await db().storage.from("photos").upload(path.replace(/^(banners|stadiums)\//, "$1/sm/"), small, { contentType: "image/webp", upsert: true, cacheControl: "31536000" });
    if (smallUpload.error) throw new Error(`upload: ${smallUpload.error.message}`);
    if (smallOnly) return url;
    const image = await sharp(source).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
    const { error } = await db().storage.from("photos").upload(path, image, { contentType: "image/webp", upsert: true, cacheControl: "31536000" });
    if (error) throw new Error(`upload: ${error.message}`);
    return `${publicBase}${path}`;
  };
  const stats = { generic: 0, rows: 0, small: 0, failed: 0 };

  if (smallOnly) {
    // Banners already in our storage: read our own copy and write its phone version beside it.
    // Stadium photographs made by import:stadium-images live under stadiums/ and get their phone version the same way.
    const done = new Set<string>();
    for (const folder of ["banners", "stadiums"]) {
      const { data: have } = await db().storage.from("photos").list(`${folder}/sm`, { limit: 10000 });
      for (const f of have ?? []) done.add(`${folder}/${f.name}`);
    }
    const pathOf = (u: string) => u.slice(publicBase.length).split("?")[0];
    const urls = new Set<string>((JSON.parse(readFileSync(GENERIC, "utf8")) as { url: string }[]).map((b) => b.url));
    for (const [table, column] of [["competitions", "banner_url"], ["teams", "banner_url"], ["stadiums", "image_url"], ["people", "banner_url"]] as const) {
      const rows = await selectAll<Record<string, unknown>>(table, `id, ${column}`);
      for (const r of rows) if (typeof r[column] === "string") urls.add(r[column] as string);
    }
    const mine = [...urls].filter((u) => (u.startsWith(`${publicBase}banners/`) || u.startsWith(`${publicBase}stadiums/`)) && !pathOf(u).includes("/sm/") && !done.has(pathOf(u)));
    console.log("banner-copies: phone versions to make:", mine.length);
    for (const url of mine.slice(0, limit)) {
      try { await copy(url, pathOf(url)); stats.small++; } catch (error) { stats.failed++; if (stats.failed <= 3) console.log("banner-copies:", (error as Error).message.slice(0, 100)); }
      if (stats.small % 50 === 0) console.log("banner-copies:", stats, "of", mine.length);
    }
    return stats;
  }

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
  let refused = 0;
  for (const item of pending.slice(0, limit)) {
    try {
      const copied = await copy(item.url, `banners/${item.table}-${item.id}.webp`);
      const { error } = await db().from(item.table).update({ [item.column]: copied }).eq("id", item.id);
      if (error) throw new Error(error.message);
      stats.rows++;
      refused = 0;
    } catch (error) {
      stats.failed++;
      // Three refusals in a row means we are being rate-limited: wait out the ten minutes the host asks for.
      if (++refused >= 3) { console.log(`banner-copies: pausing 10 minutes (${(error as Error).message.slice(0, 60)})`, stats); await sleep(610_000); refused = 0; }
    }
    if ((stats.rows + stats.failed) % 40 === 0) console.log("banner-copies:", stats, "of", pending.length);
    await sleep(4000);
  }
  return stats;
});
