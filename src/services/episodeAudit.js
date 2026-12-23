// Sorozatepizódok azonosítása: a fájlnév, a cím, a hossz és a TMDb évadszerkezete alapján megmondja, melyik fájl melyik rész.
// Tiszta logika: semmit nem ment, a fájlokhoz nem nyúl.
const pad = (n) => String(n).padStart(2, '0');
export const EXTRA = 998; // főcímek, előzetesek és más rövid ráadások
export const UNSORTED = 999;
export const epCode = (s, e) => (s === EXTRA ? 'extra' : s == null || s === UNSORTED || e == null ? 'besorolatlan' : `S${pad(s)}E${pad(e)}`);
const GENERIC = /^(episode|epiz[oó]d|ep\.?|folge|[eé]pisode)\s*\d+$|^\d+\.\s*(epiz[oó]d|r[eé]sz)$/i;
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
export const fileOf = (ep) => baseName(ep.path);
const norm = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : 0);
const TECH = /\b(\d{3,4}\s?x\s?\d{3,4}|\d{3,4}[pi]|[xh] ?26[45]|hevc|avc|flac|aac|ac3|dts|opus|\d{1,2} ?bits?|(?:bd|br|dvd|web|hd)[ -]?(?:rip|dl|tv)?|blu-?ray|dual audio|multi|remux|\d+ch)\b/gi;
const MARKER = /\b(nc ?op|nc ?ed|creditless|textless|opening|ending|preview|trailer|teaser|pv|cm|promo|menu|making of|behind the scenes|featurettes?|interviews?|sample|bonus|extras?|eyecatch|deleted scenes?|bloopers|gag reel|intro(duction)?s?)(?: ?\d{1,2})?\b/i;
const OP_ED = /\b(OP|ED) ?\d{0,2}[a-z]?\b/; // csak nagybetűvel: az „Ed” név is lehet

