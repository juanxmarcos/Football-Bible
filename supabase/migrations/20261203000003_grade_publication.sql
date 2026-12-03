-- Grades are published as one coherent version.
--
-- A recompute opens a run, writes what changed to a staging table that no page reads, and then asks the
-- database to publish. Publishing applies the changed grades, removes the ones that no longer apply and
-- records the run in a single transaction: either all of it happens or none of it does, so a failed or
-- interrupted run leaves the last complete version live. Only one run can be staging at a time.
--
-- Change detection uses a fingerprint of each grade's number, its reasoning in every language and its inputs,
-- kept in a small side table so the grades themselves are not rewritten when nothing changed.

alter table public.grade_runs
  add column if not exists status text not null default 'published' check (status in ('staging', 'published', 'failed')),
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists failure text,
  add column if not exists changed integer,
  add column if not exists removed integer;
alter table public.grade_runs alter column published_at drop not null;
alter table public.grade_runs alter column published_at drop default;
-- At most one run may be staging.
create unique index if not exists grade_runs_one_staging_idx on public.grade_runs ((true)) where status = 'staging';

create table if not exists public.grade_fingerprints (
  entity_type text not null,
  entity_id bigint not null,
  category_id bigint not null,
  fingerprint text not null,
  primary key (entity_type, entity_id, category_id)
);
alter table public.grade_fingerprints enable row level security;

-- Staging is scratch space: unlogged, read by no page, emptied on publish or failure.
create unlogged table if not exists public.grade_staging (
  run_id bigint not null references public.grade_runs (id) on delete cascade,
  entity_type text not null,
  entity_id bigint not null,
  category_id bigint not null,
  computed_value numeric(3,1),
  computed_rationale jsonb not null default '{}'::jsonb,
  inputs jsonb not null default '{}'::jsonb,
  fingerprint text not null,
  -- The grade itself is unchanged; only its fingerprint is recorded (used when fingerprints are first introduced).
  fingerprint_only boolean not null default false,
  primary key (run_id, entity_type, entity_id, category_id)
);
alter table public.grade_staging enable row level security;

create unlogged table if not exists public.grade_staging_stale (
  run_id bigint not null references public.grade_runs (id) on delete cascade,
  grade_id bigint not null,
  primary key (run_id, grade_id)
);
alter table public.grade_staging_stale enable row level security;

-- Opens a run. Fails if another run is staging; a run left staging for half an hour is taken to be dead.
create or replace function public.begin_grade_run(p_model text, p_cutoff date)
returns bigint language plpgsql set search_path = '' as $$
declare
  v_run bigint;
begin
  update public.grade_runs set status = 'failed', failure = 'abandoned: still staging after 30 minutes'
    where status = 'staging' and started_at < now() - interval '30 minutes';
  delete from public.grade_staging s using public.grade_runs r where r.id = s.run_id and r.status = 'failed';
  delete from public.grade_staging_stale s using public.grade_runs r where r.id = s.run_id and r.status = 'failed';
  begin
    insert into public.grade_runs (model_version, data_cutoff, status, published_at, started_at)
      values (p_model, p_cutoff, 'staging', null, now()) returning id into v_run;
  exception when unique_violation then
    raise exception 'another grade run is already in progress; nothing was started';
  end;
  return v_run;
end $$;

-- Abandons a run: its staging rows go, the published grades are untouched.
create or replace function public.fail_grade_run(p_run bigint, p_reason text)
returns void language plpgsql set search_path = '' as $$
begin
  delete from public.grade_staging where run_id = p_run;
  delete from public.grade_staging_stale where run_id = p_run;
  update public.grade_runs set status = 'failed', failure = left(p_reason, 1000) where id = p_run and status = 'staging';
end $$;

-- Publishes a staged run in one transaction. Any error rolls the whole publication back.
--   p_expected_staged / p_expected_stale: how many rows the recompute staged; a mismatch means a batch was lost.
--   p_counts: entities with a headline grade per kind in the new version, recorded with the run.
--   p_force: skip the guard against a sudden fall in the number of graded entities.
create or replace function public.publish_grade_run(p_run bigint, p_expected_staged integer, p_expected_stale integer, p_counts jsonb, p_force boolean default false)
returns jsonb language plpgsql set search_path = '' set statement_timeout = '300s' as $$
declare
  v_status text;
  v_staged integer;
  v_stale integer;
  v_changed integer;
  v_removed integer;
  v_previous jsonb;
  v_kind text;
  v_before integer;
  v_after integer;
