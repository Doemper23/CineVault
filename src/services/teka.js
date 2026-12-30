import { supabase } from './supabaseClient';
import { invoke } from './tagSearch';
import { readCached, writeCached } from './libraryCache';

// A Téka filmadatai: memória → IndexedDB → Supabase (dm_films) → dometeka-films függvény (TMDb).
// shortcut: a letöltött adatlap nem frissül magától; ha kell, a kulcs átnevezése mindent újratölt.
const CACHE = 'teka-films-1';
let mem = null;
export const readTeka = () => mem || {};
export async function preloadTeka() {
  mem ??= (await readCached(CACHE))?.value || {};
  return mem;
}

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// onFilms(films): minden megérkezett adag után az eddigi összes. Vissza: hány filmhez nem sikerült adatot szerezni.
export async function loadTeka(keys, onFilms, isAlive = () => true) {
  await preloadTeka();
  // a régebben mentett adatlapokból még hiányzik a gyűjtemény: azok egyszer újra letöltődnek
  const missing = () => keys.filter((k) => mem[k]?.collection === undefined);
  const add = (films) => {
    mem = { ...mem, ...films };
    if (isAlive()) onFilms(mem);
  };
  onFilms(mem);
  if (!missing().length) return 0;
  await Promise.all(
    chunks(missing(), 250).map(async (ids) => {
      const { data, error } = await supabase.from('dm_films').select('id, data').in('id', ids);
      if (error) throw new Error('A Téka betöltése nem sikerült: ' + error.message);
      if (data.length) add(Object.fromEntries(data.map((r) => [r.id, r.data])));
    })
  );
  const queue = chunks(missing(), 40);
  let failure = null;
  await Promise.all(
    [0, 1, 2].map(async () => {
      while (queue.length && !failure && isAlive()) {
        try {
          add((await invoke('dometeka-films', { keys: queue.shift() })).films);
        } catch (e) {
          failure = e;
        }
      }
    })
  );
  await writeCached(CACHE, mem);
  if (failure) throw failure;
  return isAlive() ? keys.filter((k) => !mem[k]).length : 0;
}