// A fájlnév beszédes része: zárójelek, technikai adatok és a sorozat neve nélkül.
function cleanName(file, series = '') {
  let s = file.replace(/\.[a-z][a-z0-9]{1,3}$/i, '').replace(/[[(][^\])]*(?:[\])]|$)/g, ' ').replace(/\b\d\.\d\b/g, ' ').replace(/[._]/g, ' ').replace(TECH, ' ');
  const words = norm(series.replace(/\s*\(\d{4}\)\s*$/, '')).split(' ').filter(Boolean);
  if (words.length) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])${words.join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`, 'iu'), ' ');
  return s.replace(/\s+/g, ' ').trim();
}

// Mit mond az útvonal? season: null, ha se a fájlnév, se a mappa nem árulja el.
export function parsePath(path, series = '') {
  const parts = String(path || '').split(/[\\/]/);
  const raw = parts.pop();
  const m = /S(\d{1,3})[ ._-]*E(\d{1,4})(?:-?E(\d{1,3})|-(\d{1,2})(?![\dp]))?/i.exec(raw) || /(?:^|[^\d])(\d{1,2})x(\d{2,3})(?:[^\d]|$)/i.exec(raw);
  if (m) return { season: Number(m[1]), episode: Number(m[2]), ...(m[3] || m[4] ? { end: Number(m[3] || m[4]) } : {}) };
  const clean = cleanName(raw, series);
  // "Cím - 05", "Cím 05v2", "Episode 05", "05 - Cím"; felbontás és évszám nem lehet epizódszám.
  const e = /(?:^|\s)-\s*(\d{1,3})(?:v\d)?(?=\s|$)/.exec(clean) || /\b(?:ep(?:isode)?|e)\s*(\d{1,3})(?:v\d)?(?=\s|$)/i.exec(clean) || /^\s*(\d{1,3})(?:v\d)?(?=\s|$)/.exec(clean) || /\s(\d{1,3})(?:v\d)?\s*$/.exec(clean);
  const seasonIn = (s) => {
    const n = /\b(?:season|évad|s)[ ._-]*(\d{1,2})\b/i.exec(s) || /\b(\d{1,2})(?:st|nd|rd|th|\.)?[ ._-]*(?:season|évad)\b/i.exec(s);
    if (n) return Number(n[1]);
    if (/\b(second|2nd)\b/i.test(s)) return 2;
    if (/\b(third|3rd)\b/i.test(s)) return 3;
    return /\b(specials?|ova|oad|különleges)\b/i.test(s) ? 0 : null;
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

// Hány rész előzi meg az egyes fájl-évadokat a TMDb folyamatos számozásában?
function seasonOffsets(bySeason, regular) {
  const all = regular.flatMap((s) => s.episodes);
  const offsets = new Map();
  // 1. A fájl-évadok hossza pontosan kiadja a teljes részszámot (az utolsó kivételével hézag nélkül).
  let sum = 0;
  for (let s = 1; bySeason.has(s); s++) {
    const set = bySeason.get(s);
    const max = Math.max(...set);
    offsets.set(s, sum);
    sum += max;
    if (sum === all.length) return offsets;
    if (set.size !== max) break;
  }
  // 2. A TMDb egy évadán belüli hosszú szünet jelzi, hol kezdődött a következő évad.
  offsets.clear();
  if (regular.length !== 1) return offsets;
  const starts = [0];
  all.forEach((e, i) => i && Date.parse(e.date) - Date.parse(all[i - 1].date) > 60 * 864e5 && starts.push(i));
  starts.forEach((from, i) => {
    const set = bySeason.get(i + 1);
    if (set && Math.max(...set) <= (starts[i + 1] ?? all.length) - from) offsets.set(i + 1, from);
  });
  return offsets.size === starts.length || offsets.has(2) ? offsets : new Map();
}

// episodes: { id, name, season, episode, episodeEnd, path, minutes, identified }; tmdb: [{ number, episodes: [{ number, name, minutes, date, overview, tmdbId }] }] vagy null.
// Vissza: Map id → { season, episode, name, info, reason }. info: a TMDb-rész, ha megvan; reason: miért került máshová (üres, ha a helyén van).
export function arrange(episodes, tmdb, series = '') {
  const regular = (tmdb || []).filter((s) => s.number > 0).sort((a, b) => a.number - b.number);
  const specials = [...((tmdb || []).find((s) => s.number === 0)?.episodes || [])].sort((a, b) => a.number - b.number);
  const total = regular.reduce((n, s) => n + s.episodes.length, 0);
  const find = (s, e) => (tmdb || []).find((x) => x.number === s)?.episodes.find((x) => x.number === e);
  const slot = (p) => `${p.season}|${p.episode}`;

  const files = episodes.map((ep) => {
    const raw = baseName(ep.path) || ep.name;
    const clean = cleanName(raw, series);
    const p = parsePath(ep.path || ep.name, series);
    const folder = String(ep.path || '').split(/[\\/]/).at(-2) || '';
    return { ep, p, clean, marked: MARKER.test(clean) || OP_ED.test(clean) || /^(extras?|featurettes?|bonus|nc ?op.*|trailers?|menus?)$/i.test(folder), place: null };
  });

  // Mennyi a rendes rész hossza ezekben a fájlokban? A TMDb ideje reklámmal együtt értendő lehet, ezért arányosít.
  const typical = median(files.filter((f) => !f.marked && f.ep.minutes).map((f) => f.ep.minutes));
  const tmdbTypical = median(regular.flatMap((s) => s.episodes).map((e) => e.minutes).filter(Boolean));
  const ratio = typical && tmdbTypical ? typical / tmdbTypical : 1;
  const scale = ratio > 0.65 && ratio < 1.35 ? ratio : 1;
  // Arány a várt hosszhoz; 1 = pontos vagy nem tudni.
  const fitOf = (f, at) => {
    const want = (find(at.season, at.episode)?.minutes || (at.season > 0 ? tmdbTypical || typical / scale : 0)) * scale;
    if (!want || !f.ep.minutes || Math.abs(f.ep.minutes - want) <= 1) return 1;
    return f.ep.minutes / want;
  };
  const tooShort = (f) => typical > 0 && f.ep.minutes > 0 && f.ep.minutes < typical * 0.6 && !(find(f.p.season, f.p.episode)?.minutes * 0.6 <= f.ep.minutes);
  for (const f of files) f.extra = f.marked && (tooShort(f) || !(f.p.season > 0 && f.p.episode) && (!f.ep.minutes || f.p.episode === null));

  // Ha a Jellyfin mindent rendben azonosított, és a fájlnevek sem mondanak mást, minden marad (más katalógus szerinti számozásnál is).
  const taken = new Set();
  const healthy = files.every((f) => {
    const { ep, p, extra, clean } = f;
    const k = `${ep.season}|${ep.episode}`;
    if (ep.season == null || ep.episode == null || !ep.identified || extra || GENERIC.test(ep.name) || taken.has(k)) return false;
    taken.add(k);
    if (ep.season > 0 && tooShort(f) && !(find(ep.season, ep.episode)?.minutes * 0.6 <= ep.minutes)) return false;
    return p.episode === null || (p.season === ep.season || (p.season === null && ep.season > 0)) && p.episode === ep.episode || norm(clean).includes(norm(ep.name));
  });
  const keep = (ep) => ({ season: ep.season ?? UNSORTED, episode: ep.episode ?? null, name: ep.name, info: null, reason: '' });
  if (healthy) return new Map(episodes.map((ep) => [ep.id, keep(ep)]));

  const bySeason = new Map();
  for (const f of files) if (!f.extra && f.p.season > 0 && f.p.episode && !tooShort(f)) bySeason.set(f.p.season, (bySeason.get(f.p.season) || new Set()).add(f.p.episode).add(f.p.end || f.p.episode));
  const offsets = seasonOffsets(bySeason, regular);
  const byNumber = (p) => {
    if (!tmdb || !p.episode) return null;
    if (p.season === null) return fromAbsolute(p.episode, regular);
    if (find(p.season, p.episode)) return { season: p.season, episode: p.episode };
    if (p.season === 1 && !bySeason.has(2)) return fromAbsolute(p.episode, regular); // S01E13 típusú folyamatos számozás
    return offsets.has(p.season) ? fromAbsolute(offsets.get(p.season) + p.episode, regular) : null;
  };
  // A TMDb-cím szerepel a fájlnévben? A sorozat nevével egyező és a túl rövid cím nem bizonyíték.
  const own = norm(series).replace(/^(the|a) /, '');
  const titles = (tmdb || []).flatMap((s) => s.episodes.map((e) => ({ season: s.number, episode: e.number, t: norm(e.name) })))
    .filter((x) => x.t.length >= 8 && x.t.includes(' ') && !GENERIC.test(x.t) && !own.includes(x.t.replace(/^(the|a) /, '')));
  const byTitle = (f) => {
    const hits = titles.filter((x) => ` ${norm(f.clean)} `.includes(` ${x.t} `) && fitOf(f, x) >= 0.6);
    const longest = Math.max(0, ...hits.map((x) => x.t.length));
    const best = hits.filter((x) => x.t.length === longest);
    return best.length === 1 ? { season: best[0].season, episode: best[0].episode } : null;
  };

  for (const f of files) {
    if (f.extra) continue;
    const titled = byTitle(f);
    const at = titled || byNumber(f.p);
    if (!at) continue;
    const fit = f.p.end ? 1 : fitOf(f, at);
    // A túl rövid fájl nem lehet az a rész; a jóval hosszabb csak akkor, ha a fájlnév kimondja az évadot.
    if (titled || fit >= 0.6 && (fit <= 1.35 || f.p.season > 0)) Object.assign(f, { place: at, fit });
  }
  // Többen ugyanazon a helyen: akinek a hossza nem illik, kiesik, ha van, akié illik.
  const groups = (list, key) => list.reduce((m, f) => m.set(key(f), [...(m.get(key(f)) || []), f]), new Map());
  for (const same of groups(files.filter((f) => f.place), (f) => slot(f.place)).values()) {
    const good = same.filter((f) => f.fit > 0.75 && f.fit < 1.3);
    if (good.length) same.filter((f) => !good.includes(f)).forEach((f) => (f.place = null));
  }
  // OVA és más különkiadás: a külön számozott csoport hossza a különkiadások egyetlen szakaszára illik.
  const occupied = new Set(files.filter((f) => f.place).map((f) => slot(f.place)));
  const loose = files.filter((f) => !f.place && !f.extra && f.p.episode && f.ep.minutes);
  const stem = (f) => `${String(f.ep.path || '').split(/[\\/]/).slice(0, -1).join('/')}|${f.p.season}|${norm(f.clean.split(/\d/)[0])}`;
  for (const list of groups(loose, stem).values()) {
    list.sort((a, b) => a.p.episode - b.p.episode);
    if (list.length < 3 || list.some((f, i) => i && f.p.episode !== list[i - 1].p.episode + 1)) continue;
    const runs = specials.map((_, i) => specials.slice(i, i + list.length)).filter((run) => run.length === list.length
      && run.every((e, i) => e.minutes && !occupied.has(`0|${e.number}`) && (Math.abs(list[i].ep.minutes - e.minutes) <= 1 || Math.abs(list[i].ep.minutes / e.minutes - 1) <= 0.15)));
    if (runs.length === 1) list.forEach((f, i) => (f.place = { season: 0, episode: runs[0][i].number }));
  }

  const out = new Map();
  const used = new Set(files.filter((f) => f.place).map((f) => slot(f.place)));
  for (const f of files) {
    const { ep, p } = f;
    const fileLike = !ep.name || /_|\d{3,4}\s?[xp]\d*|[[\]]/.test(ep.name) || norm(ep.name) === norm(baseName(ep.path).replace(/\.\w{2,4}$/, '')) || GENERIC.test(ep.name);
    if (f.place) {
      const info = find(f.place.season, f.place.episode);
      const same = ep.season === f.place.season && ep.episode === f.place.episode;
      const title = info.name && !GENERIC.test(info.name) ? info.name : `${f.place.episode}. rész`;
      out.set(ep.id, { ...f.place, end: p.end ? f.place.episode + p.end - p.episode : null, name: same && ep.identified && !fileLike ? ep.name : title, info, reason: same ? '' : 'A fájlnév, a cím és a hossz alapján más a helye' });
      continue;
    }
    if (f.extra || tooShort(f)) {
      const kind = /\b(?:nc ?)?OP ?(\d*)|opening ?(\d*)/i.exec(f.clean) || null;
      const kindEd = /\b(?:nc ?)?ED ?(\d*)\b|ending ?(\d*)/i.exec(f.clean) || null;
      const n = (m) => (m[1] || m[2] ? ` ${Number(m[1] || m[2])}` : '');
      const name = f.marked && kind ? `Nyitófőcím${n(kind)}` : f.marked && kindEd ? `Zárófőcím${n(kindEd)}` : f.clean.replace(/^[\s-]+|[\s-]+$/g, '') || ep.name;
      out.set(ep.id, { season: EXTRA, episode: null, name, info: null, reason: `Nem epizód: ${ep.minutes ? `${ep.minutes} perces ` : ''}ráadás` });
      continue;
    }
    // Nincs TMDb-párja: a fájl saját száma, annak híján a Jellyfiné; foglalt helyre nem kerül.
    const guess = p.episode ? { season: p.season ?? (tmdb ? null : 1), episode: p.episode } : { season: ep.season, episode: ep.episode };
    const free = guess.season != null && guess.episode != null && !used.has(slot(guess));
    const at = free ? guess : { season: UNSORTED, episode: p.episode };
    const same = ep.season === at.season && ep.episode === at.episode;
    out.set(ep.id, { ...at, name: same && !fileLike ? ep.name : f.clean.replace(/^S\d+ ?E\d+/i, '').replace(/^[\s\d-]+|[\s-]+$/g, '') || (p.episode ? `${p.episode}. rész` : ep.name), info: null, reason: same ? '' : 'Nincs biztos párja a TMDb-ben' });
  }
  return out;
}

// Amit a Jellyfinben is érdemes javítani. Epizódonként: { ep, problems: [szöveg], target: { season, episode, name, … } | null }.
export function auditSeries(episodes, tmdb, series = '') {
  const placed = arrange(episodes, tmdb, series);
  const count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const now = count(episodes.map((e) => epCode(e.season, e.episode)));
  const after = count([...placed.values()].map((a) => epCode(a.season, a.episode)));
  return episodes.map((ep) => {
    const a = placed.get(ep.id);
    const problems = [];
    if (ep.season == null) problems.push('Nincs évadszáma');
    if (ep.episode == null) problems.push('Nincs epizódszáma');
    if (ep.season != null && ep.episode != null && now.get(epCode(ep.season, ep.episode)) > 1) problems.push(`Több fájl is ${epCode(ep.season, ep.episode)}`);
    if (a.reason) problems.push(a.reason);
    if (!ep.identified && a.season !== EXTRA) problems.push('Az epizód nincs azonosítva');
    const differs = a.info && (ep.season !== a.season || ep.episode !== a.episode || !ep.identified || a.name !== ep.name);
    const clash = differs && after.get(epCode(a.season, a.episode)) > 1;
    if (clash) problems.push(`A helye ${epCode(a.season, a.episode)}, de arra több fájl is jutna`);
    const target = differs && !clash && !a.end && ep.episodeEnd == null ? { ...a.info, season: a.season, episode: a.episode, name: a.name } : null;
    return { ep, problems: target && !problems.length ? ['Nincs rendes címe'] : problems, target };
  }).filter((r) => r.problems.length);
}
