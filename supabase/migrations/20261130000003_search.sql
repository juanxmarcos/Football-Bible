-- Denormalised search index, one row per entity per locale. Rebuilt by refresh_search_index().
create table public.search_index (
  entity_type text not null check (entity_type in ('club','national_team','player','manager','competition')),
  entity_id bigint not null,
  locale text not null,
  name text not null,
  slug text not null,
  subtitle text,
  weight real not null default 0,
  normalized text not null,
  primary key (entity_type, entity_id, locale)
);
create index search_index_trgm_idx on public.search_index using gin (normalized extensions.gin_trgm_ops);

create or replace function public.normalize_search(input text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(input, '')));
$$;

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
    select 'player', p.id, p.name, p.slug, null, null, coalesce(p.full_name, ''), 1 from public.people p where p.is_player
    union all
    select 'manager', p.id, p.name, p.slug, null, null, coalesce(p.full_name, ''), 1 from public.people p where p.is_manager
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

create or replace function public.search_entities(q text, loc text default 'en', max_per_type integer default 5)
returns table (entity_type text, entity_id bigint, name text, slug text, subtitle text)
language sql stable security invoker set search_path = '' as $$
  with needle as (select public.normalize_search(trim(q)) as n),
  hits as (
    select s.entity_type, s.entity_id, s.name, s.slug, s.subtitle,
           row_number() over (
             partition by s.entity_type
             order by (s.normalized like needle.n || '%') desc,
                      extensions.word_similarity(needle.n, s.normalized) desc,
                      s.weight desc, s.name
           ) as rn
    from public.search_index s, needle
    where s.locale = loc
      and length(needle.n) >= 2
      and (s.normalized like '%' || needle.n || '%' or needle.n operator(extensions.<%) s.normalized)
  )
  select h.entity_type, h.entity_id, h.name, h.slug, h.subtitle
  from hits h
  where h.rn <= least(greatest(max_per_type, 1), 20)
  order by h.entity_type, h.rn;
$$;
