// Toplista: forrásoldalak értelmezése és pontozás. Tiszta függvények, Node-ban is futnak (toplist.test.mjs).

export const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|a|an) (?=\S)/, '');

// Országonkénti súly: az összpontszám az országátlagok súlyozott átlaga.
export const COUNTRY_WEIGHT = { US: 40, UK: 25, FR: 12, IT: 12, HU: 6, SCO: 5 };

// A yearendlists.com kiadói, amelyeket az automatikus összeállítás használ (a cím eleje szerint).
export const PUBLISHERS = [
  { slug: /^(sight-sound|sight-and-sound)-/, name: 'Sight and Sound', country: 'UK', weight: 3 },
  { slug: /^guardian-/, name: 'The Guardian', country: 'UK', weight: 1 },
  { slug: /^bbc(-culture)?-/, name: 'BBC Culture', country: 'UK', weight: 1 },
  { slug: /^little-white-lies-/, name: 'Little White Lies', country: 'UK', weight: 1 },
  { slug: /^time-out-/, name: 'Time Out', country: 'UK', weight: 1 },
  { slug: /^indiewire-/, name: 'IndieWire', country: 'US', weight: 2 },
  { slug: /^slant/, name: 'Slant', country: 'US', weight: 1 },
  { slug: /^film-comment-/, name: 'Film Comment', country: 'US', weight: 1 },
  { slug: /^reverse-shot-/, name: 'Reverse Shot', country: 'US', weight: 1 },
  { slug: /^village-voice-/, name: 'Village Voice', country: 'US', weight: 1 },
  { slug: /^paste-/, name: 'Paste', country: 'US', weight: 1 },
  { slug: /^in-review-online-/, name: 'In Review Online', country: 'US', weight: 1 },
  { slug: /^empire-/, name: 'Empire', country: 'UK', weight: 1 },
  { slug: /^mark-kermode-/, name: 'Mark Kermode', country: 'UK', weight: 1 },
  { slug: /^cahiers-du-cinema-/, name: 'Cahiers du Cinéma', country: 'FR', weight: 1 },
  { slug: /^les-inrocks-/, name: 'Les Inrockuptibles', country: 'FR', weight: 1 },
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

// sources: [{ name, country, weight, items: [{ rank, title }] }] -> pont szerint csökkenő lista.
export function rankFilms(sources, limit = 100) {
  const total = {};
  for (const s of sources) total[s.country] = (total[s.country] || 0) + s.weight;
  const used = Object.keys(total).reduce((a, c) => a + (COUNTRY_WEIGHT[c] || 0), 0);
  const films = new Map();
  // Ugyanaz a film alcímmel és anélkül, vagy évszámmal a cím végén: „X (2025)”, „X: Alcím” és „X” egy tétel.
  const clean = (t) => t.replace(/\s*\((?:19|20)\d\d\)$/, '');
  const all = new Set(sources.flatMap((s) => s.items.map((i) => norm(clean(i.title)))));
  const keyOf = (t) => { const short = norm(t.split(':')[0]); return t.includes(':') && all.has(short) ? short : norm(t); };
  for (const s of sources) {
    const once = new Set();
    for (const { rank, title: raw, director } of s.items) {
      const title = clean(raw);
      const k = keyOf(title);
      if (!k || once.has(k)) continue;
      once.add(k);
      const f = films.get(k) || { title, score: 0, sources: {} };
      f.score += Math.max(0, 101 - rank) * (s.weight / total[s.country]) * (COUNTRY_WEIGHT[s.country] / used);
      if (director) f.director ||= director;
      f.sources[s.name] = rank;
      films.set(k, f);
    }
  }
  return [...films.values()].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit)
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

// Lezárás: az eltérő címen kétszer szereplő filmek összevonása TMDb-azonosító szerint, a más évben már szereplők (taken) nélkül, 100-ig.
export function finishList(films, taken = new Set(), limit = 100) {
  const out = new Map();
  for (const f of films) {
    if (f.tmdb_id && taken.has(f.tmdb_id)) continue;
    const k = f.tmdb_id || `x${f.rank}`;
    const p = out.get(k);
    out.set(k, p ? { ...p, score: Math.round((p.score + f.score) * 10) / 10, sources: { ...f.sources, ...p.sources } } : f);
  }
  return [...out.values()].sort((a, b) => b.score - a.score || a.rank - b.rank).slice(0, limit).map((f, i) => ({ ...f, rank: i + 1 }));
}
