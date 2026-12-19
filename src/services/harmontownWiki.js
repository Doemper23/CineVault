// Harmontown-vendégek a rajongói wikiből (harmontown.github.io). A lista a /public/harmontown-wiki.json fájlban van
// (egyszeri letöltés; a vendégmező a wikiben csak részben kitöltött). Az egyezés CSAK pontos cím alapján automatikus.
let cache = null;

export async function loadHarmontownWiki() {
  if (cache) return cache;
  const res = await fetch('/harmontown-wiki.json');
  if (!res.ok) throw new Error('A Harmontown-lista nem tölthető be.');
  const data = await res.json();
  const byTitle = new Map();
  const byNumber = new Map();
  const byDate = new Map();
  const push = (map, k, e) => {
    if (!k) return;
    const arr = map.get(k) || [];
    if (!arr.includes(e)) arr.push(e);
    map.set(k, arr);
  };
  for (const e of data.episodes) {
    push(byTitle, normTitle(e.t), e);
    // A podcast RSS-száma (hn) az elsődleges, mert a Jellyfin-címek ezt tartalmazzák; a wiki saját száma tartalék.
    if (e.hn != null) push(byNumber, String(e.hn), e);
    else if (/^\d+$/.test(e.n)) push(byNumber, String(Number(e.n)), e);
    // A harmonsearch (RSS) dátuma a megjelenés US-napja, ezért egy nappal eltérhet. A Jellyfin dátuma lehet a felvétel (Show Date) vagy a megjelenés (Release Date) napja: mindkettőt elfogadjuk.
    for (const d of [e.d, e.r, e.h]) if (/^\d{4}-\d{2}-\d{2}$/.test(d || '')) push(byDate, d, e);
  }
  cache = { ...data, byTitle, byNumber, byDate };
  return cache;
}

// Cím-normalizálás: kisbetű, ékezetek és írásjelek nélkül; az elején lévő sorszám („004 - ”, „Ep 4:”, „#4”) lemarad.
export function normTitle(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/^\s*(?:harmontown\W*)?(?:podcast\W*)?(?:ep(?:isode)?\.?\s*)?#?\d{1,3}\s*[-–:.]\s*/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

// Egy epizód egyezése a wikivel három jel alapján: pontos cím, epizódsorszám, dátum.
// - A sorszám csak akkor számít, ha a sorozatban abszolút a számozás (nincs ismétlődő epizódszám az évadok közt).
// - Automatikus egyezés: a rendelkezésre álló jelek mind UGYANARRA a wiki-epizódra mutatnak (legalább egy jel egyértelmű).
// - Ha a jelek különböző epizódokra mutatnak, az ellentmondás: nem automatikus, a felületen jelezzük.
export function matchWikiEpisode(ep, wiki, { absoluteNumbers = false } = {}) {
  const signals = []; // { kind, entry }
  const t = wiki.byTitle.get(normTitle(ep.baseTitle || ep.name)) || [];
  if (t.length === 1) signals.push({ kind: 'cím', entry: t[0] });
  // A címből kiolvasott sorszám („Podcast Episode 150: …”) a podcast saját száma, ezért évadszámozástól függetlenül használható.
  const num = ep.titleNumber != null ? ep.titleNumber : absoluteNumbers ? ep.number : null;
  if (num != null) {
    const n = wiki.byNumber.get(String(num)) || [];
    if (n.length === 1) signals.push({ kind: 'sorszám', entry: n[0] });
  }
  const day = String(ep.premiereDate || '').slice(0, 10);
  if (day) {
    const d = wiki.byDate.get(day) || [];
    if (d.length === 1) signals.push({ kind: 'dátum', entry: d[0] });
  }
  if (!signals.length) return null;
  const entries = [...new Set(signals.map((x) => x.entry))];
  if (entries.length > 1) {
    return { conflict: true, options: entries, basis: signals.map((x) => x.kind), guests: [] };
  }
  return { entry: entries[0], guests: entries[0].g, basis: signals.map((x) => x.kind), conflict: false };
}
