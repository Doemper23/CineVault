// Borító- és kiadáskeresés az Open Library katalógusában. Az egyezést kód dönti el (bookLogic.js), nem AI.
import { fold, fromCatalog, fromEdition, pickMatches, rankEditions, titleVariants, volumeOf } from './bookLogic.js';

// Az Open Library azonosítatlan kliensnek másodpercenként egy kérést enged, ezért a kérések sorban mennek.
let queue = Promise.resolve();
function get(path) {
  const run = queue.then(async () => {
    const ask = () => fetch(`https://openlibrary.org${path}`, { signal: AbortSignal.timeout(20000) });
    // Hosszú sorozatnál előfordul egy-egy átmeneti hiba, ezért egyszer újrapróbálja.
    let res = await ask().catch(() => null);
    if (!res || res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 3000));
      res = await ask();
    }
    if (!res.ok) throw new Error(`Az Open Library most nem elérhető (${res.status}).`);
    return res.json();
  });
  queue = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1000)));
  return run;
}

async function searchTitle(title, author) {
  const p = new URLSearchParams({
    title,
    limit: '10',
    fields: 'key,title,author_name,author_alternative_name,cover_i,first_publish_year,language,subject,editions,editions.title,editions.cover_i,editions.language',
  });
  if (author) p.set('author', author);
  return ((await get(`/search.json?${p}`)).docs || []).map(fromCatalog);
}

// Találatok a cím egyre egyszerűbb változataival; az első olyannál áll meg, amelyikhez borító is van.
export async function findWorks(book, isCancelled = () => false) {
  let best = { matches: [], hits: [] };
  for (const title of titleVariants(book)) {
    if (isCancelled()) break;
    const hits = await searchTitle(title, book.author_last);
    const matches = pickMatches({ ...book, title, volume: volumeOf(book.title) }, hits);
    if (matches[0]?.cover_url) return { matches, hits };
    if (matches.length > best.matches.length || (!best.matches.length && !best.hits.length)) best = { matches, hits };
  }
  return best;
}

export async function searchCatalog(book) {
  const { matches, hits } = await findWorks(book);
  return [...new Set([...matches, ...hits])].slice(0, 6);
}

// Szerző nélkül, pontos címre: elírt szerzőnévnél segít.
export const findByTitleOnly = async (book) => (await searchTitle(book.title, '')).filter((h) => [h.title, h.workTitle].some((t) => fold(t) === fold(book.title)));

// shortcut: művenként az első 1000 kiadás, lapozni akkor kell, ha egy könyvnek ennél több van
export const editionsOf = async (work) => ((await get(`${work.key}/editions.json?limit=1000`)).entries || []).map(fromEdition);

// A megadott kiadó és kiadási év szerinti példány: { exact, editions }. Az extra a többi katalógus kiadásai.
export async function searchEditions(book, extra = []) {
  const { matches } = await findWorks(book);
  const editions = [];
  // Ugyanaz a mű többször is szerepelhet a katalógusban, ezért az első három egyező művet nézi meg.
  for (const w of matches.slice(0, 3)) {
    editions.push(...(await editionsOf(w)).map((e) => ({ ...e, authors: w.authors, year: w.year })));
  }
  return rankEditions(book, [...editions, ...extra]);
}

export async function matchAll(books, onResult, isCancelled) {
  for (const [i, b] of books.entries()) {
    if (isCancelled()) return;
    try {
      const hit = (await findWorks(b, isCancelled)).matches[0] || null;
      onResult(i, { state: hit ? 'found' : 'missing', hit });
    } catch {
      onResult(i, { state: 'error', hit: null });
    }
  }
}
