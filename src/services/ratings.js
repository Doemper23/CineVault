// Értékelések közös, 0–10-es skálán, és az összesített „Értékelés” szabálya.
//
// Források:
//  - IMDb: átlag 1–10 és szavazatszám (dm_imdb, az IMDb nem kereskedelmi adatcsomagjából).
//  - TMDb: átlag 0–10 és szavazatszám (dm_tmdb_crew). Ha a szavazatszám még nincs meg, a Jellyfin
//    CommunityRating mezőjét használjuk (az is TMDb-érték), csökkentett megbízhatósággal. Fél súllyal számít,
//    mert ugyanazt méri, mint az IMDb (közönség), csak jóval kevesebb szavazattal.
//  - Letterboxd: 0.5–5 → ×2, szavazatszámmal (dm_letterboxd).
//  - Rotten Tomatoes: a kritikusok hány %-a pozitív (Jellyfin CriticRating) → ÷10. Ez nem minőségi pontszám
//    és nincs mögötte darabszám, ezért csak kis súllyal számít.
//
// Szabály (bayesi átlag, mint az IMDb Top 250-é): minden forrás súlya = alapsúly × megbízhatóság, ahol a
// megbízhatóság n / (n + k) a szavazatszámból. Az eredményt egy semleges előzetes érték (PRIOR) felé húzzuk,
// így a kevés szavazatú szélsőséges értékek (pl. 2 szavazatos 10.0) nem kerülnek a lista elejére.
//   Értékelés = (Σ súly·érték + PRIOR_WEIGHT·PRIOR) / (Σ súly + PRIOR_WEIGHT)
export const RATING_RULE = {
  prior: 6.5, // semleges kiindulópont, 0–10
  priorWeight: 0.5, // ennyi „teljes értékű forrásnyi” súllyal húz a semleges érték felé
  imdb: { base: 1, k: 1000, unknownConfidence: 0.5 },
  tmdb: { base: 0.5, k: 150, unknownConfidence: 0.33 },
  letterboxd: { base: 1, k: 1000, unknownConfidence: 0.5 },
  rt: { base: 0.5, confidence: 0.5 },
};

export const imdbValue = (m) => (m.imdbRating > 0 ? m.imdbRating : null);
export const tmdbValue = (m) => {
  if (m.tmdbRating > 0) return m.tmdbRating;
  if (m.tmdbVotes === undefined && m.communityRating > 0) return m.communityRating;
  return null;
};
export const letterboxdValue = (m) => (m.letterboxdRating > 0 ? m.letterboxdRating * 2 : null);
export const rtValue = (m) => (m.criticRating > 0 ? m.criticRating / 10 : null);

const confidence = (votes, { k, unknownConfidence }) =>
  votes === null || votes === undefined ? unknownConfidence : votes / (votes + k);

// A film egyes forrásai a súlyukkal (a magyarázathoz és a számításhoz).
export function ratingParts(m) {
  const R = RATING_RULE;
  const parts = [];
  const i = imdbValue(m);
  if (i !== null) parts.push({ source: 'IMDb', value: i, weight: R.imdb.base * confidence(m.imdbVotes, R.imdb) });
  const t = tmdbValue(m);
  if (t !== null) parts.push({ source: 'TMDb', value: t, weight: R.tmdb.base * confidence(m.tmdbVotes, R.tmdb) });
  const l = letterboxdValue(m);
  if (l !== null) {
    parts.push({ source: 'Letterboxd', value: l, weight: R.letterboxd.base * confidence(m.letterboxdVotes, R.letterboxd) });
  }
  const r = rtValue(m);
  if (r !== null) parts.push({ source: 'Rotten Tomatoes', value: r, weight: R.rt.base * R.rt.confidence });
  return parts;
}

export function combinedScore(m) {
  const parts = ratingParts(m);
  if (!parts.length) return null;
  const { prior, priorWeight } = RATING_RULE;
  let num = prior * priorWeight;
  let den = priorWeight;
  for (const p of parts) {
    num += p.value * p.weight;
    den += p.weight;
  }
  return num / den;
}

// Rendezéshez: a hiányzó érték iránytól függetlenül a lista végére kerül.
export function compareNullable(a, b, dir) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * dir;
}

// Értékelés színkódja: gyors vizuális tájékozódás a rácsban és a listában.
export function scoreTone(v) {
  if (v >= 7.5) return { text: 'text-emerald-300', border: 'border-emerald-500/40' };
  if (v >= 6.5) return { text: 'text-yellow-300', border: 'border-yellow-500/40' };
  if (v >= 5.5) return { text: 'text-orange-300', border: 'border-orange-500/40' };
  return { text: 'text-red-400', border: 'border-red-500/40' };
}
