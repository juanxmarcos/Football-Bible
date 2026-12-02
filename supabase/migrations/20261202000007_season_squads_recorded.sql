-- Editions whose full squad lists were read, so a player missing from them was not in the squad.
create table if not exists public.season_squads_recorded (
  season_id bigint primary key references public.seasons (id) on delete cascade,
  players integer not null,
  matched integer not null,
  source text not null,
  source_url text
);
alter table public.season_squads_recorded enable row level security;
grant select on public.season_squads_recorded to anon, authenticated;
grant all on public.season_squads_recorded to service_role;
create policy "season squads recorded public read" on public.season_squads_recorded for select to anon, authenticated using (true);
