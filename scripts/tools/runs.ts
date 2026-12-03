/** The latest grade runs: npx tsx --env-file=.env.local scripts/tools/runs.ts */
import { db } from "../import/lib/db";
(async () => {
  const { data, error } = await db().from("grade_runs").select("id, model_version, status, data_cutoff, started_at, published_at, changed, removed, failure").order("id", { ascending: false }).limit(5);
  if (error) throw error;
  for (const r of data ?? []) console.log(JSON.stringify(r));
  for (const t of ["grade_staging", "grade_staging_stale", "grade_fingerprints"]) { const { count } = await db().from(t).select("*", { count: "exact", head: true }); console.log(t, count); }
})();
