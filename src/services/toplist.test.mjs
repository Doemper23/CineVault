import test from 'node:test';
import assert from 'node:assert/strict';
import { norm, parseCriticsTop10, parseListLinks, parseYearEndList, rankFilms, sameDirector, tmdbCandidates, finishList } from '../../supabase/functions/dometeka-toplist/logic.js';
import { isSeen, libraryIndex, findInLibrary, seenKey } from './toplistLogic.js';

test('CriticsTop10-táblázat', () => {
  const html = '<table><tr><th>Rank</th><th>Film</th><th>Lists</th></tr><tr><td>1</td><td><a href="#">Dune &amp; Co</a></td><td>342</td><td>76</td></tr><tr><td>x</td><td>y</td><td>z</td></tr></table>';
  assert.deepEqual(parseCriticsTop10(html), [{ rank: 1, title: 'Dune & Co', lists: 342 }]);
});

test('yearendlists: sorrend, ismétlődő kép-hivatkozás és Trending nélkül', () => {
  const html = '<a href="/visuals/a-1"><img></a><ol><li><a href="/visuals/a-1">A&#39;s</a></li><li><a href="/visuals/b-2">B</a></li></ol><h3>Trending Works</h3><a href="/visuals/c-3">C</a>';
  assert.deepEqual(parseYearEndList(html).map((x) => x.title), ["A's", 'B']);
  const real = '<a class="entry-work" href="/visuals/s-1"><div><span class="entry-title">Sirāt</span></div><div class="book-author">Oliver Laxe</div></a>';
  assert.deepEqual(parseYearEndList(real), [{ rank: 1, title: 'Sirāt', director: 'Oliver Laxe' }]);
  assert.deepEqual(parseListLinks('<a href="/2026/slant-x">1</a><a href="https://e.com/2026/slant-x">2</a><a href="/2025/y">', 2026), ['slant-x']);
});

test('pontozás: hiányzó ország nem húz le, ismétlődő cím egyszer számít', () => {
  const r = rankFilms([
    { name: 'A', country: 'US', weight: 1, items: [{ rank: 1, title: 'The Film' }, { rank: 2, title: 'Film' }, { rank: 3, title: 'Más' }] },
    { name: 'B', country: 'FR', weight: 1, items: [{ rank: 1, title: 'Más' }] },
  ]);
  assert.deepEqual(r.map((f) => f.title), ['Más', 'The Film']);
  assert.deepEqual(r[0].sources, { A: 3, B: 1 });
  assert.equal(r[1].score, 76.9); // 100 × 40/52
  assert.equal(rankFilms([{ name: 'A', country: 'US', weight: 1, items: [{ rank: 1, title: 'X' }] }])[0].score, 100);
  const same = rankFilms([
    { name: 'A', country: 'US', weight: 1, items: [{ rank: 1, title: 'Gun (2025)' }, { rank: 2, title: 'Dead Man: A Mystery' }, { rank: 3, title: 'Avatar: Fire' }] },
    { name: 'B', country: 'UK', weight: 1, items: [{ rank: 1, title: 'Gun' }, { rank: 2, title: 'Dead Man' }] },
  ]);
  assert.deepEqual(same.map((f) => f.title), ['Gun', 'Dead Man: A Mystery', 'Avatar: Fire']);
});

test('TMDb-választás: pontos cím, közeli év', () => {
  const res = [{ id: 1, title: 'Rose', release_date: '1979-01-01', popularity: 99 }, { id: 2, title: 'Rose Red', release_date: '2026-01-01' }, { id: 3, title: 'Rose', release_date: '2026-02-01', popularity: 1 }];
  assert.equal(tmdbCandidates(res, 'Rose', 2026)[0].id, 3);
  assert.deepEqual(tmdbCandidates([], 'Rose', 2026), []);
  assert.equal(tmdbCandidates([{ id: 1, title: 'Rose', release_date: '1990-01-01' }], 'Rose', 2026)[0].near, false);
  assert.ok(sameDirector('Jia Zhang-ke', ['Jia Zhangke']) && sameDirector('Jean-Pierre & Luc Dardenne', ['Luc Dardenne']));
  assert.ok(!sameDirector('Garrett Bradley', ['Cary Joji Fukunaga']) && !sameDirector('X', []));
  const m = finishList([{ rank: 1, score: 9, tmdb_id: 1, sources: { A: 1 } }, { rank: 2, score: 6, tmdb_id: 2, sources: { A: 2 } }, { rank: 3, score: 5, tmdb_id: 2, sources: { B: 1 } }, { rank: 4, score: 1, tmdb_id: null, sources: {} }, { rank: 5, score: 1, tmdb_id: null, sources: {} }]);
  assert.deepEqual(m.map((f) => [f.rank, f.tmdb_id, f.score]), [[1, 2, 11], [2, 1, 9], [3, null, 1], [4, null, 1]]);
  assert.deepEqual(m[0].sources, { A: 2, B: 1 });
  assert.deepEqual(finishList([{ rank: 1, score: 9, tmdb_id: 1 }, { rank: 2, score: 8, tmdb_id: 2 }, { rank: 3, score: 7, tmdb_id: 3 }], new Set([1]), 1).map((f) => [f.rank, f.tmdb_id]), [[1, 2]]);
  assert.equal(norm('Sirāt'), 'sirat');
});

test('könyvtár-egyezés és látottság', () => {
  const lib = libraryIndex([{ id: 'j1', tmdbId: '5', name: 'Odüsszeia', originalTitle: 'The Odyssey', year: 2026, played: true }, { id: 'j2', name: 'Digger', year: 2026, played: false }]);
  const ody = { rank: 1, title: 'Whatever', tmdb_id: 5 }, dig = { rank: 2, title: 'Digger' }, no = { rank: 3, title: 'NAZA', tmdb_id: 9 };
  assert.equal(findInLibrary(lib, ody, 2026).id, 'j1');
  assert.equal(findInLibrary(lib, dig, 2026).id, 'j2');
  assert.equal(findInLibrary(lib, { title: 'Digger' }, 1999), null);
  assert.equal(isSeen(ody, 2026, lib, new Set()), true);
  assert.equal(isSeen(dig, 2026, lib, new Set()), false);
  assert.equal(isSeen(no, 2026, lib, new Set([seenKey(no, 2026)])), true);
});
