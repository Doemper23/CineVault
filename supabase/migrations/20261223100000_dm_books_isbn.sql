-- Dömetéka könyvek: ISBN a kiadás azonosításához és a Goodreads/Moly-exporthoz.
alter table public.dm_books add column isbn text not null default '' check (length(isbn) <= 20);
