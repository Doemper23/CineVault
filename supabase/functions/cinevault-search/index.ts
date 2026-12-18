// CineVault okoskereső – a szabad szöveget szerkezetes szűrővé fordítja (a filmeket nem látja). Belépés kell hozzá.
import { createClient } from 'npm:@supabase/supabase-js@2';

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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

const SYSTEM = `A felhasználó egy filmkönyvtárban keres. A kérését a set_filters eszközzel add vissza szerkezetes szűrőként. Országokat, régiókat és nyelveket MINDIG angolul add meg (pl. "Italy", "Scotland", "Italian").
Két szabály az ország/nyelv értelmezéséhez, szigorúan:
1. HELYSZÍN: ha a kérésben ország, országrész, régió vagy város NEVE szerepel (pl. "Olaszország", "Skócia", "Magyarország", "Toszkána", "Róma", "Olaszországban játszódó"), az a cselekmény helyszíne.
   - Szuverén ország => set_in (pl. Olaszország => set_in ["Italy"]).
   - Országrész, régió, város => places (pl. Skócia => places ["Scotland"]; Toszkána => places ["Tuscany"]; Róma => places ["Rome"]). Ilyenkor set_in-t NE töltsd ki.
2. KÉSZÍTŐK ÉS NYELV: ha a kérés nemzetiségi melléknév + film/mozi (pl. "magyar film", "olasz filmek", "skót film", "svéd mozi"), az a film származása => cinema: [{country, language}], ahol country a gyártó szuverén ország, language a nemzeti nyelv.
   - pl. magyar film => {country:"Hungary", language:"Hungarian"}; olasz film => {country:"Italy", language:"Italian"}; svéd film => {country:"Sweden", language:"Swedish"}.
   - Országrésznél a szuverén országot és a beszélt nyelvet add: skót film => {country:"United Kingdom", language:"English"}, és tedd a places-be is: ["Scotland"].
   - "olasz gyártású" => csak produced_in ["Italy"]; "olaszul beszélő", "olasz nyelvű" => csak spoken ["Italian"].
Ha az értelmezés valóban kétes, válaszd a legvalószínűbbet, és írd le a note mezőben egy mondatban magyarul.
Témák: a themes mezőbe CSAK ebből a listából tegy elemeket, a kéréshez legjobban illőket: ${THEMES.join(', ')}.
Rokon szavak: gasztro/étel/főzés/szakács => food-cooking, restaurants-chefs; sör/sörfőzés => beer-brewing; musical/zenés film => musical; stand-up/humorista est => standup; zenei doksi/koncertfilm/turnéfilm/zenekar => music-documentary; zene => music és music-documentary.
Műfajok (genres) magyar nevével: Dráma, Vígjáték, Sci-Fi, Thriller, Akció, Krimi, Romantikus, Dokumentum, Animáció, Horror, Musical, Stand-up, Zene. A "bűnügyi" is Krimi.
A gépelt év, értékelés (IMDb/közönségi pont), látott/nem látott ("meg nem nézett" => unwatched) feltételek is menjenek a megfelelő mezőbe. Ami nem illik sehova (pl. rendező vagy színész neve, konkrét cím), az a text_terms-be kerüljön.
A title mező: rövid magyar listanév.`;

const TOOL = {
  name: 'set_filters',
  description: 'A keresés szerkezetes szűrői. Csak azokat a mezőket töltsd ki, amelyeket a kérés ténylegesen érint.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      set_in: { type: 'array', items: { type: 'string' } },
      produced_in: { type: 'array', items: { type: 'string' } },
      spoken: { type: 'array', items: { type: 'string' } },
      cinema: { type: 'array', items: { type: 'object', properties: { country: { type: 'string' }, language: { type: 'string' } } } },
      places: { type: 'array', items: { type: 'string' } },
      themes: { type: 'array', items: { type: 'string' } },
      genres: { type: 'array', items: { type: 'string' } },
      year_min: { type: 'integer' },
      year_max: { type: 'integer' },
      min_rating: { type: 'number' },
      watched: { type: 'string', enum: ['any', 'unwatched', 'watched'] },
      text_terms: { type: 'array', items: { type: 'string' } },
      note: { type: 'string' },
    },
    required: ['title'],
  },
};

function strs(v: unknown, max = 8): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 60)).filter(Boolean).slice(0, max) : [];
}
function num(v: unknown, lo: number, hi: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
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

  let query = '';
  try { query = String((await req.json())?.query ?? '').trim().slice(0, 400); } catch { /* */ }
  if (!query) return json(400, { error: 'bad_request', message: 'Hiányzó keresés.' });

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
  if (!apiKey) return json(412, { error: 'config', message: 'Hiányzik az ANTHROPIC_API_KEY.' });
  const { data: settings } = await sb.from('cb_settings').select('model').eq('id', 1).maybeSingle();
  const model = settings?.model ?? 'claude-haiku-5-5';

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model, max_tokens: 700, system: SYSTEM, tools: [TOOL], tool_choice: { type: 'tool', name: 'set_filters' },
        messages: [{ role: 'user', content: query }],
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      console.error('search llm', r.status, detail);
      if (/credit balance/i.test(detail)) return json(503, { error: 'llm_credit', message: 'Elfogyott az Anthropic API-egyenleg (console.anthropic.com → Plans & Billing).' });
      if (r.status === 401 || r.status === 403) return json(503, { error: 'llm_auth', message: 'Az Anthropic-kulccsal baj van.' });
      if (r.status === 429 || r.status === 529) return json(503, { error: 'llm_busy', message: 'Az AI most túlterhelt, próbáld újra.' });
      return json(502, { error: 'llm', message: 'Az AI most nem elérhető.' });
    }
    const d = await r.json();
    const block = (d.content ?? []).find((b: { type: string }) => b.type === 'tool_use');
    const a = (block?.input ?? {}) as Record<string, unknown>;
    const themeSet = new Set(THEMES);
    const cinema = Array.isArray(a.cinema)
      ? a.cinema.map((c: Record<string, unknown>) => ({ country: typeof c?.country === 'string' ? c.country : '', language: typeof c?.language === 'string' ? c.language : '' })).filter((c) => c.country || c.language).slice(0, 4)
      : [];
    return json(200, {
      filters: {
        title: typeof a.title === 'string' ? a.title.slice(0, 80) : query,
        set_in: strs(a.set_in), produced_in: strs(a.produced_in), spoken: strs(a.spoken), cinema,
        places: strs(a.places, 4), themes: strs(a.themes, 8).filter((t) => themeSet.has(t)), genres: strs(a.genres, 6),
        year_min: num(a.year_min, 1850, 2100), year_max: num(a.year_max, 1850, 2100), min_rating: num(a.min_rating, 0, 10),
        watched: a.watched === 'unwatched' || a.watched === 'watched' ? a.watched : 'any',
        text_terms: strs(a.text_terms, 6), note: typeof a.note === 'string' ? a.note.slice(0, 300) : '',
      },
    });
  } catch (e) {
    console.error('search error', String((e as Error)?.message ?? e).slice(0, 200));
    return json(500, { error: 'server', message: 'A keresés közben hiba történt.' });
  }
});
