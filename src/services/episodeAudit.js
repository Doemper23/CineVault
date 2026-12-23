// Sorozatepizódok ellenőrzése: a Jellyfin besorolása, a fájlnév és a TMDb évadszerkezete egyezik-e. Tiszta logika, semmit nem ment.
const pad = (n) => String(n).padStart(2, '0');
export const epCode = (s, e) => (s == null || e == null ? 'besorolatlan' : `S${pad(s)}E${pad(e)}`);
const GENERIC = /^(episode|epiz[oó]d|ep\.?|folge|[eé]pisode)\s*\d+$|^\d+\.\s*epiz[oó]d$/i;
const baseName = (p) => String(p || '').split(/[\\/]/).pop();

// Mit mond az útvonal? season: null, ha se a fájlnév, se a mappa nem árulja el.
export function parsePath(path) {
  const parts = String(path || '').split(/[\\/]/);
  const file = parts.pop().replace(/\.[a-z0-9]{2,4}$/i, '');
  const m = /S(\d{1,3})[ ._-]*E(\d{1,4})/i.exec(file) || /(?:^|[^\d])(\d{1,2})x(\d{2,3})(?:[^\d]|$)/i.exec(file);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  const clean = file.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[._]/g, ' ');
  // "Cím - 05", "Cím 05v2", "Episode 05", "05 - Cím"; felbontás és évszám nem lehet epizódszám.
  const e = /(?:\s-\s|\bep(?:isode)?\s*|\be)(\d{1,3})(?:v\d)?(?=\s|$)/i.exec(clean) || /^\s*(\d{1,3})(?=\s)/.exec(clean) || /\s(\d{1,3})(?:v\d)?\s*$/.exec(clean);
  const seasonIn = (s) => {
    const n = /\b(?:season|évad|s)[ ._-]*(\d{1,2})\b/i.exec(s) || /\b(\d{1,2})(?:st|nd|rd|th|\.)?[ ._-]*(?:season|évad)\b/i.exec(s);
    if (n) return Number(n[1]);
    if (/\b(second|2nd)\b/i.test(s)) return 2;
    if (/\b(third|3rd)\b/i.test(s)) return 3;
    return /\b(specials?|ova|különleges)\b/i.test(s) ? 0 : null;
  };
  // Csak a közvetlen mappa számít: feljebb a teljes csomag neve (pl. "S01-S02") félrevezetne.
  return { season: seasonIn(clean) ?? seasonIn(parts.at(-1) || ''), episode: e ? Number(e[1]) : null };
}

// Folyamatos sorszám → TMDb évad és epizód.
function fromAbsolute(n, regular) {
  for (const s of regular) {
    if (n <= s.episodes.length) return { season: s.number, episode: s.episodes[n - 1].number };
    n -= s.episodes.length;
  }
  return null;
}

// episodes: { id, name, season, episode, episodeEnd, path, identified }; tmdb: [{ number, episodes: [{ number, name, … }] }] vagy null.
// Epizódonként: { ep, problems: [szöveg], target: { season, episode, name } | null }.
export function auditSeries(episodes, tmdb) {
  const regular = (tmdb || []).filter((s) => s.number > 0).sort((a, b) => a.number - b.number);
  const total = regular.reduce((n, s) => n + s.episodes.length, 0);
  const find = (s, e) => (tmdb || []).find((x) => x.number === s)?.episodes.find((x) => x.number === e);
  const parsed = new Map(episodes.map((e) => [e, parsePath(e.path)]));

  // A fájlok saját évadhosszai: ha hézagmentesek, és valahol pontosan kiadják a TMDb teljes részszámát, átszámolhatók.
  const bySeason = new Map();
  for (const { season, episode } of parsed.values()) if (season > 0 && episode) bySeason.set(season, (bySeason.get(season) || new Set()).add(episode));
  const offsets = new Map();
  let sum = 0;
  let fits = false;
  for (let s = 1; bySeason.has(s) && !fits; s++) {
    const set = bySeason.get(s);
    const max = Math.max(...set);
    if (set.size !== max) break;
    offsets.set(s, sum);
    sum += max;
    fits = sum === total;
  }

  const targetOf = (p) => {
    if (!tmdb || !p.episode) return null;
    if (p.season === null) return fromAbsolute(p.episode, regular);
    if (find(p.season, p.episode)) return { season: p.season, episode: p.episode };
    if (p.season === 1 && !bySeason.has(2)) return fromAbsolute(p.episode, regular); // S01E13 típusú folyamatos számozás
    return fits && offsets.has(p.season) ? fromAbsolute(offsets.get(p.season) + p.episode, regular) : null;
  };

  const key = (s, e) => `${s}|${e}`;
  const count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const now = count(episodes.filter((e) => e.season != null && e.episode != null).map((e) => key(e.season, e.episode)));
  const rows = episodes.map((ep) => {
    const p = parsed.get(ep);
    const problems = [];
    const placed = ep.season != null && ep.episode != null;
    const double = placed && now.get(key(ep.season, ep.episode)) > 1;
    if (ep.season == null) problems.push('Nincs évadszáma');
    if (ep.episode == null) problems.push('Nincs epizódszáma');
    if (double) problems.push(`Több fájl is ${epCode(ep.season, ep.episode)}`);
    if (ep.season === 0 && p.season > 0) problems.push('Különlegesként szerepel, a fájlnév szerint nem az');
    if (placed && !ep.identified) problems.push(tmdb && !find(ep.season, ep.episode) ? 'Ilyen rész nincs a TMDb-ben' : 'Az epizód nincs azonosítva');
    else if (GENERIC.test(ep.name || '')) problems.push('Nincs rendes címe');
    const multi = ep.episodeEnd != null && ep.episodeEnd !== ep.episode;
    const wanted = problems.length && !multi ? targetOf(p) : null;
    const moved = wanted && (wanted.season !== ep.season || wanted.episode !== ep.episode);
    return { ep, problems, target: moved ? { ...find(wanted.season, wanted.episode), ...wanted } : null };
  });

  // Két fájl nem kerülhet ugyanarra a helyre: ilyenkor csak jelez, javaslatot nem ad.
  const after = count(rows.map((r) => (r.target ? key(r.target.season, r.target.episode) : key(r.ep.season, r.ep.episode))));
  for (const r of rows) {
    if (r.target && after.get(key(r.target.season, r.target.episode)) > 1) {
      r.problems.push(`A helye ${epCode(r.target.season, r.target.episode)} lenne, de arra több fájl is jutna`);
      r.target = null;
    }
  }
  return rows.filter((r) => r.problems.length);
}
export const fileOf = (ep) => baseName(ep.path);
