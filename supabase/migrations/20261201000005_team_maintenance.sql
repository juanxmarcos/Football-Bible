-- Folds one team row into another: every reference moves to `keep`; the caller then deletes `drop_id`.
create or replace function private.merge_teams(keep bigint, drop_id bigint)
returns void language plpgsql set search_path = '' as $$
begin
  update public.matches set home_team_id = keep where home_team_id = drop_id;
  update public.matches set away_team_id = keep where away_team_id = drop_id;
  update public.match_goals set team_id = keep where team_id = drop_id;
  delete from public.standings s using public.standings k where s.team_id = drop_id and k.team_id = keep and k.season_id = s.season_id and coalesce(k.stage_id, 0) = coalesce(s.stage_id, 0);
  update public.standings set team_id = keep where team_id = drop_id;
  delete from public.season_teams s using public.season_teams k where s.team_id = drop_id and k.team_id = keep and k.season_id = s.season_id;
  update public.season_teams set team_id = keep where team_id = drop_id;
  delete from public.season_squads s using public.season_squads k where s.team_id = drop_id and k.team_id = keep and k.season_id = s.season_id and k.person_id = s.person_id;
  update public.season_squads set team_id = keep where team_id = drop_id;
  delete from public.player_season_stats s using public.player_season_stats k where s.team_id = drop_id and k.team_id = keep and k.season_id = s.season_id and k.person_id = s.person_id;
  update public.player_season_stats set team_id = keep where team_id = drop_id;
  update public.player_spells set team_id = keep where team_id = drop_id;
  update public.manager_spells set team_id = keep where team_id = drop_id;
  update public.seasons set winner_team_id = keep where winner_team_id = drop_id;
  update public.seasons set runner_up_team_id = keep where runner_up_team_id = drop_id;
  update public.seasons set third_team_id = keep where third_team_id = drop_id;
  update public.honours set team_id = keep where team_id = drop_id;
  delete from public.club_alumni where team_id = drop_id;
  delete from public.grades where entity_type = 'club' and entity_id = drop_id;
  delete from public.grade_history where entity_type = 'club' and entity_id = drop_id;
  delete from public.entity_metrics where entity_type = 'club' and entity_id = drop_id;
  delete from public.translations where entity_type = 'team' and entity_id = drop_id;
end $$;

-- Housekeeping after imports that create clubs from two sources:
--  1. a club known only from the results API is folded into the Wikidata club of the same name and country;
--  2. clubs that nothing refers to are removed;
--  3. clubs that still share a name get their country (or founding year) appended so they can be told apart.
create or replace function public.maintain_teams()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare r record; merged int := 0; removed int := 0; renamed int := 0; fd bigint; crest text;
begin
  for r in
    select a.id as api_id, w.id as wiki_id
    from public.teams a
    join public.teams w on w.kind = 'club' and w.wikidata_id is not null and w.football_data_id is null and w.id <> a.id
      and w.country_id is not distinct from a.country_id
      and (public.normalize_search(w.name) = public.normalize_search(a.name) or public.normalize_search(w.official_name) = public.normalize_search(a.official_name)
           or public.normalize_search(w.name) = public.normalize_search(a.official_name) or public.normalize_search(w.official_name) = public.normalize_search(a.name))
    where a.kind = 'club' and a.wikidata_id is null and a.football_data_id is not null
  loop
    if not exists (select 1 from public.teams where id = r.api_id) then continue; end if;
    select football_data_id, crest_url into fd, crest from public.teams where id = r.api_id;
    perform private.merge_teams(r.wiki_id, r.api_id);
    delete from public.teams where id = r.api_id;
    update public.teams set football_data_id = fd, crest_url = coalesce(crest_url, crest) where id = r.wiki_id;
    merged := merged + 1;
  end loop;

  with orphans as (
    select t.id from public.teams t
    where t.kind = 'club' and t.football_data_id is null
      and not exists (select 1 from public.matches m where m.home_team_id = t.id or m.away_team_id = t.id)
      and not exists (select 1 from public.seasons s where s.winner_team_id = t.id or s.runner_up_team_id = t.id or s.third_team_id = t.id)
      and not exists (select 1 from public.standings s where s.team_id = t.id)
      and not exists (select 1 from public.season_teams s where s.team_id = t.id)
      and not exists (select 1 from public.player_spells s where s.team_id = t.id)
      and not exists (select 1 from public.manager_spells s where s.team_id = t.id)
      and not exists (select 1 from public.grades g where g.entity_type = 'club' and g.entity_id = t.id and g.override_value is not null)
      and cardinality(t.locked_fields) = 0
  ), cleaned as (
    delete from public.club_alumni a using orphans o where a.team_id = o.id
  ), cleaned2 as (
    delete from public.grades g using orphans o where g.entity_type = 'club' and g.entity_id = o.id
  ), cleaned3 as (
    delete from public.entity_metrics g using orphans o where g.entity_type = 'club' and g.entity_id = o.id
  ), cleaned4 as (
    delete from public.translations g using orphans o where g.entity_type = 'team' and g.entity_id = o.id
  ), gone as (
    delete from public.teams t using orphans o where t.id = o.id returning 1
  )
  select count(*) into removed from gone;

  -- Among clubs sharing a name, the one with the most matches keeps it; the others gain a qualifier.
  for r in
    select t.id, t.name, c.name as country, t.founded_year,
           row_number() over (partition by t.name order by (select count(*) from public.matches m where m.home_team_id = t.id or m.away_team_id = t.id) desc, t.id) as rn,
           count(*) over (partition by t.name, t.country_id) as same_country
    from public.teams t left join public.countries c on c.id = t.country_id
    where t.kind = 'club' and t.name in (select name from public.teams where kind = 'club' group by name having count(*) > 1)
  loop
    if r.rn > 1 and not ('name' = any (select unnest(locked_fields) from public.teams where id = r.id)) then
      update public.teams set name = r.name || ' (' || case when r.same_country > 1 and r.founded_year is not null then r.founded_year::text else coalesce(r.country, r.id::text) end || ')' where id = r.id;
      renamed := renamed + 1;
    end if;
  end loop;

  perform public.refresh_search_index();
  return jsonb_build_object('merged', merged, 'removed', removed, 'renamed', renamed);
end $$;
revoke execute on function public.maintain_teams() from public, anon, authenticated;
grant execute on function public.maintain_teams() to service_role;
