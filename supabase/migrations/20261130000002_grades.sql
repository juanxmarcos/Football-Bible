-- Grading: categories, weights and labels are data, not code.
create table public.grade_categories (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('club','national_team','player','manager')),
  key text not null,
  name text not null,
  description text,
  weight numeric(6,3) not null default 1 check (weight >= 0),
  formula_key text not null,
  params jsonb not null default '{}'::jsonb,
  is_overall boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_type, key)
);
create unique index grade_categories_one_overall_idx on public.grade_categories (entity_type) where is_overall;
comment on column public.grade_categories.formula_key is 'Name of the formula in src/lib/grading/formulas; params tune it without a code change.';

create table public.grade_labels (
  id bigint generated always as identity primary key,
  min_score numeric(3,1) not null unique check (min_score between 0 and 10),
  label text not null,
  tone text not null default 'neutral',
  updated_at timestamptz not null default now()
);

create table public.grades (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('club','national_team','player','manager')),
  entity_id bigint not null,
  category_id bigint not null references public.grade_categories (id) on delete cascade,
  computed_value numeric(3,1) check (computed_value between 0 and 10),
  computed_rationale jsonb not null default '{}'::jsonb,
  inputs jsonb not null default '{}'::jsonb,
  computed_at timestamptz,
  override_value numeric(3,1) check (override_value between 0 and 10),
  override_rationale jsonb,
  overridden_by uuid references auth.users (id) on delete set null,
  overridden_at timestamptz,
  value numeric(3,1) generated always as (coalesce(override_value, computed_value)) stored,
  is_override boolean generated always as (override_value is not null) stored,
  updated_at timestamptz not null default now(),
  unique (entity_type, entity_id, category_id)
);
create index grades_ranking_idx on public.grades (category_id, value desc nulls last);
create index grades_overridden_by_idx on public.grades (overridden_by);
comment on column public.grades.computed_rationale is 'Rationale text per locale, e.g. {"en": "...", "es": "..."}.';
comment on column public.grades.override_value is 'Manual value set in admin. Recompute scripts never touch override_* columns.';

create table public.grade_history (
  id bigint generated always as identity primary key,
  entity_type text not null,
  entity_id bigint not null,
  category_id bigint not null references public.grade_categories (id) on delete cascade,
  value numeric(3,1) not null,
  is_override boolean not null default false,
  recorded_on date not null default current_date,
  unique (entity_type, entity_id, category_id, recorded_on)
);
create index grade_history_category_idx on public.grade_history (category_id);

create trigger set_updated_at before update on public.grade_categories
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.grade_labels
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.grades
  for each row execute function private.set_updated_at();

-- Every change to the effective value is written to history (one row per day).
create or replace function private.record_grade_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.value is not null and (tg_op = 'INSERT' or new.value is distinct from old.value
      or new.is_override is distinct from old.is_override) then
    insert into public.grade_history (entity_type, entity_id, category_id, value, is_override)
    values (new.entity_type, new.entity_id, new.category_id, new.value, new.is_override)
    on conflict (entity_type, entity_id, category_id, recorded_on)
    do update set value = excluded.value, is_override = excluded.is_override;
  end if;
  return new;
end $$;
revoke all on function private.record_grade_history() from public;
create trigger record_grade_history after insert or update on public.grades
  for each row execute function private.record_grade_history();
