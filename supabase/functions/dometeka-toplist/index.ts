// Dömetéka toplisták – Supabase Edge Function. Csak adminnak:
//   build  {year}: az év végi kritikusi listákból vázlatot készít (dm_toplists, published = false), ha az év még nincs kész.
//   enrich {year}: adagonként pótolja a TMDb-adatokat (plakát, leírás, stáb); a hívó addig ismétli, amíg remaining > 0.
//   publish {year}: a kész vázlat élesítése; onnantól az év zárolt.   discard {year}: a vázlat törlése.
// Egyszeri kulccsal (a sor job mezője) is hívható, hogy adatbázisból indítva is fusson; a kulcsot utána törölni kell.
// Titkos változók: TMDB_API_KEY (kötelező), ANTHROPIC_API_KEY (a hiányzó magyar leírások fordításához, elhagyható).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { PUBLISHERS, parseCriticsTop10, parseListLinks, parseYearEndList, rankFilms, sameDirector, tmdbCandidates, finishList } from './logic.js';

const BATCH = 20;
// Tartalék a 100 fölött: a más évben már szereplő filmek helyére.
const CANDIDATES = 150;
// A függvény futásideje véges: ennyi után a hátralévő, kevésbé fontos kiadókat kihagyjuk.
const COLLECT_MS = 100_000;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
type Film = Record<string, unknown> & { rank: number; title: string };

// A forrásoldalak állapota a válaszba is bekerül, hogy sikertelen gyűjtésnél látszódjon, melyik nem felelt.
type Log = { url: string; status: number; size: number }[];
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// A yearendlists.com korlátozza a lekérések ütemét (429), ezért lassan kérdezünk, és a kért várakozást egyszer kivárjuk.
async function page(url: string, log: Log, retry = true): Promise<string> {
  try {
    await wait(2000);
    const r = await fetch(url, { headers: { 'User-Agent': 'Dometeka/1.0 (personal film catalogue)' }, signal: AbortSignal.timeout(20000) });
    const html = await r.text();
    log.push({ url, status: r.status, size: html.length });
    if (r.status === 429 && retry) {
      await wait(Math.min(Number(r.headers.get('retry-after')) || 15, 30) * 1000);
      return page(url, log, false);
    }
    return r.ok ? html : '';
  } catch { log.push({ url, status: 0, size: 0 }); return ''; }
}

async function collect(year: number, log: Log) {
  const start = Date.now();
  const sources: { name: string; country: string; weight: number; url: string; unranked?: boolean; items: { rank: number; title: string; director?: string; lists?: number }[] }[] = [];
  const ctUrl = `https://criticstop10.com/best-movies-of-${year}/`;
  const ct = parseCriticsTop10(await page(ctUrl, log));
  if (ct.length >= 20) sources.push({ name: 'CriticsTop10', country: 'US', weight: 6, url: ctUrl, items: ct });
  const slugs = new Set<string>();
  for (let p = 1; p <= 20; p++) {
    const found = parseListLinks(await page(`https://www.yearendlists.com/category/${year}-movies${p > 1 ? `/page/${p}` : ''}`, log), year);
    const fresh = found.filter((s) => !slugs.has(s));
    if (!fresh.length) break;
    fresh.forEach((s) => slugs.add(s));
  }
  for (const pub of PUBLISHERS) {
    const slug = [...slugs].find((s) => pub.slug.test(s) && /film|movie|picture|top-ten/.test(s));
    if (!slug || Date.now() - start > COLLECT_MS) continue;
    const url = `https://www.yearendlists.com/${year}/${slug}`;
    const items = parseYearEndList(await page(url, log));
    if (items.length >= 5) sources.push({ name: pub.name, country: pub.country, weight: pub.weight, unranked: pub.unranked, url, items });
  }
  return sources;
}

async function tmdb(path: string, params: Record<string, string>, retry = 3) {
  const key = Deno.env.get('TMDB_API_KEY') ?? '';
  const token = key.startsWith('eyJ');
  const r = await fetch(`https://api.themoviedb.org/3${path}?${new URLSearchParams(token ? params : { ...params, api_key: key })}`, {
    headers: token ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000),
  });
  if (r.status === 404) return null;
  if (r.status === 429 && retry) { await wait(3000); return tmdb(path, params, retry - 1); }
  if (!r.ok) throw new Error(`TMDb ${r.status}`);
  return r.json();
}

