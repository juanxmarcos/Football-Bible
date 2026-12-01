/**
 * Makes our own small copy of each player photo, so pages do not depend on Wikimedia's image servers
 * (which limit how many images one visitor may load at once). Each photo is downloaded once, cropped to a
 * 192px square and stored in the public "photos" bucket. Author and licence stay on the person's row.
 * Run after import:images. Usage: npm run import:photo-copies [-- --limit=200]
 */
import sharp from "sharp";
import { db, runJob, selectAll } from "./lib/db";
import { env } from "./lib/env";
import { fetchWithRetry } from "./lib/http";

const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

runJob("photo-copies", "commons", async () => {
  const people = await selectAll<{ id: number; photo_url: string | null; photo_remote_url: string | null }>("people", "id, photo_url, photo_remote_url");
  const publicBase = `${env.supabaseUrl}/storage/v1/object/public/photos/`;
  // Still pointing at Wikimedia: not copied yet.
  const pending = people.filter((p) => p.photo_url && !p.photo_url.startsWith(publicBase)).slice(0, limit);
  let copied = 0, failed = 0;
  const errors = new Map<string, number>();
  const copyOne = async (person: (typeof pending)[number]) => {
    try {
      // One attempt per photo: a photo that fails is simply picked up again on the next run.
      const response = await fetchWithRetry(person.photo_url!, {}, 2);
      const square = await sharp(Buffer.from(await response.arrayBuffer())).resize(192, 192, { fit: "cover", position: "top" }).webp({ quality: 78 }).toBuffer();
      const path = `${person.id}.webp`;
      const { error } = await db().storage.from("photos").upload(path, square, { contentType: "image/webp", upsert: true, cacheControl: "31536000" });
      if (error) throw new Error(`upload: ${error.message}`);
      await db().from("people").update({ photo_url: `${publicBase}${path}`, photo_remote_url: person.photo_url }).eq("id", person.id);
      copied++;
    } catch (error) {
      failed++;
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 60);
      errors.set(message, (errors.get(message) ?? 0) + 1);
    }
  };
  // Three at a time, with a short pause between groups, stays gentle with Wikimedia's servers.
  for (let i = 0; i < pending.length; i += 3) {
    await Promise.all(pending.slice(i, i + 3).map(copyOne));
    if ((i / 3) % 50 === 0) console.log(`photo-copies: ${copied} copied, ${failed} failed of ${pending.length}`, Object.fromEntries(errors));
    await sleep(300);
  }
  return { pending: pending.length, copied, failed };
});
