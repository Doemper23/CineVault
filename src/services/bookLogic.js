// A könyvkönyvtár tiszta logikája (nincs hálózat, node --test futtatja).
// A műfajlista a dometeka-books Edge Function listájával egyezzen.
export const BOOK_GENRES = [
  'Szépirodalom', 'Klasszikus', 'Sci-fi', 'Fantasy', 'Krimi', 'Thriller', 'Horror', 'Romantikus', 'Történelmi', 'Kaland',
  'Humor', 'Vers', 'Dráma', 'Gyerek', 'Ifjúsági', 'Szuperhős', 'Manga', 'Életrajz', 'Történelem', 'Társadalom', 'Tudomány',
  'Filozófia', 'Pszichológia', 'Önfejlesztés', 'Üzlet', 'Művészet', 'Film és zene', 'Gasztro', 'Utazás', 'Sport', 'Egyéb',
];
export const STATUSES = { none: 'Nincs elkezdve', started: 'Megkezdve', finished: 'Befejezve' };
export const KINDS = { book: 'Könyv', comic: 'Képregény' };

export const emptyBook = () => ({
  kind: 'book', title: '', author_last: '', author_first: '', contributors: '', language: '', genres: [],
  status: 'none', note: '', year: null, edition_year: null, publisher: '', isbn: '', cover_url: '',
});

// "SZERB, Antal" / "DICK, Philip K"
export const formatAuthor = (b) => [b.author_last?.toLocaleUpperCase('hu'), b.author_first].filter(Boolean).join(', ');

