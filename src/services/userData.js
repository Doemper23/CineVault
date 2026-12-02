import { supabase } from './supabaseClient';

// A saját listák és a figyelőlista a Supabase-ben (public.dm_user_data, felhasználónként egy sor).
// A sort az RLS védi: mindenki csak a saját (auth.uid()) sorát látja és írja.
const TABLE = 'dm_user_data';

// A korábbi, böngészőben tárolt adatok kulcsai (egyszeri átköltöztetéshez).
export const LEGACY_LISTS_KEY = 'cinevault_custom_lists_v1';
export const LEGACY_WATCHLIST_KEY = 'cinevault_watchlist_v1';

export async function loadUserData() {
  const { data, error } = await supabase
    .from(TABLE)
    .select('custom_lists, watchlist, updated_at')
    .maybeSingle();
  if (error) throw new Error('A listák betöltése nem sikerült: ' + error.message);
  return data; // null, ha még nincs sor
}

export async function saveUserData(userId, { customLists, watchlist }) {
  const { error } = await supabase.from(TABLE).upsert(
    {
      user_id: userId,
      custom_lists: customLists,
      watchlist,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  if (error) throw new Error('A listák mentése nem sikerült: ' + error.message);
}

// A böngészőben maradt régi adatok (ha vannak). Hibánál üres.
export function readLegacyData() {
  const read = (key) => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || 'null');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  return { customLists: read(LEGACY_LISTS_KEY), watchlist: read(LEGACY_WATCHLIST_KEY) };
}

export function clearLegacyData() {
  try {
    localStorage.removeItem(LEGACY_LISTS_KEY);
    localStorage.removeItem(LEGACY_WATCHLIST_KEY);
  } catch {
    /* ignore */
  }
}
