-- Core schema: reference data, teams, people, competitions, seasons, matches.
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

create schema if not exists private;

-- ---------- helpers ----------
create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- admins ----------
create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function private.is_admin() from public;
grant usage on schema private to authenticated, anon, service_role;
grant execute on function private.is_admin() to authenticated, anon, service_role;

-- ---------- reference ----------
create table public.countries (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name text not null,
  iso2 text unique,
  fifa_code text,
  confederation text check (confederation in ('UEFA','CONMEBOL','CONCACAF','CAF','AFC','OFC')),
  wikidata_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.stadiums (
  id bigint generated always as identity primary key,
  name text not null,
  city text,
  country_id bigint references public.countries (id),
  capacity integer,
  opened_year integer,
  wikidata_id text unique,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stadiums_country_idx on public.stadiums (country_id);

-- ---------- teams (clubs and national teams share one table) ----------
create table public.teams (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('club','national')),
  slug text not null,
  name text not null,
  short_name text,
  official_name text,
  country_id bigint references public.countries (id),
  city text,
  founded_year integer,
  stadium_id bigint references public.stadiums (id),
  confederation text,
  detail_level text not null default 'full' check (detail_level in ('basic','full')),
  gradable boolean not null default true,
  website text,
  wikidata_id text unique,
  wikipedia_en text,
  wikipedia_es text,
  external_ids jsonb not null default '{}'::jsonb,
  facts jsonb not null default '{}'::jsonb,
  source text,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, slug)
);
create index teams_country_idx on public.teams (country_id);
create index teams_stadium_idx on public.teams (stadium_id);
comment on column public.teams.locked_fields is 'Column names edited by an admin; importers must not overwrite them.';

-- ---------- people (players and managers; one person can be both) ----------
create table public.people (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name text not null,
  full_name text,
  birth_date date,
  death_date date,
  birth_place text,
  country_id bigint references public.countries (id),
  second_country_id bigint references public.countries (id),
  is_player boolean not null default false,
  is_manager boolean not null default false,
  position text check (position in ('GK','DF','MF','FW')),
  position_detail text,
  height_cm integer,
  foot text check (foot in ('left','right','both')),
  retired boolean not null default false,
  wikidata_id text unique,
  wikipedia_en text,
  wikipedia_es text,
  external_ids jsonb not null default '{}'::jsonb,
  source text,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index people_country_idx on public.people (country_id);
create index people_second_country_idx on public.people (second_country_id);
create index people_players_idx on public.people (id) where is_player;
create index people_managers_idx on public.people (id) where is_manager;

-- ---------- competitions and seasons ----------
create table public.competitions (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name text not null,
  short_name text,
  kind text not null check (kind in ('league','cup','international')),
  team_kind text not null check (team_kind in ('club','national')),
  country_id bigint references public.countries (id),
  confederation text,
  tier integer,
  founded_year integer,
  format_summary text,
  sort_order integer not null default 100,
  wikidata_id text unique,
  external_ids jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index competitions_country_idx on public.competitions (country_id);

-- One row per league season or tournament edition.
create table public.seasons (
  id bigint generated always as identity primary key,
  competition_id bigint not null references public.competitions (id) on delete cascade,
  slug text not null,
  label text not null,
  start_year integer not null,
  end_year integer not null,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  format text not null default 'league'
    check (format in ('league','league_phase_knockout','groups_knockout','knockout','other')),
  detail_level text not null default 'summary' check (detail_level in ('summary','full')),
  hosts text,
  winner_team_id bigint references public.teams (id),
  runner_up_team_id bigint references public.teams (id),
  third_team_id bigint references public.teams (id),
  final_score text,
  notes text,
  wikidata_id text unique,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, slug)
);
create unique index seasons_one_current_idx on public.seasons (competition_id) where is_current;
create index seasons_winner_idx on public.seasons (winner_team_id);
create index seasons_runner_up_idx on public.seasons (runner_up_team_id);
create index seasons_third_idx on public.seasons (third_team_id);

create table public.stages (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id) on delete cascade,
  slug text not null,
  name text not null,
  kind text not null check (kind in ('league','group','knockout')),
  sort_order integer not null default 0,
  unique (season_id, slug)
);

