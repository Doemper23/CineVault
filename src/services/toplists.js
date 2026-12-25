import { supabase } from './supabaseClient';
import { invoke } from './tagSearch';

// A kézzel összeállított évek a public/toplists/{év}.json fájlokban vannak (index.json: az évek listája),
// a gombbal készítettek a Supabase dm_toplists táblájában. Ha egy év mindkettőben megvan, a fájl nyer.
// A gomb vázlatot készít (published = false), azt a jóváhagyásig csak az admin látja (RLS).
const file = (name) => fetch(`/toplists/${name}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('A toplista nem tölthető be.'))));
let indexPromise = null;
const fileYears = () => (indexPromise ??= file('index').catch((e) => { indexPromise = null; throw e; }));

export async function loadYears() {
  const [files, { data }] = await Promise.all([fileYears(), supabase.from('dm_toplists').select('year').neq('films', '[]')]);
  return [...new Set([...files, ...(data || []).map((r) => r.year)])].sort((a, b) => b - a);
}

export async function loadToplist(year) {
  if ((await fileYears()).includes(year)) return file(year);
  const { data, error } = await supabase.from('dm_toplists').select('year, films, sources, published').eq('year', year).single();
  if (error) throw new Error('A toplista betöltése nem sikerült: ' + error.message);
  return data;
}

// Melyik évet készítené el a gomb: a félbemaradt évet folytatja, különben a legutóbbi utánit kezdi.
export async function nextBuild() {
  const [year] = await loadYears();
  if (!(await fileYears()).includes(year)) {
    const { films, published } = await loadToplist(year);
    if (films.some((f) => !f.checked)) return { year, resume: true };
    if (!published) return { year, draft: true };
  }
  return { year: year + 1, resume: false };
}

export async function buildToplist({ year, resume }, onProgress) {
  let left = resume ? Infinity : (await invoke('dometeka-toplist', { action: 'build', year })).remaining;
  let total = resume ? 0 : left;
  while (left > 0) {
    const { remaining } = await invoke('dometeka-toplist', { action: 'enrich', year });
    if (remaining >= left) throw new Error('A filmadatok pótlása elakadt, próbáld újra később.');
    left = remaining;
    total ||= remaining + 20;
    onProgress(total - remaining, total);
  }
}

export const publishToplist = (year) => invoke('dometeka-toplist', { action: 'publish', year });
export const discardToplist = (year) => invoke('dometeka-toplist', { action: 'discard', year });

// A könyvtáron kívüli látott filmek (public.dm_user_data.seen_films).
export async function loadSeen() {
  const { data, error } = await supabase.from('dm_user_data').select('seen_films').maybeSingle();
  if (error) throw new Error('A látott filmek betöltése nem sikerült: ' + error.message);
  return data?.seen_films || [];
}
export async function saveSeen(userId, seen) {
  const { error } = await supabase.from('dm_user_data').upsert({ user_id: userId, seen_films: seen }, { onConflict: 'user_id' });
  if (error) throw new Error('A látott filmek mentése nem sikerült: ' + error.message);
}
