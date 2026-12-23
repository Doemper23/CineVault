// Adatbázis-frissítés: a könyvtár összevetése a Wikidatával (magyar címek is) és az Open Libraryvel.
// Az egyezést és a javaslatokat kód adja, nem AI. Semmit nem ment: a javaslatokat a felület mutatja meg és alkalmazza.
import { BOOK_GENRES, KINDS, fold, formatAuthor, cleanIsbn, pickMatches, rankEditions, splitName, titleVariants, volumeOf } from './bookLogic.js';
import { editionsOf, findByTitleOnly, findWorks } from './openLibrary.js';

/* ---------- egyezés ---------- */
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
// Elírás: rövid szónál egy, hosszabbnál a hossz tizedének megfelelő eltérés fér bele; a számoknak egyezniük kell.
export function isTypo(a, b) {
  const [x, y] = [fold(a), fold(b)];
  if (x === y || Math.min(x.length, y.length) < 5) return false;
  if (x.replace(/\D+/g, ' ').trim() !== y.replace(/\D+/g, ' ').trim()) return false;
  return distance(x, y) <= Math.max(1, Math.floor(x.length / 10));
}
const authorNames = (a) => [a.hu, a.en].filter(Boolean);
const sameAuthor = (book, authors) => authors.some((a) => authorNames(a).some((n) => ` ${fold(n)} `.includes(` ${fold(book.author_last)} `)));
const nearAuthor = (book, authors) => authors.find((a) => authorNames(a).some((n) => fold(n).split(' ').some((w) => isTypo(w, book.author_last))));

// Magyar szerzőnél a magyar név fordított sorrendű az angolhoz képest: "Szerb Antal" / "Antal Szerb".
export function splitWikiName({ hu, en }) {
  const [h, e] = [hu, en].map((n) => fold(n).split(' '));
  if (hu && en && h.length > 1 && h[0] === e.at(-1) && h[0] !== e[0]) {
    const [author_last, ...rest] = hu.split(' ');
    return { author_last, author_first: rest.join(' ') };
  }
  return splitName(hu || en);
}

/* ---------- műfaj és típus ---------- */
const GENRE_RULES = [
  [/science fiction|cyberpunk|space opera|dystopia/, 'Sci-fi'],
  [/(?<!science )\bfantasy\b/, 'Fantasy'],
  [/crime|detective|mystery/, 'Krimi'],
  [/thriller|suspense/, 'Thriller'],
  [/horror/, 'Horror'],
  [/romance|love stories/, 'Romantikus'],
  [/historical (fiction|novel)/, 'Történelmi'],
  [/adventure/, 'Kaland'],
  [/humou?r|comedy|satir/, 'Humor'],
  [/poetry|poems/, 'Vers'],
  [/\bdrama\b|tragedy/, 'Dráma'],
  [/children|juvenile|fairy tale/, 'Gyerek'],
  [/young adult/, 'Ifjúsági'],
  [/superhero/, 'Szuperhős'],
  [/manga/, 'Manga'],
  [/biograph|memoir/, 'Életrajz'],
  [/^history\b|, history\b/, 'Történelem'],
  [/travel/, 'Utazás'],
  [/philosophy/, 'Filozófia'],
  [/psychology/, 'Pszichológia'],
  [/self-help/, 'Önfejlesztés'],
  [/business|economics/, 'Üzlet'],
  [/\bart\b|architecture|painting/, 'Művészet'],
  [/motion picture|\bmusic\b|cinema/, 'Film és zene'],
  [/cooking|cookbook|gastronomy/, 'Gasztro'],
  [/\bsports?\b/, 'Sport'],
  [/sociology|social (life|conditions)/, 'Társadalom'],
];
// A leggyakrabban előforduló műfajok elöl.
export function toGenres(subjects) {
  const n = {};
  for (const s of subjects) for (const [re, g] of GENRE_RULES) if (re.test(s.toLowerCase())) n[g] = (n[g] || 0) + 1;
  return BOOK_GENRES.filter((g) => n[g]).sort((a, b) => n[b] - n[a]);
}
const isComic = (list) => list.some((s) => /^(comics?|graphic novels?|manga|comic book|comic strip|comics & graphic novels)\b/i.test(s));

