// Dömetéka stáb-lekérő – Supabase Edge Function. Bármely belépett felhasználó hívhatja.
// A kapott TMDb-azonosítókhoz lekéri az operatőr(öke)t a TMDb credits végpontjáról, és visszaadja.
// Az eredményt a dm_tmdb_crew táblába is elmenti, ha a hívó admin (az RLS csak adminnak enged írni);
// más felhasználónál a mentés csendben elmarad, a válasz ettől még teljes.
// Titkos változó: TMDB_API_KEY (v3 API-kulcs vagy v4 olvasási token, ugyanaz, amit a cinevault-tag használ).
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_IDS = 40;
const CONCURRENCY = 8;
// A TMDb-n az operatőr munkaköre szinte mindig „Director of Photography”, ritkán „Cinematography”.
const DOP_JOBS = new Set(['director of photography', 'cinematography']);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

type Result = { ok: true; names: string[] } | { ok: false; status: number };

async function fetchCinematographers(key: string, id: string): Promise<Result> {
  try {
    const isToken = key.startsWith('eyJ');
    const url = `https://api.themoviedb.org/3/movie/${id}/credits` + (isToken ? '' : `?api_key=${encodeURIComponent(key)}`);
    const r = await fetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
    // 404: a TMDb nem ismeri az azonosítót – ezt is eltároljuk (üres listaként), hogy ne kérjük újra.
    if (r.status === 404) return { ok: true, names: [] };
    if (!r.ok) return { ok: false, status: r.status };
    const d = await r.json();
    const names: string[] = [];
    for (const c of (d.crew ?? []) as { job?: string; name?: string }[]) {
      const n = typeof c.name === 'string' ? c.name.trim().slice(0, 120) : '';
      if (n && DOP_JOBS.has(String(c.job ?? '').toLowerCase()) && !names.includes(n)) names.push(n);
      if (names.length >= 6) break;
    }
    return { ok: true, names };
  } catch {
    return { ok: false, status: 0 };
  }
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

  const tmdbKey = Deno.env.get('TMDB_API_KEY') ?? '';
  if (!tmdbKey) return json(412, { error: 'config', message: 'Hiányzik a TMDB_API_KEY titkos változó.' });

  let body: { tmdb_ids?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const ids = [...new Set((Array.isArray(body.tmdb_ids) ? body.tmdb_ids : [])
    .map((x) => String(x ?? '').trim()).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, MAX_IDS);
  if (!ids.length) return json(400, { error: 'bad_request', message: 'Nincs érvényes TMDb-azonosító a kérésben.' });

  const crew: Record<string, string[]> = {};
  const failed: string[] = [];
  let authError = false;
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    const part = ids.slice(i, i + CONCURRENCY);
    const res = await Promise.all(part.map((id) => fetchCinematographers(tmdbKey, id)));
    res.forEach((r, j) => {
      if (r.ok) crew[part[j]] = r.names;
      else {
        failed.push(part[j]);
        if (r.status === 401) authError = true;
      }
    });
    if (authError) break;
  }
  if (authError && !Object.keys(crew).length) {
    return json(503, { error: 'tmdb_auth', message: 'A TMDb elutasította a kulcsot (TMDB_API_KEY).' });
  }

  const now = new Date().toISOString();
  const rows = Object.entries(crew).map(([tmdb_id, cinematographers]) => ({ tmdb_id, cinematographers, fetched_at: now }));
  let stored = false;
  if (rows.length) {
    const { error } = await sb.from('dm_tmdb_crew').upsert(rows, { onConflict: 'tmdb_id' });
    stored = !error;
    if (error && !/row-level security/i.test(error.message)) console.error('crew upsert', error.message);
  }
  return json(200, { ok: true, crew, failed, stored });
});
