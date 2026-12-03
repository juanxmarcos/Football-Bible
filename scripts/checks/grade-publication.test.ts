/**
 * Regression tests for grade publication, run against an embedded Postgres (never the live database).
 * Each test names the failure it guards against. Usage: npm run test:grades
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { fingerprintOf, keyOf, planRun, type ExistingGrade, type GradeRow } from "../grades/publish";

// The parts of the real schema that publication touches, then the real migration on top.
const SCHEMA = `
  create table public.grade_categories (id bigint generated always as identity primary key, entity_type text not null, key text not null, is_overall boolean not null default false);
  create table public.grades (
    id bigint generated always as identity primary key, entity_type text not null, entity_id bigint not null,
    category_id bigint not null references public.grade_categories (id),
    computed_value numeric(3,1), computed_rationale jsonb not null default '{}'::jsonb, inputs jsonb not null default '{}'::jsonb, computed_at timestamptz,
    override_value numeric(3,1), value numeric(3,1) generated always as (coalesce(override_value, computed_value)) stored,
    unique (entity_type, entity_id, category_id));
  create table public.grade_runs (id bigint generated always as identity primary key, model_version text not null, data_cutoff date, published_at timestamptz not null default now(), counts jsonb not null default '{}'::jsonb);
  insert into public.grade_categories (entity_type, key, is_overall) values ('player', 'overall', true), ('player', 'peak', false);
`;
const MIGRATION = readFileSync("supabase/migrations/20261203000003_grade_publication.sql", "utf8");

const row = (id: number, category: number, value: number | null, en = `reason ${value}`, es = `motivo ${value}`, inputs: unknown = { goals: 10 }): GradeRow => ({ entity_type: "player", entity_id: id, category_id: category, computed_value: value, computed_rationale: { en, es }, inputs });

async function database() {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(MIGRATION);
  return db;
}
type Db = Awaited<ReturnType<typeof database>>;

/** What the site would read: every grade, and the latest published run. */
async function live(db: Db) {
  const grades = (await db.query<{ entity_id: number; category_id: number; value: string | null; en: string | null; es: string | null; inputs: unknown }>("select entity_id, category_id, value, computed_rationale->>'en' as en, computed_rationale->>'es' as es, inputs from public.grades order by entity_id, category_id")).rows;
  const run = (await db.query<{ id: number; model_version: string }>("select id, model_version from public.grade_runs where status = 'published' order by published_at desc, id desc limit 1")).rows[0] ?? null;
  return { grades, run };
}
async function existingOf(db: Db) {
  const existing = new Map<string, ExistingGrade>(), fingerprints = new Map<string, string>();
  for (const g of (await db.query<{ id: number; entity_type: string; entity_id: number; category_id: number; computed_value: string | null; override_value: string | null; en: string | null }>("select id, entity_type, entity_id, category_id, computed_value, override_value, computed_rationale->>'en' as en from public.grades")).rows)
    existing.set(keyOf({ entity_type: g.entity_type, entity_id: Number(g.entity_id), category_id: Number(g.category_id) }), { id: Number(g.id), value: g.computed_value === null ? null : Number(g.computed_value), text: g.en, overridden: g.override_value !== null });
  for (const f of (await db.query<{ entity_type: string; entity_id: number; category_id: number; fingerprint: string }>("select * from public.grade_fingerprints")).rows) fingerprints.set(keyOf({ entity_type: f.entity_type, entity_id: Number(f.entity_id), category_id: Number(f.category_id) }), f.fingerprint);
  return { existing, fingerprints };
}
async function begin(db: Db, model = "test") { return Number((await db.query<{ id: number }>("select public.begin_grade_run($1, current_date) as id", [model])).rows[0].id); }
async function stage(db: Db, run: number, rows: GradeRow[], upTo = Infinity) {
  const { existing, fingerprints } = await existingOf(db);
  const plan = planRun(rows, existing, fingerprints);
  for (const s of plan.staged.slice(0, upTo)) await db.query("insert into public.grade_staging (run_id, entity_type, entity_id, category_id, computed_value, computed_rationale, inputs, fingerprint, fingerprint_only) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [run, s.entity_type, s.entity_id, s.category_id, s.computed_value, JSON.stringify(s.computed_rationale), JSON.stringify(s.inputs), s.fingerprint, s.fingerprint_only]);
  for (const id of plan.stale) await db.query("insert into public.grade_staging_stale (run_id, grade_id) values ($1,$2)", [run, id]);
  return plan;
}
const publish = (db: Db, run: number, staged: number, stale: number, counts: Record<string, number> = {}, force = false) => db.query("select public.publish_grade_run($1,$2,$3,$4,$5)", [run, staged, stale, JSON.stringify(counts), force]);
/** A complete, successful run. */
async function run(db: Db, rows: GradeRow[], model = "test", counts: Record<string, number> = {}) {
  const id = await begin(db, model);
  const plan = await stage(db, id, rows);
  await publish(db, id, plan.staged.length, plan.stale.length, counts);
  return plan;
}

test("a successful run publishes grades and the run record together", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9), row(1, 2, 9.8), row(2, 1, 7)], "3.5");
  const state = await live(db);
  assert.equal(state.grades.length, 3);
  assert.equal(state.run?.model_version, "3.5");
  assert.equal((await db.query("select 1 from public.grade_staging")).rows.length, 0, "staging is emptied");
});

