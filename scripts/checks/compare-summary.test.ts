/**
 * The comparison summary and the table marks follow one set of rules. Each test names the failure it guards.
 * Usage: npm run test:compare
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { headline, keyDifferences, rowWinners, type SummaryRow } from "../../src/lib/compare-summary";
import { overlap, spellSpan, standing } from "../../src/lib/h2h-windows";

const grade = (label: string, a: number | null, b: number | null, extra: Partial<SummaryRow> = {}): SummaryRow => ({ label, values: [a, b], better: "high", isGrade: true, ...extra });
const fact = (label: string, a: number | null, b: number | null, extra: Partial<SummaryRow> = {}): SummaryRow => ({ label, values: [a, b], better: "high", ...extra });

test("an exact tie has no winner (was: a tie counted as a lead for both sides)", () => {
  assert.equal(rowWinners(grade("Honours", 9.9, 9.9)).size, 0);
  assert.equal(headline(grade("Career", 9.9, 9.9, { isOverall: true }))?.leader, null);
});

test("grades level after rounding to the printed decimal are level (was: 9.84 'ahead of' 9.76, both printed 9.8)", () => {
  assert.equal(rowWinners(grade("Prime", 9.84, 9.76)).size, 0);
  assert.equal(headline(grade("Career", 9.84, 9.76, { isOverall: true }))?.leader, null);
  assert.deepEqual([...rowWinners(grade("Prime", 9.85, 9.76))], [0]);
});

test("a missing value is not beaten by a number (was: the only side with a figure led the row)", () => {
  assert.equal(rowWinners(fact("Assists", 4, null)).size, 0);
  assert.equal(headline(grade("Career", 9.1, null, { isOverall: true })), null);
});

test("unequal samples show the evidence without a winner", () => {
  assert.equal(rowWinners(fact("Goal contributions per match", 1.5, 0.6, { unequal: true })).size, 0);
});

test("rows that are not a contest never have a winner", () => {
  assert.equal(rowWinners({ label: "Popularity", values: [9.8, 9.9], better: null, isGrade: true }).size, 0);
});

test("key differences: the widest grade gap for each side, then the first differing fact", () => {
  const grades = [grade("Career", 9.8, 9.7, { isOverall: true }), grade("Honours", 9.9, 9.6), grade("Current strength", 8.9, 9.4), grade("Longevity", 9.9, 9.8), { label: "Popularity", values: [9.9, 9.7], better: null, isGrade: true } as SummaryRow];
  const facts = [fact("Ballon d'Or", 5, 5), fact("Total trophies", 100, 99)];
  const out = keyDifferences(grades, facts, ["Ballon d'Or", "Total trophies"]);
  assert.deepEqual(out.map((d) => [d.label, d.leader]), [["Honours", 0], ["Current strength", 1], ["Total trophies", 0]]);
});

test("a standalone grade is said first and its parts are not repeated (was: 'recent results' quoted instead of current strength)", () => {
  const grades = [grade("All-time", 9.8, 9.3, { isOverall: true }), grade("Continental pedigree", 9.9, 8.9), grade("Past players", 9.2, 9.2), grade("Current strength", 8.3, 8.5, { standalone: true }), grade("Recent results", 9.1, 9.9, { partOfStandalone: true })];
  assert.deepEqual(keyDifferences(grades, [], []).map((d) => [d.label, d.leader]), [["Current strength", 1], ["Continental pedigree", 0]]);
});

test("key differences leave out level and incomplete rows", () => {
  assert.deepEqual(keyDifferences([grade("Career", 9, 9, { isOverall: true }), grade("Honours", 9.9, 9.9), grade("Prime", null, 9)], [fact("World Cups", 1, null)], ["World Cups"]), []);
});

// ---- Head-to-head windows ----
const yearSpell = (from: number, to: number | null, current = false) => ({ start_date: `${from}-01-01`, end_date: to ? `${to}-01-01` : null, start_year: from, end_year: to, is_current: current });
const today = "2026-12-04";

test("a match in the year of a year-only move is uncertain, not counted (was: 2 May 2009 Real Madrid–Barcelona counted for a player still at Manchester United)", () => {
  const madrid = spellSpan(yearSpell(2009, 2018), today)!, barcelona = spellSpan(yearSpell(2004, 2021), today)!;
  const w = overlap(madrid, barcelona)!;
  assert.equal(standing("2009-05-02", w), "uncertain");
  assert.equal(standing("2009-11-29", w), "uncertain");
  assert.equal(standing("2010-04-10", w), "sure");
  assert.equal(standing("2017-12-23", w), "sure");
});

test("the year a year-only spell ended is kept as uncertain (was: dropped, losing the May 2009 Champions League final and the May 2018 league match)", () => {
  const united = spellSpan(yearSpell(2003, 2009), today)!, madrid = spellSpan(yearSpell(2009, 2018), today)!, barcelona = spellSpan(yearSpell(2004, 2021), today)!;
  assert.equal(standing("2009-05-27", overlap(united, barcelona)!), "uncertain");
  assert.equal(standing("2018-05-06", overlap(madrid, barcelona)!), "uncertain");
  assert.equal(standing("2019-03-02", overlap(madrid, barcelona)!), "outside");
});

test("exact dates settle matches near a transfer", () => {
  const united = spellSpan({ start_date: "2003-08-12", end_date: "2009-06-30", start_year: 2003, end_year: 2009, is_current: false }, today)!;
  const madrid = spellSpan({ start_date: "2009-07-01", end_date: "2018-07-10", start_year: 2009, end_year: 2018, is_current: false }, today)!;
  const barcelona = spellSpan({ start_date: "2004-10-16", end_date: "2021-06-30", start_year: 2004, end_year: 2021, is_current: false }, today)!;
  assert.equal(standing("2009-05-27", overlap(united, barcelona)!), "sure");
  assert.equal(standing("2009-05-02", overlap(madrid, barcelona)!), "outside");
  assert.equal(standing("2009-11-29", overlap(madrid, barcelona)!), "sure");
  assert.equal(standing("2018-05-06", overlap(madrid, barcelona)!), "sure");
  assert.equal(standing("2018-10-28", overlap(madrid, barcelona)!), "outside");
});

test("a current spell runs to today; a spell with no end and not current has nothing sure after its first year", () => {
  const now = spellSpan(yearSpell(2023, null, true), today)!;
  assert.equal(now.sureTo, today);
  const open = spellSpan(yearSpell(2015, null), today)!;
  assert.equal(standing("2016-03-01", overlap(open, spellSpan(yearSpell(2010, 2020), today)!)!), "uncertain");
});