begin
  select status into v_status from public.grade_runs where id = p_run for update;
  if v_status is distinct from 'staging' then
    raise exception 'grade run % is not staging (status: %)', p_run, coalesce(v_status, 'missing');
  end if;

  select count(*) into v_staged from public.grade_staging where run_id = p_run;
  select count(*) into v_stale from public.grade_staging_stale where run_id = p_run;
  if v_staged <> p_expected_staged or v_stale <> p_expected_stale then
    raise exception 'staging is incomplete: % of % grades and % of % removals arrived', v_staged, p_expected_staged, v_stale, p_expected_stale;
  end if;

  -- Guard: the number of graded entities of a kind must not fall by more than a quarter against the last published run.
  if not p_force then
    select counts into v_previous from public.grade_runs where status = 'published' order by published_at desc limit 1;
    if v_previous is not null then
      for v_kind in select jsonb_object_keys(v_previous) loop
        v_before := (v_previous ->> v_kind)::integer;
        v_after := coalesce((p_counts ->> v_kind)::integer, 0);
        if v_before >= 20 and v_after < v_before * 0.75 then
          raise exception 'publish guard: graded % would fall from % to %', v_kind, v_before, v_after;
        end if;
      end loop;
    end if;
  end if;

  with applied as (
    insert into public.grades (entity_type, entity_id, category_id, computed_value, computed_rationale, inputs, computed_at)
      select entity_type, entity_id, category_id, computed_value, computed_rationale, inputs, now()
      from public.grade_staging where run_id = p_run and not fingerprint_only
    on conflict (entity_type, entity_id, category_id) do update
      set computed_value = excluded.computed_value, computed_rationale = excluded.computed_rationale, inputs = excluded.inputs, computed_at = excluded.computed_at
    returning 1
  ) select count(*) into v_changed from applied;

  -- Grades that no longer apply go, and their fingerprints with them. A manual override is never removed.
  with gone as (
    delete from public.grades g using public.grade_staging_stale s
      where s.run_id = p_run and g.id = s.grade_id and g.override_value is null
    returning g.entity_type, g.entity_id, g.category_id
  ), unprinted as (
    delete from public.grade_fingerprints f using gone
      where f.entity_type = gone.entity_type and f.entity_id = gone.entity_id and f.category_id = gone.category_id
    returning 1
  ) select count(*) into v_removed from gone;

  insert into public.grade_fingerprints (entity_type, entity_id, category_id, fingerprint)
    select entity_type, entity_id, category_id, fingerprint from public.grade_staging where run_id = p_run
  on conflict (entity_type, entity_id, category_id) do update set fingerprint = excluded.fingerprint;

  update public.grade_runs set status = 'published', published_at = now(), counts = p_counts, changed = v_changed, removed = v_removed where id = p_run;
  delete from public.grade_staging where run_id = p_run;
  delete from public.grade_staging_stale where run_id = p_run;
  return jsonb_build_object('run', p_run, 'changed', v_changed, 'removed', v_removed);
end $$;

-- Only the importer's server key may run these or see the working tables.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    -- Supabase grants new functions to the public API roles by default; these three are not for them.
    revoke all on function public.begin_grade_run(text, date) from anon, authenticated;
    revoke all on function public.fail_grade_run(bigint, text) from anon, authenticated;
    revoke all on function public.publish_grade_run(bigint, integer, integer, jsonb, boolean) from anon, authenticated;
    revoke all on function public.begin_grade_run(text, date) from public;
    revoke all on function public.fail_grade_run(bigint, text) from public;
    revoke all on function public.publish_grade_run(bigint, integer, integer, jsonb, boolean) from public;
    grant execute on function public.begin_grade_run(text, date) to service_role;
    grant execute on function public.fail_grade_run(bigint, text) to service_role;
    grant execute on function public.publish_grade_run(bigint, integer, integer, jsonb, boolean) to service_role;
    revoke all on public.grade_fingerprints, public.grade_staging, public.grade_staging_stale from anon, authenticated;
    grant all on public.grade_fingerprints, public.grade_staging, public.grade_staging_stale to service_role;
  end if;
end $$;
