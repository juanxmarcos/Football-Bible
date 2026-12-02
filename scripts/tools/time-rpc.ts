/** Times a database function: npx tsx --env-file=.env.local scripts/tools/time-rpc.ts coverage_summary */
import { db } from "../import/lib/db";
(async () => {
  for (const fn of process.argv.slice(2)) {
    const [name, arg] = fn.split(":");
    const t = Date.now();
    const { data, error } = await db().rpc(name, arg ? JSON.parse(arg) : {});
    console.log(name, `${Date.now() - t} ms`, error ? `error: ${error.message}` : `${(data as unknown[] | null)?.length ?? 0} rows`);
  }
})();
