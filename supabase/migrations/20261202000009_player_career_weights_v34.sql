-- Grading 3.4: a player's all-time grade is 60% peak, 30% honours, 10% longevity.
update public.grade_categories set weight = 0.3 where entity_type = 'player' and key = 'honours';
update public.grade_categories set weight = 0.6 where entity_type = 'player' and key = 'peak';
update public.grade_categories set weight = 0.1 where entity_type = 'player' and key = 'longevity';
