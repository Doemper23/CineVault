import test from 'node:test';
import assert from 'node:assert/strict';
import { EXTRA, UNSORTED, arrange, auditSeries, parsePath } from './episodeAudit.js';

const season = (number, n, minutes = 24) => ({ number, episodes: Array.from({ length: n }, (_, i) => ({ number: i + 1, name: `Title ${number}x${i + 1} here`, minutes })) });
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const pad = (n) => String(n).padStart(2, '0');
const ep = (path, s, e, identified = true, minutes = 24) => ({ id: path, name: 'Cím', season: s, episode: e, path, identified, minutes });
const targets = (rows) => rows.map((r) => r.target && [r.target.season, r.target.episode]);
const at = (m, id) => [m.get(id).season, m.get(id).episode];

// A Black Lagoon valódi TMDb-adatai: 7 rövid omake, 5 OVA-rész a különkiadások között, 24 rendes rész hosszú szünettel a 12. után.
const LAGOON = [
  { number: 0, episodes: [2, 3, 4, 3, 6, 3, 4, 34, 34, 34, 33, 34].map((minutes, i) => ({ number: i + 1, name: i === 7 ? 'Collateral Massacre' : `Special ${i + 1}`, minutes })) },
  { number: 1, episodes: range(24).map((n) => ({ number: n, name: n === 1 ? 'The Black Lagoon' : n === 13 ? 'The Vampire Twins Comen' : `Rész cím ${n}`, minutes: 24, date: new Date(Date.UTC(2006, n > 12 ? 9 : 3, 1 + ((n - 1) % 12) * 7)).toISOString().slice(0, 10) })) },
];

test('fájlnév értelmezése', () => {
  assert.deepEqual(parsePath('/t/Black Lagoon/Black.Lagoon.S02E01.1080p.mkv'), { season: 2, episode: 1 });
  assert.deepEqual(parsePath('/t/[AB] Black Lagoon - The Second Barrage - 01 [1080p].mkv'), { season: 2, episode: 1 });
  assert.deepEqual(parsePath('/t/Show/Season 3/05 - Title.mkv'), { season: 3, episode: 5 });
  assert.deepEqual(parsePath('/t/Show S01-S02/[X] Show - 13 (BD 1080p).mkv'), { season: 1, episode: 13 });
  assert.deepEqual(parsePath('/t/Show/Show - 13v2 [720p].mkv'), { season: null, episode: 13 });
  assert.deepEqual(parsePath('/t/Show.S01E01-E02.mkv'), { season: 1, episode: 1, end: 2 });
  assert.deepEqual(parsePath('_Serial_Experiments_Lain_02_(1520x1080', 'Serial Experiments Lain'), { season: null, episode: 2 });
});

test('Lain: rendezetlen fájlnevek, főcímekkel', () => {
  const file = (x) => `/a/Lain/[G]_Serial_Experiments_Lain_${x}_(1520x1080_Blu-Ray_FLAC)_[AB12CD34].mkv`;
  const eps = [ep(file('OP'), null, null, false, 2), ...range(13).reverse().map((n) => ep(file(pad(n)), null, null, false, 20)), ep(file('ED'), null, null, false, 2)];
  const m = arrange(eps, [season(1, 13)], 'Serial Experiments Lain');
  range(13).forEach((n) => assert.deepEqual(at(m, file(pad(n))), [1, n]));
  assert.equal(m.get(file('02')).name, 'Title 1x2 here');
  assert.deepEqual([m.get(file('OP')).season, m.get(file('OP')).name, m.get(file('ED')).name], [EXTRA, 'Nyitófőcím', 'Zárófőcím']);
  const bare = arrange(eps, null, 'Serial Experiments Lain'); // TMDb nélkül is sorban
  assert.deepEqual([at(bare, file('02')), bare.get(file('02')).name], [[1, 2], '2. rész']);
});

