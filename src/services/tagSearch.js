import { supabase } from './supabaseClient';
import { BASIC_GENRES } from '../data/demoLibrary';

// Az Edge Function SCHEMA_VERSION értékével egyezzen; ennél régebbi címkék újracímkézésre kerülnek.
export const TAG_SCHEMA_VERSION = 3;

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
      .select('jellyfin_id,set_in,places,produced_in,spoken,orig_lang,themes,keywords,confidence,schema_version,manual_override')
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

// Kézi szinkron: a CineVault élő Jellyfin-adataiból címkézi a hiányzó vagy elavult filmeket.
export function moviesNeedingTags(movies, tagMap) {
  return movies.filter((m) => {
    const t = tagMap.get(m.id);
    return !t || (t.schema_version < TAG_SCHEMA_VERSION && !t.manual_override);
  });
}

export async function runSync({ movies, tagMap, limit = null, onProgress }) {
  const todoAll = moviesNeedingTags(movies, tagMap);
  const todo = limit ? todoAll.slice(0, limit) : todoAll;
  const BATCH = 12;
  let tagged = 0;
  let usedTmdb = null;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH).map((m) => ({
      jellyfin_id: m.id,
      title: m.name,
      original_title: m.originalTitle !== m.name ? m.originalTitle : undefined,
      year: m.year || undefined,
      genres: m.genres,
      tags: m.tags,
      people: [m.director, ...m.actors].filter((x) => x && x !== 'Ismeretlen rendező'),
      overview: m.hasOverview ? m.overview : undefined,
      tmdb_id: m.tmdbId || undefined,
    }));
    const res = await invoke('cinevault-tag', { movies: batch });
    tagged += res.tagged_now;
    usedTmdb = res.used_tmdb;
    onProgress?.(`Címkézés: ${tagged} / ${todo.length}`);
  }
  return { tagged, attempted: todo.length, remaining: todoAll.length - tagged, usedTmdb };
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
  // A kért műfajokat a CineVault alapzsánereire képezzük le (pl. Krimi = Crime/Bűnügyi).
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
          (g.themes && t0 && g.themes.some((th) => t0.themes.includes(th)))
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
