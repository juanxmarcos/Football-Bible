-- Row level security: everything public is read-only for visitors; only admins write.
-- Importers use the secret (service role) key, which bypasses RLS.
do $$
declare t text;
begin
  -- Publicly readable tables.
  foreach t in array array[
    'countries','stadiums','teams','people','competitions','seasons','stages','season_teams','matches',
    'match_goals','standings','player_spells','manager_spells','season_squads','player_season_stats',
    'honours','records','market_values','entity_metrics','translations','grade_categories','grade_labels',
    'grades','grade_history','search_index']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "admin insert" on public.%I for insert to authenticated
                    with check ((select private.is_admin()))', t);
    execute format('create policy "admin update" on public.%I for update to authenticated
                    using ((select private.is_admin())) with check ((select private.is_admin()))', t);
    execute format('create policy "admin delete" on public.%I for delete to authenticated
                    using ((select private.is_admin()))', t);
  end loop;

  -- Private tables: admins only.
  foreach t in array array['admins','import_runs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy "admin read" on public.%I for select to authenticated
                    using ((select private.is_admin()))', t);
  end loop;
end $$;

grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.search_entities(text, text, integer) to anon, authenticated, service_role;
grant execute on function public.normalize_search(text) to anon, authenticated, service_role;
