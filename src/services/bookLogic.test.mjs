import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyBook, formatAuthor, visibleBooks, splitName, pickMatch, fromCatalog, findDuplicate } from './bookLogic.js';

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
