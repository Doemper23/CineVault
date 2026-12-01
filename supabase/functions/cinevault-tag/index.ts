// CineVault címkéző – Supabase Edge Function. Csak admin hívhatja, és az admin saját jogaival ír (RLS).
// A filmek adatait a kliens küldi (élő Jellyfin-adat), így nem függ a cb_movies szinkrontól.
// Titkos változók: ANTHROPIC_API_KEY (kötelező), TMDB_API_KEY (opcionális).
import { createClient } from 'npm:@supabase/supabase-js@2';

const SCHEMA_VERSION = 5;

// Két fokozat: 'standard' = Sonnet minden filmre, 'precise' = Opus a bizonytalan (alacsony confidence) filmekre.
const TIERS: Record<string, { model: string; effort: string; batch: number }> = {
  standard: { model: 'claude-sonnet-5-5', effort: 'low', batch: 12 },
  precise: { model: 'claude-opus-5-5', effort: 'medium', batch: 8 },
};

const THEMES = [
  'food-cooking','restaurants-chefs','wine-drink','beer-brewing','travel-road-trip','holiday-vacation','romance','family',
  'coming-of-age','friendship','crime-mafia','heist','war','history','biography','politics','justice-courtroom',
  'music','musical','music-documentary','standup','dance','art-artists','film-about-film','sports','nature-wilderness',
  'sea-islands','mountains','city-life','small-town','rural-life','religion','death-grief','mental-health','addiction',
  'class-inequality','immigration','identity-lgbtq','women-empowerment','revenge','survival','time-travel','space',
  'dystopia','ai-robots','cyberpunk','supernatural','monsters','zombies','serial-killer','detective-mystery','spy',
  'conspiracy','disaster','apocalypse','superhero','animation-family','fairy-tale','satire-comedy','dark-comedy',
  'slow-cinema','noir','western','samurai-martial-arts','school','work-office','medical','science','technology',
  'prison','cult-classic','christmas',
];
const THEME_SET = new Set(THEMES);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

type Movie = {
  jellyfin_id: string; title: string; original_title?: string; year?: number;
  genres: string[]; tags: string[]; people: string[]; overview?: string; tmdb_id?: string;
};
type Tmdb = { countries: string[]; languages: string[]; keywords: string[]; overview_en: string | null; orig_lang: string | null };

function str(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}
function list(v: unknown, max: number, lower = false, len = 60): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const t = (lower ? x.toLowerCase() : x).trim().slice(0, len);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
function cleanMovie(v: Record<string, unknown>): Movie | null {
  const id = str(v?.jellyfin_id, 64);
  const title = str(v?.title, 300);
  if (!id || !title) return null;
  const year = typeof v.year === 'number' && v.year > 1850 && v.year < 2100 ? Math.round(v.year) : undefined;
  const tmdb = str(v.tmdb_id, 20);
  return {
    jellyfin_id: id, title, original_title: str(v.original_title, 300), year,
    genres: list(v.genres, 10), tags: list(v.tags, 15), people: list(v.people, 6, false, 120),
    overview: str(v.overview, 450), tmdb_id: tmdb && /^\d+$/.test(tmdb) ? tmdb : undefined,
  };
}

async function fetchTmdb(key: string, id: string): Promise<Tmdb | null> {
  try {
    const isToken = key.startsWith('eyJ');
    const url = `https://api.themoviedb.org/3/movie/${id}?append_to_response=keywords&language=en-US` +
      (isToken ? '' : `&api_key=${encodeURIComponent(key)}`);
    const r = await fetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const d = await r.json();
    const spoken = (d.spoken_languages ?? []) as { iso_639_1: string; english_name: string }[];
    const orig = typeof d.original_language === 'string' ? d.original_language : '';
    return {
      countries: (d.production_countries ?? []).map((c: { name: string }) => c.name).filter(Boolean),
      languages: spoken.map((l) => l.english_name).filter(Boolean),
      keywords: (d.keywords?.keywords ?? []).map((k: { name: string }) => k.name).filter(Boolean).slice(0, 25),
      overview_en: typeof d.overview === 'string' && d.overview ? d.overview.slice(0, 500) : null,
      orig_lang: spoken.find((l) => l.iso_639_1 === orig)?.english_name ?? null,
    };
  } catch {
    return null;
  }
}

