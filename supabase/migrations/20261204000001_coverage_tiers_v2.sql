-- Coverage by competition, with three kinds of evidence kept apart: match results, scorers, and verified winners.
-- A season a source confirms had no champion is counted on its own, never as "nothing on record".
create or replace function public.coverage_tiers_v2()
returns table(competition_id bigint, seasons integer, full_results integer, partial_results integer, winners_only integer, no_data integer, not_awarded integer,
  first_year integer, last_year integer, first_full integer, last_full integer, matches bigint, verified integer,
  scorer_matches bigint, scorer_first integer, scorer_last integer)
language sql stable set search_path to ''
as $function$
  with mc as (select m.season_id, count(*) as n from public.matches m group by m.season_id),
  gc as (select m.season_id, count(distinct g.match_id) as n from public.match_goals g join public.matches m on m.id = g.match_id group by m.season_id),
  s as (
    select s.competition_id, s.start_year, s.verified_at,
           coalesce(mc.n, 0) as n, coalesce(gc.n, 0) as g,
           (s.verified_at is not null and s.winner_team_id is null) as unawarded,
           case when coalesce(mc.n, 0) > 0 and s.detail_level = 'full' then 'full'
                when coalesce(mc.n, 0) > 0 then 'partial'
                when s.winner_team_id is not null then 'winners'
                when s.verified_at is not null then 'unawarded'
                else 'none' end as tier
    from public.seasons s left join mc on mc.season_id = s.id left join gc on gc.season_id = s.id
    where not s.is_current
  )
  select competition_id, count(*)::int,
         (count(*) filter (where tier = 'full'))::int, (count(*) filter (where tier = 'partial'))::int,
         (count(*) filter (where tier = 'winners'))::int, (count(*) filter (where tier = 'none'))::int,
         (count(*) filter (where unawarded))::int,
         min(start_year)::int, max(start_year)::int,
         (min(start_year) filter (where tier = 'full'))::int, (max(start_year) filter (where tier = 'full'))::int,
         coalesce(sum(n), 0)::bigint, (count(*) filter (where verified_at is not null))::int,
         coalesce(sum(g), 0)::bigint, (min(start_year) filter (where g > 0))::int, (max(start_year) filter (where g > 0))::int
  from s group by competition_id
$function$;
grant execute on function public.coverage_tiers_v2() to anon, authenticated, service_role;