create table public.season_teams (
  season_id bigint not null references public.seasons (id) on delete cascade,
  team_id bigint not null references public.teams (id) on delete cascade,
  stage_reached text,
  final_position integer,
  primary key (season_id, team_id)
);
create index season_teams_team_idx on public.season_teams (team_id);

create table public.matches (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id) on delete cascade,
  stage_id bigint references public.stages (id) on delete set null,
  round text,
  matchday integer,
  leg integer,
  match_date date,
  kickoff_at timestamptz,
  home_team_id bigint not null references public.teams (id),
  away_team_id bigint not null references public.teams (id),
  status text not null default 'scheduled'
    check (status in ('scheduled','finished','postponed','cancelled','awarded')),
  home_score integer,
  away_score integer,
  home_score_ht integer,
  away_score_ht integer,
  home_score_et integer,
  away_score_et integer,
  home_pens integer,
  away_pens integer,
  stadium_id bigint references public.stadiums (id),
  venue text,
  source text not null,
  source_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_key)
);
create index matches_season_date_idx on public.matches (season_id, match_date);
create index matches_stage_idx on public.matches (stage_id);
create index matches_home_idx on public.matches (home_team_id, match_date);
create index matches_away_idx on public.matches (away_team_id, match_date);
create index matches_stadium_idx on public.matches (stadium_id);

create table public.match_goals (
  id bigint generated always as identity primary key,
  match_id bigint not null references public.matches (id) on delete cascade,
  team_id bigint not null references public.teams (id),
  person_id bigint references public.people (id) on delete set null,
  player_name text not null,
  minute integer,
  added_minute integer,
  kind text not null default 'goal' check (kind in ('goal','penalty','own_goal'))
);
create index match_goals_match_idx on public.match_goals (match_id);
create index match_goals_person_idx on public.match_goals (person_id);
create index match_goals_team_idx on public.match_goals (team_id);

create table public.standings (
  id bigint generated always as identity primary key,
  season_id bigint not null references public.seasons (id) on delete cascade,
  stage_id bigint references public.stages (id) on delete cascade,
  team_id bigint not null references public.teams (id) on delete cascade,
  position integer not null,
  played integer not null default 0,
  won integer not null default 0,
  drawn integer not null default 0,
  lost integer not null default 0,
  goals_for integer not null default 0,
  goals_against integer not null default 0,
  points integer not null default 0,
  points_deducted integer not null default 0,
  note text,
  source text not null default 'computed',
  updated_at timestamptz not null default now()
);
create unique index standings_unique_idx on public.standings (season_id, coalesce(stage_id, 0), team_id);
create index standings_team_idx on public.standings (team_id);
create index standings_stage_idx on public.standings (stage_id);

-- ---------- people <-> teams ----------
-- A player's time at a club or with a national team (caps and goals for national teams).
create table public.player_spells (
  id bigint generated always as identity primary key,
  person_id bigint not null references public.people (id) on delete cascade,
  team_id bigint references public.teams (id) on delete cascade,
  team_name text,
  start_year integer,
  end_year integer,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  is_loan boolean not null default false,
  is_youth boolean not null default false,
  shirt_number integer,
  appearances integer,
  goals integer,
  source text,
  source_key text,
  updated_at timestamptz not null default now(),
  unique (source, source_key)
);
create index player_spells_person_idx on public.player_spells (person_id);
create index player_spells_team_idx on public.player_spells (team_id) ;
create index player_spells_current_idx on public.player_spells (team_id) where is_current;
comment on column public.player_spells.team_name is 'Used when the club has no row in teams (outside covered competitions).';

create table public.manager_spells (
  id bigint generated always as identity primary key,
  person_id bigint not null references public.people (id) on delete cascade,
  team_id bigint references public.teams (id) on delete cascade,
  team_name text,
  role text not null default 'manager',
  start_date date,
  end_date date,
  start_year integer,
  end_year integer,
  is_current boolean not null default false,
  played integer,
  won integer,
  drawn integer,
  lost integer,
  source text,
  source_key text,
  updated_at timestamptz not null default now(),
  unique (source, source_key)
);
create index manager_spells_person_idx on public.manager_spells (person_id);
create index manager_spells_team_idx on public.manager_spells (team_id);
create index manager_spells_current_idx on public.manager_spells (team_id) where is_current;

