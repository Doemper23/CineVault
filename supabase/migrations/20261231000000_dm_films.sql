-- Dömetéka: a Téka filmadatlapjai (TMDb-gyorsítótár). A látott filmek listája a dm_user_data.seen_films-ben van.
create table public.dm_films (
  id text primary key check (id ~ '^(t|tv):[0-9]{1,12}$'),
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.dm_films enable row level security;
revoke all on public.dm_films from anon, authenticated;
grant select on public.dm_films to authenticated;
grant select, insert, update, delete on public.dm_films to service_role;
create policy dm_films_select on public.dm_films for select to authenticated using (true);