const ARTICLES = { hu: /^(az?|egy)\s+/i, en: /^(the|an?)\s+/i, de: /^(der|die|das|ein|eine)\s+/i, fr: /^(les?|la|une?)\s+|^l['’]/i };
// Könyvtári szokás szerint a cím eleji névelő nem számít a sorrendben.
const titleKey = (b) => b.title.replace(ARTICLES[b.language] || /$^/, '');
const cmp = (a, b) => a.localeCompare(b, 'hu', { sensitivity: 'base', numeric: true });
const byTitle = (a, b) => cmp(titleKey(a), titleKey(b));
const authorKey = (b) => b.author_last || b.author_first;
const byAuthor = (a, b) => cmp(authorKey(a), authorKey(b)) || cmp(a.author_first, b.author_first) || byTitle(a, b);

export function visibleBooks(books, { q = '', kind = '', language = '', genre = '', status = '', sort = 'author', desc = false } = {}) {
  const words = fold(q).split(' ').filter(Boolean);
  const dir = desc ? -1 : 1;
  return books
    .filter((b) => {
      if ((kind && b.kind !== kind) || (language && b.language !== language) || (status && b.status !== status)) return false;
      if (genre && !b.genres.includes(genre)) return false;
      const hay = fold(`${b.title} ${b.author_last} ${b.author_first} ${b.contributors}`);
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => {
      // A szerző nélküli kötetek mindkét irányban a lista végére kerülnek.
      if (sort === 'author' && !authorKey(a) !== !authorKey(b)) return authorKey(a) ? -1 : 1;
      return dir * (sort === 'title' ? byTitle(a, b) || byAuthor(a, b) : byAuthor(a, b));
    });
}

export const fold = (s) =>
  String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const findDuplicate = (book, library) =>
  library.find((b) => fold(b.title) === fold(book.title) && fold(b.author_last) === fold(book.author_last)) || null;

// "Philip K. Dick" => Dick | Philip K; "Szerb, Antal" => Szerb | Antal. Vessző nélkül a nyugati sorrendet feltételezi.
export function splitName(name) {
  const s = String(name || '').trim();
  if (s.includes(',')) {
    const [last, ...rest] = s.split(',');
    return { author_last: last.trim(), author_first: rest.join(',').trim() };
  }
  const parts = s.replace(/\.(?=\s|$)/g, '').split(/\s+/);
  return { author_last: parts.pop() || '', author_first: parts.join(' ') };
}

const MARC = { hun: 'hu', eng: 'en', ger: 'de', fre: 'fr', spa: 'es', ita: 'it', jpn: 'ja', rus: 'ru', lat: 'la', pol: 'pl', cze: 'cs', slo: 'sk', rum: 'ro' };

const coverUrl = (id) => (id > 0 ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : '');

// Egy Open Library-találat a saját mezőinkre fordítva (a kiadás adatai elsőbbséget élveznek a műével szemben).
export function fromCatalog(doc) {
  const ed = doc.editions?.docs?.[0] || {};
  const cover = ed.cover_i || doc.cover_i;
  const langs = ed.language || (doc.language?.length === 1 ? doc.language : []);
  return {
    key: doc.key || '',
    title: ed.title || doc.title || '',
    workTitle: doc.title || '',
    authors: doc.author_name || [],
    altNames: doc.author_alternative_name || [], // pl. japán szerző latin betűs neve
    subjects: doc.subject || [],
    year: doc.first_publish_year || null,
    language: MARC[langs[0]] || '',
    cover_url: coverUrl(cover),
  };
}

// Egy konkrét kiadás adatai (a művek /editions.json listájából).
export const fromEdition = (e) => ({
  title: e.title || '',
  publisher: e.publishers?.[0] || '',
  isbn: e.isbn_13?.[0] || e.isbn_10?.[0] || '',
  edition_year: Number(String(e.publish_date || '').match(/\b(1[4-9]|20)\d{2}\b/)?.[0]) || null,
  language: MARC[e.languages?.[0]?.key?.split('/').pop()] || '',
  cover_url: coverUrl(e.covers?.find((c) => c > 0)),
});

export const cleanIsbn = (s) => String(s || '').toUpperCase().replace(/[^0-9X]/g, '');

const samePublisher = (a, b) => {
  const [x, y] = [fold(a), fold(b)];
  if (!x || !y) return false;
  const [xs, ys] = [x, y].map((s) => s.replace(/ /g, ''));
  return ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `) || xs.startsWith(ys) || ys.startsWith(xs);
};

// Pontos egyezés: minden megadott adat (kiadó, kiadási év) stimmel, és a nyelv nem mond ellent.
// Ha ilyen nincs, a legalább egy adatban egyezők jönnek, a legjobb elöl.
// Az ISBN mindennél erősebb: ha megvan, csak azt a kiadást adja.
export function rankEditions(book, editions) {
  const isbn = cleanIsbn(book.isbn);
  const byIsbn = isbn ? editions.filter((e) => cleanIsbn(e.isbn) === isbn) : [];
  if (byIsbn.length) return { exact: true, editions: byIsbn };
  const year = Number(book.edition_year) || null;
  const rated = editions.map((e) => {
    const pub = Boolean(book.publisher?.trim()) && samePublisher(book.publisher, e.publisher);
    const yr = Boolean(year) && e.edition_year === year;
    const lang = !book.language || !e.language ? 0 : e.language === book.language ? 1 : -1;
    return {
      e,
      exact: (pub || !book.publisher?.trim()) && (yr || !year) && lang >= 0,
      some: pub || yr,
      score: (pub ? 8 : 0) + (yr ? 8 : 0) + lang * 4 + (fold(e.title) === fold(book.title) ? 2 : 0) + (e.cover_url ? 1 : 0),
    };
  });
  const exact = Boolean(year || book.publisher?.trim()) && rated.some((r) => r.exact);
  return {
    exact,
    editions: rated.filter((r) => (exact ? r.exact : r.some)).sort((a, b) => b.score - a.score).slice(0, 9).map((r) => r.e),
  };
}

// Keresési címek a legpontosabbtól az egyszerűbbig. "Sorozat 1. – Kötetcím" => a kötetcím; "Cím: alcím" => a cím;
// "Cím 2." => a sorozat címe (ekkor a borító másik kötetté lehet).
const VOLUME = /[\s,]+(?:vol(?:ume)?\.?\s*|#)?(\d{1,3})\.?$/i;
export const volumeOf = (title) => title.match(VOLUME)?.[1] || '';
export function titleVariants({ title, original_title }) {
  const parts = title.replace(/\([^)]*\)/g, ' ').split(/\s[–—-]\s|:\s/).map((s) => s.trim()).filter(Boolean);
  const numbered = parts.length > 1 && VOLUME.test(parts[0]);
  const list = [title, original_title, numbered ? parts.at(-1) : parts[0], (parts[0] || '').replace(VOLUME, '')];
  return [...new Map(list.filter((t) => fold(t)).map((t) => [fold(t), t.trim()])).values()];
}

// Csak az egyezik, aminek a címe és (ha ismert) a szerző vezetékneve is stimmel. A borítós találatok kerülnek előre.
export function pickMatches(book, hits) {
  const want = fold(book.title);
  const last = fold(book.author_last);
  const vol = book.volume; // számozott kötetnél a hasonló című találat csak ugyanazzal a számmal jó
  return hits
    .filter((h) => {
      const exact = [h.title, h.workTitle].some((t) => fold(t) === want);
      if (!last) return exact;
      const authorOk = [...h.authors, ...(h.altNames || [])].some((a) => ` ${fold(a)} `.includes(` ${last} `));
      const near = [h.title, h.workTitle].map(fold).some((t) => t.length >= 4 && want.length >= 4 && (t.startsWith(`${want} `) || want.startsWith(`${t} `)));
      return authorOk && (exact || (near && (!vol || [h.title, h.workTitle].some((t) => fold(t).split(' ').includes(vol)))));
    })
    .sort((a, b) => Boolean(b.cover_url) - Boolean(a.cover_url));
}
