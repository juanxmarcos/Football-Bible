/**
 * Stores, for clubs and people, the page views of their English and Spanish Wikipedia articles over the
 * last 12 full months (Wikimedia's public page-view statistics). The grade formulas use it as an open
 * measure of how much interest there is in a club or person.
 * Usage: npm run import:pageviews [-- --teams-only] [-- --limit=500]
 */
import { runJob, selectAll, upsert } from "./lib/db";
import { fetchWithRetry } from "./lib/http";

const teamsOnly = process.argv.includes("--teams-only");
const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? Infinity);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The last 12 complete months.
const now = new Date();
const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const start = new Date(Date.UTC(end.getUTCFullYear() - 1, end.getUTCMonth(), 1));
const stamp = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}0100`;

async function views(project: string, title: string): Promise<number | null> {
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}/all-access/user/${encodeURIComponent(title.replace(/ /g, "_"))}/monthly/${stamp(start)}/${stamp(end)}`;
  try {
    const json = (await (await fetchWithRetry(url, {}, 4)).json()) as { items?: { views: number }[] };
    return (json.items ?? []).reduce((a, i) => a + i.views, 0);
  } catch {
    return null; // no article under that title, or no data
  }
}

runJob("pageviews", "wikimedia", async () => {
  const today = new Date().toISOString().slice(0, 10);
  type Row = { id: number; wikipedia_en: string | null; wikipedia_es: string | null };
  const teams = (await selectAll<Row & { kind: string }>("teams", "id, kind, wikipedia_en, wikipedia_es")).filter((t) => t.kind === "club");
  const people = teamsOnly ? [] : await selectAll<Row & { is_player: boolean; is_manager: boolean }>("people", "id, is_player, is_manager, wikipedia_en, wikipedia_es");
  const existing = await selectAll<{ entity_type: string; entity_id: number; metric: string; as_of: string }>("entity_metrics", "entity_type, entity_id, metric, as_of", "entity_type,entity_id,metric");
  // Skip anything refreshed in the last 30 days, so an interrupted run can be resumed cheaply.
  const fresh = new Set(existing.filter((m) => m.metric === "wikipedia_pageviews_12m" && Date.now() - Date.parse(m.as_of) < 30 * 86400000).map((m) => `${m.entity_type}:${m.entity_id}`));

  const jobs: { types: string[]; row: Row }[] = [
    ...teams.map((t) => ({ types: ["club"], row: t })),
    ...people.map((p) => ({ types: [...(p.is_player ? ["player"] : []), ...(p.is_manager ? ["manager"] : [])], row: p })),
  ].filter((j) => (j.row.wikipedia_en || j.row.wikipedia_es) && j.types.some((t) => !fresh.has(`${t}:${j.row.id}`))).slice(0, limit);

  let stored = 0;
  const batch: Record<string, unknown>[] = [];
  for (const [index, job] of jobs.entries()) {
    // One request at a time, about one per second: this service allows only a slow, steady pace.
    const en = job.row.wikipedia_en ? await views("en.wikipedia", job.row.wikipedia_en) : null;
    await sleep(1100);
    const es = job.row.wikipedia_es ? await views("es.wikipedia", job.row.wikipedia_es) : null;
    if (en !== null || es !== null) {
      for (const type of job.types) batch.push({ entity_type: type, entity_id: job.row.id, metric: "wikipedia_pageviews_12m", value: (en ?? 0) + (es ?? 0), as_of: today, source: "wikimedia" });
    }
    if (batch.length >= 25 || index === jobs.length - 1) { stored += await upsert("entity_metrics", batch.splice(0), "entity_type,entity_id,metric"); console.log(`pageviews: ${index + 1}/${jobs.length}`); }
    await sleep(1100);
  }
  return { looked_up: jobs.length, stored };
});
