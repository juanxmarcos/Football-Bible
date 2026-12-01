-- With full league histories a club has thousands of matches: add them up in the database instead of
-- sending every row to the page. (Applied to the live project; see the function bodies there or below.)
create or replace function public.team_season_records(p_team bigint)
returns table (season_id bigint, played int, won int, drawn int, lost int, goals_for int, goals_against int)
language sql stable security invoker set search_path = '' as $$
  select m.season_id, count(*)::int, (count(*) filter (where m.own > m.other))::int, (count(*) filter (where m.own = m.other))::int,
         (count(*) filter (where m.own < m.other))::int, coalesce(sum(m.own), 0)::int, coalesce(sum(m.other), 0)::int
  from (
    select a.season_id, a.home_score as own, a.away_score as other from public.matches a
      where a.home_team_id = p_team and a.status = 'finished' and a.home_score is not null and a.away_score is not null
    union all
    select b.season_id, b.away_score, b.home_score from public.matches b
      where b.away_team_id = p_team and b.status = 'finished' and b.home_score is not null and b.away_score is not null
  ) m
  group by m.season_id
$$;

create or replace function public.team_record_between(p_team bigint, p_from date, p_to date)
returns table (played int, won int, drawn int, lost int)
language sql stable security invoker set search_path = '' as $$
  select count(*)::int, (count(*) filter (where m.own > m.other))::int, (count(*) filter (where m.own = m.other))::int, (count(*) filter (where m.own < m.other))::int
  from (
    select a.home_score as own, a.away_score as other from public.matches a
      where a.home_team_id = p_team and a.status = 'finished' and a.home_score is not null and a.away_score is not null and a.match_date >= p_from and (p_to is null or a.match_date <= p_to)
    union all
    select b.away_score, b.home_score from public.matches b
      where b.away_team_id = p_team and b.status = 'finished' and b.home_score is not null and b.away_score is not null and b.match_date >= p_from and (p_to is null or b.match_date <= p_to)
  ) m
$$;

create or replace function public.head_to_head(p_a bigint, p_b bigint)
returns table (a_wins int, b_wins int, draws int)
language sql stable security invoker set search_path = '' as $$
  select (count(*) filter (where (m.home_team_id = p_a and m.home_score > m.away_score) or (m.away_team_id = p_a and m.away_score > m.home_score)))::int,
         (count(*) filter (where (m.home_team_id = p_b and m.home_score > m.away_score) or (m.away_team_id = p_b and m.away_score > m.home_score)))::int,
         (count(*) filter (where m.home_score = m.away_score))::int
  from public.matches m
  where ((m.home_team_id = p_a and m.away_team_id = p_b) or (m.home_team_id = p_b and m.away_team_id = p_a))
    and m.status = 'finished' and m.home_score is not null and m.away_score is not null
$$;

grant execute on function public.team_season_records(bigint) to anon, authenticated, service_role;
grant execute on function public.team_record_between(bigint, date, date) to anon, authenticated, service_role;
grant execute on function public.head_to_head(bigint, bigint) to anon, authenticated, service_role;
