-- Stadium photo used as the page banner, with the credit its licence requires.
alter table public.stadiums add column image_url text;
alter table public.stadiums add column image_credit text;
alter table public.stadiums add column image_source_url text;
alter table public.stadiums add column image_remote_url text;

-- Best-known players who have played for a club, from Wikidata. Feeds the "Past players" grade and a list on club pages.
create table public.club_alumni (
  team_id bigint not null references public.teams (id) on delete cascade,
  rank integer not null,
  person_name text not null,
  wikidata_id text not null,
  person_id bigint references public.people (id) on delete set null,
  wikipedia_languages integer not null,
  primary key (team_id, rank)
);
create index club_alumni_person_idx on public.club_alumni (person_id);
alter table public.club_alumni enable row level security;
grant select on public.club_alumni to anon, authenticated;
grant insert, update, delete on public.club_alumni to authenticated;
grant all on public.club_alumni to service_role;
create policy "public read" on public.club_alumni for select to anon, authenticated using (true);
create policy "admin insert" on public.club_alumni for insert to authenticated with check ((select private.is_admin()));
create policy "admin update" on public.club_alumni for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admin delete" on public.club_alumni for delete to authenticated using ((select private.is_admin()));

insert into public.grade_categories (entity_type, key, name, description, weight, formula_key, is_overall, sort_order)
values ('club', 'legends', 'Past players', 'Quality of the players who have played for the club.', 0.15, 'club_legends', false, 25)
on conflict (entity_type, key) do nothing;
insert into public.translations (entity_type, entity_id, locale, name, description)
select 'grade_category', id, 'es', 'Jugadores históricos', 'Calidad de los jugadores que han pasado por el club.' from public.grade_categories where entity_type = 'club' and key = 'legends'
on conflict (entity_type, entity_id, locale) do nothing;
