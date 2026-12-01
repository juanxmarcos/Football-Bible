-- Page backdrops that are not stadium photos: squad photos for teams, trophies and finals for competitions.
alter table public.teams
  add column if not exists banner_url text,
  add column if not exists banner_credit text,
  add column if not exists banner_source_url text;
alter table public.competitions
  add column if not exists banner_url text,
  add column if not exists banner_credit text,
  add column if not exists banner_source_url text;
alter table public.people
  add column if not exists banner_url text,
  add column if not exists banner_credit text,
  add column if not exists banner_source_url text,
  add column if not exists banner_checked_at timestamptz;
