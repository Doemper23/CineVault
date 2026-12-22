-- Dömetéka könyvek és képregények: felhasználónként a saját sorok (RLS).
create table public.dm_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'book' check (kind in ('book', 'comic')),
  title text not null check (length(title) between 1 and 300),
  author_last text not null default '' check (length(author_last) <= 120),
  author_first text not null default '' check (length(author_first) <= 120),
  contributors text not null default '' check (length(contributors) <= 300),
  language text not null default '' check (length(language) <= 8),
  genres text[] not null default '{}',
  status text not null default 'none' check (status in ('none', 'started', 'finished')),
  note text not null default '' check (length(note) <= 2000),
  year int,
  cover_url text not null default '' check (cover_url = '' or cover_url like 'https://%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.dm_books is 'Dömetéka: könyvek és képregények felhasználónként. RLS: csak a saját sorok.';
create index dm_books_user_idx on public.dm_books (user_id);
alter table public.dm_books enable row level security;
revoke all on public.dm_books from anon, authenticated;
grant select, insert, update, delete on public.dm_books to authenticated;
create policy dm_books_own_select on public.dm_books for select to authenticated using ((select auth.uid()) = user_id);
create policy dm_books_own_insert on public.dm_books for insert to authenticated with check ((select auth.uid()) = user_id);
create policy dm_books_own_update on public.dm_books for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy dm_books_own_delete on public.dm_books for delete to authenticated using ((select auth.uid()) = user_id);