test("interruption after a write batch: a run that never publishes leaves the last version live", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9), row(2, 1, 7)], "old");
  const before = await live(db);
  const id = await begin(db, "new");
  await stage(db, id, [row(1, 1, 5), row(2, 1, 4), row(3, 1, 3)], 2); // the job dies after two of three rows
  assert.deepEqual(await live(db), before, "pages still read the old grades and the old run");
});

test("a lost batch is refused at publish and nothing changes", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9), row(2, 1, 7)], "old");
  const before = await live(db);
  const id = await begin(db, "new");
  const plan = await stage(db, id, [row(1, 1, 5), row(2, 1, 4), row(3, 1, 3)], 2);
  await assert.rejects(publish(db, id, plan.staged.length, plan.stale.length), /staging is incomplete/);
  assert.deepEqual(await live(db), before);
});

test("stale-row cleanup failure: the whole publication rolls back, including grades already applied", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9), row(2, 1, 7)], "old");
  const before = await live(db);
  // Removing a grade fails (as a broken constraint or trigger would make it).
  await db.exec("create function public.refuse() returns trigger language plpgsql as $$ begin raise exception 'cleanup refused'; end $$; create trigger refuse before delete on public.grades for each row execute function public.refuse();");
  const id = await begin(db, "new");
  const plan = await stage(db, id, [row(1, 1, 5)]); // player 2 becomes stale; player 1 changes
  assert.equal(plan.stale.length, 1);
  await assert.rejects(publish(db, id, plan.staged.length, plan.stale.length), /cleanup refused/);
  assert.deepEqual(await live(db), before, "the changed grade was not left half-published");
});

test("grade-run record failure: grades are not published without their run", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9)], "old");
  const before = await live(db);
  await db.exec("create function public.refuse_run() returns trigger language plpgsql as $$ begin if new.status = 'published' then raise exception 'run record refused'; end if; return new; end $$; create trigger refuse_run before update on public.grade_runs for each row execute function public.refuse_run();");
  const id = await begin(db, "new");
  const plan = await stage(db, id, [row(1, 1, 5)]);
  await assert.rejects(publish(db, id, plan.staged.length, plan.stale.length), /run record refused/);
  assert.deepEqual(await live(db), before);
});

test("two overlapping recomputes: the second is refused while the first is staging", async () => {
  const db = await database();
  const first = await begin(db, "first");
  await assert.rejects(begin(db, "second"), /already in progress/);
  // Once the first is abandoned or published, a new run may start.
  await db.query("select public.fail_grade_run($1, 'test')", [first]);
  assert.ok(await begin(db, "third"));
});

test("a run left staging for half an hour no longer blocks new runs", async () => {
  const db = await database();
  const dead = await begin(db, "dead");
  await db.query("update public.grade_runs set started_at = now() - interval '31 minutes' where id = $1", [dead]);
  assert.ok(await begin(db, "next"));
  assert.equal((await db.query<{ status: string }>("select status from public.grade_runs where id = $1", [dead])).rows[0].status, "failed");
});

