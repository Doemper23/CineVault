import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyBook } from './bookLogic.js';
import { isTypo, matchWikidata, pickEditions, proposals, splitWikiName, toGenres } from './bookSync.js';
import { goodreadsCsv } from './bookExport.js';
import { fromGcd, fromGoogle, fromMoly } from '../../supabase/functions/dometeka-catalog/sources.js';

const book = (p) => ({ ...emptyBook(), id: 1, ...p });
const none = { works: [], editions: [] };
const wiki = (p) => ({ label: '', authors: [], genres: [], classes: [], year: null, ...p });
const get = (list, label) => list.find((c) => c.label === label);

test('elírás: kis eltérés igen, más kötetszám vagy más szó nem', () => {
  assert.ok(isTypo('Hatoa', 'Hatos'));
  assert.ok(!isTypo('A Gyűrűk Ura 1', 'A Gyűrűk Ura 2'));
  assert.ok(!isTypo('Endymion', 'Hyperion'));
  assert.ok(!isTypo('Dűne', 'Düne')); // csak ékezetben tér el
});

test('a kiadás nyelve marad: idegen címre nem cserél, csak elírást javít', () => {
  assert.equal(get(proposals(book({ title: 'Neuromancer', author_last: 'Gibson', language: 'hu' }), wiki({ label: 'Neurománc' }), none), 'Cím'), undefined);
  assert.equal(get(proposals(book({ title: 'Anansi fiuuk', author_last: 'Gaiman', language: 'hu' }), wiki({ label: 'Anansi fiúk' }), none), 'Cím').to, 'Anansi fiúk');
});

test('szerző: elírást javít, hiányzót kitölt, magyar névsorrenddel', () => {
  const authors = [{ hu: 'Hatos Pál', en: 'Pál Hatos' }];
  assert.deepEqual(get(proposals(book({ title: 'X', author_last: 'Hatoa', author_first: 'Pál' }), wiki({ authors }), none), 'Szerző').patch, { author_last: 'Hatos', author_first: 'Pál' });
  assert.equal(get(proposals(book({ title: 'X', author_last: 'Hatos', author_first: 'P.' }), wiki({ authors }), none), 'Szerző'), undefined);
  assert.deepEqual(splitWikiName({ hu: 'Neil Gaiman', en: 'Neil Gaiman' }), { author_last: 'Gaiman', author_first: 'Neil' });
});

test('műfaj: a meglévőt megtartja, a katalógus témaszavai csak üreset töltenek', () => {
  assert.deepEqual(toGenres(['science fiction', 'space opera', 'high fantasy']), ['Sci-fi', 'Fantasy']);
  const ol = { works: [{ subjects: ['Horror tales'] }], editions: [] };
  assert.equal(get(proposals(book({ title: 'X', genres: ['Vers'] }), null, ol), 'Műfaj'), undefined);
  assert.deepEqual(get(proposals(book({ title: 'X' }), null, ol), 'Műfaj').patch.genres, ['Horror']);
  assert.deepEqual(get(proposals(book({ title: 'X', genres: ['Vers'] }), wiki({ genres: ['fantasy'] }), none), 'Műfaj').patch.genres, ['Vers', 'Fantasy']);
});

test('kiadási adat csak a megadottal egyező kiadásból; borítót csak idegen nyelvűről cserél', () => {
  const e = (p) => ({ title: 'Mű', language: 'hu', publisher: 'Európa', edition_year: 1999, isbn: '9630700000', cover_url: 'hu.jpg', ...p });
  const en = e({ title: 'Work', language: 'en', cover_url: 'en.jpg' });
  const ol = { works: [], editions: [e(), en] };
  const b = book({ title: 'Mű', language: 'hu', cover_url: 'en.jpg' });
  assert.equal(get(proposals(b, null, ol), 'Kiadó'), undefined);
  assert.equal(get(proposals({ ...b, edition_year: 1999 }, null, { works: [], editions: [e()] }), 'ISBN').to, '9630700000');
  assert.equal(get(proposals(b, null, ol), 'Borító').to, 'hu.jpg');
  assert.equal(get(proposals({ ...b, cover_url: 'sajat.jpg' }, null, ol), 'Borító'), undefined);
  assert.equal(get(proposals({ ...b, cover_url: '' }, null, { works: [], editions: [en] }), 'Borító').to, 'en.jpg');
});

