-- Rankings read (type, headline category) in grade order; this index answers that without visiting the table.
create index if not exists grades_type_category_value_idx on public.grades (entity_type, category_id, value desc, entity_id) where value is not null;
