import { GRADE_INPUTS } from "./grade-inputs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let client: SupabaseClient | null = null;

/** Admin client using the secret key. It bypasses row level security, so it must only run in scripts. */
export function db(): SupabaseClient {
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local, or pass --dry-run.");
  }
  client ??= createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/**
 * Inserts or updates rows in batches. With --dry-run nothing is written to the database;
 * the rows go to data/out/<table>.json so they can be inspected.
 */
export async function upsert(
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string,
  batchSize = 500,
): Promise<number> {
  if (rows.length === 0) return 0;
  if (env.dryRun) {
    const dir = join(process.cwd(), "data", "out");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${table}.json`), JSON.stringify(rows, null, 2));
    console.log(`[dry-run] ${rows.length} rows for ${table} -> data/out/${table}.json`);
    return rows.length;
  }
  for (let i = 0; i < rows.length; i += batchSize) {
    // A dropped connection half-way through would leave a table partly written: try each batch a few times first.
    let error: { message: string } | null = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
      ({ error } = await db().from(table).upsert(rows.slice(i, i + batchSize), { onConflict }));
      if (!error || !/fetch failed|timeout|ECONNRESET|503|502/i.test(error.message)) break;
      await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
    }
    if (error) throw new Error(`upsert ${table}: ${error.message}`);
  }
  return rows.length;
}

/** Wraps a job so every run is recorded in import_runs with its row counts or its error. */
export async function runJob(job: string, source: string, fn: () => Promise<Record<string, number>>): Promise<void> {
  const started = Date.now();
  let runId: number | null = null;
  if (!env.dryRun) {
    const { data, error } = await db().from("import_runs").insert({ job, source }).select("id").single();
    if (error) throw new Error(`import_runs: ${error.message}`);
    runId = data.id;
  }
  try {
    const stats = await fn();
    if (runId !== null) {
      await db().from("import_runs").update({ status: "ok", stats, finished_at: new Date().toISOString() }).eq("id", runId);
    }
    // Publish gate: the live site is refreshed only if the known records still hold after this import.
    // On a failure the site keeps serving what it had cached, and the run is marked for attention.
    let failures: { name: string; problem: string }[] = [];
    if (runId !== null && !process.argv.includes("--no-checks")) {
      try { failures = await (await import("../../checks/data-checks")).runChecks({ quick: true }); } catch (error) { failures = [{ name: "checks", problem: `could not run: ${(error as Error).message}` }]; }
    }
    if (failures.length) {
      if (runId !== null) await db().from("import_runs").update({ status: "failed", error: `checks failed after import: ${failures.map((f) => `${f.name} (${f.problem})`).join("; ")}`.slice(0, 2000) }).eq("id", runId);
      console.error(`${job}: imported, but ${failures.length} data check(s) now fail, so the live site was NOT refreshed:`);
      for (const f of failures) console.error(`  - ${f.name}: ${f.problem}`);
      process.exitCode = 2;
    } else {
      await refreshSite();
    }
    console.log(`${job}: done in ${((Date.now() - started) / 1000).toFixed(1)}s`, stats);
    // Facts on the site are now ahead of the grades computed from them; say so, so the gap is closed on purpose.
    const feeds = GRADE_INPUTS[job];
    if (feeds && runId !== null && !feeds.grades.startsWith("popularity") && Object.entries(stats).some(([key, n]) => key !== "skipped" && key !== "failed" && n > 0)) {
      console.log(`${job}: changed ${feeds.facts}. Grades (${feeds.grades}) stay at the last published run until: npm run grades`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (runId !== null) {
      await db().from("import_runs").update({ status: "failed", error: message, finished_at: new Date().toISOString() }).eq("id", runId);
    }
    console.error(`${job}: failed - ${message}`);
    process.exitCode = 1;
  }
}

/** Reads every row of a table. The API returns at most 1,000 rows per request, so this pages through. */
export async function selectAll<T = Record<string, unknown>>(table: string, columns: string, orderBy = "id"): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let query = db().from(table).select(columns);
    for (const column of orderBy.split(",")) query = query.order(column);
    const { data, error } = await query.range(from, from + 999);
    if (error) throw new Error(`select ${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Tells the deployed site to drop its cached data, so new imports show at once. Skipped when not configured. */
async function refreshSite(): Promise<void> {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const secret = process.env.REVALIDATE_SECRET;
  if (env.dryRun || !site || !secret || site.includes("localhost")) return;
  try {
    const response = await fetch(`${site.replace(/\/$/, "")}/api/revalidate`, { method: "POST", headers: { Authorization: `Bearer ${secret}` } });
    if (!response.ok) console.warn(`Site refresh returned ${response.status}; pages will update when their cache expires.`);
  } catch {
    console.warn("Site refresh failed; pages will update when their cache expires.");
  }
}
