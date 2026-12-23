// Külső könyv- és képregénykatalógusok. Mindegyik ugyanolyan alakú kiadáslistát ad; hogy melyik egyezik, a kliens dönti el (bookSync.js).
const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const yearOf = (s) => Number(String(s || '').match(/\b(1[4-9]|20)\d{2}\b/)?.[0]) || null;
const isbnOf = (list) => {
  const clean = list.map((s) => String(s || '').toUpperCase().replace(/[^0-9X]/g, ''));
  return clean.find((s) => s.length === 13) || clean.find((s) => s.length === 10) || '';
};
const https = (u) => (u ? String(u).replace(/^http:/, 'https:') : '');

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`); // a cím nem kerülhet a hibába: a kulcs is benne van
  return res.json();
}

/* ---------- Google Books ---------- */
export async function google({ titles, author, isbn }, key) {
  const ask = async (q) => (await getJson(`https://www.googleapis.com/books/v1/volumes?${new URLSearchParams({ q, maxResults: '20', printType: 'books', country: 'HU', key })}`))?.items || [];
  const quote = (s) => `"${s.replaceAll('"', ' ')}"`;
  const queries = [
    ...(isbn ? [`isbn:${isbn}`] : []),
    ...(author ? titles.map((t) => `intitle:${quote(t)} inauthor:${quote(author)}`) : []),
    `intitle:${quote(titles[0])}`, // elírt szerzőnévnél ez még megtalálja
  ];
  for (const q of queries) {
    const items = await ask(q);
    if (items.length) return items.map(fromGoogle);
  }
  return [];
}
export const fromGoogle = ({ volumeInfo: v = {} }) => ({
  source: 'google',
  title: v.title || '',
  workTitle: [v.title, v.subtitle].filter(Boolean).join(': '),
  authors: v.authors || [],
  publisher: v.publisher || '',
  edition_year: yearOf(v.publishedDate),
  isbn: isbnOf((v.industryIdentifiers || []).map((i) => i.identifier)),
  language: (v.language || '').slice(0, 2),
  cover_url: https(v.imageLinks?.thumbnail).replace('&edge=curl', ''),
  subjects: v.categories || [],
});

/* ---------- Moly ---------- */
export async function moly({ titles, author, isbn }, key) {
  const ask = (path, params = {}) => getJson(`https://moly.hu/api/${path}.json?${new URLSearchParams({ ...params, key })}`);
  let ids = [];
  if (isbn) ids = [(await ask('book_by_isbn', { q: isbn }))?.id].filter(Boolean);
  for (const t of titles) {
    if (ids.length) break;
    const found = await ask('books', { q: t });
    if (found && !Array.isArray(found.books)) console.error('moly books alak', Object.keys(found));
    ids = (found?.books || [])
      .filter((b) => norm(b.title).startsWith(norm(t)) && (!author || ` ${norm(b.author)} `.includes(` ${norm(author)} `)))
      .slice(0, 2)
      .map((b) => b.id);
  }
  const out = [];
  for (const id of ids) {
    const [book, editions] = await Promise.all([ask(`book/${id}`), ask(`book_editions/${id}`).catch(() => null)]);
    if (!book?.book) console.error('moly book alak', Object.keys(book || {}));
    else out.push(...fromMoly(book.book, editions?.editions));
  }
  return out;
}
export function fromMoly(b, editions = []) {
  const base = {
    source: 'moly',
    title: b.title || '',
    workTitle: [b.title, b.subtitle].filter(Boolean).join(': '),
    authors: (b.authors || []).map((a) => a.name).filter(Boolean),
    publisher: '',
    edition_year: null,
    isbn: '',
    language: '', // a Moly nem adja meg
    cover_url: '',
    subjects: (b.tags || []).map((t) => t.name).filter(Boolean),
  };
  const cover = (u) => (u ? https(new URL(u, 'https://moly.hu').href) : '');
  const list = (editions || []).map((e) => ({ ...base, publisher: e.publisher?.name || (typeof e.publisher === 'string' ? e.publisher : ''), edition_year: yearOf(e.year), isbn: isbnOf([e.isbn]), cover_url: cover(e.cover) }));
  return [{ ...base, cover_url: cover(b.cover) }, ...list];
}

/* ---------- Grand Comics Database ---------- */
export async function gcd({ titles, volume, language }) {
  const base = 'https://www.comics.org/api';
  const plain = (s) => norm(String(s || '').replace(/\s*\(\d{4} series\)$/, ''));
  for (const t of titles) {
    const path = `${base}/series/name/${encodeURIComponent(t.replaceAll('/', ' '))}`;
    let issues = [];
    if (volume) {
      const d = await getJson(`${path}/issue/${encodeURIComponent(volume)}/?format=json`);
      issues = (d?.results || []).filter((r) => plain(r.series_name) === norm(t) && !r.variant_of).map((r) => ({ url: r.api_url }));
    }
    if (!issues.length) {
      // shortcut: a névre keresés első 4 oldala (200 sorozat); nagyon gyakori szónál a pontos cím ennél hátrébb is lehet
      for (let page = 1; page <= 4; page++) {
        const d = await getJson(`${path}/?format=json&page=${page}`);
        issues.push(...(d?.results || []).filter((s) => norm(s.name) === norm(t) && (!language || s.language === language) && s.active_issues.length)
          // egykötetes kiadásnál nincs kötetszám; sorozatnál szám nélkül nem tudni, melyik füzet
          .map((s) => ({ url: s.active_issues[0], single: s.active_issues.length === 1 || s.publishing_format === 'collected edition' }))
          .filter((s) => !volume && s.single));
        if (!d?.next || issues.length) break;
      }
    }
    if (issues.length) {
      const list = await Promise.all(issues.slice(0, 5).map(async ({ url }) => {
        const issue = await getJson(url.replace(/^http:/, 'https:'));
        const series = await getJson(issue.series);
        return fromGcd(issue, series);
      }));
      const fits = list.filter((e) => !language || e.language === language);
      if (fits.length) return fits;
    }
  }
  return [];
}
export function fromGcd(issue, series) {
  const people = (key) => [...new Set((issue.story_set || []).filter((s) => /^(comic story|photo story)$/.test(s.type))
    .flatMap((s) => String(s[key] || '').split(';'))
    .map((n) => n.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim())
    .filter((n) => n && !/^(\?|none|typeset)/i.test(n)))];
  return {
    source: 'gcd',
    title: series.name + (/^\d+$/.test(issue.number) && series.active_issues.length > 1 ? ` ${issue.number}.` : ''),
    workTitle: series.name,
    authors: people('script'),
    publisher: issue.indicia_publisher || '',
    edition_year: yearOf(issue.key_date),
    isbn: isbnOf(String(issue.isbn || '').split(';')),
    language: series.language || '',
    cover_url: https(issue.cover),
    subjects: ['comics', ...new Set((issue.story_set || []).flatMap((s) => String(s.genre || '').split(';').map((g) => g.trim())).filter(Boolean))],
  };
}