test('Wikidata: azonos című, de más szerzőjű művet nem fogad el', async (t) => {
  const v = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const q = body.get('query');
    const rows = q.includes('VALUES ?t') ? [{ t: 'Dűne', i: 'Q1' }] : q.includes('VALUES ?i') ? [{ i: 'Q1', ahu: 'Frank Herbert', aen: 'Frank Herbert', a: 'Q2' }, { i: 'Q1', l: 'Dűne', ll: 'hu' }] : [];
    return { ok: true, json: async () => ({ results: { bindings: rows.map(v) } }) };
  });
  const m = await matchWikidata([book({ id: 1, title: 'Dűne', author_last: 'Herbert', language: 'hu' }), book({ id: 2, title: 'Dűne', author_last: 'Kovács', language: 'hu' })]);
  assert.equal(m.get(1).label, 'Dűne');
  assert.ok(!m.has(2));
});

test('Goodreads CSV: idézőjel, sortörés, polc, ISBN', () => {
  const [head, ...rest] = goodreadsCsv([book({ title: 'A "nagy", könyv', author_last: 'Szerb', author_first: 'Antal', isbn: '978-963-07-0000-0', status: 'finished', note: 'Jó\nvolt', created_at: '2026-12-22T10:00:00Z' })]).split('\r\n');
  const row = rest.join('\r\n');
  assert.ok(head.startsWith('Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13'));
  assert.ok(row.startsWith(',"A ""nagy"", könyv",Antal Szerb,"Szerb, Antal",,,9789630700000,'));
  assert.ok(row.includes(',read,"Jó\nvolt",') && row.includes('2026/12/22'));
});

test('külső katalógus: más szerzőt kizár, elírt szerzőt javít mindkét névsorrendnél', () => {
  const g = (p) => ({ ...fromGoogle({ volumeInfo: { title: 'Ismeretlen Budapestek', authors: ['Hatos Pál'], language: 'hu', imageLinks: { thumbnail: 'http://books.google.com/x?id=1&edge=curl' }, industryIdentifiers: [{ type: 'ISBN_10', identifier: '9631234567' }, { type: 'ISBN_13', identifier: '9789631234567' }] } }), ...p });
  assert.equal(g().isbn, '9789631234567');
  assert.equal(g().cover_url, 'https://books.google.com/x?id=1');
  const b = book({ title: 'Ismeretlen Budapestek', author_last: 'Hatoa', author_first: 'Pál', language: 'hu' });
  for (const authors of [['Hatos Pál'], ['Pál Hatos']]) {
    const { editions, near } = pickEditions(b, [g({ authors })]);
    const changes = proposals(b, null, { works: [], editions, author: near.authors.map((en) => ({ en })) });
    assert.deepEqual(get(changes, 'Szerző').patch, { author_last: 'Hatos', author_first: 'Pál' });
    assert.equal(get(changes, 'Borító').to, 'https://books.google.com/x?id=1');
  }
  assert.equal(pickEditions({ ...b, author_last: 'Kovács' }, [g()]).editions.length, 0);
  assert.equal(pickEditions({ ...b, author_last: '' }, [g()]).editions.length, 0);
  assert.equal(pickEditions({ ...b, author_last: '', isbn: '978-963-123-456-7' }, [g()]).editions.length, 1);
});

test('GCD: író, ISBN és kötetszám', () => {
  const e = fromGcd(
    { number: '2', key_date: '2010-10-00', isbn: '978-1-4012-2799-9', indicia_publisher: 'DC Comics', cover: 'https://files1.comics.org/a.jpg', story_set: [{ type: 'cover', script: 'None' }, { type: 'comic story', script: 'Neil Gaiman (credited); Neil Gaiman', genre: 'fantasy' }] },
    { name: 'The Sandman', language: 'en', active_issues: ['1', '2'] }
  );
  assert.equal(e.title, 'The Sandman 2.');
  assert.deepEqual([e.authors, e.isbn, e.edition_year], [['Neil Gaiman'], '9781401227999', 2010]);
});

test('Moly: relatív borítócím és kiadások', () => {
  const [work, ed] = fromMoly({ title: 'Anansi fiúk', authors: [{ name: 'Neil Gaiman' }], cover: '/system/a.jpg', tags: [{ name: 'fantasy' }] }, [{ isbn: '9789630790000', year: 2006, publisher: 'Szukits', cover: '/system/b.jpg' }]);
  assert.equal(work.cover_url, 'https://moly.hu/system/a.jpg');
  assert.deepEqual([ed.publisher, ed.edition_year, ed.isbn], ['Szukits', 2006, '9789630790000']);
});
