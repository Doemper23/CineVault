// Harmontown-vendégek a rajongói wikiből (harmontown.github.io). A lista a /public/harmontown-wiki.json fájlban van
// (egyszeri letöltés; a vendégmező a wikiben csak részben kitöltött). Az egyezés CSAK pontos cím alapján automatikus.
let cache = null;

export async function loadHarmontownWiki() {
  if (cache) return cache;
  const res = await fetch('/harmontown-wiki.json');
  if (!res.ok) throw new Error('A Harmontown-lista nem tölthető be.');
  const data = await res.json();
  const byTitle = new Map();
  for (const e of data.episodes) {
    const k = normTitle(e.t);
    byTitle.set(k, [...(byTitle.get(k) || []), e]);
  }
  cache = { ...data, byTitle };
  return cache;
}

// Cím-normalizálás: kisbetű, ékezetek és írásjelek nélkül; az elején lévő sorszám („004 - ”, „Ep 4:”, „#4”) lemarad.
export function normTitle(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/^\s*(?:harmontown\s*[-–:]?\s*)?(?:ep(?:isode)?\.?\s*)?#?\d{1,3}\s*[-–:.]\s*/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

// Egy epizód egyezése a wikivel. Automatikusnak csak az számít, ha a cím pontosan egyezik, és a wikiben egyetlen ilyen epizód van.
export function matchWikiEpisode(ep, wiki) {
  const hits = wiki.byTitle.get(normTitle(ep.baseTitle || ep.name)) || [];
  if (hits.length !== 1) return null;
  const e = hits[0];
  const numberAgrees = ep.number != null && String(ep.number) === String(e.n);
  return { entry: e, guests: e.g, numberAgrees };
}
