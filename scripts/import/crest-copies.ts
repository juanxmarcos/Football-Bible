/**
 * Makes our own copy of every club crest and competition logo, so pages do not depend on other sites' image
 * servers (which throttle hot-linked images, leaving blanks). Each image is downloaded once, fitted into a
 * 128px box with its transparency kept, and stored in the public "photos" bucket under crests/ and logos/.
 * Run after import:images; an image that fails is picked up again on the next run.
 * Usage: npm run import:crest-copies [-- --limit=200]
 */
import sharp from "sharp";
import { db, runJob, selectAll } from "./lib/db";
import { env } from "./lib/env";
import { fetchWithRetry } from "./lib/http";

const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

runJob("crest-copies", "copies", async () => {
  const publicBase = `${env.supabaseUrl}/storage/v1/object/public/photos/`;
  const teams = (await selectAll<{ id: number; crest_url: string | null }>("teams", "id, crest_url")).filter((t) => t.crest_url && !t.crest_url.startsWith(publicBase));
  const competitions = (((await db().from("competitions").select("id, logo_url").limit(1000)).data ?? []) as { id: number; logo_url: string | null }[]).filter((c) => c.logo_url && !c.logo_url.startsWith(publicBase));
  const pending = [
    ...competitions.map((c) => ({ table: "competitions" as const, column: "logo_url", id: c.id, url: c.logo_url!, path: `logos/${c.id}.webp` })),
    ...teams.map((t) => ({ table: "teams" as const, column: "crest_url", id: t.id, url: t.crest_url!, path: `crests/${t.id}.webp` })),
  ].slice(0, limit);
  let copied = 0, failed = 0;
  const errors = new Map<string, number>();
  const copyOne = async (item: (typeof pending)[number]) => {
    try {
      const response = await fetchWithRetry(item.url, {}, 2);
      // Vector images are drawn large enough to stay sharp; everything ends up inside a 128px box, never enlarged.
      const image = await sharp(Buffer.from(await response.arrayBuffer()), { density: 300 }).resize(128, 128, { fit: "inside", withoutEnlargement: true }).webp({ quality: 90, alphaQuality: 100 }).toBuffer();
      const { error } = await db().storage.from("photos").upload(item.path, image, { contentType: "image/webp", upsert: true, cacheControl: "31536000" });
      if (error) throw new Error(`upload: ${error.message}`);
      const { error: updateError } = await db().from(item.table).update({ [item.column]: `${publicBase}${item.path}` }).eq("id", item.id);
      if (updateError) throw new Error(`update: ${updateError.message}`);
      copied++;
    } catch (error) {
      failed++;
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 60);
      errors.set(message, (errors.get(message) ?? 0) + 1);
    }
  };
  for (let i = 0; i < pending.length; i += 3) {
    await Promise.all(pending.slice(i, i + 3).map(copyOne));
    if ((i / 3) % 60 === 0) console.log(`crest-copies: ${copied} copied, ${failed} failed of ${pending.length}`, Object.fromEntries(errors));
    await sleep(350);
  }
  console.log(`crest-copies: ${copied} copied, ${failed} failed of ${pending.length}`, Object.fromEntries(errors));
  return { pending: pending.length, copied, failed };
});
