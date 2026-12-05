import { supabase } from './supabaseClient';

// Letterboxd-értékelések (0.5–5) TMDb-azonosító szerint. A Supabase dm_letterboxd táblája gyorsítótár;
// a hiányzó vagy elavult sorokat a dometeka-letterboxd Edge Function kéri le a Letterboxdról.
const TABLE = 'dm_letterboxd';
const BATCH = 20;
// Ennél régebbi adatot újrakérünk (az átlag lassan változik; az új filmek később kapnak értékelést).
const MAX_AGE_MS = 60 * 24 * 3600 * 1000;
const MAX_AGE_EMPTY_MS = 14 * 24 * 3600 * 1000;

export async function loadLetterboxd() {
  const PAGE = 1000;
  const map = new Map();
  for (let from = 0; from < 50000; from += PAGE) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('tmdb_id,rating,rating_count,slug,fetched_at')
      .order('tmdb_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('A Letterboxd-adatok betöltése nem sikerült: ' + error.message);
    for (const r of data || []) {
      map.set(r.tmdb_id, {
        rating: r.rating === null ? null : Number(r.rating),
        count: r.rating_count,
        slug: r.slug,
        fetchedAt: Date.parse(r.fetched_at) || 0,
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return map;
}

export function isLetterboxdStale(entry, now = Date.now()) {
  if (!entry) return true;
  return now - entry.fetchedAt > (entry.rating === null ? MAX_AGE_EMPTY_MS : MAX_AGE_MS);
}

// A hiányzó azonosítókat adagokban kéri le; minden adag után visszaadja az újakat (onBatch).
// Ha a Letterboxd tilt (503), vagy a belépés lejárt, leáll; egyéb hibás adagot kihagy.
export async function fetchMissingLetterboxd(tmdbIds, onBatch, isCancelled = () => false) {
  for (let i = 0; i < tmdbIds.length; i += BATCH) {
    if (isCancelled()) return;
    const { data, error } = await supabase.functions.invoke('dometeka-letterboxd', {
      body: { tmdb_ids: tmdbIds.slice(i, i + BATCH) },
    });
    if (error) {
      const status = error.context?.status;
      if (status === 401 || status === 503) throw new Error('Letterboxd-értékelések: ' + error.message);
      continue;
    }
    if (data?.ratings) {
      const now = Date.now();
      const out = {};
      for (const [id, v] of Object.entries(data.ratings)) {
        out[id] = { rating: v.rating === null ? null : Number(v.rating), count: v.rating_count, slug: v.slug, fetchedAt: now };
      }
      onBatch(out);
    }
    if (data?.blocked) return;
  }
}
