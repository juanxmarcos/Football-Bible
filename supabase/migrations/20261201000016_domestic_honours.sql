-- Club honours are domestic only; continental and world trophies are graded once, under continental pedigree.
update public.grade_categories set name = 'Domestic honours', description = 'League titles, domestic cups and super cups across the club''s history.' where entity_type = 'club' and key = 'history';
update public.translations set name = 'Palmarés nacional', description = 'Ligas, copas y supercopas nacionales a lo largo de la historia del club.'
where entity_type = 'grade_category' and locale = 'es' and entity_id = (select id from public.grade_categories where entity_type = 'club' and key = 'history');
