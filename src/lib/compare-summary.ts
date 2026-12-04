/**
 * The rules behind a comparison's short answer and its "best in row" marks, in one place so the summary, the
 * table and the page description cannot disagree.
 *
 *  - Grades are compared as they are shown, to one decimal: 9.84 and 9.76 are both 9.8 and are level.
 *  - A row with a missing value, or whose sides rest on samples too different to compare, has no winner.
 *  - Rows that are not a contest (age, height, popularity…) never have a winner.
 */
export type SummaryRow = { label: string; values: (string | number | null)[]; better: "high" | "low" | null; isGrade?: boolean; isOverall?: boolean; unequal?: boolean; /** A grade that stands on its own beside the headline one (current strength, current performance). */ standalone?: boolean; /** A part of a standalone grade, which is said through that grade and not again. */ partOfStandalone?: boolean };
export type Difference = { label: string; leader: 0 | 1; values: [number, number]; isGrade: boolean };

/** A value as the page prints it: grades to one decimal, everything else as it is. */
export const shown = (row: SummaryRow, value: string | number | null): number | null =>
  typeof value !== "number" ? null : row.isGrade ? Math.round(value * 10) / 10 : value;

/** Indexes of the winning value(s) in a row, or none when the row is not a contest or is level. */
export function rowWinners(row: SummaryRow): Set<number> {
  if (!row.better || row.unequal) return new Set();
  const nums = row.values.map((v) => shown(row, v));
  // Every side needs a figure: a number against a gap is not a win.
  if (nums.length < 2 || nums.some((v) => v === null)) return new Set();
  const present = nums as number[];
  if (new Set(present).size === 1) return new Set();
  const best = row.better === "high" ? Math.max(...present) : Math.min(...present);
  return new Set(present.flatMap((v, i) => (v === best ? [i] : [])));
}

/** How the two headline grades stand, on the printed values. */
export function headline(row: SummaryRow | undefined): { leader: 0 | 1 | null; values: [number, number] } | null {
  if (!row || row.values.length !== 2) return null;
  const a = shown(row, row.values[0]), b = shown(row, row.values[1]);
  if (a === null || b === null) return null;
  return { leader: a === b ? null : a > b ? 0 : 1, values: [a, b] };
}

const difference = (row: SummaryRow): Difference | null => {
  const won = rowWinners(row);
  if (row.values.length !== 2 || won.size !== 1) return null;
  return { label: row.label, leader: won.has(0) ? 0 : 1, values: [shown(row, row.values[0])!, shown(row, row.values[1])!], isGrade: Boolean(row.isGrade) };
};

/**
 * The two or three differences worth saying out loud in a two-way comparison:
 *  - a grade that stands on its own beside the headline one (how strong each is now), when they differ;
 *  - among the parts of the headline grade, the widest gap, or with no standalone grade to report, the
 *    widest gap in favour of each side, so the trailing side's best case is heard;
 *  - then the first of the given facts, in the order given, on which the two differ.
 */
export function keyDifferences(grades: SummaryRow[], facts: SummaryRow[], factOrder: string[]): Difference[] {
  const byGap = (x: Difference, y: Difference) => Math.abs(y.values[0] - y.values[1]) - Math.abs(x.values[0] - x.values[1]);
  const differing = (rows: SummaryRow[]) => rows.map(difference).filter((d): d is Difference => d !== null);
  const standalone = differing(grades.filter((g) => g.standalone));
  const parts = differing(grades.filter((g) => !g.isOverall && !g.standalone && !g.partOfStandalone)).sort(byGap);
  const out: Difference[] = [...standalone.slice(0, 1)];
  if (out.length === 1) { if (parts[0]) out.push(parts[0]); }
  else {
    for (const side of [0, 1] as const) { const top = parts.find((d) => d.leader === side); if (top) out.push(top); }
    // Both gaps on one side: say the second-widest too, rather than nothing.
    if (out.length === 1 && parts.length > 1) out.push(parts.find((d) => d !== out[0])!);
  }
  for (const label of factOrder) {
    const row = facts.find((f) => f.label === label);
    const d = row ? difference(row) : null;
    if (d) { out.push(d); break; }
  }
  return out;
}
