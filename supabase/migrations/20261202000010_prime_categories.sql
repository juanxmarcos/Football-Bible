-- Grading 3.5: a Prime part for clubs and managers (best five consecutive years of trophies) and new weights.
-- Applied to the live database with scripts/tools/add-prime.ts; kept here so a fresh database gets the same.
insert into public.grade_categories (entity_type, key, name, description, weight, formula_key, params, is_overall, is_active, sort_order, measure) values
  ('club', 'prime', 'Prime era', 'The club at its height: the trophies of its best five consecutive years.', 0.2, 'club_prime', '{}', false, true, 13, 'career'),
  ('manager', 'prime', 'Prime', 'The manager at his height: the trophies of his best five consecutive years.', 0.2, 'manager_prime', '{}', false, true, 11, 'career')
on conflict (entity_type, key) do update set weight = excluded.weight, formula_key = excluded.formula_key, measure = excluded.measure;
update public.grade_categories set weight = 0.35 where entity_type = 'club' and key = 'history';
update public.grade_categories set weight = 0.30 where entity_type = 'club' and key = 'europe';
update public.grade_categories set weight = 0.15 where entity_type = 'club' and key = 'legends';
update public.grade_categories set weight = 0.35 where entity_type = 'manager' and key = 'trophies';
update public.grade_categories set weight = 0.25 where entity_type = 'manager' and key = 'results';
update public.grade_categories set weight = 0.20 where entity_type = 'manager' and key = 'record';
update public.grade_categories set weight = 0.75, name = 'Prime' where entity_type = 'player' and key = 'peak';
update public.grade_categories set weight = 0.15 where entity_type = 'player' and key = 'honours';
update public.grade_categories set weight = 0.10 where entity_type = 'player' and key = 'longevity';
