import { invoke } from './tagSearch';

// A sorozatlista és a sorozatszám megjegyzése, hogy a Filmek/Sorozatok kapcsoló és a lista azonnal
// megjelenjen, a friss adat pedig a háttérben érkezzen (a Jellyfin-kérések ~1 mp-esek a proxyn át).
const COUNT_KEY = 'dometeka.seriesCount';
const listKey = (userId) => `dometeka.seriesList.${userId}`;
const mem = new Map();

export function readSeriesCount() {
  try {
    const n = Number(localStorage.getItem(COUNT_KEY));
    return Number.isFinite(n) && localStorage.getItem(COUNT_KEY) !== null ? n : null;
  } catch {
    return null;
  }
}
export function writeSeriesCount(n) {
  try {
    localStorage.setItem(COUNT_KEY, String(n));
  } catch {
    /* ignore */
  }
}
export function readSeriesList(userId) {
  if (mem.has(userId)) return mem.get(userId);
  try {
    const raw = localStorage.getItem(listKey(userId));
    const list = raw ? JSON.parse(raw) : null;
    if (list) mem.set(userId, list);
    return list;
  } catch {
    return null;
  }
}
export function writeSeriesList(userId, list) {
  mem.set(userId, list);
  try {
    localStorage.setItem(listKey(userId), JSON.stringify(list));
  } catch {
    /* ignore (tele a tár) */
  }
}

// Epizódlisták: csak a munkamenet idejére (memória), újranyitáskor azonnal látszanak, közben frissülnek.
const eps = new Map();
export const readEpisodes = (seriesId) => eps.get(seriesId) || null;
export const writeEpisodes = (seriesId, list) => eps.set(seriesId, list);

// Angol sorozatcímek (TMDb-azonosító -> cím, '' = nincs találat), hogy a lista a TMDb-hívás nélkül is angolul jelenjen meg.
const EN_KEY = 'dometeka.seriesEn';
export function readEnglish() {
  try {
    return JSON.parse(localStorage.getItem(EN_KEY)) || {};
  } catch {
    return {};
  }
}
export function writeEnglish(map) {
  try {
    localStorage.setItem(EN_KEY, JSON.stringify(map));
  } catch {
    /* ignore (tele a tár) */
  }
}
export function applyEnglish(list) {
  const en = readEnglish();
  return list.map((s) => (s.tmdbId && en[s.tmdbId] ? { ...s, name: en[s.tmdbId], sortName: en[s.tmdbId] } : s));
}

// Egy sorozat TMDb-évadszerkezete (null, ha a TMDb nem ismeri). A munkamenet idejére megjegyzi; a hibás kérés újrapróbálható.
const structures = new Map();
export function loadStructure({ tmdbId, name, year }) {
  const key = tmdbId || `${name}|${year}`;
  if (!structures.has(key)) {
    const p = invoke('dometeka-tv-titles', tmdbId ? { structure: tmdbId } : { name, year }).then((d) => d.seasons || null);
    p.catch(() => structures.delete(key));
    structures.set(key, p);
  }
  return structures.get(key);
}
