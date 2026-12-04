/**
 * Freshness check: have facts that grades depend on been imported since the last grade run was published?
 * Failure case covered: an import changes a trophy count or a champion and the grades beside it are left
 * at the previous run, so a page shows a fact its grade has not taken in.
 * Also covered: a refresh that failed or stalled after the last published run. The site keeps showing the last
 * valid grades, which is right, but nobody would know the refresh did not happen.
 * Usage: npm run check:freshness   (exit 1 when grades are behind; run `npm run grades` to catch up)
 */
import { db } from "../import/lib/db";
import { GRADE_INPUTS, NOT_GRADE_INPUTS } from "../import/lib/grade-inputs";

(async () => {
  const { data: runs, error } = await db().from("grade_runs").select("id, published_at, data_cutoff").eq("status", "published").order("published_at", { ascending: false }).limit(1);
  if (error || !runs?.[0]) { console.error("freshness: no published grade run found", error?.message ?? ""); process.exit(1); }
  const run = runs[0];
  const { data: imports, error: importError } = await db().from("import_runs").select("job, finished_at, stats").eq("status", "ok").gt("finished_at", run.published_at).order("finished_at", { ascending: false }).limit(1000);
  if (importError) { console.error("freshness:", importError.message); process.exit(1); }
  const behind = new Map<string, string>();
  const unknown = new Set<string>();
  for (const row of imports ?? []) {
    const job = row.job as string;
    if (NOT_GRADE_INPUTS.includes(job)) continue;
    if (!GRADE_INPUTS[job]) { unknown.add(job); continue; }
    // A run that wrote nothing changed nothing.
    const wrote = Object.entries((row.stats ?? {}) as Record<string, number>).some(([key, n]) => key !== "skipped" && key !== "failed" && Number(n) > 0);
    if (wrote && !behind.has(job)) behind.set(job, row.finished_at as string);
  }
  // A later run that failed, or has sat unfinished for half an hour, means the last refresh did not publish.
  const { data: later } = await db().from("grade_runs").select("id, status, started_at, failure").gt("id", run.id).order("id", { ascending: false }).limit(1);
  const last = later?.[0];
  const stalled = last?.status === "staging" && Date.now() - new Date(last.started_at as string).getTime() > 30 * 60 * 1000;
  const broken = last && (last.status === "failed" || stalled);
  if (broken) console.error(`freshness: grade run ${last.id} ${stalled ? "has been unfinished since" : "failed at"} ${String(last.started_at).slice(0, 16)}Z${last.failure ? ` (${last.failure})` : ""}. The site still shows run ${run.id}, which is intact. Run: npm run grades`);
  console.log(`freshness: grade run ${run.id} published ${String(run.published_at).slice(0, 16)}Z, match data through ${run.data_cutoff ?? "n/a"}`);
  for (const job of unknown) console.log(`  ? ${job}: not listed in grade-inputs.ts; add it there`);
  if (behind.size === 0 && unknown.size === 0 && !broken) { console.log("freshness: grades are up to date with every import"); return; }
  for (const [job, at] of behind) console.log(`  - ${job} (${at.slice(0, 16)}Z) changed ${GRADE_INPUTS[job].facts}; affects ${GRADE_INPUTS[job].grades}`);
  if (behind.size) console.error(`freshness: grades are behind ${behind.size} import(s). Run: npm run grades`);
  process.exit(behind.size || unknown.size || broken ? 1 : 0);
})();