test("a Spanish reasoning edit with the same score is published", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9, "Ballon d'Or 2009", "Balón de Oro 2009")]);
  const plan = await run(db, [row(1, 1, 9.9, "Ballon d'Or 2009", "Balón de Oro de 2009")]);
  assert.equal(plan.changed, 1);
  assert.equal((await live(db)).grades[0].es, "Balón de Oro de 2009");
});

test("an input change with the same score and the same reasoning is published", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9, "same", "igual", { trophies: 46 })]);
  const plan = await run(db, [row(1, 1, 9.9, "same", "igual", { trophies: 47 })]);
  assert.equal(plan.changed, 1);
  assert.deepEqual((await live(db)).grades[0].inputs, { trophies: 47 });
});

test("an unchanged grade is not rewritten", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9.9), row(2, 1, 7)]);
  const stamp = (await db.query<{ t: string }>("select max(computed_at)::text as t from public.grades")).rows[0].t;
  const plan = await run(db, [row(1, 1, 9.9), row(2, 1, 7)]);
  assert.equal(plan.staged.length, 0);
  assert.equal((await db.query<{ t: string }>("select max(computed_at)::text as t from public.grades")).rows[0].t, stamp);
});

test("grades published before fingerprints existed get a fingerprint without being rewritten", async () => {
  const db = await database();
  await db.query("insert into public.grades (entity_type, entity_id, category_id, computed_value, computed_rationale, inputs, computed_at) values ('player', 1, 1, 9.9, $1, $2, '2026-01-01')", [JSON.stringify({ en: "reason 9.9", es: "motivo 9.9" }), JSON.stringify({ goals: 10 })]);
  const plan = await run(db, [row(1, 1, 9.9)]);
  assert.deepEqual([plan.staged.length, plan.changed], [1, 0]);
  assert.equal((await db.query<{ t: string }>("select computed_at::date::text as t from public.grades")).rows[0].t, "2026-01-01", "the grade row was left alone");
  assert.equal((await db.query("select 1 from public.grade_fingerprints")).rows.length, 1);
});

test("a manual override survives publication, and is never removed as stale", async () => {
  const db = await database();
  await run(db, [row(1, 1, 6), row(2, 1, 7)]);
  await db.query("update public.grades set override_value = 9.5 where entity_id = 1");
  await run(db, [row(2, 1, 7.1)]); // player 1 is not computed this time
  const state = await live(db);
  assert.equal(state.grades.find((g) => g.entity_id === 1)?.value, "9.5");
});

test("the publish guard refuses a sudden fall in graded entities, and can be forced", async () => {
  const db = await database();
  await run(db, [row(1, 1, 9)], "old", { players: 100 });
  const before = await live(db);
  const id = await begin(db, "new");
  const plan = await stage(db, id, [row(1, 1, 8)]);
  await assert.rejects(publish(db, id, plan.staged.length, plan.stale.length, { players: 40 }), /publish guard/);
  assert.deepEqual(await live(db), before);
  await publish(db, id, plan.staged.length, plan.stale.length, { players: 40 }, true);
  assert.equal((await live(db)).run?.model_version, "new");
});

test("the fingerprint ignores key order and sees every part of a grade", () => {
  const a = fingerprintOf({ computed_value: 9, computed_rationale: { en: "a", es: "b" }, inputs: { x: 1, y: [1, 2] } });
  assert.equal(a, fingerprintOf({ computed_value: 9, computed_rationale: { es: "b", en: "a" }, inputs: { y: [1, 2], x: 1 } }));
  assert.notEqual(a, fingerprintOf({ computed_value: 9, computed_rationale: { en: "a", es: "c" }, inputs: { x: 1, y: [1, 2] } }));
  assert.notEqual(a, fingerprintOf({ computed_value: 9, computed_rationale: { en: "a", es: "b" }, inputs: { x: 2, y: [1, 2] } }));
  assert.notEqual(a, fingerprintOf({ computed_value: 9.1, computed_rationale: { en: "a", es: "b" }, inputs: { x: 1, y: [1, 2] } }));
});
