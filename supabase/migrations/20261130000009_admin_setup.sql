-- First-run admin setup. A one-time code (only its SHA-256 hash is stored) lets the first signed-in user
-- make themselves the admin. Once an admin exists the function refuses, so the code is useless afterwards.
create extension if not exists pgcrypto with schema extensions;

create table private.admin_setup (
  id boolean primary key default true check (id),
  code_hash text not null
);
alter table private.admin_setup enable row level security;
-- To open setup, insert the SHA-256 hash (hex) of a code of your choosing:
--   insert into private.admin_setup (code_hash) values (encode(extensions.digest('your-code', 'sha256'), 'hex'));

create or replace function public.claim_admin(setup_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then return false; end if;
  if exists (select 1 from public.admins) then return false; end if;
  if not exists (
    select 1 from private.admin_setup s
    where s.code_hash = encode(extensions.digest(setup_code, 'sha256'), 'hex')
  ) then return false; end if;
  insert into public.admins (user_id) values (uid);
  delete from private.admin_setup where true;
  return true;
end $$;
revoke all on function public.claim_admin(text) from public, anon;
grant execute on function public.claim_admin(text) to authenticated;

-- Lets the admin pages ask "am I an admin?" and "does any admin exist yet?" without exposing the table.
create or replace function public.admin_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_admin', exists (select 1 from public.admins a where a.user_id = (select auth.uid())),
    'setup_open', not exists (select 1 from public.admins) and exists (select 1 from private.admin_setup)
  );
$$;
revoke all on function public.admin_status() from public, anon;
grant execute on function public.admin_status() to authenticated;

-- Admin edits to people are protected from importers the same way as teams.
comment on column public.people.locked_fields is 'Column names edited by an admin; importers must not overwrite them.';
