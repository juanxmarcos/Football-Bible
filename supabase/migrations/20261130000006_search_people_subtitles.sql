-- Search results for players and managers show their current team; well-known people rank first.
create or replace function public.refresh_search_index()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.search_index where true;
  insert into public.search_index (entity_type, entity_id, locale, name, slug, subtitle, weight, normalized)
  select e.entity_type, e.entity_id, l.locale,
         coalesce(tr.name, e.name), coalesce(tr.slug, e.slug),
         coalesce(e.subtitle_i18n ->> l.locale, e.subtitle), e.weight,
         public.normalize_search(coalesce(tr.name, e.name) || ' ' || e.name || ' ' || coalesce(e.extra, ''))
  from (
    select case t.kind when 'club' then 'club' else 'national_team' end as entity_type, t.id as entity_id,
           t.name, t.slug, c.name as subtitle,
           jsonb_build_object('es', ctr.name) as subtitle_i18n,
           coalesce(t.short_name, '') || ' ' || coalesce(t.official_name, '') as extra,
           case when t.detail_level = 'full' then 3 else 2 end::real as weight
    from public.teams t
    left join public.countries c on c.id = t.country_id
    left join public.translations ctr on ctr.entity_type = 'country' and ctr.entity_id = c.id and ctr.locale = 'es'
    union all
    select 'player', p.id, p.name, p.slug,
           (select t.name from public.player_spells s join public.teams t on t.id = s.team_id
             where s.person_id = p.id and s.is_current order by s.start_year desc nulls last limit 1),
           null, coalesce(p.full_name, ''),
           coalesce((select m.value from public.entity_metrics m where m.entity_type = 'player' and m.entity_id = p.id and m.metric = 'wikipedia_languages'), 0)::real / 100
    from public.people p where p.is_player
    union all
    select 'manager', p.id, p.name, p.slug,
           (select t.name from public.manager_spells s join public.teams t on t.id = s.team_id
             where s.person_id = p.id and s.is_current order by s.start_year desc nulls last limit 1),
           null, coalesce(p.full_name, ''),
           coalesce((select m.value from public.entity_metrics m where m.entity_type = 'manager' and m.entity_id = p.id and m.metric = 'wikipedia_languages'), 0)::real / 100
    from public.people p where p.is_manager
    union all
    select 'competition', c.id, c.name, c.slug, null, null, coalesce(c.short_name, ''), 4 from public.competitions c
  ) e
  cross join (values ('en'), ('es')) as l(locale)
  left join public.translations tr
    on tr.entity_type = (case e.entity_type when 'club' then 'team' when 'national_team' then 'team'
                          when 'player' then 'person' when 'manager' then 'person' else 'competition' end)
   and tr.entity_id = e.entity_id and tr.locale = l.locale;
end $$;
revoke execute on function public.refresh_search_index() from public, anon, authenticated;
grant execute on function public.refresh_search_index() to service_role;
