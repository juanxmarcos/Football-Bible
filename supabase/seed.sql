-- Seed data: safe to run repeatedly.
insert into public.countries (slug, name, iso2, fifa_code, confederation, wikidata_id) values
  ('england','England','GB-ENG','ENG','UEFA','Q21'),
  ('spain','Spain','ES','ESP','UEFA','Q29'),
  ('italy','Italy','IT','ITA','UEFA','Q38'),
  ('germany','Germany','DE','GER','UEFA','Q183'),
  ('france','France','FR','FRA','UEFA','Q142')
on conflict (slug) do nothing;

insert into public.translations (entity_type, entity_id, locale, name, slug)
select 'country', c.id, 'es', v.name, v.slug
from (values ('england','Inglaterra','inglaterra'),('spain','España','espana'),('italy','Italia','italia'),
             ('germany','Alemania','alemania'),('france','Francia','francia')) as v(en_slug, name, slug)
join public.countries c on c.slug = v.en_slug
on conflict (entity_type, entity_id, locale) do nothing;

insert into public.competitions
  (slug, name, short_name, kind, team_kind, country_id, confederation, tier, founded_year, format_summary, sort_order, wikidata_id)
select v.slug, v.name, v.short_name, v.kind, v.team_kind, c.id, v.confederation, v.tier, v.founded_year, v.format_summary, v.sort_order, v.wikidata_id
from (values
  ('premier-league','Premier League','PL','league','club','england','UEFA',1,1888,'20 clubs play each other home and away (38 matches). Bottom three are relegated. England''s top division since 1888; known as the First Division until 1992.',10,'Q9448'),
  ('la-liga','La Liga','LL','league','club','spain','UEFA',1,1929,'20 clubs play each other home and away (38 matches). Bottom three are relegated.',20,'Q324867'),
  ('serie-a','Serie A','SA','league','club','italy','UEFA',1,1898,'20 clubs play each other home and away (38 matches). Bottom three are relegated.',30,'Q15804'),
  ('bundesliga','Bundesliga','BL','league','club','germany','UEFA',1,1963,'18 clubs play each other home and away (34 matches). Bottom two are relegated, 16th enters a play-off.',40,'Q82595'),
  ('ligue-1','Ligue 1','L1','league','club','france','UEFA',1,1932,'18 clubs play each other home and away (34 matches). Bottom two are relegated, 16th enters a play-off.',50,'Q13394'),
  ('champions-league','UEFA Champions League','UCL','cup','club',null,'UEFA',1,1955,'36 clubs play eight matches in a single league phase, followed by two-legged knockout rounds and a one-match final.',60,'Q18756'),
  ('europa-league','UEFA Europa League','UEL','cup','club',null,'UEFA',2,1971,'36 clubs play eight matches in a single league phase, followed by two-legged knockout rounds and a one-match final.',70,'Q18760'),
  ('world-cup','FIFA World Cup','WC','international','national',null,null,1,1930,'48 national teams in twelve groups of four, followed by a 32-team knockout bracket. Held every four years.',80,'Q19317'),
  ('european-championship','UEFA European Championship','EURO','international','national',null,'UEFA',1,1960,'24 national teams in six groups of four, followed by a 16-team knockout bracket. Held every four years.',90,'Q260858'),
  ('copa-america','Copa América','CA','international','national',null,'CONMEBOL',1,1916,'CONMEBOL nations plus invited teams play a group stage followed by a knockout bracket.',100,'Q178750')
) as v(slug, name, short_name, kind, team_kind, country_slug, confederation, tier, founded_year, format_summary, sort_order, wikidata_id)
left join public.countries c on c.slug = v.country_slug
on conflict (slug) do nothing;

insert into public.translations (entity_type, entity_id, locale, name, slug, description)
select 'competition', c.id, 'es', v.name, v.slug, v.description
from (values
  ('premier-league','Premier League','premier-league','20 clubes se enfrentan a ida y vuelta (38 partidos). Descienden los tres últimos. Máxima categoría inglesa desde 1888; llamada First Division hasta 1992.'),
  ('la-liga','LaLiga','la-liga','20 clubes se enfrentan a ida y vuelta (38 partidos). Descienden los tres últimos.'),
  ('serie-a','Serie A','serie-a','20 clubes se enfrentan a ida y vuelta (38 partidos). Descienden los tres últimos.'),
  ('bundesliga','Bundesliga','bundesliga','18 clubes se enfrentan a ida y vuelta (34 partidos). Descienden los dos últimos y el 16.º juega una promoción.'),
  ('ligue-1','Ligue 1','ligue-1','18 clubes se enfrentan a ida y vuelta (34 partidos). Descienden los dos últimos y el 16.º juega una promoción.'),
  ('champions-league','Liga de Campeones de la UEFA','liga-de-campeones','36 clubes juegan ocho partidos en una fase de liga única, seguida de eliminatorias a doble partido y una final a partido único.'),
  ('europa-league','Liga Europa de la UEFA','liga-europa','36 clubes juegan ocho partidos en una fase de liga única, seguida de eliminatorias a doble partido y una final a partido único.'),
  ('world-cup','Copa Mundial de la FIFA','copa-mundial','48 selecciones en doce grupos de cuatro, seguidas de un cuadro eliminatorio de 32 equipos. Se disputa cada cuatro años.'),
  ('european-championship','Eurocopa','eurocopa','24 selecciones en seis grupos de cuatro, seguidas de un cuadro eliminatorio de 16 equipos. Se disputa cada cuatro años.'),
  ('copa-america','Copa América','copa-america','Las selecciones de la CONMEBOL y equipos invitados juegan una fase de grupos seguida de eliminatorias.')
) as v(en_slug, name, slug, description)
join public.competitions c on c.slug = v.en_slug
on conflict (entity_type, entity_id, locale) do nothing;

