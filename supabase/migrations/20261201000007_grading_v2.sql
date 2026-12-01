-- Grading model v2: categories that measure the subject itself.
-- Categories whose meaning changed lose their old computed grades (they are recomputed by `npm run grades`).

-- Clubs
update public.grade_categories set key = 'strength', name = 'Current strength', description = 'League finishes and continental runs over the last three seasons.', formula_key = 'club_strength', weight = 0.30, params = '{}', sort_order = 10 where entity_type = 'club' and key = 'performance';
update public.grade_categories set name = 'All-time honours', description = 'Every trophy and final in the club''s history.', weight = 0.25, sort_order = 20 where entity_type = 'club' and key = 'history';
insert into public.grade_categories (entity_type, key, name, description, weight, formula_key, is_overall, sort_order)
values ('club', 'europe', 'Continental pedigree', 'Standing in continental and world club football across history.', 0.15, 'club_europe', false, 25)
on conflict (entity_type, key) do nothing;
update public.grade_categories set weight = 0.15, sort_order = 30 where entity_type = 'club' and key = 'squad';
update public.grade_categories set weight = 0.10, sort_order = 35 where entity_type = 'club' and key = 'legends';
update public.grade_categories set weight = 0.05, description = 'Size and reach of the club''s following.', sort_order = 40 where entity_type = 'club' and key = 'fanbase';
delete from public.grades where category_id in (select id from public.grade_categories where entity_type = 'club' and key = 'marketability');
delete from public.translations where entity_type = 'grade_category' and entity_id in (select id from public.grade_categories where entity_type = 'club' and key = 'marketability');
delete from public.grade_categories where entity_type = 'club' and key = 'marketability';

-- Players
update public.grade_categories set key = 'form', name = 'Current form', description = 'The player''s own output this season and last, adjusted for position and league strength.', formula_key = 'player_form', weight = 0.30, params = '{}', sort_order = 10 where entity_type = 'player' and key = 'current';
update public.grade_categories set key = 'honours', name = 'Honours', description = 'Trophies weighted by competition, plus caps and goals.', formula_key = 'player_honours', weight = 0.25, params = '{}', sort_order = 20 where entity_type = 'player' and key = 'career';
update public.grade_categories set key = 'popularity', name = 'Popularity', description = 'Public profile: how widely the player is read about.', formula_key = 'player_popularity', weight = 0.10, params = '{}', sort_order = 30 where entity_type = 'player' and key = 'marketability';
update public.grade_categories set weight = 0.05, description = 'Expected ceiling of players aged 23 or under.', params = '{}', sort_order = 40 where entity_type = 'player' and key = 'potential';
insert into public.grade_categories (entity_type, key, name, description, weight, formula_key, is_overall, sort_order) values
  ('player', 'peak', 'Peak', 'The player''s best seasons on record.', 0.20, 'player_peak', false, 15),
  ('player', 'longevity', 'Longevity', 'Years and matches at senior level.', 0.10, 'player_longevity', false, 25)
on conflict (entity_type, key) do nothing;

-- Managers
update public.grade_categories set description = 'Points per match, judged against what the same clubs averaged without this manager.', weight = 0.35, params = '{}' where entity_type = 'manager' and key = 'results';
update public.grade_categories set description = 'Trophies won as a manager, weighted by competition.', weight = 0.35, params = '{}' where entity_type = 'manager' and key = 'trophies';
delete from public.grades where category_id in (select id from public.grade_categories where entity_type = 'manager' and key in ('longevity', 'development'));
update public.grade_categories set key = 'record', name = 'Career record', description = 'Career win rate, adjusted for the strength of the competitions.', formula_key = 'manager_record', weight = 0.20, params = '{}', sort_order = 30 where entity_type = 'manager' and key = 'longevity';
update public.grade_categories set key = 'popularity', name = 'Popularity', description = 'Public profile: how widely the manager is read about.', formula_key = 'manager_popularity', weight = 0.10, params = '{}', sort_order = 40 where entity_type = 'manager' and key = 'development';

-- Spanish names
insert into public.translations (entity_type, entity_id, locale, name, description)
select 'grade_category', gc.id, 'es', v.name, v.description
from (values
  ('club', 'strength', 'Fortaleza actual', 'Puestos en liga y actuaciones continentales en las tres últimas temporadas.'),
  ('club', 'history', 'Palmarés histórico', 'Todos los títulos y finales de la historia del club.'),
  ('club', 'europe', 'Prestigio continental', 'Peso en el fútbol continental y mundial de clubes a lo largo de la historia.'),
  ('club', 'fanbase', 'Afición', 'Tamaño y alcance de la masa de seguidores.'),
  ('player', 'form', 'Forma actual', 'Producción propia del jugador esta temporada y la anterior, ajustada por posición y nivel de la liga.'),
  ('player', 'peak', 'Mejor nivel', 'Las mejores temporadas registradas del jugador.'),
  ('player', 'honours', 'Palmarés', 'Títulos ponderados por competición, más internacionalidades y goles.'),
  ('player', 'longevity', 'Longevidad', 'Años y partidos como profesional.'),
  ('player', 'popularity', 'Popularidad', 'Proyección pública: cuánto se lee sobre el jugador.'),
  ('player', 'potential', 'Potencial', 'Techo esperado en jugadores de 23 años o menos.'),
  ('manager', 'results', 'Resultados', 'Puntos por partido, comparados con la media de esos mismos clubes sin este entrenador.'),
  ('manager', 'trophies', 'Títulos', 'Títulos como entrenador, ponderados por competición.'),
  ('manager', 'record', 'Historial', 'Porcentaje de victorias en su carrera, ajustado por el nivel de las competiciones.'),
  ('manager', 'popularity', 'Popularidad', 'Proyección pública: cuánto se lee sobre el entrenador.')
) as v(entity_type, key, name, description)
join public.grade_categories gc on gc.entity_type = v.entity_type and gc.key = v.key
on conflict (entity_type, entity_id, locale) do update set name = excluded.name, description = excluded.description;
