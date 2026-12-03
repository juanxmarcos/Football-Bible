/** Countries whose flag code has no file: npx tsx --env-file=.env.local scripts/tools/iso.ts */
import { readdirSync } from "node:fs";
import { db } from "../import/lib/db";
(async () => {
  const held = new Set(readdirSync("public/flags").map((f) => f.replace(".svg", "")));
  const { data } = await db().from("countries").select("id, name, iso2").not("iso2", "is", null).limit(1000);
  console.log((data ?? []).filter((c) => !held.has(String(c.iso2).toLowerCase())).map((c) => `${c.name}=${c.iso2}`).join(", "));
})();
