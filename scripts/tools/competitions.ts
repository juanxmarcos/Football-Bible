/** Lists competition slugs: npx tsx --env-file=.env.local scripts/tools/competitions.ts */
import { db } from "../import/lib/db";
(async () => { const { data } = await db().from("competitions").select("slug").order("sort_order"); console.log((data ?? []).map((c) => c.slug).join(" ")); })();
