-- History is shown only for the headline grade, so only headline grades are recorded.
create or replace function private.record_grade_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.value is not null and (tg_op = 'INSERT' or new.value is distinct from old.value
      or new.is_override is distinct from old.is_override)
     and exists (select 1 from public.grade_categories c where c.id = new.category_id and c.is_overall) then
    insert into public.grade_history (entity_type, entity_id, category_id, value, is_override)
    values (new.entity_type, new.entity_id, new.category_id, new.value, new.is_override)
    on conflict (entity_type, entity_id, category_id, recorded_on)
    do update set value = excluded.value, is_override = excluded.is_override;
  end if;
  return new;
end $$;
delete from public.grade_history h where not exists (select 1 from public.grade_categories c where c.id = h.category_id and c.is_overall);
