// Dömetéka filmadatok a Tékához – Supabase Edge Function. Bármely belépett felhasználó hívhatja.
// A kapott kulcsokhoz ("t:123" film, "tv:123" sorozat) lekéri a TMDb adatlapját magyarul (angol tartalékkal),
// elmenti a dm_films táblába (service role), és visszaadja.
// Titkos változó: TMDB_API_KEY (ugyanaz, mint a dometeka-crew függvényé).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { KEY_RE, toFilm } from './logic.js';

const MAX_KEYS = 40;
const CONCURRENCY = 10;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// null = a TMDb nem ismeri (404); más hiba kivétel, hogy a kliens később újrapróbálja.
async function tmdb(key: string, path: string) {
  const isToken = key.startsWith('eyJ');
  const url = `https://api.themoviedb.org/3/${path}` + (isToken ? '' : `&api_key=${encodeURIComponent(key)}`);
  const r = await fetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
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

  let body: { keys?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const keys = [...new Set((Array.isArray(body.keys) ? body.keys : []).map(String).filter((k) => KEY_RE.test(k)))].slice(0, MAX_KEYS);
  if (!keys.length) return json(400, { error: 'bad_request', message: 'Nincs érvényes azonosító a kérésben.' });

  const films: Record<string, unknown> = {};
  const failed: string[] = [];
  const queue = [...keys];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let k = queue.shift(); k; k = queue.shift()) {
      const path = `${k.startsWith('tv:') ? 'tv' : 'movie'}/${k.split(':')[1]}`;
      try {
        const [hu, en] = await Promise.all([tmdb(key, `${path}?language=hu-HU&append_to_response=credits`), tmdb(key, `${path}?language=en-US`)]);
        if (hu) films[k] = toFilm(k, hu, en ?? {});
      } catch { failed.push(k); }
    }
  }));

  const rows = Object.entries(films).map(([id, data]) => ({ id, data, fetched_at: new Date().toISOString() }));
  if (rows.length) {
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await db.from('dm_films').upsert(rows);
    if (error) console.error('dm_films mentés', error.message); // a válasz ettől még teljes
  }
  return json(200, { films, failed });
});