-- Current season / most recent edition of each competition.
insert into public.seasons (competition_id, slug, label, start_year, end_year, start_date, end_date, is_current, format, detail_level, hosts, source)
select c.id, v.slug, v.label, v.start_year, v.end_year, v.start_date::date, v.end_date::date, true, v.format, 'full', v.hosts, 'seed'
from (values
  ('premier-league','2026-27','2026/27',2026,2027,null,null,'league',null),
  ('la-liga','2026-27','2026/27',2026,2027,null,null,'league',null),
  ('serie-a','2026-27','2026/27',2026,2027,null,null,'league',null),
  ('bundesliga','2026-27','2026/27',2026,2027,null,null,'league',null),
  ('ligue-1','2026-27','2026/27',2026,2027,null,null,'league',null),
  ('champions-league','2026-27','2026/27',2026,2027,null,null,'league_phase_knockout',null),
  ('europa-league','2026-27','2026/27',2026,2027,null,null,'league_phase_knockout',null),
  ('world-cup','2026','2026',2026,2026,'2026-06-11','2026-07-19','groups_knockout','Canada, Mexico, United States'),
  ('european-championship','2024','2024',2024,2024,'2024-06-14','2024-07-14','groups_knockout','Germany'),
  ('copa-america','2024','2024',2024,2024,'2024-06-20','2024-07-14','groups_knockout','United States')
) as v(comp_slug, slug, label, start_year, end_year, start_date, end_date, format, hosts)
join public.competitions c on c.slug = v.comp_slug
on conflict (competition_id, slug) do nothing;

-- Grade categories and weights (weights are relative; they are normalised when the overall grade is computed).
insert into public.grade_categories (entity_type, key, name, description, weight, formula_key, is_overall, sort_order) values
  ('club','overall','Overall','Weighted average of the category grades.',0,'weighted_average',true,0),
  ('club','performance','Performance','League and European results over recent seasons.',0.30,'club_performance',false,10),
  ('club','history','Historical significance','Trophies and finals across the club''s history.',0.25,'club_history',false,20),
  ('club','squad','Squad quality','Strength of the current squad.',0.20,'club_squad',false,30),
  ('club','fanbase','Fanbase','Size of the club''s following.',0.15,'club_fanbase',false,40),
  ('club','marketability','Marketability','Global reach and commercial appeal.',0.10,'club_marketability',false,50),
  ('national_team','overall','Overall','Weighted average of the category grades.',0,'weighted_average',true,0),
  ('national_team','performance','Performance','Results at recent major tournaments.',0.35,'national_performance',false,10),
  ('national_team','history','Historical significance','Titles and finals across all tournaments.',0.30,'national_history',false,20),
  ('national_team','squad','Squad quality','Strength of the current squad.',0.25,'national_squad',false,30),
  ('national_team','fanbase','Fanbase','Size of the team''s following.',0.10,'national_fanbase',false,40),
  ('player','overall','Overall','Weighted average of the category grades.',0,'weighted_average',true,0),
  ('player','current','Current performance','Output and level of competition this season.',0.40,'player_current',false,10),
  ('player','career','Career achievements','Honours, caps and goals across the career.',0.30,'player_career',false,20),
  ('player','marketability','Marketability','Public profile and reach.',0.15,'player_marketability',false,30),
  ('player','potential','Potential','Expected ceiling given age and current level.',0.15,'player_potential',false,40),
  ('manager','overall','Overall','Weighted average of the category grades.',0,'weighted_average',true,0),
  ('manager','results','Results','Win percentage weighted by level of competition.',0.35,'manager_results',false,10),
  ('manager','trophies','Trophies','Major honours won as a manager.',0.30,'manager_trophies',false,20),
  ('manager','longevity','Longevity','Length of career and of individual tenures.',0.15,'manager_longevity',false,30),
  ('manager','development','Player development','Record of improving and promoting players.',0.20,'manager_development',false,40)
