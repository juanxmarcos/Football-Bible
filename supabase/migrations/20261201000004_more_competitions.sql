-- How strong a league is relative to the strongest (1.0); scales the club Performance grade.
alter table public.competitions add column if not exists strength numeric(3,2) not null default 1.0 check (strength > 0 and strength <= 1);
-- The five extra competitions (Primeira Liga, Eredivisie, EFL Championship, Brasileirão, Copa Libertadores)
-- and each competition's football-data.org code in external_ids are inserted by supabase/seed.sql.