async function callClaude(apiKey: string, model: string, effort: string, system: string, user: string) {
  const send = (withFallback: boolean) =>
    fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        // Ha a modell biztonsági okból elutasítaná a kérést, a szerver automatikusan másik modellel próbálja.
        ...(withFallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
      },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        output_config: { effort },
        ...(withFallback ? { fallbacks: 'default' } : {}),
        system,
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(140000),
    });
  let r = await send(true);
  if (r.status === 400) {
    const t = await r.text();
    // Ha a fallback-paraméter itt nem elérhető, nélküle próbáljuk újra.
    if (/fallback/i.test(t)) r = await send(false);
    else throw Object.assign(new Error('anthropic 400'), { status: 400, detail: t.slice(0, 300) });
  }
  if (!r.ok) throw Object.assign(new Error('anthropic ' + r.status), { status: r.status, detail: (await r.text()).slice(0, 300) });
  const d = await r.json();
  if (d.stop_reason === 'refusal') throw new Error('A modell elutasította a kérést.');
  return (d.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('\n');
}

// A modell néha több JSON-tömböt vagy magyarázó szöveget is ír. Kigyűjtjük az összes legfelső szintű
// tömböt/objektumot (idézőjeleken belül nem számolunk zárójelet), és ami értelmezhető, azt felhasználjuk.
function extractObjects(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const push = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(push);
    else if (v && typeof v === 'object' && 'id' in (v as Record<string, unknown>)) out.push(v as Record<string, unknown>);
  };
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { if (depth > 0) inStr = true; continue; }
    if (c === '[' || c === '{') { if (depth === 0) start = i; depth++; }
    else if ((c === ']' || c === '}') && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) {
        try { push(JSON.parse(text.slice(start, i + 1))); } catch { /* ezt a darabot kihagyjuk */ }
        start = -1;
      }
    }
  }
  return out;
}

