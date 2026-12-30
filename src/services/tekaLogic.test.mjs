import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutShelves, shelfOrder, sortTeka, tekaKeys, themeOf } from './tekaLogic.js';
import { toFilm } from '../../supabase/functions/dometeka-films/logic.js';

test('a Téka a jelölt és a Jellyfinben látott filmek uniója', () => {
  const movies = [{ played: true, tmdbId: '5' }, { played: true, tmdbId: '7' }, { played: false, tmdbId: '9' }, { played: true }];
  assert.deepEqual(tekaKeys(['t:5', 'tv:8', 'n:cim:2000'], movies), ['t:5', 'tv:8', 't:7']);
});

test('sorrend: magyar ábécé és év, mindkét irányban', () => {
  const f = [{ title: 'Zorro', year: 1998 }, { title: 'X', title_hu: 'Állatkert', year: 2011 }, { title: '9', year: 2009 }, { title: '27', year: 2009 }];
  const names = (l) => l.map((x) => x.title_hu || x.title);
  assert.deepEqual(names(sortTeka(f, 'title', false)), ['9', '27', 'Állatkert', 'Zorro']);
  assert.deepEqual(names(sortTeka(f, 'year', true)), ['Állatkert', '9', '27', 'Zorro']);
});

test('téma: a jellegzetes műfaj megelőzi az elsőt', () => {
  assert.equal(themeOf({ genre_ids: [35, 27] }), 'horror');
  assert.equal(themeOf({ genre_ids: [35], lang: 'hu' }), 'hu');
  assert.equal(themeOf({ genre_ids: [28, 878] }), 'scifi');
  assert.equal(themeOf({ genre_ids: [12, 18, 878] }), 'scifi');
  assert.equal(themeOf({ genre_ids: [28, 12, 878] }), 'action');
  assert.equal(themeOf({ genre_ids: [] }), 'drama');
});

test('polcbeosztás: minden film egyszer, saját helyen, a témák nem keverednek', () => {
  const units = [...Array(28).fill({ cap: 48 }), ...Array(50).fill({ cap: 32 })];
  const ids = [35, 28, 18, 27, 16, 878, 10749, 99, 14];
  const films = Array.from({ length: 2300 }, (_, i) => ({ title: `F${i}`, genre_ids: [ids[(i * i) % 9]] }));
  const { themes, places, left } = layoutShelves(films, units);
  assert.equal(left, 0);
  assert.equal(new Set(places.map((p) => p.film)).size, 2300);
  assert.equal(new Set(places.map((p) => `${p.unit}:${p.row}:${p.x}`)).size, 2300);
  assert.ok(places.every((p) => p.row < units[p.unit].cap / 8 && themeOf(p.film) === themes[p.unit]));
  const perRow = Map.groupBy(places, (p) => `${p.unit}:${p.row}`);
  assert.ok([...perRow.values()].every((r) => r.length <= 8)); // ennyi kazetta fér el egymás mellett
  const full = layoutShelves(films, units.slice(0, 20)); // 960 hely
  assert.equal(full.places.length + full.left, 2300);
});

test('az összetartozó filmek egymás mellett állnak, a többség témájánál', () => {
  const f = (title, release, collection, tmdb_id, genre_ids = [28]) => ({ title, release, collection, tmdb_id, genre_ids });
  const films = [
    f('Thor 2', '2013', 131296, 1), f('Bosszúállók', '2012', 86311, 2, [878, 28]), f('Zorro', '1998', null, 3), f('Thor', '2011', 131296, 4, [14]),
    f('Vasember', '2008', 131292, 5), f('Hulk', '2008-06', null, 1724), f('Vasember 2', '2010', 131292, 6), f('Alfa', '2018', null, 7), f('Z folytatás', '2001', 99, 8), f('B első', '2000', 99, 9),
  ];
  const order = shelfOrder(films);
  assert.deepEqual(order.action.map((x) => x.title), ['Alfa', 'B első', 'Z folytatás', 'Vasember', 'Vasember 2', 'Hulk', 'Thor', 'Thor 2', 'Bosszúállók', 'Zorro']);
  assert.equal(Object.values(order).flat().length, films.length);
  const batman = [f('Batman', '1989', 120794, 10), f('Rajz 1', '2011', null, 382322, [16]), f('Rajz 2', '2016', null, 69735, [16])];
  assert.equal(shelfOrder(batman).action.length, 3);
});

test('TMDb-válaszból adatlap, angol tartalékkal', () => {
  const f = toFilm('t:1', { title: 'Cím', original_title: 'Title', release_date: '1999-01-02', genres: [{ id: 18, name: 'Dráma' }], credits: { crew: [{ job: 'Director', name: 'R' }], cast: [{ name: 'S', character: 'X' }] }, overview: '' }, { title: 'Title', overview: 'Plot' });
  assert.deepEqual([f.title, f.title_hu, f.year, f.overview, f.directors, f.cast], ['Title', 'Cím', 1999, 'Plot', ['R'], [{ name: 'S', as: 'X' }]]);
  assert.equal(toFilm('tv:2', { name: 'S', first_air_date: '2020-01-01', created_by: [{ name: 'C' }] }, {}).directors[0], 'C');
});
