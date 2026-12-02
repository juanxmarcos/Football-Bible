-- Career grade for players: direct evidence of the peak counts most, team honours next, longevity least.
update public.grade_categories set weight = 0.40 where entity_type = 'player' and key = 'honours';
update public.grade_categories set weight = 0.50 where entity_type = 'player' and key = 'peak';
update public.grade_categories set weight = 0.10 where entity_type = 'player' and key = 'longevity';
