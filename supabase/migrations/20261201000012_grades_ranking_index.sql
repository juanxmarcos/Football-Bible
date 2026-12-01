-- Rankings read the top values of one category; with retired players graded the table is several times larger.
create index if not exists grades_category_value_idx on public.grades (category_id, value desc, entity_id) where value is not null;
create index if not exists grades_entity_idx on public.grades (entity_type, entity_id);
