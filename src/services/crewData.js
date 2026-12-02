import { supabase } from './supabaseClient';

// Operatőrök a TMDb-ből (a Jellyfin nem tárol ilyet). A Supabase dm_tmdb_crew táblája gyorsítótár:
// tmdb_id -> cinematographers[]. A hiányzókat a dometeka-crew Edge Function kéri le a TMDb-ről.
const TABLE = 'dm_tmdb_crew';
const BATCH = 40;

export async function loadCrew() {
  const PAGE = 1000;
  const map = new Map();
  for (let from = 0; from < 50000; from += PAGE) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('tmdb_id,cinematographers')
      .order('tmdb_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('Az operatőradatok betöltése nem sikerült: ' + error.message);
    for (const r of data || []) map.set(r.tmdb_id, r.cinematographers || []);
    if (!data || data.length < PAGE) break;
  }
  return map;
}

// A hiányzó azonosítókat adagokban kéri le; minden adag után visszaadja az újakat (onBatch).
// Konfigurációs vagy kulcshiba esetén leáll, egyéb hibás adagot kihagy.
export async function fetchMissingCrew(tmdbIds, onBatch) {
  for (let i = 0; i < tmdbIds.length; i += BATCH) {
    const { data, error } = await supabase.functions.invoke('dometeka-crew', {
      body: { tmdb_ids: tmdbIds.slice(i, i + BATCH) },
    });
    if (error) {
      const status = error.context?.status;
      if (status === 401 || status === 412 || status === 503) throw new Error('Operatőrök lekérése: ' + error.message);
      continue;
    }
    if (data?.crew) onBatch(data.crew);
  }
}
