// Dömetéka katalóguskereső – Supabase Edge Function. Egy kötetet megkeres a Google Books, a Moly és (képregénynél) a GCD adatai között.
// Titkos változók: GOOGLE_BOOKS_API_KEY, MOLY_API_KEY. Ha valamelyik hiányzik, azt a forrást kihagyja.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { gcd, google, moly } from './sources.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const DAY = 86_400_000;
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method', message: 'Csak POST engedélyezett.' });

  const auth = req.headers.get('Authorization') ?? '';
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: uErr } = await db.auth.getUser(auth.replace(/^Bearer /, ''));
  if (uErr || !u?.user) return json(401, { error: 'auth', message: 'A belépés lejárt, lépj be újra.' });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* üres */ }
  const q = {
    titles: (Array.isArray(body.titles) ? body.titles : []).map((t) => text(t, 300)).filter(Boolean).slice(0, 3),
    author: text(body.author, 120),
    isbn: text(body.isbn, 20).toUpperCase().replace(/[^0-9X]/g, ''),
    volume: text(body.volume, 5).replace(/\D/g, ''),
    language: text(body.language, 8),
  };
  if (!q.titles.length) return json(400, { error: 'bad_request', message: 'Hiányzik a cím.' });

  const keys: Record<string, string> = { google: Deno.env.get('GOOGLE_BOOKS_API_KEY') ?? '', moly: Deno.env.get('MOLY_API_KEY') ?? '', gcd: 'nem kell' };
  const wanted = [['google', google], ['moly', moly], ...(body.kind === 'comic' ? [['gcd', gcd]] : [])] as [string, (q: unknown, key: string) => Promise<unknown[]>][];
  const missing: string[] = [];
  const failed: string[] = [];
  const lists = await Promise.all(wanted.map(async ([name, search]) => {
    if (!keys[name]) { missing.push(name); return []; }
    const id = `${name}:${JSON.stringify(q)}`;
    const { data: hit } = await db.from('dm_catalog_cache').select('editions').eq('id', id).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (hit) return hit.editions;
    try {
      const editions = await search(q, keys[name]);
      const { error } = await db.from('dm_catalog_cache').upsert({ id, editions, expires_at: new Date(Date.now() + (editions.length ? 30 : 3) * DAY).toISOString() });
      if (error) console.error('catalog cache', error.message);
      return editions;
    } catch (e) {
      console.error('catalog', name, (e as Error).message);
      failed.push(name);
      return [];
    }
  }));
  return json(200, { editions: lists.flat(), missing, failed });
});
