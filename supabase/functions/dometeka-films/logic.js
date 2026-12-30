// Egy TMDb-válaszból (magyar + angol) a Téka adatlapja. Kulcs: "t:123" (film) vagy "tv:123" (minisorozat).
// A mezőnevek megegyeznek a toplistákéval, hogy ugyanaz az adatlap jelenítse meg őket.
export const KEY_RE = /^(t|tv):\d{1,12}$/;

const names = (list, max) => [...new Set((list || []).map((x) => x?.name).filter(Boolean))].slice(0, max);

export function toFilm(key, hu, en) {
  const tv = key.startsWith('tv:');
  const crew = hu.credits?.crew || [];
  const release = hu.release_date || hu.first_air_date || '';
  const title = en.title || en.name || hu.title || hu.name || '';
  const titleHu = hu.title || hu.name || '';
  return {
    tmdb_id: Number(key.split(':')[1]),
    tv,
    title,
    title_hu: titleHu && titleHu !== title ? titleHu : '',
    original_title: hu.original_title || hu.original_name || '',
    release,
    year: Number(release.slice(0, 4)) || null,
    runtime: hu.runtime || hu.episode_run_time?.[0] || null,
    genres: names(hu.genres, 6),
    genre_ids: (hu.genres || []).map((g) => g.id),
    lang: hu.original_language || '',
    countries: tv ? hu.origin_country || [] : (hu.production_countries || []).map((c) => c.iso_3166_1),
    directors: tv ? names(hu.created_by, 4) : names(crew.filter((c) => c.job === 'Director'), 4),
    writers: names(crew.filter((c) => c.department === 'Writing'), 4),
    cast: (hu.credits?.cast || []).slice(0, 8).map((c) => ({ name: c.name, as: c.character || '' })),
    overview: hu.overview || en.overview || '',
    tagline: hu.tagline || '',
    imdb_id: hu.imdb_id || '',
    collection: hu.belongs_to_collection?.id || null, // a folytatások a Tékában egymás mellé kerülnek
    poster: hu.poster_path || en.poster_path || '',
    backdrop: hu.backdrop_path || en.backdrop_path || '',
  };
}