// Ismert rendezőnél csak az ő filmje jó (gyakori címeknél a népszerűbb film téves lenne); inkább üres adatlap, mint rossz film.
async function findTmdb(f: Film, year: number): Promise<number> {
  const search = async (extra: Record<string, string>) => (await tmdb('/search/movie', { query: f.title, include_adult: 'false', ...extra }))?.results ?? [];
  const first = await search({});
  const director = String(f.director ?? '');
  if (!director) return tmdbCandidates(first, f.title, year).find((c) => c.near)?.id ?? 0;
  const tried = new Set<number>();
  for (const results of [first, await search({ year: String(year) }), await search({ year: String(year - 1) })]) {
    for (const { id } of tmdbCandidates(results, f.title, year).slice(0, 8)) {
      if (tried.has(id)) continue;
      tried.add(id);
      const c = await tmdb(`/movie/${id}/credits`, { language: 'en-US' });
      if (sameDirector(director, (c?.crew ?? []).filter((x: { job: string }) => x.job === 'Director').map((x: { name: string }) => x.name))) return id;
    }
  }
  const exact = tmdbCandidates(first, f.title, year).filter((c) => c.exact);
  return exact.length === 1 && exact[0].near ? exact[0].id : 0;
}

async function enrich(f: Film, year: number): Promise<Film> {
  const id = Number(f.tmdb_id) || await findTmdb(f, year);
  if (!id) return { ...f, tmdb_id: null, checked: true };
  // A stábot külön, angolul kérjük: magyarul a TMDb a nem latin betűs neveket eredeti írással adja.
  const [d, credits] = await Promise.all([
    tmdb(`/movie/${id}`, { language: 'hu-HU', append_to_response: 'translations' }),
    tmdb(`/movie/${id}/credits`, { language: 'en-US' }),
  ]);
  if (!d) return { ...f, tmdb_id: null, checked: true };
  const en = (d.translations?.translations ?? []).find((t: { iso_639_1: string }) => t.iso_639_1 === 'en')?.data?.overview || '';
  const crew = (jobs: string[]) => [...new Set((credits?.crew ?? []).filter((c: { job: string }) => jobs.includes(c.job)).map((c: { name: string }) => c.name))].slice(0, 4);
  return {
    ...f,
    checked: true,
    tmdb_id: id,
    imdb_id: d.imdb_id || null,
    title_hu: f.title_hu || (d.title && d.title !== f.title && d.title !== d.original_title ? d.title : null),
    original_title: d.original_title || null,
    directors: crew(['Director']),
    writers: crew(['Screenplay', 'Writer']),
    cast: (credits?.cast ?? []).slice(0, 8).map((c: { name: string; character: string }) => ({ name: c.name, as: c.character || '' })),
    genres: (d.genres ?? []).map((g: { name: string }) => g.name),
    origin: d.origin_country?.[0] || null,
    tmdb_rating: d.vote_average || null,
    tmdb_votes: d.vote_count || 0,
    countries: (d.production_countries ?? []).map((c: { iso_3166_1: string }) => c.iso_3166_1),
    runtime: d.runtime || null,
    release: d.release_date || null,
    poster: d.poster_path || null,
    backdrop: d.backdrop_path || null,
    plot: f.plot || d.overview || null,
    plot_en: en || null,
  };
}

