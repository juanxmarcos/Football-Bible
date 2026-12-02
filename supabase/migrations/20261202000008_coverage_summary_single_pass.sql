-- One pass over matches instead of a count per season: the per-season form timed out when the database was busy.
create or replace function public.coverage_summary()
returns table (competition_id bigint, seasons int, full_seasons int, first_full int, last_full int, matches bigint, verified int)
language sql stable security invoker set search_path = '' as $$
  with mc as (select m.season_id, count(*) as n from public.matches m group by m.season_id)
  select s.competition_id, count(*)::int, (count(*) filter (where mc.n > 0))::int,
         (min(s.start_year) filter (where mc.n > 0))::int, (max(s.start_year) filter (where mc.n > 0))::int,
         coalesce(sum(mc.n), 0)::bigint, (count(*) filter (where s.verified_at is not null))::int
  from public.seasons s
  left join mc on mc.season_id = s.id
  group by s.competition_id
$$;
