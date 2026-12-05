import { supabase } from './supabaseClient';

// IMDb-értékelések (imdb_id -> { rating, votes, fetchedAt }) a dm_imdb táblából. A frissítést a dometeka-imdb
// Edge Function végzi az IMDb nem kereskedelmi adatcsomagjából, egyetlen hívással a teljes könyvtárra.
const TABLE = 'dm_imdb';
export const IMDB_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export async function loadImdb() {
  const PAGE = 1000;
  const map = new Map();
  for (let from = 0; from < 50000; from += PAGE) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('imdb_id,rating,votes,fetched_at')
      .order('imdb_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('Az IMDb-adatok betöltése nem sikerült: ' + error.message);
    for (const r of data || []) {
      map.set(r.imdb_id, {
        rating: r.rating === null ? null : Number(r.rating),
        votes: r.votes,
        fetchedAt: Date.parse(r.fetched_at) || 0,
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return map;
}

// Az összes megadott azonosítót egy hívásban frissíti; a választ Map-ként adja vissza (a nem talált is benne van).
export async function refreshImdb(imdbIds) {
  const { data, error } = await supabase.functions.invoke('dometeka-imdb', { body: { imdb_ids: imdbIds } });
  if (error) throw new Error('IMDb-értékelések: ' + error.message);
  const now = Date.now();
  const out = new Map();
  for (const id of imdbIds) {
    const r = data?.ratings?.[id];
    out.set(id, { rating: r ? r.rating : null, votes: r ? r.votes : 0, fetchedAt: now });
  }
  return out;
}