// A magyar leírás nélküli filmek angol leírásának fordítása. Hibánál az angol marad.
async function translate(films: Film[]) {
  const key = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
  const todo = films.filter((f) => !f.plot && f.plot_en);
  if (!key || !todo.length) return;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5', max_tokens: 8000,
        system: 'Filmek angol leírását írod át természetes magyarra, filmenként legfeljebb két rövid mondatban, a befejezés elárulása nélkül. Csak a kapott szöveg tényeit használd. Csak JSON objektumot adj vissza: {"<rank>": "<magyar leírás>"}.',
        messages: [{ role: 'user', content: JSON.stringify(todo.map((f) => ({ rank: f.rank, title: f.title, overview: f.plot_en }))) }],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) throw new Error(`anthropic ${r.status}`);
    const text = ((await r.json()).content ?? []).map((b: { text?: string }) => b.text ?? '').join('');
    const map = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    for (const f of todo) if (typeof map[f.rank] === 'string') f.plot = map[f.rank].slice(0, 600);
  } catch (e) { console.error('toplist translate', (e as Error).message); }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method', message: 'Csak POST engedélyezett.' });
  let body: { action?: string; year?: unknown; job?: unknown; dry?: unknown } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 1950 || year > new Date().getUTCFullYear() + 1) return json(400, { error: 'bad_request', message: 'Érvénytelen évszám.' });

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: row, error: rowErr } = await db.from('dm_toplists').select('films, job, published').eq('year', year).maybeSingle();
  if (rowErr) return json(500, { error: 'server', message: rowErr.message });

  const byJob = typeof body.job === 'string' && Boolean(row?.job) && row?.job === body.job;
  if (!byJob) {
    const { data: u, error } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer /, ''));
    if (error || !u?.user) return json(401, { error: 'auth', message: 'A belépés lejárt, lépj be újra.' });
    const { data: admin } = await db.from('admins').select('user_id').eq('user_id', u.user.id).maybeSingle();
    if (!admin) return json(403, { error: 'forbidden', message: 'Ehhez admin jogosultság kell.' });
  }

  try {
    if (body.action === 'build') {
      const dry = byJob && body.dry === true; // csak visszaadja a jelölteket, nem ír
      if (row?.films?.length && !dry) return json(409, { error: 'exists', message: `A ${year}-es toplista már elkészült.` });
      const log: Log = [];
      const sources = await collect(year, log);
      const films = sources.length >= 3 ? rankFilms(sources, CANDIDATES) : [];
      if (dry) return json(200, { year, films, sources: sources.map((s) => [s.name, s.items.length]) });
      if (films.length < 50) return json(409, { error: 'too_early', message: `A ${year}-es évhez nem található elég év végi lista.${year >= new Date().getUTCFullYear() ? ' Általában december közepétől érdemes elkészíteni.' : ''}`, sources: sources.map((s) => [s.name, s.items.length]), log });
      const { error } = await db.from('dm_toplists').upsert({
        year, films, published: false, sources: sources.map(({ name, country, weight, url, items }) => ({ name, country, weight, url, count: items.length })),
      });
      if (error) throw error;
      return json(200, { ok: true, year, remaining: films.length });
    }
    if (body.action === 'enrich') {
      if (!row) return json(404, { error: 'missing', message: `Nincs ${year}-es toplista.` });
      if (!Deno.env.get('TMDB_API_KEY')) return json(412, { error: 'config', message: 'Hiányzik a TMDB_API_KEY titkos változó.' });
      const films = row.films as Film[];
      const todo = films.filter((f) => !f.checked).slice(0, BATCH);
      const done: Film[] = [];
      for (let i = 0; i < todo.length; i += 5) done.push(...(await Promise.all(todo.slice(i, i + 5).map((f) => enrich(f, year)))));
      await translate(done);
      const byRank = new Map(done.map((f) => [f.rank, f]));
      let next = films.map((f) => byRank.get(f.rank) ?? f);
      if (done.length && next.every((f) => f.checked)) {
        const { data: near, error: nearErr } = await db.from('dm_toplists').select('films').neq('year', year).gte('year', year - 3).lte('year', year + 3);
        if (nearErr) throw nearErr;
        next = finishList(next, new Set(near.flatMap((r) => (r.films as Film[]).map((f) => f.tmdb_id).filter(Boolean))), 100, year) as Film[];
      }
      const { error } = await db.from('dm_toplists').update({ films: next, updated_at: new Date().toISOString() }).eq('year', year);
      if (error) throw error;
      return json(200, { ok: true, year, remaining: next.filter((f) => !f.checked).length });
    }
    if (body.action === 'publish' || body.action === 'discard') {
      if (!row || row.published) return json(409, { error: 'locked', message: `A ${year}-es évhez nincs jóváhagyásra váró vázlat.` });
      if (body.action === 'publish' && (row.films as Film[]).some((f) => !f.checked)) return json(409, { error: 'unfinished', message: 'A vázlat adatai még hiányosak, előbb folytasd az elkészítését.' });
      const t = db.from('dm_toplists');
      const { error } = await (body.action === 'publish' ? t.update({ published: true, updated_at: new Date().toISOString() }) : t.delete()).eq('year', year).eq('published', false);
      if (error) throw error;
      return json(200, { ok: true, year });
    }
    return json(400, { error: 'bad_request', message: 'Ismeretlen művelet.' });
  } catch (e) {
    console.error('toplist', (e as Error).message);
    return json(500, { error: 'server', message: 'A toplista készítése közben hiba történt: ' + String((e as Error).message).slice(0, 200) });
  }
});
