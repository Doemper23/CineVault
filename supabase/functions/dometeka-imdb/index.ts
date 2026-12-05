// Dömetéka IMDb-értékelés frissítő – Supabase Edge Function. Bármely belépett felhasználó hívhatja,
// menteni csak admin tud (RLS). Az IMDb nem kereskedelmi célra szabadon letölthető adatcsomagjából
// (datasets.imdbws.com/title.ratings.tsv.gz, naponta frissül) kiválogatja a kért IMDb-azonosítók átlagát
// és szavazatszámát, és a dm_imdb táblába menti. Egy hívás a teljes könyvtárat frissíti (~1,6 millió sor,
// folyamként olvasva, kb. 0,5 mp CPU). Forrás megjelölése kötelező: „Information courtesy of IMDb”.
import { createClient } from 'npm:@supabase/supabase-js@2';

const DATASET = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const MAX_IDS = 5000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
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

  let body: { imdb_ids?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const want = new Set(
    (Array.isArray(body.imdb_ids) ? body.imdb_ids : [])
      .map((x) => String(x ?? '').trim())
      .filter((x) => /^tt\d{5,10}$/.test(x))
      .slice(0, MAX_IDS)
  );
  if (!want.size) return json(400, { error: 'bad_request', message: 'Nincs érvényes IMDb-azonosító a kérésben.' });

  let res: Response;
  try {
    res = await fetch(DATASET, { signal: AbortSignal.timeout(90000) });
  } catch (e) {
    return json(502, { error: 'download', message: 'Az IMDb-adatcsomag letöltése nem sikerült: ' + String(e) });
  }
  if (!res.ok || !res.body) return json(502, { error: 'download', message: `Az IMDb-adatcsomag nem érhető el (${res.status}).` });

  // Soronként: tconst \t averageRating \t numVotes. Csak a kért azonosítókat bontjuk tovább.
  const found = new Map<string, { rating: number; votes: number }>();
  const stream = res.body.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream());
  let rest = '';
  for await (const chunk of stream) {
    const text = rest + chunk;
    let start = 0;
    let nl: number;
    while ((nl = text.indexOf('\n', start)) !== -1) {
      const tab = text.indexOf('\t', start);
      if (tab > start && tab < nl) {
        const id = text.slice(start, tab);
        if (want.has(id)) {
          const [r, v] = text.slice(tab + 1, nl).split('\t');
          const rating = Number(r);
          const votes = Number(v);
          if (rating > 0 && rating <= 10 && Number.isFinite(votes)) found.set(id, { rating, votes: Math.round(votes) });
        }
      }
      start = nl + 1;
    }
    rest = text.slice(start);
  }

  // A nem talált azonosítókat is elmentjük (üresen), hogy a kliens lássa: az IMDb-n nincs értékelésük.
  const now = new Date().toISOString();
  const rows = [...want].map((imdb_id) => {
    const f = found.get(imdb_id);
    return { imdb_id, rating: f ? f.rating : null, votes: f ? f.votes : 0, fetched_at: now };
  });
  let stored = false;
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await sb.from('dm_imdb').upsert(rows.slice(i, i + 1000), { onConflict: 'imdb_id' });
    if (error) {
      if (!/row-level security/i.test(error.message)) console.error('imdb upsert', error.message);
      stored = false;
      break;
    }
    stored = true;
  }
  const ratings: Record<string, { rating: number; votes: number }> = Object.fromEntries(found);
  return json(200, { ok: true, wanted: want.size, matched: found.size, stored, ratings });
});
