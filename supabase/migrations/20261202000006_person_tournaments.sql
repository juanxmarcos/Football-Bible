-- Which final tournaments a player was in the squad for (Wikidata P1344), so national-team titles are credited by squad, not by career dates.
create table if not exists public.person_tournaments (
  person_id bigint not null references public.people (id) on delete cascade,
  kind text not null check (kind in ('world_cup','continental')),
  year integer not null,
  label text not null,
  source text not null default 'wikidata',
  primary key (person_id, kind, year)
);
alter table public.person_tournaments enable row level security;
grant select on public.person_tournaments to anon, authenticated;
grant all on public.person_tournaments to service_role;
create policy "person tournaments public read" on public.person_tournaments for select to anon, authenticated using (true);