/* ---------- külső katalógusok találatai ---------- */
// editions: cím és szerző (vagy ISBN) szerint egyező kiadások; near: elírt szerzőnévnél a pontos című találat.
export function pickEditions(book, list) {
  const isbn = cleanIsbn(book.isbn);
  const byIsbn = isbn ? list.filter((e) => cleanIsbn(e.isbn) === isbn) : [];
  if (byIsbn.length) return { editions: byIsbn, near: null };
  // Szerző nélkül a cím önmagában kevés, ott csak az ISBN számít.
  if (!book.author_last) return { editions: [], near: null };
  const volume = volumeOf(book.title);
  for (const title of titleVariants(book)) {
    const editions = pickMatches({ ...book, title, volume }, list);
    if (editions.length) return { editions, near: null };
  }
  const exact = list.filter((e) => fold(e.title) === fold(book.title));
  // A GCD-ben a magyar füzeteknél gyakran nincs kitöltve az író.
  const comics = exact.filter((e) => e.source === 'gcd' && !e.authors.length && e.language === book.language);
  if (comics.length) return { editions: comics, near: null };
  const near = exact.find((e) => nearAuthor(book, e.authors.map((en) => ({ en }))));
  return { editions: near ? [near] : [], near: near || null };
}

/* ---------- javaslatok ---------- */
// wiki: a Wikidata-egyezés vagy null; ol: { works, editions } az Open Libraryből.
export function proposals(book, wiki, ol) {
  const out = [];
  const add = (label, patch, from, to) => out.push({ label, patch, from, to });

  // A cím a kiadás nyelvén marad, csak elírást javít.
  if (wiki?.label && isTypo(book.title, wiki.label)) add('Cím', { title: wiki.label }, book.title, wiki.label);

  const authors = wiki?.authors || ol.author || [];
  const wrong = book.author_last && authors.length && !sameAuthor(book, authors) ? nearAuthor(book, authors) : null;
  const author = !book.author_last && !book.author_first ? authors[0] : wrong;
  if (author) {
    // Javításnál a hibás vezetéknévre hasonlító szó a vezetéknév: a katalógusok névsorrendje magyar szerzőnél eltérő.
    const words = (author.hu || author.en).split(/[\s,]+/).filter(Boolean);
    const last = wrong && words.find((w) => isTypo(w, book.author_last));
    const name = last ? { author_last: last, author_first: words.filter((w) => w !== last).join(' ') } : splitWikiName(author);
    add('Szerző', name, formatAuthor(book), formatAuthor(name));
  }

  const subjects = [...ol.works, ...ol.editions].flatMap((x) => x.subjects || []);
  if (book.kind === 'book' && (isComic(wiki?.classes || []) || isComic(subjects))) add('Típus', { kind: 'comic' }, KINDS.book, KINDS.comic);

  // A Wikidata műfajai kézzel gondozottak, ezért kiegészíthetnek; az Open Library vegyes témaszavai csak üres mezőt töltenek.
  const own = book.genres.filter((g) => g !== 'Egyéb');
  const extra = toGenres(wiki?.genres || []);
  const genres = [...new Set([...own, ...(own.length || extra.length ? extra : toGenres(subjects).slice(0, 3))])];
  if (genres.length > own.length) add('Műfaj', { genres }, book.genres.join(', '), genres.join(', '));

  const year = Math.min(...[wiki?.year, ...ol.works.map((w) => w.year)].filter(Boolean));
  if (!book.year && Number.isFinite(year)) add('Első megjelenés', { year }, '', year);

  const titles = titleVariants(book).map(fold);
  const given = Boolean(book.publisher || book.edition_year || book.isbn);
  const ranked = given ? rankEditions(book, ol.editions) : { exact: false };
  const mine = ranked.exact ? ranked.editions : [];

  // Kiadói adatot csak a megadott adatokkal egyező, egyértelmű kiadásból vesz: a katalógus egyetlen magyar kiadása még nem biztos, hogy a te példányod.
  const one = new Set(mine.map((e) => `${fold(e.publisher)}|${e.edition_year}`)).size === 1 ? mine.find((e) => e.isbn) || mine[0] : null;
  if (one) {
    if (!book.publisher && one.publisher) add('Kiadó', { publisher: one.publisher }, '', one.publisher);
    if (!book.edition_year && one.edition_year) add('Kiadás éve', { edition_year: one.edition_year }, '', one.edition_year);
    if (!book.isbn && one.isbn) add('ISBN', { isbn: one.isbn }, '', one.isbn);
  }

  // Borító: a saját kiadásé, aztán a saját nyelvű, végül bármelyik kiadásé.
  const covers = (list) => list.map((e) => e.cover_url).filter(Boolean);
  const sameLang = ol.editions.filter((e) => e.language && e.language === book.language);
  const sameTitle = (list) => list.filter((e) => titles.includes(fold(e.title)));
  const exact = covers(mine);
  const local = covers([...sameTitle(sameLang), ...sameLang, ...sameTitle(ol.editions.filter((e) => !e.language))]);
  if (!book.cover_url) {
    const cover = [...exact, ...local, ...covers(ol.works), ...covers(ol.editions)][0];
    if (cover) add('Borító', { cover_url: cover }, '', cover);
  } else {
    // Meglévő képet csak akkor cserél, ha a pontos kiadásé megvan, vagy ha a mostani bizonyítottan más nyelvű kiadásé.
    const now = ol.editions.filter((e) => e.cover_url === book.cover_url);
    const foreign = now.length > 0 && now.every((e) => e.language && e.language !== book.language);
    const better = exact.length ? exact : foreign && book.language ? local : [];
    if (better.length && !better.includes(book.cover_url)) add('Borító', { cover_url: better[0] }, book.cover_url, better[0]);
  }
  return out;
}

