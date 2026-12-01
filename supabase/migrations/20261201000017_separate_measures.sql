-- Model 3: three separately published measures instead of one blended grade.
--   career     the headline grade (kept in the "overall" row): the body of work
--   current    recent evidence only
--   popularity audience interest, shown apart from football performance
--   info       shown but part of no measure
-- A category's weight now applies within its own measure. The category rows themselves (names, weights,
-- the new "current" aggregates and their Spanish names) were set in the live project with this migration;
-- `select entity_type, key, name, measure, weight from grade_categories order by 1, sort_order` shows them.
alter table public.grade_categories add column if not exists measure text not null default 'career';
alter table public.grade_categories drop constraint if exists grade_categories_measure_check;
alter table public.grade_categories add constraint grade_categories_measure_check check (measure in ('career','current','popularity','info'));
