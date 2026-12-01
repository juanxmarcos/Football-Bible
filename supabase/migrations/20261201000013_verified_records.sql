-- Provenance for facts checked against an authoritative source. A verified value is never overwritten by an import.
alter table public.seasons
  add column if not exists verified_source text,
  add column if not exists verified_url text,
  add column if not exists verified_at date;
alter table public.people
  add column if not exists secondary_positions text[] not null default '{}',
  add column if not exists verified_source text,
  add column if not exists verified_url text,
  add column if not exists verified_at date;
alter table public.manager_spells add column if not exists verified_url text;
alter table public.player_spells add column if not exists verified_url text;
