// Toplista: forrásoldalak értelmezése és pontozás. Tiszta függvények, Node-ban is futnak (toplist.test.mjs).

export const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|a|an) (?=\S)/, '');

// Térségenkénti súly: az angolszász szaklapok vezetnek, az európaiak a földrész filmjeinek adnak helyet.
export const REGION_WEIGHT = { US: 45, UK: 30, CA: 10, EU: 15 };

// A yearendlists.com kiadói, amelyeket az automatikus összeállítás használ (a cím eleje szerint), fontossági sorrendben.
export const PUBLISHERS = [
  { slug: /^sight-(and-)?sound-/, name: 'Sight and Sound', country: 'UK', weight: 3 },
  { slug: /^indiewire-(poll|survey)/, name: 'IndieWire-szavazás', country: 'US', weight: 2 },
  { slug: /^guardian-/, name: 'The Guardian', country: 'UK', weight: 2 },
  { slug: /^cahiers/, name: 'Cahiers du Cinéma', country: 'EU', weight: 2 },
  { slug: /^empire-/, name: 'Empire', country: 'UK', weight: 2 },
  { slug: /^(globe-and-mail|barry-hertz)/, name: 'The Globe and Mail', country: 'CA', weight: 2 },
  { slug: /^film-comment-(poll|best|50|20|top)/, name: 'Film Comment', country: 'US', weight: 1 },
  { slug: /^slant-/, name: 'Slant', country: 'US', weight: 1 },
  { slug: /^(the-)?a-v-club/, name: 'The A.V. Club', country: 'US', weight: 1 },
  { slug: /^bbc(-culture)?-/, name: 'BBC Culture', country: 'UK', weight: 1 },
  { slug: /^little-white-lies/, name: 'Little White Lies', country: 'UK', weight: 1 },
  { slug: /^adam-nayman/, name: 'Adam Nayman (Toronto)', country: 'CA', weight: 1 },
  { slug: /^les-inrocks/, name: 'Les Inrockuptibles', country: 'EU', weight: 1 },
  { slug: /^la-internacional/, name: 'La Internacional Cinéfila', country: 'EU', weight: 1 },
  { slug: /^afi-awards/, name: 'AFI', country: 'US', weight: 1, unranked: true },
  { slug: /^rogerebert-com/, name: 'RogerEbert.com', country: 'US', weight: 1 },
  { slug: /^mark-kermode/, name: 'Mark Kermode', country: 'UK', weight: 1 },
  { slug: /^(clarisse-loughrey|independent-)/, name: 'The Independent', country: 'UK', weight: 1 },
  { slug: /^(robbie-collin|tim-robey|telegraph)/, name: 'The Telegraph', country: 'UK', weight: 1 },
  { slug: /^(wendy-ide|observer-)/, name: 'The Observer', country: 'UK', weight: 1 },
  { slug: /^justine-smith/, name: 'Justine Smith (Montréal)', country: 'CA', weight: 1 },
  { slug: /^cinema-scope/, name: 'Cinema Scope', country: 'CA', weight: 1 },
  { slug: /^film-stage/, name: 'The Film Stage', country: 'US', weight: 1 },
  { slug: /^(the-)?playlist-/, name: 'The Playlist', country: 'US', weight: 1 },
  { slug: /^paste-/, name: 'Paste', country: 'US', weight: 1 },
  { slug: /^time-out/, name: 'Time Out', country: 'UK', weight: 1 },
  { slug: /^(the-)?skinny/, name: 'The Skinny', country: 'UK', weight: 1 },
  { slug: /^economist/, name: 'The Economist', country: 'UK', weight: 1, unranked: true },
  { slug: /^consequence/, name: 'Consequence', country: 'US', weight: 1 },
  { slug: /^reverse-shot/, name: 'Reverse Shot', country: 'US', weight: 0.5 },
  { slug: /^in-review-online/, name: 'In Review Online', country: 'US', weight: 0.5 },
];

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', hellip: '…', eacute: 'é' };
export const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&(\w+);/g, (m, n) => ENTITIES[n] ?? m).replace(/\s+/g, ' ').trim();

// CriticsTop10 „Full List”: Rank | Film | Lists | #1 | …
export function parseCriticsTop10(html) {
  const out = [];
  for (const [, tr] of String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const c = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => plain(m[1]));
    if (c.length >= 3 && /^\d{1,3}\.?$/.test(c[0]) && c[1] && /^\d+$/.test(c[2])) out.push({ rank: parseInt(c[0], 10), title: c[1], lists: Number(c[2]) });
  }
  return out;
}

export function parseListLinks(html, year) {
  const re = new RegExp(`/${year}/([a-z0-9-]+)`, 'g');
  return [...new Set([...String(html).matchAll(re)].map((m) => m[1]))];
}

