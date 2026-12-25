-- Dömetéka: éves toplisták (évenként egy sor) és a könyvtáron kívüli látott filmek.
create table public.dm_toplists (
  year int primary key,
  films jsonb not null default '[]',
  sources jsonb not null default '[]',
  job uuid, -- egyszeri kulcs az adatbázisból indított enrich híváshoz; a kliens nem látja
  updated_at timestamptz not null default now()
);
alter table public.dm_toplists enable row level security;
revoke all on public.dm_toplists from anon, authenticated;
grant select (year, films, sources, updated_at) on public.dm_toplists to authenticated;
grant select, insert, update, delete on public.dm_toplists to service_role;
create policy dm_toplists_select on public.dm_toplists for select to authenticated using (true);

alter table public.dm_user_data add column seen_films jsonb not null default '[]';
