-- Coverage by tier, derived from the records themselves: a season has full results (every match, marked full),
-- partial results (some matches), only its winner or finalists, or nothing at all.
create or replace function public.coverage_tiers()
returns table (competition_id bigint, seasons int, full_results int, partial_results int, winners_only int, no_data int,
               first_year int, last_year int, first_full int, last_full int, matches bigint, verified int)
language sql stable security invoker set search_path = '' as $$
  with mc as (select m.season_id, count(*) as n from public.matches m group by m.season_id),
  s as (
    select s.competition_id, s.start_year, s.verified_at,
           coalesce(mc.n, 0) as n,
           case when coalesce(mc.n, 0) > 0 and s.detail_level = 'full' then 'full'
                when coalesce(mc.n, 0) > 0 then 'partial'
                when s.winner_team_id is not null then 'winners'
                else 'none' end as tier
    from public.seasons s left join mc on mc.season_id = s.id
    where not s.is_current
  )
  select competition_id, count(*)::int,
         (count(*) filter (where tier = 'full'))::int, (count(*) filter (where tier = 'partial'))::int,
         (count(*) filter (where tier = 'winners'))::int, (count(*) filter (where tier = 'none'))::int,
         min(start_year)::int, max(start_year)::int,
         (min(start_year) filter (where tier = 'full'))::int, (max(start_year) filter (where tier = 'full'))::int,
         coalesce(sum(n), 0)::bigint, (count(*) filter (where verified_at is not null))::int
  from s group by competition_id
$$;
grant execute on function public.coverage_tiers() to anon, authenticated, service_role;
