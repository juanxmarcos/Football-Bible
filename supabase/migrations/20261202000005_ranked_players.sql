-- Player rankings narrowed by status, position and generation, done in the database so a
-- filter still returns a full table (filtering a top-1000 slice left goalkeepers nearly empty).
create or replace function public.ranked_players(
  p_category bigint, p_position text default null, p_retired boolean default null,
  p_born_from int default null, p_born_to int default null, p_limit int default 200
) returns table (entity_id bigint, value numeric)
language sql stable security invoker set search_path = '' as $$
  select g.entity_id, g.value
  from public.grades g
  join public.people p on p.id = g.entity_id
  where g.entity_type = 'player' and g.category_id = p_category and g.value is not null
    and (p_position is null or p.position = p_position)
    and (p_retired is null or coalesce(p.retired, false) = p_retired)
    and (p_born_from is null or extract(year from p.birth_date) >= p_born_from)
    and (p_born_to is null or extract(year from p.birth_date) <= p_born_to)
  order by g.value desc, g.entity_id
  limit least(p_limit, 500);
$$;
grant execute on function public.ranked_players(bigint, text, boolean, int, int, int) to anon, authenticated;