/* ---------- Wikidata ---------- */
async function sparql(query) {
  const res = await fetch(`https://query.wikidata.org/sparql`, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`A Wikidata most nem elérhető (${res.status}).`);
  return (await res.json()).results.bindings.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value])));
}
const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const literal = (s) => JSON.stringify(s); // a SPARQL szövegliterál szökései megegyeznek a JSON-éival
const langsOf = (b) => [...new Set([b.language, 'hu', 'en'].filter((l) => /^[a-z]{2,3}$/.test(l))), 'mul']; // mul: a minden nyelvre közös névalak

async function details(ids) {
  const found = new Map();
  for (const part of chunk([...ids], 80)) {
    const rows = await sparql(`SELECT ?i ?a ?ahu ?aen ?g ?c ?ol ?y ?l (LANG(?l) AS ?ll) WHERE {
      VALUES ?i { ${part.map((id) => `<${id}>`).join(' ')} }
      { ?i wdt:P50 ?a . OPTIONAL { ?a rdfs:label ?ahu FILTER(LANG(?ahu) = "hu") } OPTIONAL { ?a rdfs:label ?aen FILTER(LANG(?aen) IN ("en", "mul")) } }
      UNION { ?i wdt:P136/rdfs:label ?g FILTER(LANG(?g) = "en") }
      UNION { ?i wdt:P31/rdfs:label ?c FILTER(LANG(?c) = "en") }
      UNION { ?i wdt:P648 ?ol }
      UNION { ?i wdt:P577 ?d BIND(YEAR(?d) AS ?y) }
      UNION { ?i rdfs:label ?l }
    }`);
    for (const r of rows) {
      if (!found.has(r.i)) found.set(r.i, { id: r.i, authors: [], genres: [], classes: [], labels: {}, key: '', year: null });
      const w = found.get(r.i);
      if (r.a) w.authors.push({ hu: r.ahu, en: r.aen });
      if (r.g) w.genres.push(r.g);
      if (r.c) w.classes.push(r.c);
      if (/^OL\d+W$/.test(r.ol || '')) w.key ||= `/works/${r.ol}`;
      if (r.y) w.year = Math.min(Number(r.y), w.year ?? Infinity);
      if (r.l) w.labels[r.ll] = r.l;
    }
  }
  return found;
}

