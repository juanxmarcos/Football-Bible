-- Rank results: a word that starts with the query first, then the better-known entity, then closeness of the match.
create or replace function public.search_entities(q text, loc text default 'en', max_per_type integer default 5)
returns table (entity_type text, entity_id bigint, name text, slug text, subtitle text)
language sql stable security invoker set search_path = '' as $$
  with needle as (select public.normalize_search(trim(q)) as n),
  hits as (
    select s.entity_type, s.entity_id, s.name, s.slug, s.subtitle,
           row_number() over (
             partition by s.entity_type
             order by (s.normalized like needle.n || '%' or s.normalized like '% ' || needle.n || '%') desc,
                      s.weight desc,
                      extensions.word_similarity(needle.n, s.normalized) desc,
                      s.name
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
