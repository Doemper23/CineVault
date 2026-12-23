import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSeries, parsePath } from './episodeAudit.js';

const season = (number, n) => ({ number, episodes: Array.from({ length: n }, (_, i) => ({ number: i + 1, name: `T${number}-${i + 1}` })) });
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const pad = (n) => String(n).padStart(2, '0');
const ep = (path, s, e, identified = true) => ({ id: path, name: 'Cím', season: s, episode: e, path, identified });
const targets = (rows) => rows.map((r) => r.target && [r.target.season, r.target.episode]);

test('fájlnév értelmezése', () => {
  assert.deepEqual(parsePath('/t/Black Lagoon/Black.Lagoon.S02E01.1080p.mkv'), { season: 2, episode: 1 });
  assert.deepEqual(parsePath('/t/[AB] Black Lagoon - The Second Barrage - 01 [1080p].mkv'), { season: 2, episode: 1 });
  assert.deepEqual(parsePath('/t/Show/Season 3/05 - Title.mkv'), { season: 3, episode: 5 });
  assert.deepEqual(parsePath('/t/Show S01-S02/[X] Show - 13 (BD 1080p).mkv'), { season: 1, episode: 13 });
  assert.deepEqual(parsePath('/t/Show/Show - 13v2 [720p].mkv'), { season: null, episode: 13 });
});

test('Black Lagoon: S01+S02 fájlok, a TMDb-ben egy 24 részes évad', () => {
  const eps = [...range(12).map((n) => ep(`/BL S01E${pad(n)}.mkv`, 1, n)), ...range(12).map((n) => ep(`/BL S02E${pad(n)}.mkv`, n === 1 ? 1 : null, n, n === 1)), ...range(5).map((n) => ep(`/BL S03E${pad(n)}.mkv`, 3, n, false))];
  const rows = auditSeries(eps, [season(0, 12), season(1, 24)]);
  const second = rows.filter((r) => r.ep.path.includes('S02'));
  assert.deepEqual(targets(second), range(12).map((n) => [1, 12 + n]));
  assert.equal(second[0].target.name, 'T1-13');
  assert.ok(rows.filter((r) => r.ep.path.includes('S03')).every((r) => !r.target)); // külön sorozat a TMDb-ben, nincs hova tenni
  const first = rows.find((r) => r.ep.path.includes('S01E01'));
  assert.equal(first.target, null); // kettős, de jó helyen van
});

test('hiányos első évadnál nem számol át', () => {
  const eps = [1, 2, 4].map((n) => ep(`/X S01E${pad(n)}.mkv`, 1, n)).concat(range(3).map((n) => ep(`/X S02E${pad(n)}.mkv`, null, n, false)));
  assert.ok(auditSeries(eps, [season(1, 7)]).every((r) => !r.target));
});

test('folyamatos számozás a TMDb évadaira bontva; rendben lévő rész nem kerül elő', () => {
  const rows = auditSeries(range(24).map((n) => ep(`/X - ${pad(n)}.mkv`, 1, n, n <= 12)), [season(1, 12), season(2, 12)]);
  assert.deepEqual(targets(rows), range(12).map((n) => [2, n]));
  assert.equal(auditSeries([ep('/X S02E01.mkv', 2, 1)], [season(1, 24)]).length, 0); // más katalógus szerint azonosítva
});

test('két változat ugyanarra a helyre: csak jelez', () => {
  const rows = auditSeries([ep('/X S01E01 720p.mkv', null, 1, false), ep('/X S01E01 1080p.mkv', null, 1, false)], [season(1, 3)]);
  assert.deepEqual(targets(rows), [null, null]);
});
