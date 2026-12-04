/**
 * When two people's time at their teams overlapped, and how sure we are of it.
 *
 * Most spells are recorded to the year only (stored as 1 January of that year). A year-only start means the
 * person arrived some time during that year, and a year-only end that they left some time during it. So a
 * match in the year of a move may or may not belong to the spell: it is "uncertain" and is listed apart from
 * the record rather than counted in it. A match is "sure" only when it falls inside both spells on any reading
 * of the dates.
 */
export type SpellDates = { start_date: string | null; end_date: string | null; start_year: number | null; end_year: number | null; is_current: boolean };
export type Span = { from: string; to: string; sureFrom: string; sureTo: string };
export type Overlap = Span;

const NEVER = "0000-00-00";
/** A date we hold only to the year: none at all, or the 1 January placeholder the imports write. */
const yearOnly = (date: string | null) => date === null || date.endsWith("-01-01");
const yearOf = (date: string | null, year: number | null) => year ?? (date ? Number(date.slice(0, 4)) : null);

export function spellSpan(x: SpellDates, today: string): Span | null {
  const startYear = yearOf(x.start_date, x.start_year);
  if (startYear === null) return null;
  const exactStart = !yearOnly(x.start_date);
  const from = exactStart ? x.start_date! : `${startYear}-01-01`;
  const sureFrom = exactStart ? x.start_date! : `${startYear + 1}-01-01`;
  if (!yearOnly(x.end_date)) return { from, sureFrom, to: x.end_date!, sureTo: x.end_date! };
  const endYear = yearOf(x.end_date, x.end_year);
  if (endYear !== null) return { from, sureFrom, to: `${endYear}-12-31`, sureTo: `${endYear - 1}-12-31` };
  if (x.is_current) return { from, sureFrom, to: today, sureTo: today };
  // No end on record and not current: the following year is allowed for, but nothing in it is sure.
  return { from, sureFrom, to: `${startYear + 1}-12-31`, sureTo: NEVER };
}

/** The period both spells cover, or null when they never coincide. */
export function overlap(a: Span, b: Span): Overlap | null {
  const from = a.from > b.from ? a.from : b.from, to = a.to < b.to ? a.to : b.to;
  if (from > to) return null;
  return { from, to, sureFrom: a.sureFrom > b.sureFrom ? a.sureFrom : b.sureFrom, sureTo: a.sureTo < b.sureTo ? a.sureTo : b.sureTo };
}

/** Whether a match on this date is inside the overlap for certain, possibly, or not at all. */
export function standing(date: string, w: Overlap): "sure" | "uncertain" | "outside" {
  if (date < w.from || date > w.to) return "outside";
  return date >= w.sureFrom && date <= w.sureTo ? "sure" : "uncertain";
}
