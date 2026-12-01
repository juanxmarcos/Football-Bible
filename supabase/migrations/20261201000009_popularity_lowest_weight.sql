-- Popularity is the least important category: 5% for players and managers.
update public.grade_categories set weight = 0.05 where entity_type = 'player' and key = 'popularity';
update public.grade_categories set weight = 0.12 where entity_type = 'player' and key = 'longevity';
update public.grade_categories set weight = 0.08 where entity_type = 'player' and key = 'potential';
update public.grade_categories set weight = 0.05 where entity_type = 'manager' and key = 'popularity';
update public.grade_categories set weight = 0.25 where entity_type = 'manager' and key = 'record';