test('Black Lagoon: két évad, OVA, rövid bemutatók egy káoszban', () => {
  const d = '/a/Black Lagoon/';
  const intro = (n) => `${d}Black Lagoon - Roberta's Blood Trail - Introduction ${pad(n)}.mkv`;
  const ova = (n) => `${d}Black Lagoon - Roberta's Blood Trail - ${pad(n)}.mkv`;
  const s1 = (n) => `${d}Black Lagoon - S01E${pad(n)}.mkv`;
  const s2 = (n) => `${d}Black Lagoon - S02E${pad(n)}.mkv`;
  const eps = [
    ...[7, 10, 9, 9, 5].map((min, i) => ep(intro(i + 1), 1, i + 1, true, min)),
    ...range(5).map((n) => ep(ova(n), 1, n, true, 34)),
    ...range(12).map((n) => ep(s1(n), 1, n)),
    ...range(11).map((n) => ep(s2(n), 0, n, false)), // az utolsó hiányzik: a TMDb-beli szünet dönt
  ];
  const m = arrange(eps, LAGOON, 'Black Lagoon');
  range(5).forEach((n) => assert.equal(m.get(intro(n)).season, EXTRA));
  range(5).forEach((n) => assert.deepEqual(at(m, ova(n)), [0, 7 + n]));
  range(12).forEach((n) => assert.deepEqual(at(m, s1(n)), [1, n]));
  range(11).forEach((n) => assert.deepEqual(at(m, s2(n)), [1, 12 + n]));
  assert.equal(m.get(s2(1)).name, 'The Vampire Twins Comen');
  const rows = auditSeries(eps, LAGOON, 'Black Lagoon');
  assert.ok(rows.filter((r) => r.ep.path.includes('Intro')).every((r) => !r.target));
});

test('jelöletlen 7 perces fájl az első rész helyén: a hossz leleplezi', () => {
  const eps = [ep('/x/Black Lagoon 01.mkv', 1, 1, true, 7), ep('/x/Black Lagoon S01E01.mkv', 1, 1), ep('/x/Black Lagoon S01E02.mkv', 1, 2)];
  const m = arrange(eps, LAGOON, 'Black Lagoon');
  assert.equal(m.get('/x/Black Lagoon 01.mkv').season, EXTRA);
  assert.deepEqual(at(m, '/x/Black Lagoon S01E01.mkv'), [1, 1]);
});

test('a fájlnévben lévő cím erősebb a számnál', () => {
  const m = arrange([ep('/x/Show - 05 - Collateral Massacre.mkv', null, 5, false, 34), ep('/x/Show - 02.mkv', null, 2, false)], LAGOON, 'Show');
  assert.deepEqual(at(m, '/x/Show - 05 - Collateral Massacre.mkv'), [0, 8]);
});

test('hiányos első évadnál, szünet nélkül nem számol át', () => {
  const eps = [1, 2, 4].map((n) => ep(`/X S01E${pad(n)}.mkv`, 1, n)).concat(range(3).map((n) => ep(`/X S02E${pad(n)}.mkv`, null, n, false)));
  assert.ok(auditSeries(eps, [season(1, 9)]).filter((r) => r.ep.path.includes('S02')).every((r) => !r.target));
});

test('folyamatos számozás a TMDb évadaira bontva; rendben lévő sorozat nem változik', () => {
  const rows = auditSeries(range(24).map((n) => ep(`/X - ${pad(n)}.mkv`, 1, n, n <= 12)), [season(1, 12), season(2, 12)]);
  assert.deepEqual(targets(rows.filter((r) => r.ep.episode > 12)), range(12).map((n) => [2, n]));
  assert.equal(auditSeries([ep('/X S02E01.mkv', 2, 1)], [season(1, 24)]).length, 0); // más katalógus szerint azonosítva
  assert.equal(auditSeries([ep('/X S01E01 The Interview.mkv', 1, 1), ep('/X S01E02.mkv', 1, 2, true, 50)], [season(1, 2)]).length, 0); // cím és hosszabb rész
});

test('két változat ugyanarra a helyre: csak jelez; TMDb-ben nem lévő évad a saját számán marad', () => {
  const rows = auditSeries([ep('/X S01E01 720p.mkv', null, 1, false), ep('/X S01E01 1080p.mkv', null, 1, false)], [season(1, 3)]);
  assert.deepEqual(targets(rows), [null, null]);
  const m = arrange([ep('/X S01E01.mkv', null, 1, false), ep('/X S04E02.mkv', null, null, false), ep('/X valami.mkv', null, null, false)], [season(1, 3)]);
  assert.deepEqual(at(m, '/X S04E02.mkv'), [4, 2]);
  assert.equal(m.get('/X valami.mkv').season, UNSORTED);
});
