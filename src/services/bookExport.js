// A könyvtár exportja: Excel, valamint a Goodreads könyvtárexportjával azonos felépítésű CSV (ezt kéri a Moly importja is).
import { KINDS, STATUSES, cleanIsbn, formatAuthor } from './bookLogic.js';

const SHELF = { none: 'to-read', started: 'currently-reading', finished: 'read' };
const day = (iso) => (iso || '').slice(0, 10).replaceAll('-', '/');

const GOODREADS = [
  ['Book Id', () => ''],
  ['Title', (b) => b.title],
  ['Author', (b) => [b.author_first, b.author_last].filter(Boolean).join(' ')],
  ['Author l-f', (b) => [b.author_last, b.author_first].filter(Boolean).join(', ')],
  ['Additional Authors', (b) => b.contributors],
  ['ISBN', (b) => (cleanIsbn(b.isbn).length === 10 ? cleanIsbn(b.isbn) : '')],
  ['ISBN13', (b) => (cleanIsbn(b.isbn).length === 13 ? cleanIsbn(b.isbn) : '')],
  ['My Rating', () => 0],
  ['Average Rating', () => ''],
  ['Publisher', (b) => b.publisher],
  ['Binding', () => ''],
  ['Number of Pages', () => ''],
  ['Year Published', (b) => b.edition_year],
  ['Original Publication Year', (b) => b.year],
  ['Date Read', () => ''],
  ['Date Added', (b) => day(b.created_at)],
  ['Bookshelves', (b) => SHELF[b.status]],
  ['Bookshelves with positions', () => ''],
  ['Exclusive Shelf', (b) => SHELF[b.status]],
  ['My Review', (b) => b.note],
  ['Spoiler', () => ''],
  ['Private Notes', () => ''],
  ['Read Count', (b) => (b.status === 'finished' ? 1 : 0)],
  ['Owned Copies', () => 1],
];
const cell = (v) => (/[",\r\n]/.test(v ?? '') ? `"${String(v).replaceAll('"', '""')}"` : String(v ?? ''));
export const goodreadsCsv = (books) =>
  [GOODREADS.map(([h]) => h), ...books.map((b) => GOODREADS.map(([, get]) => get(b)))].map((r) => r.map(cell).join(',')).join('\r\n');

const EXCEL = [
  ['Cím', 45, (b) => b.title],
  ['Szerző', 28, formatAuthor],
  ['További szerzők', 24, (b) => b.contributors],
  ['Típus', 11, (b) => KINDS[b.kind]],
  ['Műfaj', 28, (b) => b.genres.join(', ')],
  ['Nyelv', 8, (b) => b.language],
  ['Állapot', 13, (b) => STATUSES[b.status]],
  ['Jegyzet', 40, (b) => b.note],
  ['Kiadó', 22, (b) => b.publisher],
  ['Kiadás éve', 11, (b) => b.edition_year],
  ['Első megjelenés', 15, (b) => b.year],
  ['ISBN', 16, (b) => b.isbn],
  ['Borító', 40, (b) => b.cover_url],
];

export async function downloadExcel(books) {
  const { default: write } = await import('write-excel-file/browser'); // csak exportáláskor töltődik be
  const columns = EXCEL.map(([header, width, get]) => ({ header: { value: header, fontWeight: 'bold' }, width, value: (b) => get(b) || undefined }));
  await write(books, { columns, stickyRowsCount: 1 }).toFile('dometeka-konyvek.xlsx');
}

export function downloadGoodreads(books) {
  const url = URL.createObjectURL(new Blob([goodreadsCsv(books)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'dometeka-goodreads-moly.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
