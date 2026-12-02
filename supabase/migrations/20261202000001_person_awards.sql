-- Individual awards from a verified list (Ballon d'Or, World Cup Golden Ball, FIFA Player of the Century).
create table if not exists public.person_awards (
  person_id bigint not null references public.people (id) on delete cascade,
  award text not null check (award in ('ballon_dor','world_cup_golden_ball','player_of_the_century')),
  year integer not null,
  source text not null,
  source_url text,
  primary key (person_id, award, year)
);
alter table public.person_awards enable row level security;
grant select on public.person_awards to anon, authenticated;
grant all on public.person_awards to service_role;
create policy "person awards public read" on public.person_awards for select to anon, authenticated using (true);
