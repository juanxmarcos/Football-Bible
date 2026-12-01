/**
 * Loads club figures that no open dataset provides (average attendance, shirt sales, valuation) from a file
 * you maintain: data/manual/club-figures.csv with the columns
 *   club_slug,metric,value,as_of,source
 * where metric is one of avg_attendance, shirt_sales, valuation_eur. Each figure is shown on the club page
 * with its source and date; attendance and shirt sales also feed the fanbase grade.
 * Usage: npm run import:club-figures
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runJob, selectAll, upsert } from "./lib/db";

const METRICS = new Set(["avg_attendance", "shirt_sales", "valuation_eur"]);

runJob("club-figures", "manual", async () => {
  const file = join(process.cwd(), "data", "manual", "club-figures.csv");
  if (!existsSync(file)) return { rows: 0 };
  const clubs = new Map((await selectAll<{ id: number; slug: string; kind: string }>("teams", "id, slug, kind")).filter((t) => t.kind === "club").map((t) => [t.slug, t.id]));
  const rows: Record<string, unknown>[] = [];
  const problems: string[] = [];
  for (const [n, line] of readFileSync(file, "utf8").split(/\r?\n/).entries()) {
    if (n === 0 || !line.trim() || line.startsWith("#")) continue;
    const [slug, metric, value, asOf, ...source] = line.split(",").map((x) => x.trim());
    const id = clubs.get(slug);
    if (!id || !METRICS.has(metric) || !Number.isFinite(Number(value)) || !/^\d{4}-\d{2}-\d{2}$/.test(asOf) || source.join(",") === "") { problems.push(`line ${n + 1}: ${line}`); continue; }
    rows.push({ entity_type: "club", entity_id: id, metric, value: Number(value), as_of: asOf, source: source.join(",") });
  }
  if (problems.length) throw new Error(`club-figures.csv has rows that cannot be loaded:\n${problems.join("\n")}`);
  await upsert("entity_metrics", rows, "entity_type,entity_id,metric");
  return { rows: rows.length };
});
