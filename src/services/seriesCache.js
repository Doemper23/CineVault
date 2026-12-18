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
