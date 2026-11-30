-- Keeps the Wikidata id of a spell's team even when that team has no row yet, so it can be linked later.
alter table public.player_spells add column team_wikidata_id text;
alter table public.manager_spells add column team_wikidata_id text;
alter table public.player_spells add column is_national boolean not null default false;
alter table public.manager_spells add column is_national boolean not null default false;
create index player_spells_team_qid_idx on public.player_spells (team_wikidata_id) where team_id is null;
create index manager_spells_team_qid_idx on public.manager_spells (team_wikidata_id) where team_id is null;
