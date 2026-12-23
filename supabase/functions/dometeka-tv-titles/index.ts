// Dömetéka sorozatcímek – Supabase Edge Function. Bármely belépett felhasználó hívhatja.
// A kapott TMDb sorozat-azonosítókhoz visszaadja az angol (en-US) címet. Ha nincs angol fordítás, a TMDb az eredeti címet adja.
// A { structure: azonosító } kérésre egy sorozat évadait és epizódjait adja (epizódok azonosítása).
// Azonosító nélkül { name, year }: csak pontos címegyezést fogad el.
// Titkos változó: TMDB_API_KEY (ugyanaz, mint a dometeka-crew és a cinevault-tag függvényé).
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_IDS = 40;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// null = a TMDb nem ismeri az azonosítót (404); hiba esetén kivétel, hogy a kliens később újrapróbálja.
async function tmdb(key: string, path: string) {
  const isToken = key.startsWith('eyJ');
  const url = `https://api.themoviedb.org/3/${path}` + (isToken ? '' : `&api_key=${encodeURIComponent(key)}`);
  const r = await fetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const tv = (key: string, id: string, extra = '') => tmdb(key, `tv/${id}?language=en-US${extra}`);
const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
async function idOf(key: string, name: string, year: number): Promise<string | null> {
  const d = await tmdb(key, `search/tv?language=en-US&query=${encodeURIComponent(name)}`);
  const hits = (d?.results ?? []).filter((x: { name?: string; original_name?: string }) => [x.name, x.original_name].some((n) => norm(n) === norm(name)));
  const near = hits.filter((x: { first_air_date?: string }) => year && Math.abs(Number(x.first_air_date?.slice(0, 4)) - year) <= 1);
  const best = near.length ? near : hits;
  return best.length === 1 ? String(best[0].id) : null;
}
async function titleOf(key: string, id: string): Promise<string | null> {
  const d = await tv(key, id);
  return typeof d?.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 200) : null;
}
type Episode = { id: number; episode_number: number; name?: string; overview?: string; air_date?: string; runtime?: number };
// Évadonként az epizódok; egy TMDb-kéréshez legfeljebb 20 évad fűzhető.
async function structureOf(key: string, id: string) {
  const seasons: unknown[] = [];
  let numbers: number[] | null = null;
  for (let from = 0; numbers === null || numbers.some((n) => n >= from); from += 20) {
    const range = Array.from({ length: 20 }, (_, i) => from + i);
    const d = await tv(key, id, `&append_to_response=${range.map((n) => `season/${n}`).join(',')}`);
    if (!d) return null;
    numbers ??= (d.seasons ?? []).map((s: { season_number: number }) => s.season_number).filter((n: number) => n < 200) as number[];
    for (const n of range) {
      const episodes: Episode[] | undefined = d[`season/${n}`]?.episodes;
      if (episodes?.length) seasons.push({ number: n, episodes: episodes.map((e) => ({ number: e.episode_number, tmdbId: e.id, name: e.name ?? '', overview: e.overview ?? '', date: e.air_date ?? '', minutes: e.runtime ?? null })) });
    }
  }
  return seasons;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method', message: 'Csak POST engedélyezett.' });

  const auth = req.headers.get('Authorization') ?? '';
  const apikey = req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  if (!auth.startsWith('Bearer ') || !apikey || !url) return json(401, { error: 'auth', message: 'A belépés lejárt, lépj be újra.' });
  const sb = createClient(url, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: uErr } = await sb.auth.getUser(auth.slice(7));
  if (uErr || !u?.user) return json(401, { error: 'auth', message: 'A belépés lejárt, lépj be újra.' });

  const key = Deno.env.get('TMDB_API_KEY') ?? '';
  if (!key) return json(412, { error: 'config', message: 'Hiányzik a TMDB_API_KEY titkos változó.' });

  let body: { tmdb_ids?: unknown; structure?: unknown; name?: unknown; year?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const name = String(body.name ?? '').trim().slice(0, 200);
  if (body.structure || name) {
    let id: string | null = String(body.structure || '');
    if (id && !/^\d{1,12}$/.test(id)) return json(400, { error: 'bad_request', message: 'Érvénytelen TMDb-azonosító.' });
    try {
      id ||= await idOf(key, name, Number(body.year) || 0);
      return json(200, { seasons: id ? await structureOf(key, id) : null });
    } catch (e) {
      console.error('structure', id, (e as Error).message);
      return json(502, { error: 'tmdb', message: 'A TMDb most nem elérhető.' });
    }
  }
  const ids = [...new Set((Array.isArray(body.tmdb_ids) ? body.tmdb_ids : [])
    .map((x) => String(x ?? '').trim()).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, MAX_IDS);
  if (!ids.length) return json(400, { error: 'bad_request', message: 'Nincs érvényes TMDb-azonosító a kérésben.' });

  const titles: Record<string, string | null> = {};
  const failed: string[] = [];
  await Promise.all(ids.map(async (id) => {
    try { titles[id] = await titleOf(key, id); } catch { failed.push(id); }
  }));
  return json(200, { titles, failed });
});
