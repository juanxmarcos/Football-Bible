-- Ids from the football-data.org API, used to match squads and scorers on every refresh.
alter table public.people add column football_data_id bigint unique;
alter table public.teams add column football_data_id bigint unique;
