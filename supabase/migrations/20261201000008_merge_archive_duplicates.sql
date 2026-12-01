-- Clubs created by the open-archive import under a variant spelling ("Fulham FC") are folded into the
-- established club of the same country whose name matches once common affixes are ignored.
-- Only unambiguous cases (exactly one candidate) are merged.
create or replace function public.merge_archive_duplicates()
returns jsonb language plpgsql security invoker set search_path = '' set statement_timeout = '300s' as $$
declare r record; merged int := 0;
begin
  for r in
    with n as (
      select t.id, t.source, t.country_id,
        trim(regexp_replace(regexp_replace(public.normalize_search(t.name), '\m(fc|cf|afc|sc|ac|cd|ud|as|ssc|sv|fk|pfc|club|calcio|football|de|f c|a c)\M', ' ', 'g'), '\s+', ' ', 'g')) as k
      from public.teams t where t.kind = 'club'
    )
    select a.id as drop_id, min(b.id) as keep_id
    from n a join n b on b.k = a.k and b.country_id is not distinct from a.country_id and b.id <> a.id and b.source is distinct from 'open-archive'
    where a.source = 'open-archive' and a.k <> ''
    group by a.id having count(*) = 1
  loop
    if not exists (select 1 from public.teams where id = r.drop_id) or not exists (select 1 from public.teams where id = r.keep_id) then continue; end if;
    perform private.merge_teams(r.keep_id, r.drop_id);
    delete from public.teams where id = r.drop_id;
    merged := merged + 1;
  end loop;
  return jsonb_build_object('merged', merged);
end $$;
revoke execute on function public.merge_archive_duplicates() from public, anon, authenticated;
grant execute on function public.merge_archive_duplicates() to service_role;

-- The search index and team housekeeping now cover far more rows: give them room to finish.
alter function public.refresh_search_index() set statement_timeout = '300s';
alter function public.maintain_teams() set statement_timeout = '600s';