const SYSTEM = `Filmek címkézője vagy egy kereső számára. Minden filmhez adj vissza címkéket. Csak érvényes JSON tömböt írj, semmi mást.
Mezők filmenként:
- id: a kapott id, változtatás nélkül
- set_in: azok az országok ANGOLUL (pl. "Italy", "United Kingdom", "United States"), ahol a cselekmény főként játszódik. Ez NEM a gyártó ország: egy amerikai film, ami Olaszországban játszódik, "Italy". Ha nem tudod megállapítani, üres tömb.
- places: a helyszínek angolul, max 6. MINDIG tedd bele a tartományt/országrészt/régiót is, ha ismert (pl. "Scotland", "Wales", "England", "Northern Ireland", "Sicily", "Tuscany", "Bavaria", "Catalonia", "Texas"), és mellé a konkrét városokat (pl. "Edinburgh", "Rome").
- produced_in: gyártó országok angolul. Ha kaptál TMDB-adatot, azt használd.
- spoken: a film fő beszélt nyelvei angolul (pl. "Italian"), csak amit ténylegesen a szereplők jelentős részben beszélnek.
- themes: 0-6 elem KIZÁRÓLAG ebből a listából: ${THEMES.join(', ')}.
  Útmutató: musical = zenés játékfilm, ahol a szereplők énekelnek; standup = stand-up comedy előadás/különkiadás; music-documentary = zenés dokumentumfilm, koncertfilm, turnéfilm, zenekar- vagy zenészportré; music = zene fontos téma egy játékfilmben; beer-brewing = sör, sörfőzés, sörfőzde; food-cooking csak akkor, ha az étel/főzés jelentős szerepet kap.
- confidence: 0-1, mennyire vagy biztos a set_in, places és themes mezőkben.
Ne találj ki semmit: ha bizonytalan vagy, hagyd üresen a mezőt és csökkentsd a confidence-t.`;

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
  const { data: adminRow } = await sb.from('admins').select('user_id').eq('user_id', u.user.id).maybeSingle();
  if (!adminRow) return json(403, { error: 'forbidden', message: 'Ehhez admin jogosultság kell.' });

  let body: { movies?: unknown; tier?: string } = {};
  try { body = await req.json(); } catch { /* üres */ }
  const tier = TIERS[body.tier ?? 'standard'] ?? TIERS.standard;
  const todo = (Array.isArray(body.movies) ? body.movies : []).slice(0, tier.batch)
    .map((m) => cleanMovie(m as Record<string, unknown>)).filter((m): m is Movie => m !== null);
  if (!todo.length) return json(400, { error: 'bad_request', message: 'Nincs címkézendő film a kérésben.' });

  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
  if (!anthropicKey) return json(412, { error: 'config', message: 'Hiányzik az ANTHROPIC_API_KEY titkos változó.' });
  const tmdbKey = Deno.env.get('TMDB_API_KEY') ?? '';

  try {
    const tmdbMap = new Map<string, Tmdb | null>();
    if (tmdbKey) {
      await Promise.all(todo.map(async (m) => { if (m.tmdb_id) tmdbMap.set(m.jellyfin_id, await fetchTmdb(tmdbKey, m.tmdb_id)); }));
    }
    const payload = todo.map((m) => {
      const t = tmdbMap.get(m.jellyfin_id);
      return {
        id: m.jellyfin_id, title: m.title, original_title: m.original_title, year: m.year, genres: m.genres,
        jellyfin_tags: m.tags, people: m.people, overview_hu: m.overview, overview_en: t?.overview_en ?? undefined,
        tmdb: t ? { production_countries: t.countries, original_language: t.orig_lang ?? undefined, spoken_languages: t.languages, keywords: t.keywords } : undefined,
      };
    });

    const text = await callClaude(anthropicKey, tier.model, tier.effort, SYSTEM, JSON.stringify(payload));
    const parsed = extractObjects(text);
    if (!parsed.length) throw new Error('A modell válaszából nem sikerült címkéket kiolvasni.');
    const ids = new Set(todo.map((x) => x.jellyfin_id));
    const rows = [];
    for (const p of parsed) {
      const id = typeof p.id === 'string' ? p.id : '';
      if (!ids.has(id)) continue;
      ids.delete(id);
      const t = tmdbMap.get(id);
      rows.push({
        jellyfin_id: id,
        set_in: list(p.set_in, 6), places: list(p.places, 6),
        produced_in: t?.countries.length ? t.countries.slice(0, 8) : list(p.produced_in, 8),
        spoken: list(p.spoken, 6), orig_lang: t?.orig_lang ?? null,
        themes: list(p.themes, 8, true).filter((x) => THEME_SET.has(x)),
        keywords: (t?.keywords ?? []).map((k) => k.toLowerCase()),
        confidence: typeof p.confidence === 'number' ? Math.min(1, Math.max(0, p.confidence)) : null,
        schema_version: SCHEMA_VERSION, manual_override: false, tagged_at: new Date().toISOString(), tag_model: tier.model,
      });
    }
    if (!rows.length) throw new Error('A modell válasza nem tartalmazott érvényes címkéket.');
    const { error: upErr } = await sb.from('cb_movie_tags').upsert(rows, { onConflict: 'jellyfin_id' });
    if (upErr) throw upErr;
    return json(200, {
      ok: true, tagged_now: rows.length, missed: [...ids], schema_version: SCHEMA_VERSION, used_tmdb: Boolean(tmdbKey), model: tier.model,
      results: rows.map((r) => ({ id: r.jellyfin_id, confidence: r.confidence })),
    });
  } catch (e) {
    const status = (e as { status?: number })?.status;
    const detail = String((e as { detail?: string })?.detail ?? (e as Error)?.message ?? e).slice(0, 300);
    console.error('tag error', status, detail);
    if (/credit balance/i.test(detail)) return json(503, { error: 'llm_credit', message: 'Elfogyott az Anthropic-egyenleg.' });
    if (status === 401 || status === 403) return json(503, { error: 'llm_auth', message: 'Az Anthropic-kulccsal baj van.' });
    if (status === 429 || status === 529) return json(503, { error: 'llm_busy', message: 'Az AI most túlterhelt, próbáld újra.' });
    return json(500, { error: 'server', message: 'A címkézés közben hiba történt: ' + detail });
  }
});
