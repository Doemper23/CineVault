-- Dömetéka: külső katalógusok válaszainak gyorsítótára. Csak a dometeka-catalog függvény éri el (service_role).
create table public.dm_catalog_cache (
  id text primary key,
  editions jsonb not null,
  expires_at timestamptz not null
);
alter table public.dm_catalog_cache enable row level security;
revoke all on public.dm_catalog_cache from anon, authenticated;
grant select, insert, update, delete on public.dm_catalog_cache to service_role;