-- Squad registered for one tournament edition or league season.
create table public.season_squads (
  season_id bigint not null references public.seasons (id) on delete cascade,
  team_id bigint not null references public.teams (id) on delete cascade,
  person_id bigint not null references public.people (id) on delete cascade,
  shirt_number integer,
  position text,
  primary key (season_id, team_id, person_id)
);
create index season_squads_person_idx on public.season_squads (person_id);
create index season_squads_team_idx on public.season_squads (team_id);

create table public.player_season_stats (
  person_id bigint not null references public.people (id) on delete cascade,
  season_id bigint not null references public.seasons (id) on delete cascade,
  team_id bigint not null references public.teams (id) on delete cascade,
  appearances integer,
  starts integer,
  minutes integer,
  goals integer,
  assists integer,
  yellow_cards integer,
  red_cards integer,
  source text not null,
  updated_at timestamptz not null default now(),
  primary key (person_id, season_id, team_id)
);
create index player_season_stats_season_idx on public.player_season_stats (season_id, goals desc);
create index player_season_stats_team_idx on public.player_season_stats (team_id);

-- ---------- honours and records ----------
create table public.honours (
  id bigint generated always as identity primary key,
  team_id bigint references public.teams (id) on delete cascade,
  person_id bigint references public.people (id) on delete cascade,
  person_role text check (person_role in ('player','manager')),
  competition_id bigint references public.competitions (id) on delete cascade,
  season_id bigint references public.seasons (id) on delete set null,
  title text,
  year_label text,
  year integer,
  result text not null default 'winner' check (result in ('winner','runner_up','third')),
  source text,
  source_key text,
  unique (source, source_key),
  check (team_id is not null or person_id is not null)
);
create index honours_team_idx on public.honours (team_id);
create index honours_person_idx on public.honours (person_id);
create index honours_competition_idx on public.honours (competition_id);
create index honours_season_idx on public.honours (season_id);
comment on column public.honours.title is 'Name of the trophy or award when it is not one of the covered competitions.';

-- Ranked lists: all-time top scorers, most appearances, most caps.
create table public.records (
  id bigint generated always as identity primary key,
  scope_type text not null check (scope_type in ('competition','team')),
  scope_id bigint not null,
  kind text not null check (kind in ('top_scorer','most_appearances')),
  rank integer not null,
  person_id bigint references public.people (id) on delete set null,
  person_name text not null,
  value integer not null,
  secondary_value integer,
  years text,
  as_of date,
  source text,
  unique (scope_type, scope_id, kind, rank)
);
create index records_person_idx on public.records (person_id);

-- ---------- market value (pluggable) ----------
create table public.market_values (
  id bigint generated always as identity primary key,
  person_id bigint not null references public.people (id) on delete cascade,
  value numeric(14,2) not null,
  currency text not null default 'EUR',
  source text not null,
  source_url text,
  as_of date not null,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index market_values_current_idx on public.market_values (person_id) where is_current;
create index market_values_person_idx on public.market_values (person_id, as_of desc);

-- ---------- generic numeric inputs for grade formulas ----------
create table public.entity_metrics (
  entity_type text not null check (entity_type in ('club','national_team','player','manager')),
  entity_id bigint not null,
  metric text not null,
  value numeric not null,
  as_of date not null,
  source text not null,
  primary key (entity_type, entity_id, metric)
);

-- ---------- translations (any non-default locale) ----------
create table public.translations (
  entity_type text not null,
  entity_id bigint not null,
  locale text not null,
  name text,
  short_name text,
  slug text,
  description text,
  primary key (entity_type, entity_id, locale)
);
create unique index translations_slug_idx on public.translations (entity_type, locale, slug) where slug is not null;

-- ---------- import log ----------
create table public.import_runs (
  id bigint generated always as identity primary key,
  job text not null,
  source text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','ok','failed')),
  stats jsonb not null default '{}'::jsonb,
  error text
);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['countries','stadiums','teams','people','competitions','seasons','matches',
                           'standings','player_spells','manager_spells','player_season_stats']
  loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function private.set_updated_at()', t);
  end loop;
end $$;
