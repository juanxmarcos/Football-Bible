-- What we hold for each competition: how many seasons, how many with every match, and how many verified.
create or replace function public.coverage_summary()
returns table (competition_id bigint, seasons int, full_seasons int, first_full int, last_full int, matches bigint, verified int)
language sql stable security invoker set search_path = '' as $$
  select s.competition_id, count(*)::int, (count(*) filter (where mc.n > 0))::int,
         (min(s.start_year) filter (where mc.n > 0))::int, (max(s.start_year) filter (where mc.n > 0))::int,
         coalesce(sum(mc.n), 0)::bigint, (count(*) filter (where s.verified_at is not null))::int
  from public.seasons s
  left join lateral (select count(*) as n from public.matches m where m.season_id = s.id) mc on true
  group by s.competition_id
$$;
grant execute on function public.coverage_summary() to anon, authenticated, service_role;

-- When one team is folded into another, remember the old address so links to it keep working.
create or replace function private.note_team_redirect(keep bigint, drop_id bigint)
returns void language sql set search_path = '' as $$
  insert into public.slug_redirects (entity_type, old_slug, new_slug)
  select case when d.kind = 'club' then 'club' else 'national_team' end, d.slug, k.slug
  from public.teams d, public.teams k
  where d.id = drop_id and k.id = keep and d.slug <> k.slug
  on conflict (entity_type, old_slug) do update set new_slug = excluded.new_slug
$$;
-- public.merge_archive_duplicates() calls private.note_team_redirect() before each merge (see the live function).
