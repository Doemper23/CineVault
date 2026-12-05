// A betöltött filmlista helyi gyorsítótára (IndexedDB), hogy az oldal megnyitásakor azonnal látszódjon
// a könyvtár, és a friss lista a háttérben töltődjön. Minden hiba csendben elnyelődik: cache nélkül is működik.
const DB = 'cinevault';
const STORE = 'library';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readLibrary(key) {
  try {
    const db = await open();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

// detailsAt: mikor töltöttük le utoljára a teljes könyvtár részleteit (szereplők, leírások).
export async function writeLibrary(key, movies, detailsAt = Date.now()) {
  try {
    const db = await open();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put({ movies, savedAt: Date.now(), detailsAt }, key);
  } catch {
    /* gyorsítótár nélkül is működik */
  }
}

// Általános érték a gyorsítótárba (pl. a Specs oldal fájladatai): { value, savedAt }.
export async function readCached(key) {
  return readLibrary(key);
}
export async function writeCached(key, value) {
  try {
    const db = await open();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put({ value, savedAt: Date.now() }, key);
  } catch {
    /* gyorsítótár nélkül is működik */
  }
}
