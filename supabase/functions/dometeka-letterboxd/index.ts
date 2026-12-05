// Dömetéka Letterboxd-értékelés lekérő – Supabase Edge Function. Bármely belépett felhasználó hívhatja.
// A Letterboxdnak nincs nyilvános API-ja: a letterboxd.com/tmdb/{id}/ oldal a film adatlapjára irányít,
// amelynek JSON-LD blokkjában van az átlagértékelés (aggregateRating.ratingValue, 0.5–5 skála).
// Az eredményt a dm_letterboxd táblába is elmenti, ha a hívó admin (az RLS csak adminnak enged írni).
// Kíméletes ütem: kis adagok, alacsony párhuzamosság; 429/403 esetén leáll, hogy ne terhelje a Letterboxdot.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_IDS = 20;
const CONCURRENCY = 4;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

type Rating = { rating: number | null; rating_count: number | null; slug: string | null };
type Result = { ok: true; value: Rating } | { ok: false; status: number };

async function fetchRating(id: string): Promise<Result> {
  try {
    const r = await fetch(`https://letterboxd.com/tmdb/${id}/`, {
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en' },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    // 404: a Letterboxd nem ismeri – üresként eltároljuk, hogy ne kérjük újra.
    if (r.status === 404) return { ok: true, value: { rating: null, rating_count: null, slug: null } };
    if (!r.ok) return { ok: false, status: r.status };
    const html = await r.text();
    const slug = (r.url.match(/letterboxd\.com\/film\/([^/]+)\//) || [])[1] ?? null;
    if (!slug) return { ok: true, value: { rating: null, rating_count: null, slug: null } };
    // Kevés szavazatnál a Letterboxd nem közöl átlagot: ilyenkor nincs aggregateRating.
    const agg = html.match(/"aggregateRating"\s*:\s*\{([^}]*)\}/);
    const num = (key: string) => {
      const m = agg?.[1].match(new RegExp(`"${key}"\\s*:\\s*([0-9.]+)`));
      return m ? Number(m[1]) : null;
    };
    const rating = num('ratingValue');
    const count = num('ratingCount');
    return {
      ok: true,
      value: {
        rating: rating !== null && rating > 0 && rating <= 5 ? Math.round(rating * 100) / 100 : null,
        rating_count: count !== null ? Math.round(count) : null,
        slug: slug.slice(0, 200),
      },
    };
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

  let body: { tmdb_ids?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const ids = [...new Set((Array.isArray(body.tmdb_ids) ? body.tmdb_ids : [])
    .map((x) => String(x ?? '').trim()).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, MAX_IDS);
  if (!ids.length) return json(400, { error: 'bad_request', message: 'Nincs érvényes TMDb-azonosító a kérésben.' });

  const ratings: Record<string, Rating> = {};
  const failed: string[] = [];
  let blocked = 0;
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    const part = ids.slice(i, i + CONCURRENCY);
    const res = await Promise.all(part.map(fetchRating));
    res.forEach((r, j) => {
      if (r.ok) ratings[part[j]] = r.value;
      else {
        failed.push(part[j]);
        if (r.status === 429 || r.status === 403) blocked = r.status;
      }
    });
    if (blocked) break;
  }

  const now = new Date().toISOString();
  const rows = Object.entries(ratings).map(([tmdb_id, v]) => ({ tmdb_id, ...v, fetched_at: now }));
  let stored = false;
  if (rows.length) {
    const { error } = await sb.from('dm_letterboxd').upsert(rows, { onConflict: 'tmdb_id' });
    stored = !error;
    if (error && !/row-level security/i.test(error.message)) console.error('letterboxd upsert', error.message);
  }
  if (blocked && !rows.length) {
    return json(503, { error: 'blocked', message: `A Letterboxd most nem enged lekérést (${blocked}). Később újrapróbálja.` });
  }
  return json(200, { ok: true, ratings, failed, stored, blocked: blocked || null });
});
