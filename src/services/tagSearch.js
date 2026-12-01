import { supabase } from './supabaseClient';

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
      .select('jellyfin_id,set_in,places,produced_in,spoken,orig_lang,themes,keywords,confidence')
      .order('jellyfin_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('A címkék betöltése nem sikerült: ' + error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return new Map(rows.map((t) => [t.jellyfin_id, t]));
}

async function invoke(name, body) {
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

// Kézi szinkron: előbb a Jellyfin -> cb_movies frissítés, aztán a hiányzó címkék pótlása.
export async function runSync({ limit = null, onProgress }) {
  onProgress?.('Jellyfin-könyvtár frissítése…');
  let catalogWarning = '';
  try {
    await invoke('cinebro-sync', {});
  } catch (err) {
    // A címkézés a már szinkronizált cb_movies táblából is tud dolgozni.
    catalogWarning = ` (A Jellyfin-frissítés nem sikerült: ${err.message} A meglévő adatbázis alapján folytattam.)`;
    onProgress?.('Jellyfin-frissítés kihagyva, címkézés indul…');
  }
  let last = null;
  for (let guard = 0; guard < 400; guard++) {
    last = await invoke('cinevault-tag', { batch: 12, ...(limit ? { limit } : {}) });
    onProgress?.(`Címkézés: ${last.tagged_total} / ${limit ? Math.min(limit, last.total) : last.total}`);
    if (last.tagged_now === 0 || last.remaining === 0) break;
  }
  return { ...last, catalogWarning };
}

// Országnevek egységesítése (a TMDB és a modell eltérő alakokat használ).
const COUNTRY_ALIASES = {
  'united states of america': 'united states',
  usa: 'united states',
  us: 'united states',
  america: 'united states',
  uk: 'united kingdom',
  'great britain': 'united kingdom',
  england: 'united kingdom',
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
const hasAny = (arr, wants) => wants.some((w) => arr.some((x) => eq(x, w)));

// Szűrés a tárolt címkék alapján. Címke nélküli film a címke-alapú szűrőknél nem találat.
export function searchWithTags(filters, movies, tagMap) {
  const f = filters;
  const tagBased =
    f.set_in.length || f.produced_in.length || f.spoken.length || f.cinema.length || f.places.length || f.themes.length;
  const picks = [];
  let untagged = 0;

  for (const movie of movies) {
    if (f.watched === 'unwatched' && movie.played) continue;
    if (f.watched === 'watched' && !movie.played) continue;
    if (f.min_rating && movie.communityRating < f.min_rating) continue;
    if (f.year_min && movie.year < f.year_min) continue;
    if (f.year_max && movie.year > f.year_max) continue;
    if (f.genres.length && !hasAny(movie.genres, f.genres)) continue;

    const t = tagMap.get(movie.id);
    const reasons = [];
    let score = 0;

    if (tagBased) {
      if (!t) {
        untagged += 1;
        continue;
      }
      // Nyelv: a film eredeti nyelve vagy a fájl tényleges hangsávja (nem a TMDB minden elhangzó nyelve).
      const audio = [t.orig_lang, ...(movie.audioLanguages || [])].filter(Boolean);
      if (f.set_in.length) {
        if (!hasAny(t.set_in, f.set_in)) continue;
        reasons.push(`Játszódik: ${f.set_in.join(', ')}`);
        score += 5;
      }
      if (f.places.length) {
        if (!hasAny(t.places, f.places)) continue;
        reasons.push(`Helyszín: ${f.places.join(', ')}`);
        score += 3;
      }
      if (f.produced_in.length) {
        if (!hasAny(t.produced_in, f.produced_in)) continue;
        reasons.push(`Gyártás: ${f.produced_in.join(', ')}`);
        score += 5;
      }
      if (f.spoken.length) {
        if (!hasAny(audio, f.spoken)) continue;
        reasons.push(`Nyelv: ${f.spoken.join(', ')}`);
        score += 5;
      }
      if (f.cinema.length) {
        const ok = f.cinema.some(
          (c) => (c.country && hasAny(t.produced_in, [c.country])) || (c.language && hasAny(audio, [c.language]))
        );
        if (!ok) continue;
        reasons.push(`Nemzeti mozi: ${f.cinema.map((c) => c.country || c.language).join(', ')}`);
        score += 5;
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