// Könyvenként a legjobb Wikidata-egyezés (a könyv azonosítója szerint).
export async function matchWikidata(books) {
  const byTitle = new Map(); // cím → művek
  const values = [...new Set(books.flatMap((b) => titleVariants(b).flatMap((t) => langsOf(b).map((l) => `${literal(t)}@${l}`))))];
  for (const part of chunk(values, 250)) {
    for (const r of await sparql(`SELECT DISTINCT ?t ?i WHERE { VALUES ?t { ${part.join(' ')} } ?i rdfs:label|skos:altLabel|wdt:P1476 ?t ; wdt:P50 [] . }`)) {
      byTitle.set(r.t, (byTitle.get(r.t) || new Set()).add(r.i));
    }
  }
  const works = await details(new Set([...byTitle.values()].flatMap((ids) => [...ids])));
  const result = new Map();
  const accept = (b, list) => {
    // Kiadásonként is van tétel: az a jó, amelyikhez a legtöbb adat tartozik.
    const best = list.sort((x, y) => Boolean(y.key) - Boolean(x.key) || y.genres.length - x.genres.length)[0];
    if (best) result.set(b.id, { ...best, label: best.labels[b.language] || best.labels.mul || '' });
  };
  for (const b of books) {
    // A legpontosabb címváltozattól halad az egyszerűbb felé, így a kötet nem a teljes sorozatra illeszkedik.
    for (const t of titleVariants(b)) {
      const list = [...(byTitle.get(t) || [])].map((id) => works.get(id)).filter(Boolean);
      if (b.author_last) {
        const same = list.filter((w) => sameAuthor(b, w.authors));
        accept(b, same.length ? same : list.filter((w) => nearAuthor(b, w.authors)));
      } else if (list.length === 1 && fold(b.title).includes(' ')) accept(b, list); // szerző nélkül csak az egyértelmű, többszavas cím elég
      if (result.has(b.id)) break;
    }
  }

  // Ami cím szerint nem volt meg: a szerző művei között elírást keres.
  const rest = books.filter((b) => !result.has(b.id) && b.author_last && b.author_first);
  const namesOf = (b) => [`${b.author_first} ${b.author_last}`, `${b.author_last} ${b.author_first}`];
  const byAuthor = new Map();
  for (const part of chunk([...new Set(rest.flatMap(namesOf))], 100)) {
    const rows = await sparql(`SELECT DISTINCT ?n ?i ?l WHERE { VALUES ?n { ${part.flatMap((n) => [`${literal(n)}@hu`, `${literal(n)}@en`, `${literal(n)}@mul`]).join(' ')} }
      ?a rdfs:label|skos:altLabel ?n . ?i wdt:P50 ?a ; rdfs:label ?l FILTER(LANG(?l) IN ("hu", "en", "mul")) }`);
    for (const r of rows) byAuthor.set(r.n, [...(byAuthor.get(r.n) || []), r]);
  }
  const typos = new Map(rest.map((b) => [b, namesOf(b).flatMap((n) => byAuthor.get(n) || []).find((r) => isTypo(b.title, r.l) || fold(b.title) === fold(r.l))]));
  const more = await details(new Set([...typos.values()].filter(Boolean).map((r) => r.i)));
  for (const [b, r] of typos) if (r) accept(b, [more.get(r.i)].filter(Boolean));
  return result;
}

/* ---------- a teljes frissítés ---------- */
// onResult(book, { matched, changes, failed }) könyvenként; a Wikidata hibája után a többi forrással még folytatja.
// searchMore: a szerveroldali katalógusok keresője (catalog.js).
export async function syncBooks(books, onResult, isCancelled, searchMore) {
  let wiki = new Map();
  let wikiFailed = false;
  try {
    wiki = await matchWikidata(books);
  } catch {
    wikiFailed = true;
  }
  const missing = new Set();
  const down = new Set();
  for (const b of books) {
    if (isCancelled()) break;
    const more = searchMore(b);
    const w = wiki.get(b.id) || null;
    const ol = { works: [], editions: [] };
    let failed = false;
    try {
      // A Wikidata azonosítója elavult is lehet (összevont mű): ilyenkor cím szerint keres.
      if (w?.key) ol.editions = await editionsOf({ key: w.key }).catch(() => []);
      if (ol.editions.length) ol.works = [{ key: w.key }];
      else ol.works = (await findWorks({ ...b, original_title: w?.labels.en }, isCancelled)).matches.slice(0, 2);
      if (!ol.works.length && !w && b.author_last) {
        const hit = (await findByTitleOnly(b)).find((h) => nearAuthor(b, h.authors.map((en) => ({ en }))));
        if (hit) {
          ol.works = [hit];
          ol.author = hit.authors.map((en) => ({ en }));
        }
      }
      if (!ol.editions.length) for (const work of ol.works) ol.editions.push(...(await editionsOf(work)));
    } catch {
      failed = true;
    }
    const extra = await more;
    extra.missing.forEach((s) => missing.add(s));
    extra.failed.forEach((s) => down.add(s));
    ol.editions.push(...extra.editions);
    if (extra.near) ol.author ||= extra.near.authors.map((en) => ({ en }));
    if (isCancelled()) break;
    onResult(b, { matched: Boolean(w || ol.works.length || extra.editions.length), changes: proposals(b, w, ol), failed });
  }
  if (wikiFailed) down.add('wikidata');
  return { missing: [...missing], down: [...down] };
}
