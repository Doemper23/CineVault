// Értékelések közös skálán (0–10). Hiányzó adat: null.
// IMDb: a Jellyfin CommunityRating mezője (0–10); Letterboxd: 0.5–5 → ×2; Rotten Tomatoes: CriticRating (0–100) → ÷10.
export const imdbScore = (m) => (m.communityRating > 0 ? m.communityRating : null);
export const letterboxdScore = (m) => (m.letterboxdRating > 0 ? m.letterboxdRating * 2 : null);
export const rtScore = (m) => (m.criticRating > 0 ? m.criticRating / 10 : null);

// Összesített pontszám: a meglévő források egyenlő súlyú átlaga (legalább egy kell).
export function combinedScore(m) {
  const parts = [imdbScore(m), letterboxdScore(m), rtScore(m)].filter((v) => v !== null);
  if (!parts.length) return null;
  return parts.reduce((a, b) => a + b, 0) / parts.length;
}

// Rendezéshez: a hiányzó érték iránytól függetlenül a lista végére kerül.
export function compareNullable(a, b, dir) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * dir;
}
