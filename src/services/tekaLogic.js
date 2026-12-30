// A Téka tiszta logikája: mely filmek vannak benne, sorrend, témák, és a 3D bolt polcbeosztása.
import { franchiseOf } from './franchises.js';

// Látott filmek: a fiókban jelöltek (Letterboxd-import, Toplisták) és a Jellyfinben látottak.
export function tekaKeys(seen, movies) {
  const keys = new Set((seen || []).filter((k) => /^(t|tv):\d+$/.test(k)));
  for (const m of movies || []) if (m.played && /^\d+$/.test(String(m.tmdbId || ''))) keys.add(`t:${m.tmdbId}`);
  return [...keys];
}

export const titleOf = (f) => f.title_hu || f.title;
const collator = new Intl.Collator('hu', { numeric: true, sensitivity: 'base' });
const byTitle = (a, b) => collator.compare(titleOf(a), titleOf(b));

export function sortTeka(films, by, desc) {
  const dir = desc ? -1 : 1;
  return [...films].sort((a, b) => (by === 'year' ? dir * ((a.year || 0) - (b.year || 0)) || byTitle(a, b) : dir * byTitle(a, b)));
}

// Egy film egy polcra kerül: előbb a jellegzetes témák, aztán a TMDb első műfaja. [polc neve, a sávja színe]
const G = { action: 28, adventure: 12, animation: 16, comedy: 35, crime: 80, documentary: 99, family: 10751, fantasy: 14, history: 36, horror: 27, music: 10402, romance: 10749, scifi: 878, war: 10752, western: 37, tvScifi: 10765, tvAction: 10759 };
export const THEMES = [
  ['hu', 'Magyar filmek', '#c8372d'],
  ['drama', 'Dráma', '#8a5a2b'],
  ['romance', 'Romantikus', '#d94f8a'],
  ['comedy', 'Vígjáték', '#e8a317'],
  ['family', 'Családi', '#4caf7a'],
  ['animation', 'Animáció', '#23a6b8'],
  ['adventure', 'Kaland', '#3d8b3d'],
  ['action', 'Akció', '#d4481c'],
  ['crime', 'Krimi', '#4a5a6a'],
  ['thriller', 'Thriller', '#6b3fa0'],
  ['horror', 'Horror', '#8c1414'],
  ['scifi', 'Sci-fi', '#2f5fd0'],
  ['fantasy', 'Fantasy', '#7d4fd6'],
  ['past', 'Történelmi · Western', '#94713a'],
  ['music', 'Zenés', '#c2408f'],
  ['documentary', 'Dokumentum', '#4d7c8a'],
];
export function themeOf(f) {
  const ids = f.genre_ids || [];
  const has = (...g) => g.some((x) => ids.includes(x));
  if (f.lang === 'hu') return 'hu';
  if (has(G.animation)) return 'animation';
  if (has(G.documentary)) return 'documentary';
  if (has(G.horror)) return 'horror';
  if (has(G.western, G.war, G.history)) return 'past';
  if (has(G.music)) return 'music';
  // akciófilmnél csak akkor sci-fi, ha az az első két műfaj egyike (Mátrix igen, Bosszúállók nem)
  if (has(G.tvScifi) || (has(G.scifi) && (ids[0] !== G.action || ids[1] === G.scifi))) return 'scifi';
  const first = { [G.comedy]: 'comedy', [G.action]: 'action', [G.tvAction]: 'action', [G.adventure]: 'adventure', [G.crime]: 'crime', 53: 'thriller', 9648: 'thriller', [G.fantasy]: 'fantasy', [G.romance]: 'romance', [G.family]: 'family' };
  return first[ids[0]] || 'drama';
}

const byRelease = (a, b) => (a.release || '9').localeCompare(b.release || '9') || byTitle(a, b);
const groupBy = (films, keyOf) => {
  const m = new Map();
  for (const f of films) m.set(keyOf(f), [...(m.get(keyOf(f)) || []), f]);
  return [...m.values()].map((g) => g.sort(byRelease));
};
// Témánként a filmek polcsorrendje. Az összetartozók egy tömbben állnak, a többségük témájánál, az első rész címe szerint
// besorolva; a tömbön belül sorozatonként (Vasember 1–3, Thor 1–4…), megjelenés szerint.
export function shelfOrder(films) {
  const out = Object.fromEntries(THEMES.map(([id]) => [id, []]));
  const blocks = groupBy(films, (f) => franchiseOf(f) || f).sort((a, b) => byTitle(a[0], b[0]));
  for (const block of blocks) {
    // a rajzfilmes mellékszálak nem visznek élőszereplős sorozatot az Animációhoz; döntetlennél a legkorábbi film témája dönt
    const drawn = themeOf(block[0]) === 'animation';
    const votes = groupBy(block.filter((f) => drawn || themeOf(f) !== 'animation'), themeOf).sort((a, b) => b.length - a.length);
    const series = groupBy(block, (f) => f.collection || f).sort((a, b) => byRelease(a[0], b[0]));
    out[themeOf(votes[0][0])].push(...series.flat());
  }
  return out;
}

// Polcbeosztás: minden téma egymás melletti egész polcelemeket kap, akkora ráhagyással, amekkora a teremben elfér.
// units: [{ cap }] sorrendben, soronként SLOTS hellyel. Vissza: { themes: polcelemenként a téma (vagy null),
// places: [{ film, unit, row, x }] (row: felülről, x: a sor mentén 0..1), left: ennyi nem fért fel }.
export const SLOTS = 8;
export function layoutShelves(films, units) {
  const order = shelfOrder(films);
  const groups = THEMES.map(([id]) => ({ id, films: order[id] })).filter((g) => g.films.length);
  const assign = (fill) => {
    const spans = [];
    let u = 0;
    for (const g of groups) {
      const from = u;
      for (let cap = 0; cap * fill < g.films.length && u < units.length; u++) cap += units[u].cap;
      spans.push([from, u]);
    }
    const enough = groups.every((g, i) => units.slice(...spans[i]).reduce((n, x) => n + x.cap, 0) >= g.films.length);
    return enough ? spans : null;
  };
  let spans = null;
  for (let fill = 0.4; !spans && fill <= 1.0001; fill += 0.02) spans = assign(fill);
  // shortcut: a teremben 2944 kazetta fér el; ha a téka ennél nagyobb lesz, a kimaradó filmek számát jelezzük
  let left = 0;
  if (!spans) {
    let u = 0;
    spans = groups.map((g) => {
      const from = u;
      for (let cap = 0; cap < g.films.length && u < units.length; u++) cap += units[u].cap;
      return [from, u];
    });
  }
  const themes = units.map(() => null);
  const places = [];
  groups.forEach((g, i) => {
    const [from, to] = spans[i];
    let rest = g.films.length;
    let at = 0;
    let room = units.slice(from, to).reduce((n, x) => n + x.cap, 0);
    for (let u = from; u < to; u++) {
      themes[u] = g.id;
      const n = Math.min(units[u].cap, Math.ceil((rest * units[u].cap) / room)); // arányosan, hogy ne egy üres elem maradjon a végén
      // az elem minden sorába jut film, egyenletesen elosztva
      const rows = units[u].cap / SLOTS;
      const start = (r) => Math.ceil((r * n) / rows);
      for (let r = 0; r < rows; r++) {
        const len = start(r + 1) - start(r);
        for (let i = 0; i < len && at < g.films.length; i++) places.push({ film: g.films[at++], unit: u, row: r, x: (i + 0.5) / len });
      }
      rest -= n;
      room -= units[u].cap;
    }
    left += g.films.length - at;
  });
  return { themes, places, left };
}
