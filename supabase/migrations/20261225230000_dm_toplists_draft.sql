-- Dömetéka: a gombbal készített toplista előbb vázlat, a jóváhagyásig csak az admin látja.
alter table public.dm_toplists add column published boolean not null default false;
update public.dm_toplists set published = true;
grant select (published) on public.dm_toplists to authenticated;
alter policy dm_toplists_select on public.dm_toplists
  using (published or exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
