// Dömetéka sorozatcímek – Supabase Edge Function. Bármely belépett felhasználó hívhatja.
// A kapott TMDb sorozat-azonosítókhoz visszaadja az angol (en-US) címet. Ha nincs angol fordítás, a TMDb az eredeti címet adja.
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
async function titleOf(key: string, id: string): Promise<string | null> {
  const isToken = key.startsWith('eyJ');
  const url = `https://api.themoviedb.org/3/tv/${id}?language=en-US` + (isToken ? '' : `&api_key=${encodeURIComponent(key)}`);
  const r = await fetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  const d = await r.json();
  return typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 200) : null;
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

  let body: { tmdb_ids?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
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