// yearendlists.com listaoldal: a művek sorrendje a /visuals/ hivatkozásokból; a „Trending” blokk már nem a lista része.
export function parseYearEndList(html) {
  const body = String(html).split(/Trending (?:Works|Lists)/i)[0];
  const seen = new Set();
  const out = [];
  for (const [, id, inner] of body.matchAll(/<a[^>]+href="[^"]*\/visuals\/([^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    // A hivatkozásban a rendező neve is benne van; csak a cím kell.
    const title = plain(inner.match(/class="entry-title"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? inner);
    if (!title || seen.has(id)) continue;
    seen.add(id);
    out.push({ rank: out.length + 1, title, director: plain(inner.match(/class="book-author"[^>]*>([\s\S]*?)<\/div>/)?.[1]) });
  }
  return out;
}

// Egy lista pontja 0 és 1 között: az első hely 1, a 13. fél pont. A CriticsTop10-nél az számít, hány kritikus
// listáján szerepel a film; a betűrendes listák minden filmje a lista közepének megfelelő pontot kapja.
function points(s) {
  const top = Math.max(...s.items.map((i) => i.lists || 0));
  return ({ rank, lists }) => (top ? (lists / top) ** 0.7 : 1 / (1 + (s.unranked ? s.items.length / 2 : rank - 1) / 12));
}

// sources: [{ name, country, weight, unranked?, items: [{ rank, title, lists? }] }] -> pont szerint csökkenő lista.
// Egyetlen szaklap említése kevés: a CriticsTop10 vagy két egymástól független lista kell.
export function rankFilms(sources, limit = 100) {
  const total = {};
  for (const s of sources) total[s.country] = (total[s.country] || 0) + s.weight;
  const used = Object.keys(total).reduce((a, c) => a + (REGION_WEIGHT[c] || 0), 0);
  const films = new Map();
  // Ugyanaz a film alcímmel és anélkül, vagy évszámmal a cím végén: „X (2025)”, „X: Alcím” és „X” egy tétel.
  const clean = (t) => t.replace(/\s*\((?:19|20)\d\d\)$/, '');
  const all = new Set(sources.flatMap((s) => s.items.map((i) => norm(clean(i.title)))));
  const keyOf = (t) => { const short = norm(t.split(':')[0]); return t.includes(':') && all.has(short) ? short : norm(t); };
  for (const s of sources) {
    const once = new Set();
    const pts = points(s);
    for (const item of s.items) {
      const title = clean(item.title);
      const k = keyOf(title);
      if (!k || once.has(k)) continue;
      once.add(k);
      const f = films.get(k) || { title, score: 0, sources: {} };
      f.score += 100 * pts(item) * (s.weight / total[s.country]) * (REGION_WEIGHT[s.country] / used);
      if (item.director) f.director ||= item.director;
      if (item.lists) f.lists = item.lists;
      f.sources[s.name] = item.rank;
      films.set(k, f);
    }
  }
  return [...films.values()].filter((f) => f.lists || Object.keys(f.sources).length > 1)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit)
    .map((f, i) => ({ rank: i + 1, ...f, score: Math.round(f.score * 10) / 10 }));
}

// TMDb-jelöltek sorrendben: pontos cím, az évhez legközelebbi, népszerűbb.
export function tmdbCandidates(results, title, year) {
  const t = norm(title);
  const key = (r) => {
    const y = Number(String(r.release_date || '').slice(0, 4));
    return [norm(r.title) === t || norm(r.original_title) === t ? 0 : 1, y ? Math.max(0, Math.abs(y - year) - 1) : 99, -(r.popularity || 0)];
  };
  return [...new Map((results || []).map((r) => [r.id, r])).values()].map((r) => ({ id: r.id, k: key(r) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])
    .map(({ id, k }) => ({ id, exact: k[0] === 0, near: k[1] <= 1 }));
}

// Ugyanaz a rendező? A nevek átírása eltérhet (Jia Zhang-ke / Jia Zhangke), ezért egy közös névrész elég.
export function sameDirector(hint, names) {
  const parts = (s) => norm(s).split(' ').filter((w) => w.length > 2);
  const h = new Set(parts(hint));
  return (names || []).some((n) => parts(n).some((w) => h.has(w)));
}

const EUROPE = new Set('FR DE IT ES PT BE NL AT CH DK SE NO FI IS PL CZ SK HU RO BG GR RS HR SI BA MK ME AL UA LT LV EE LU IE MT CY GE XK MD'.split(' '));
const MIN_EUROPEAN = 20;

// Lista a filmhez? A régi film (újrabemutató), a rövidfilm és a kevés listán szereplő, gyengén értékelt film nem.
// shortcut: a TMDb-értékelés áll az IMDb helyett, mert azt a függvény már lekérte; ha eltérnek, az IMDb adatfájlja kell.
const eligible = (f, year) => !(Number(String(f.release || '9999').slice(0, 4)) <= year - 3) && !(f.runtime && f.runtime < 45)
  && !(f.tmdb_votes >= 300 && f.tmdb_rating < 6 && Object.keys(f.sources || {}).length < 5);

// Lezárás: az eltérő címen kétszer szereplő filmek összevonása TMDb-azonosító szerint, a más évben már szereplők (taken)
// és a listára nem valók nélkül, 100-ig. Ha van rá elég jelölt, legalább 20 európai film marad benne.
export function finishList(films, taken = new Set(), limit = 100, year = 0) {
  const out = new Map();
  for (const f of films) {
    if ((f.tmdb_id && taken.has(f.tmdb_id)) || !eligible(f, year)) continue;
    const k = f.tmdb_id || `x${f.rank}`;
    const p = out.get(k);
    out.set(k, p ? { ...f, ...p, score: Math.round((p.score + f.score) * 10) / 10, sources: { ...f.sources, ...p.sources } } : f);
  }
  const all = [...out.values()].sort((a, b) => b.score - a.score || a.rank - b.rank);
  const keep = new Set(all.filter((f) => EUROPE.has(f.origin)).slice(0, Math.min(MIN_EUROPEAN, limit)));
  for (const f of all) if (keep.size < limit) keep.add(f);
  return all.filter((f) => keep.has(f)).map((f, i) => ({ ...f, rank: i + 1 }));
}
