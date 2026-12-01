-- Manual overrides are few among a very large table: find them without reading every row.
create index if not exists grades_override_idx on public.grades (entity_id, category_id) where override_value is not null;
