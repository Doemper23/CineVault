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
    out.push({ rank: out.length + 1, title });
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
    for (const { rank, title: raw } of s.items) {
      const title = clean(raw);
      const k = keyOf(title);
      if (!k || once.has(k)) continue;
      once.add(k);
      const f = films.get(k) || { title, score: 0, sources: {} };
      f.score += Math.max(0, 101 - rank) * (s.weight / total[s.country]) * (COUNTRY_WEIGHT[s.country] / used);
      f.sources[s.name] = rank;
      films.set(k, f);
    }
  }
  return [...films.values()].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit)
    .map((f, i) => ({ rank: i + 1, ...f, score: Math.round(f.score * 10) / 10 }));
}

// A TMDb-találatok közül a legjobb: pontos cím előnyben, az évtől legfeljebb 2 évre.
export function pickTmdb(results, title, year) {
  const t = norm(title);
  const fits = (results || []).filter((r) => {
    const y = Number(String(r.release_date || '').slice(0, 4));
    return !y || Math.abs(y - year) <= 2;
  });
  const exact = fits.filter((r) => norm(r.title) === t || norm(r.original_title) === t);
  // shortcut: azonos című filmeknél a népszerűbb nyer; ha téveszt, a tmdb_id kézzel javítható
  return (exact.length ? exact : fits).sort((a, b) => (exact.length ? (b.popularity || 0) - (a.popularity || 0) : 0))[0] || null;
}
