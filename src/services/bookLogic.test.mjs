import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyBook, formatAuthor, visibleBooks, splitName, pickMatches, fromCatalog, fromEdition, rankEditions, titleVariants, findDuplicate } from './bookLogic.js';

const pickMatch = (b, hits) => pickMatches(b, hits)[0] || null;
const mk = (title, last, first, o) => ({ ...emptyBook(), title, author_last: last, author_first: first, language: 'hu', ...o });
const lib = [
  mk('Utas és holdvilág', 'Szerb', 'Antal', { genres: ['Szépirodalom'] }),
  mk('Az ember a fellegvárban', 'Dick', 'Philip K', { genres: ['Sci-fi'], status: 'finished' }),
  mk('Névtelen antológia', '', ''),
  mk('The Sandman 10.', 'Gaiman', 'Neil', { kind: 'comic', language: 'en' }),
  mk('The Sandman 2.', 'Gaiman', 'Neil', { kind: 'comic', language: 'en' }),
  mk('Édes Anna', 'Ádám', 'X'),
];
const titles = (o) => visibleBooks(lib, o).map((b) => b.title);

test('szerzőformátum', () => {
  assert.equal(formatAuthor(lib[0]), 'SZERB, Antal');
  assert.equal(formatAuthor(lib[1]), 'DICK, Philip K');
  assert.equal(formatAuthor(lib[2]), '');
});
test('sorrend szerző és cím szerint', () => {
  assert.deepEqual(titles({ sort: 'author' }), ['Édes Anna', 'Az ember a fellegvárban', 'The Sandman 2.', 'The Sandman 10.', 'Utas és holdvilág', 'Névtelen antológia']);
  assert.equal(titles({ sort: 'author', desc: true }).at(-1), 'Névtelen antológia');
  assert.deepEqual(titles({ sort: 'title' }), ['Édes Anna', 'Az ember a fellegvárban', 'Névtelen antológia', 'The Sandman 2.', 'The Sandman 10.', 'Utas és holdvilág']);
});
test('szűrők és ékezet nélküli keresés', () => {
  assert.equal(titles({ kind: 'comic' }).length, 2);
  assert.deepEqual(titles({ genre: 'Sci-fi' }), ['Az ember a fellegvárban']);
  assert.equal(titles({ language: 'en' }).length, 2);
  assert.deepEqual(titles({ status: 'finished' }), ['Az ember a fellegvárban']);
  assert.deepEqual(titles({ q: 'holdvilag szerb' }), ['Utas és holdvilág']);
});
test('névbontás', () => {
  assert.deepEqual(splitName('Philip K. Dick'), { author_last: 'Dick', author_first: 'Philip K' });
  assert.deepEqual(splitName('Szerb, Antal'), { author_last: 'Szerb', author_first: 'Antal' });
});
test('katalógus-egyezés: más szerző vagy cím nem találat', () => {
  const hit = fromCatalog({ title: 'The Man in the High Castle', author_name: ['Philip K. Dick'], cover_i: 1, language: ['eng', 'hun'], editions: { docs: [{ title: 'Az ember a fellegvárban', language: ['hun'], cover_i: 7 }] } });
  assert.equal(pickMatch(lib[1], [hit]), hit);
  assert.equal(hit.language, 'hu');
  assert.match(hit.cover_url, /\/7-M\.jpg$/);
  assert.equal(pickMatch(mk('Az ember a fellegvárban', 'Szerb', 'Antal'), [hit]), null);
  assert.equal(pickMatch(mk('Ubik', 'Dick', 'Philip K'), [hit]), null);
  assert.equal(pickMatch(mk('Az ember', '', ''), [hit]), null);
});
test('duplikátum', () => {
  assert.ok(findDuplicate(mk('utas es holdvilag', 'SZERB', ''), lib));
  assert.equal(findDuplicate(mk('The Sandman 3.', 'Gaiman', 'Neil'), lib), null);
});
test('keresési címváltozatok', () => {
  const v = (title, original_title) => titleVariants({ title, original_title });
  assert.deepEqual(v('The Lord of the Rings 1. – The Fellowship of the Ring'), ['The Lord of the Rings 1. – The Fellowship of the Ring', 'The Fellowship of the Ring', 'The Lord of the Rings']);
  assert.deepEqual(v('Anything You Can Imagine: Peter Jackson'), ['Anything You Can Imagine: Peter Jackson', 'Anything You Can Imagine']);
  assert.deepEqual(v('A szilmarilok', 'The Silmarillion'), ['A szilmarilok', 'The Silmarillion']);
  assert.deepEqual(v('1984'), ['1984']);
  assert.deepEqual(v('Catch-22'), ['Catch-22']);
});
test('számozott kötet: más kötet nem találat, borítós előre kerül, névváltozat számít', () => {
  const hit = (title, cover_i, o) => fromCatalog({ title, author_name: ['Neil Gaiman'], cover_i, ...o });
  const b = { ...mk('The Sandman', 'Gaiman', 'Neil'), volume: '2' };
  assert.equal(pickMatch(b, [hit('The Sandman - Overture', 1)]), null);
  assert.equal(pickMatch(b, [hit('The Sandman Vol. 2', 0), hit('The Sandman, volume 2', 5)]).title, 'The Sandman, volume 2');
  assert.ok(pickMatch(mk('Berserk', 'Miura', ''), [hit('Berserk', 1, { author_name: ['三浦建太郎'], author_alternative_name: ['Kentaro Miura'] })]));
});
test('konkrét kiadás: kiadó, év, nyelv', () => {
  const ed = (publisher, publish_date, lang, cover) => fromEdition({ title: 'The Hobbit', publishers: [publisher], publish_date, languages: [{ key: `/languages/${lang}` }], covers: cover ? [cover] : undefined });
  const all = [ed('HarperCollins Publishers', 'Sep 18, 2012', 'eng', 0), ed('HarperCollins', '2012', 'eng', 9), ed('HarperCollins', '2012', 'ger', 3), ed('Ballantine', '1982', 'eng', 4)];
  const q = (o) => rankEditions({ ...mk('The Hobbit', 'Tolkien', '', { language: 'en' }), ...o }, all);
  const r = q({ publisher: 'Harper Collins', edition_year: '2012' });
  assert.equal(r.exact, true);
  assert.deepEqual(r.editions.map((e) => e.cover_url.match(/\d+/)?.[0]), ['9', undefined]);
  assert.equal(q({ publisher: 'Harper Collins', edition_year: 1982 }).exact, false);
  assert.equal(q({ publisher: 'Európa' }).editions.length, 0);
});
