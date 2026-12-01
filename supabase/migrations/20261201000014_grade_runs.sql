-- One row per published grade snapshot: which model produced it, what data it saw and how much it graded.
create table if not exists public.grade_runs (
  id bigint generated always as identity primary key,
  model_version text not null,
  data_cutoff date,
  published_at timestamptz not null default now(),
  counts jsonb not null default '{}'::jsonb
);
alter table public.grade_runs enable row level security;
grant select on public.grade_runs to anon, authenticated;
grant all on public.grade_runs to service_role;
drop policy if exists "public read" on public.grade_runs;
create policy "public read" on public.grade_runs for select to anon, authenticated using (true);
