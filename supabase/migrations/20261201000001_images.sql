-- Images are stored as links with their source, so they can be replaced or removed per row.
alter table public.teams add column crest_url text;
alter table public.competitions add column logo_url text;
alter table public.people add column photo_url text;
alter table public.people add column photo_credit text;
alter table public.people add column photo_source_url text;
comment on column public.teams.crest_url is 'Crest image link as supplied by the data provider.';
comment on column public.people.photo_credit is 'Author and licence of the photo, shown next to it as the licence requires.';
