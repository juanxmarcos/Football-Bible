/** Counts rows: npx tsx --env-file=.env.local scripts/tools/count.ts people photo_url=null  (filters: col=value, col=null, col!=null) */
import { db } from "../import/lib/db";
(async () => {
  const [table, ...filters] = process.argv.slice(2);
  let q = db().from(table).select("*", { count: "exact", head: true });
  for (const f of filters) {
    const not = f.includes("!=");
    const [col, value] = f.split(not ? "!=" : "=");
    q = value === "null" ? (not ? q.not(col, "is", null) : q.is(col, null)) : not ? q.neq(col, value) : q.eq(col, value);
  }
  const { count, error } = await q;
  console.log(error ? `error: ${error.message}` : `${table} ${filters.join(" ")}: ${count}`);
})();
