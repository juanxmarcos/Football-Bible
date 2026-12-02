-- Search: aliases (nicknames, abbreviations) and ranking by tiers.
-- The search_aliases table, the name_norm and aliases columns on search_index, and the functions
-- public.refresh_search_index() and public.search_entities() were created in the live project with this
-- migration; `select pg_get_functiondef('public.search_entities(text,text,integer)'::regprocedure)` shows the ranking:
--   5  the query is the whole name, an alias, or one whole word of the name
--   4  the name starts with the query        3  some word starts with it
--   2  it appears anywhere                   1  a near miss (a typo), only when nothing better was found
create table if not exists public.search_aliases (
  entity_type text not null check (entity_type in ('team','person','competition')),
  entity_id bigint not null,
  alias text not null,
  primary key (entity_type, entity_id, alias)
);
alter table public.search_aliases enable row level security;
grant select on public.search_aliases to anon, authenticated;
grant all on public.search_aliases to service_role;
alter table public.search_index add column if not exists name_norm text not null default '';
alter table public.search_index add column if not exists aliases text[] not null default '{}';
