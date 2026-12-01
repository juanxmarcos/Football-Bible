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
create policy "grade runs public read" on public.grade_runs for select to anon, authenticated using (true);

-- Corrections suggested by readers against a specific page and fact. Anyone may submit; only admins read.
create table if not exists public.correction_reports (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('club','national_team','player','manager','competition','season','other')),
  entity_slug text not null check (char_length(entity_slug) <= 200),
  page_url text check (char_length(page_url) <= 500),
  fact text not null check (char_length(fact) between 3 and 300),
  correction text not null check (char_length(correction) between 3 and 2000),
  source_url text check (char_length(source_url) <= 500),
  status text not null default 'new' check (status in ('new','accepted','rejected')),
  admin_note text,
  created_at timestamptz not null default now()
);
alter table public.correction_reports enable row level security;
grant insert on public.correction_reports to anon, authenticated;
grant select, update, delete on public.correction_reports to authenticated;
grant all on public.correction_reports to service_role;
create policy "anyone can submit a correction" on public.correction_reports for insert to anon, authenticated with check (status = 'new' and admin_note is null);
create policy "admins read corrections" on public.correction_reports for select to authenticated using ((select private.is_admin()));
create policy "admins update corrections" on public.correction_reports for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admins delete corrections" on public.correction_reports for delete to authenticated using ((select private.is_admin()));
create index if not exists correction_reports_status_idx on public.correction_reports (status, created_at desc);

-- Old addresses of entities that were merged or renamed, so links keep working.
create table if not exists public.slug_redirects (
  entity_type text not null check (entity_type in ('club','national_team','person','competition')),
  old_slug text not null,
  new_slug text not null,
  created_at timestamptz not null default now(),
  primary key (entity_type, old_slug)
);
alter table public.slug_redirects enable row level security;
grant select on public.slug_redirects to anon, authenticated;
grant all on public.slug_redirects to service_role;
create policy "slug redirects public read" on public.slug_redirects for select to anon, authenticated using (true);
