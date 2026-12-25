import { norm } from '../../supabase/functions/dometeka-toplist/logic.js';

export const IMG = 'https://image.tmdb.org/t/p';

// Az első bemutató éve; ha a TMDb-n csak egy későbbi premier van, a lista éve.
export const filmYear = (f, year) => Math.min(Number(String(f.release || '').slice(0, 4)) || year, year);

// A nem a könyvtárban lévő filmek látottságának kulcsa (dm_user_data.seen_films).
export const seenKey = (f, year) => (f.tmdb_id ? `t:${f.tmdb_id}` : `n:${norm(f.title)}:${year}`);

export function libraryIndex(movies) {
  const byTmdb = new Map();
  const byTitle = new Map();
  for (const m of movies) {
    if (m.tmdbId) byTmdb.set(String(m.tmdbId), m);
    for (const t of [m.name, m.originalTitle]) {
      const k = norm(t);
      if (k) byTitle.set(k, [...(byTitle.get(k) || []), m]);
    }
  }
  return { byTmdb, byTitle };
}

export function findInLibrary(index, film, year) {
  const hit = film.tmdb_id && index.byTmdb.get(String(film.tmdb_id));
  if (hit) return hit;
  // Cím szerint csak azonosítatlan könyvtári filmmel párosítunk: eltérő TMDb-azonosító másik film.
  return (index.byTitle.get(norm(film.title)) || []).find((m) => (!m.tmdbId || !film.tmdb_id) && Math.abs((m.year || 0) - year) <= 1) || null;
}

// A könyvtárban lévő filmnél a Jellyfin látott-állapota dönt, a többinél a fiókban tárolt jelölés.
export function isSeen(film, year, index, seenSet) {
  const m = findInLibrary(index, film, year);
  return m ? Boolean(m.played) : seenSet.has(seenKey(film, year));
}
