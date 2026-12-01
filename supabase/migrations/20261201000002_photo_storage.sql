-- Our own small copies of player photos live in a public storage bucket; the original link is kept for reference.
alter table public.people add column photo_remote_url text;
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;
