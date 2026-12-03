/**
 * Publishing grades as one coherent version (see supabase/migrations/20261203000003_grade_publication.sql).
 * The pure parts live here so they can be tested without a database: the fingerprint that decides whether a
 * grade changed, and the plan of what a run has to stage.
 */
import { createHash } from "node:crypto";

export type GradeRow = { entity_type: string; entity_id: number; category_id: number; computed_value: number | null; computed_rationale: Record<string, string>; inputs: unknown };
export type ExistingGrade = { id: number; value: number | null; text: string | null; overridden: boolean };
export type StagedRow = GradeRow & { fingerprint: string; fingerprint_only: boolean };

export const keyOf = (r: { entity_type: string; entity_id: number; category_id: number }) => `${r.entity_type}:${r.entity_id}:${r.category_id}`;

/** JSON with object keys in a fixed order, so the same content always gives the same text. */
export function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).filter((k) => object[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(object[k])}`).join(",")}}`;
}

/** Everything a reader can see or that the number rests on: the value, the reasoning in every language, the inputs. */
export function fingerprintOf(row: Pick<GradeRow, "computed_value" | "computed_rationale" | "inputs">): string {
  return createHash("sha1").update(stableJson([row.computed_value, row.computed_rationale, row.inputs])).digest("hex");
}

/**
 * What a run has to stage.
 *  - A grade whose fingerprint differs from the published one is staged in full: a changed number, a changed
 *    sentence in either language, or changed inputs behind the same number and sentence.
 *  - A grade published before fingerprints existed is rewritten only if its number or English reasoning differs
 *    (what could be compared at the time); otherwise just its fingerprint is recorded. `rewrite` stages all in full.
 *  - A published grade that was not computed this time is stale and is removed, unless it carries a manual override.
 */
export function planRun(rows: GradeRow[], existing: Map<string, ExistingGrade>, fingerprints: Map<string, string>, options: { rewrite?: boolean } = {}): { staged: StagedRow[]; stale: number[]; changed: number } {
  const staged: StagedRow[] = [];
  let changed = 0;
  for (const row of rows) {
    const key = keyOf(row), fingerprint = fingerprintOf(row), known = fingerprints.get(key), before = existing.get(key);
    if (!options.rewrite && known === fingerprint && before) continue;
    const sameAsBefore = !options.rewrite && known === undefined && before !== undefined && before.value === row.computed_value && before.text === (row.computed_rationale.en ?? null);
    staged.push({ ...row, fingerprint, fingerprint_only: sameAsBefore });
    if (!sameAsBefore) changed++;
  }
  const fresh = new Set(rows.map(keyOf));
  const stale = [...existing].filter(([key, b]) => !fresh.has(key) && !b.overridden).map(([, b]) => b.id);
  return { staged, stale, changed };
}