on conflict (entity_type, key) do nothing;

insert into public.translations (entity_type, entity_id, locale, name, description)
select 'grade_category', gc.id, 'es', v.name, v.description
from (values
  ('overall','General','Media ponderada de las notas por categoría.'),
  ('performance','Rendimiento','Resultados en las últimas temporadas y torneos.'),
  ('history','Relevancia histórica','Títulos y finales a lo largo de la historia.'),
  ('squad','Calidad de plantilla','Nivel de la plantilla actual.'),
  ('fanbase','Afición','Tamaño de la masa de seguidores.'),
  ('marketability','Atractivo comercial','Alcance global y proyección pública.'),
  ('current','Rendimiento actual','Producción y nivel de competición esta temporada.'),
  ('career','Trayectoria','Títulos, internacionalidades y goles en toda la carrera.'),
  ('potential','Potencial','Techo esperado según edad y nivel actual.'),
  ('results','Resultados','Porcentaje de victorias ponderado por el nivel de la competición.'),
  ('trophies','Títulos','Títulos importantes como entrenador.'),
  ('longevity','Longevidad','Duración de la carrera y de cada etapa.'),
  ('development','Desarrollo de jugadores','Historial de mejora y promoción de futbolistas.')
) as v(key, name, description)
join public.grade_categories gc on gc.key = v.key
on conflict (entity_type, entity_id, locale) do nothing;

insert into public.grade_labels (min_score, label, tone) values
  (9.0,'Elite','elite'), (7.0,'Strong','strong'), (5.0,'Average','average'), (0.0,'Weak','weak')
on conflict (min_score) do nothing;

insert into public.translations (entity_type, entity_id, locale, name)
select 'grade_label', gl.id, 'es', v.name
from (values (9.0,'Élite'),(7.0,'Fuerte'),(5.0,'Medio'),(0.0,'Débil')) as v(min_score, name)
join public.grade_labels gl on gl.min_score = v.min_score
on conflict (entity_type, entity_id, locale) do nothing;

select public.refresh_search_index();

-- Added after launch: quality of a club's past players.
insert into public.grade_categories (entity_type, key, name, description, weight, formula_key, is_overall, sort_order)
values ('club', 'legends', 'Past players', 'Quality of the players who have played for the club.', 0.15, 'club_legends', false, 25)
on conflict (entity_type, key) do nothing;

-- Added after launch: four more leagues and the Copa Libertadores (data from football-data.org).
-- Cups and other tournaments with winners only are created by `npm run import:history`.
insert into public.competitions (slug, name, short_name, kind, team_kind, country_id, confederation, tier, founded_year, format_summary, sort_order, strength, external_ids)
select v.slug, v.name, v.short_name, v.kind, 'club', c.id, v.confederation, v.tier, v.founded_year, v.format_summary, v.sort_order, v.strength, jsonb_build_object('football_data', v.short_name)
from (values
  ('primeira-liga','Primeira Liga','PPL','league','portugal','UEFA',1,1934,'18 clubs play each other home and away (34 matches). Bottom two are relegated, 16th enters a play-off.',52,0.80),
  ('eredivisie','Eredivisie','DED','league','netherlands','UEFA',1,1956,'18 clubs play each other home and away (34 matches). The bottom club is relegated; 16th and 17th enter play-offs.',54,0.80),
  ('championship','EFL Championship','ELC','league','england','UEFA',2,2004,'England''s second tier: 24 clubs play each other home and away (46 matches). Top two are promoted, third to sixth play off for one more place.',56,0.60),
  ('brasileirao','Campeonato Brasileiro Série A','BSA','league','brazil','CONMEBOL',1,1959,'20 clubs play each other home and away (38 matches) across a calendar year. Bottom four are relegated.',58,0.80),
  ('copa-libertadores','Copa Libertadores','CLI','cup',null,'CONMEBOL',1,1960,'South America''s top club competition: a group stage of eight groups, then two-legged knockout rounds and a one-match final.',75,1.0)
) as v(slug, name, short_name, kind, country_slug, confederation, tier, founded_year, format_summary, sort_order, strength)
left join public.countries c on c.slug = v.country_slug
on conflict (slug) do nothing;

update public.competitions set external_ids = external_ids || jsonb_build_object('football_data', v.code)
from (values ('premier-league','PL'),('la-liga','PD'),('serie-a','SA'),('bundesliga','BL1'),('ligue-1','FL1'),('champions-league','CL'),('world-cup','WC'),('european-championship','EC')) as v(slug, code)
where competitions.slug = v.slug;
