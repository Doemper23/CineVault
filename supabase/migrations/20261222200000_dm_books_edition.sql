-- Dömetéka könyvek: a konkrét példány kiadója és kiadási éve (a year az első megjelenés éve marad).
alter table public.dm_books
  add column publisher text not null default '' check (length(publisher) <= 200),
  add column edition_year int;
