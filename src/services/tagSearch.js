import { supabase } from './supabaseClient';
import { BASIC_GENRES } from '../data/demoLibrary';

// Az Edge Function SCHEMA_VERSION értékével egyezzen; ennél régebbi címkék újracímkézésre kerülnek.
export const TAG_SCHEMA_VERSION = 5;
const PRECISE_MODEL = 'claude-opus-5-5';
const LOW_CONFIDENCE = 0.6;

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Belépési hiba: ' + error.message);
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function loadTags() {
  // A Supabase egy lekérdezésben legfeljebb 1000 sort ad, ezért lapozunk.
  const PAGE = 1000;
  const rows = [];
  for (let from = 0; from < 20000; from += PAGE) {
    const { data, error } = await supabase
      .from('cb_movie_tags')
      .select('jellyfin_id,set_in,places,produced_in,spoken,orig_lang,themes,keywords,confidence,schema_version,manual_override,tag_model')
      .order('jellyfin_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('A címkék betöltése nem sikerült: ' + error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return new Map(rows.map((t) => [t.jellyfin_id, t]));
}

export async function invoke(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try {
      const j = await error.context?.json?.();
      if (j?.message) msg = j.message;
    } catch {
      /* marad az eredeti */
    }
    throw new Error(msg);
  }
  return data;
}

export async function parseQuery(query) {
  const data = await invoke('cinevault-search', { query });
  return data.filters;
}

// Kézi szinkron: a Dömetéka élő Jellyfin-adataiból címkézi a hiányzó vagy elavult filmeket.
export function moviesNeedingTags(movies, tagMap) {
  return movies.filter((m) => {
    const t = tagMap.get(m.id);
    return !t || (t.schema_version < TAG_SCHEMA_VERSION && !t.manual_override);
  });
}

function toPayload(m) {
  return {
    jellyfin_id: m.id,
    title: m.name,
    original_title: m.originalTitle !== m.name ? m.originalTitle : undefined,
    year: m.year || undefined,
    genres: m.genres,
    tags: m.tags,
    people: [m.director, ...(m.actors || []).slice(0, 5)].filter((x) => x && x !== 'Ismeretlen rendező'),
    overview: m.hasOverview ? m.overview : undefined,
    tmdb_id: m.tmdbId || undefined,
  };
}

// Két fázis: 1) Sonnet minden új/elavult filmre; 2) Opus azokra, amelyeknél a Sonnet bizonytalan volt.
export async function runSync({ movies, tagMap, limit = null, onProgress }) {
  const todoAll = moviesNeedingTags(movies, tagMap);
  const todo = limit ? todoAll.slice(0, limit) : todoAll;
  let tagged = 0;
  let usedTmdb = null;
  const lowConf = new Set(
    movies
      .filter((m) => {
        const t = tagMap.get(m.id);
        return t && t.schema_version >= TAG_SCHEMA_VERSION && t.tag_model !== PRECISE_MODEL && !t.manual_override && (t.confidence ?? 0) < LOW_CONFIDENCE;
      })
      .map((m) => m.id)
  );

  let failed = 0;
  // Egy-egy hibás adag nem állítja le az egészet: kihagyjuk, a következő frissítés újra megpróbálja.
  const call = async (tier, batch) => {
    try {
      return await invoke('cinevault-tag', { tier, movies: batch.map(toPayload) });
    } catch (err) {
      if (/egyenleg|kulcs|belépés|admin/i.test(err.message)) throw err;
      failed += batch.length;
      return null;
    }
  };
  for (let i = 0; i < todo.length; i += 12) {
    const res = await call('standard', todo.slice(i, i + 12));
    if (res) {
      tagged += res.tagged_now;
      usedTmdb = res.used_tmdb;
      for (const r of res.results || []) if ((r.confidence ?? 0) < LOW_CONFIDENCE) lowConf.add(r.id);
    }
    onProgress?.(`Címkézés: ${tagged} / ${todo.length}${failed ? ` (${failed} kihagyva)` : ''}`);
  }

  const byId = new Map(movies.map((m) => [m.id, m]));
  const refine = [...lowConf].map((id) => byId.get(id)).filter(Boolean);
  let refined = 0;
  for (let i = 0; i < refine.length; i += 8) {
    const res = await call('precise', refine.slice(i, i + 8));
    if (res) refined += res.tagged_now;
    onProgress?.(`Pontosítás (Opus): ${refined} / ${refine.length}`);
  }

  return { tagged, refined, failed, attempted: todo.length + refine.length, remaining: todoAll.length - tagged, usedTmdb };
}

// Országnevek egységesítése (a TMDB és a modell eltérő alakokat használ).
const COUNTRY_ALIASES = {
  'united states of america': 'united states',
  usa: 'united states',
  us: 'united states',
  america: 'united states',
  uk: 'united kingdom',
  'great britain': 'united kingdom',
  'hong kong sar china': 'hong kong',
  'south korea': 'korea',
  'republic of korea': 'korea',
  czechia: 'czech republic',
  'russian federation': 'russia',
  'soviet union': 'russia',
  'west germany': 'germany',
  'east germany': 'germany',
};
const canon = (v) => {
  const k = String(v).trim().toLowerCase();
  return COUNTRY_ALIASES[k] || k;
};
const eq = (a, b) => canon(a) === canon(b);

const HU_NAMES = {
  italy: 'Olaszország', italian: 'olasz', france: 'Franciaország', french: 'francia', germany: 'Németország',
  german: 'német', sweden: 'Svédország', swedish: 'svéd', norway: 'Norvégia', norwegian: 'norvég', denmark: 'Dánia',
  danish: 'dán', finland: 'Finnország', finnish: 'finn', iceland: 'Izland', icelandic: 'izlandi', spain: 'Spanyolország',
  spanish: 'spanyol', 'united states': 'USA', english: 'angol', 'united kingdom': 'Egyesült Királyság',
  scotland: 'Skócia', wales: 'Wales', england: 'Anglia', 'northern ireland': 'Észak-Írország',
  hungary: 'Magyarország', hungarian: 'magyar', japan: 'Japán', japanese: 'japán', korea: 'Dél-Korea', korean: 'koreai',
  china: 'Kína', chinese: 'kínai', 'hong kong': 'Hongkong', cantonese: 'kantoni', russia: 'Oroszország', russian: 'orosz',
  poland: 'Lengyelország', polish: 'lengyel', 'czech republic': 'Csehország', czech: 'cseh', iran: 'Irán', persian: 'perzsa',
  mexico: 'Mexikó', brazil: 'Brazília', portuguese: 'portugál', belgium: 'Belgium', netherlands: 'Hollandia', dutch: 'holland',
  austria: 'Ausztria', ireland: 'Írország', canada: 'Kanada', australia: 'Ausztrália', india: 'India', hindi: 'hindi',
  turkey: 'Törökország', turkish: 'török', greece: 'Görögország', greek: 'görög', romania: 'Románia', romanian: 'román',
};
const huName = (v) => HU_NAMES[canon(v)] || v;
const hasAny = (arr, wants) => wants.some((w) => arr.some((x) => eq(x, w)));

// Szűrés a tárolt címkék alapján. Címke nélküli film a címke-alapú szűrőknél nem találat.
export function searchWithTags(filters, movies, tagMap) {
  const f = filters;
  const tagBased =
    f.set_in.length || f.produced_in.length || f.spoken.length || f.cinema.length || f.places.length || f.themes.length;
  const picks = [];
  let untagged = 0;
  const hasAnyFilter =
    tagBased || f.genres.length || f.text_terms.length || f.year_min || f.year_max || f.min_rating || f.watched !== 'any';
  // Ha az értelmezés egyetlen szűrőt sem adott, ne adjuk vissza a teljes könyvtárat „találatként”.
  if (!hasAnyFilter) return { picks: [], untagged: 0, empty: true };
  // A kért műfajokat a Dömetéka alapzsánereire képezzük le (pl. Krimi = Crime/Bűnügyi).
  const genreDefs = f.genres
    .map((g) => {
      const k = g.toLowerCase();
      return (
        BASIC_GENRES.find(
          (d) => d.id !== 'all' && (d.label.toLowerCase() === k || d.match.some((x) => x.toLowerCase() === k))
        ) || { match: [g] }
      );
    });

  for (const movie of movies) {
    if (f.watched === 'unwatched' && movie.played) continue;
    if (f.watched === 'watched' && !movie.played) continue;
    if (f.min_rating && movie.communityRating < f.min_rating) continue;
    if (f.year_min && movie.year < f.year_min) continue;
    if (f.year_max && movie.year > f.year_max) continue;
    if (genreDefs.length) {
      const t0 = tagMap.get(movie.id);
      const ok = genreDefs.some(
        (g) =>
          movie.genres.some((mg) => g.match.some((x) => mg.toLowerCase().includes(x.toLowerCase()))) ||
          (g.themes && t0 && g.themes.some((th) => t0.themes.includes(th))) ||
          (g.tags && movie.tags.some((x) => g.tags.includes(x.toLowerCase())))
      );
      if (!ok) continue;
    }

    const t = tagMap.get(movie.id);
    const reasons = [];
    let score = 0;

    if (tagBased) {
      if (!t) {
        untagged += 1;
        continue;
      }
      // Nyelv: elsősorban a film eredeti nyelve. A Jellyfin-hangsávot csak akkor nézzük, ha az eredeti nyelv
      // ismeretlen, mert a szinkronsávok (pl. magyar) különben hamis találatot adnának.
      const langs = t.orig_lang ? [t.orig_lang] : [...t.spoken, ...(movie.audioLanguages || [])];
      if (f.set_in.length) {
        if (!hasAny([...t.set_in, ...t.places], f.set_in)) continue;
        reasons.push(`Játszódik: ${f.set_in.map(huName).join(', ')}`);
        score += 5;
      }
      if (f.places.length) {
        if (!hasAny([...t.places, ...t.set_in], f.places)) continue;
        reasons.push(`Helyszín: ${f.places.join(', ')}`);
        score += 3;
      }
      if (f.produced_in.length) {
        if (!hasAny(t.produced_in, f.produced_in)) continue;
        reasons.push(
          t.produced_in.length > 1
            ? `Koprodukció: ${t.produced_in.map(huName).join(', ')}`
            : `Gyártás: ${t.produced_in.map(huName).join(', ')}`
        );
        // Az egyedüli gyártó ország előrébb kerül, mint a sokországos koprodukció.
        score += t.produced_in.length === 1 ? 6 : 3;
      }
      if (f.spoken.length) {
        if (!hasAny(langs, f.spoken)) continue;
        reasons.push(`Eredeti nyelv: ${f.spoken.map(huName).join(', ')}`);
        score += 5;
      }
      if (f.cinema.length) {
        // „magyar film”, „olasz film”: a készítők ÉS a nyelv a szabály. A gyártó országok között szerepeljen
        // az ország, és a film eredeti nyelve egyezzen (ha az eredeti nyelv ismeretlen, a gyártás dönt).
        const hit = f.cinema.find((c) => {
          const madeThere = c.country ? hasAny(t.produced_in, [c.country]) : true;
          const langOk = !c.language || !t.orig_lang || eq(t.orig_lang, c.language);
          return madeThere && langOk;
        });
        if (!hit) continue;
        const adj = huName(hit.language || hit.country);
        reasons.push(
          `${adj.charAt(0).toUpperCase()}${adj.slice(1)} film (gyártás: ${t.produced_in.map(huName).join(', ')}${
            t.orig_lang ? `; eredeti nyelv: ${huName(t.orig_lang)}` : ''
          })`
        );
        score += t.produced_in.length === 1 ? 7 : 5;
      }
      if (f.themes.length) {
        const matched = f.themes.filter((th) => t.themes.includes(th));
        if (matched.length === 0) continue;
        reasons.push(`Téma: ${matched.join(', ')}`);
        score += 3 * matched.length;
      }
      score += (t.confidence ?? 0.5) * 2;
    }

    if (f.text_terms.length) {
      const hay = [movie.name, movie.originalTitle, movie.director, ...movie.actors, movie.overview]
        .join(' ')
        .toLowerCase();
      const hit = f.text_terms.filter((w) => hay.includes(w.toLowerCase()));
      if (hit.length === 0) continue;
      reasons.push(`Egyezés: ${hit.join(', ')}`);
      score += 2 * hit.length;
    }

    if (!tagBased && !f.text_terms.length && !reasons.length) reasons.push('Szűrőnek megfelel');
    picks.push({ movie, reason: reasons.join(' · '), score: score + (movie.communityRating || 0) / 10 });
  }

  picks.sort((a, b) => b.score - a.score);
  return { picks, untagged };
}

// Az értelmezett szűrők emberi nyelven, hogy látszódjon, mit keresett a kereső.
export function describeFilters(f) {
  const parts = [];
  if (f.set_in.length) parts.push(`játszódik: ${f.set_in.map(huName).join(', ')}`);
  if (f.places.length) parts.push(`helyszín: ${f.places.map(huName).join(', ')}`);
  if (f.cinema.length) parts.push(`film származása: ${f.cinema.map((c) => `${huName(c.country)} + ${huName(c.language)} nyelv`).join(', ')}`);
  if (f.produced_in.length) parts.push(`gyártás: ${f.produced_in.map(huName).join(', ')}`);
  if (f.spoken.length) parts.push(`eredeti nyelv: ${f.spoken.map(huName).join(', ')}`);
  if (f.themes.length) parts.push(`téma: ${f.themes.join(', ')}`);
  if (f.genres.length) parts.push(`műfaj: ${f.genres.join(', ')}`);
  if (f.year_min || f.year_max) parts.push(`év: ${f.year_min || ''}–${f.year_max || ''}`);
  if (f.min_rating) parts.push(`értékelés ≥ ${f.min_rating}`);
  if (f.watched === 'unwatched') parts.push('még nem látott');
  if (f.watched === 'watched') parts.push('már látott');
  if (f.text_terms.length) parts.push(`szöveg: ${f.text_terms.join(', ')}`);
  return parts.join(' · ');
}
