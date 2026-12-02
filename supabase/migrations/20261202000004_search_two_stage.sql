-- Search in two stages: names containing the query first (answered by the trigram index); near misses only
-- when that finds nothing. Applied to the live project; see public.search_entities() there.
create index if not exists search_index_locale_idx on public.search_index (locale);
