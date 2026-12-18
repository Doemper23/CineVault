// Átnevezési terv a sorozatfájlokhoz. Csak OLVAS (Jellyfin-lekérdezések), semmit nem módosít a szerveren.
// A terv egy JSON-jegyzék: melyik fájl (útvonal + méret) milyen metaadatokhoz tartozik, és mi lenne az új neve.
// A tényleges átnevezést egy külön, jóváhagyott lépés végezné; itt a döntés és az ellenőrzés történik.
import { fetchAllItems } from './jellyfinApi';

const GENERIC_TITLE = /^(episode|epiz[oó]d|ep\.?|folge|[eé]pisode)\s*\d+$/i;
const PODCAST_RULES = [/^harmontown$/i]; // külön szabály: nem a sorozat-metaadatokkal kezeljük

const pad = (n, w = 2) => String(n).padStart(w, '0');

// Fájlrendszerbarát név: ékezetek nélkül, tiltott karakterek nélkül, egyszeres szóközökkel.
export function safeName(s, max = 150) {
  return String(s || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ø/gi, 'o')
    .replace(/æ/gi, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/&/g, 'and')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, max)
    .trim();
}

const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const splitExt = (file) => {
  const i = file.lastIndexOf('.');
  return i > 0 ? [file.slice(0, i), file.slice(i)] : [file, ''];
};
const dirOf = (p) => {
  const i = Math.max(String(p).lastIndexOf('/'), String(p).lastIndexOf('\\'));
  return i >= 0 ? String(p).slice(0, i + 1) : '';
};

function parseSxxExx(name) {
  const m = /S(\d{1,3})[ ._-]*E(\d{1,3})/i.exec(name) || /(?:^|[^\d])(\d{1,2})x(\d{2,3})(?:[^\d]|$)/i.exec(name);
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}

export async function buildRenamePlan({ baseUrl, accessToken, userId }, onProgress) {
  const series = await fetchAllItems({
    baseUrl, accessToken, userId,
    params: { IncludeItemTypes: 'Series', Recursive: 'true', Fields: 'ProviderIds,OriginalTitle' },
  });
  const seriesById = new Map(series.map((s) => [s.Id, s]));
  const eps = await fetchAllItems({
    baseUrl, accessToken, userId,
    params: {
      IncludeItemTypes: 'Episode',
      Recursive: 'true',
      Fields: 'Path,MediaSources,ProviderIds,OriginalTitle',
      IsMissing: 'false',
    },
    onProgress,
  });

  // (sorozat, évad, epizód) egyediség: ha két fájl ugyanarra az epizódra mutat, egyik sem automatikus.
  const seen = new Map();
  for (const e of eps) {
    const k = `${e.SeriesId}|${e.ParentIndexNumber}|${e.IndexNumber}`;
    seen.set(k, (seen.get(k) || 0) + 1);
  }

  const rows = eps.map((e) => {
    const s = seriesById.get(e.SeriesId) || {};
    const seriesName = s.OriginalTitle || e.SeriesName || '';
    const path = e.MediaSources?.[0]?.Path || e.Path || '';
    const size = e.MediaSources?.[0]?.Size ?? null;
    const file = baseName(path);
    const [stem, ext] = splitExt(file);
    const reasons = []; // miért nem automatikus
    let status = 'javasolt';

    const skip = (why) => {
      status = 'kihagyva';
      reasons.push(why);
    };
    const review = (why) => {
      if (status === 'javasolt') status = 'átnézendő';
      reasons.push(why);
    };

    if (PODCAST_RULES.some((r) => r.test(seriesName) || r.test(e.SeriesName || ''))) skip('Podcast: külön szabály vonatkozik rá');
    if (!path) skip('Nincs fájlútvonal');
    if (typeof e.ParentIndexNumber !== 'number' || typeof e.IndexNumber !== 'number') skip('Hiányzó évad- vagy epizódszám');
    if (e.IndexNumberEnd && e.IndexNumberEnd !== e.IndexNumber) skip('Többepizódos fájl');

    const title = (e.Name || '').trim();
    const tmdbSeries = s.ProviderIds?.Tmdb || null;
    const tmdbEpisode = e.ProviderIds?.Tmdb || null;
    if (status !== 'kihagyva') {
      if (!tmdbSeries) review('A sorozatnak nincs TMDb-azonosítója');
      if (!tmdbEpisode) review('Az epizódnak nincs TMDb-azonosítója');
      if (!title) review('Nincs epizódcím');
      else if (GENERIC_TITLE.test(title)) review('Általános cím („Episode N”)');
      const parsed = parseSxxExx(file) || parseSxxExx(path);
      if (!parsed) review('A fájlnévben nincs SxxExx jelölés (a Jellyfin máshonnan olvasta ki)');
      else if (parsed.season !== e.ParentIndexNumber || parsed.episode !== e.IndexNumber) {
        review(`A fájlnév (S${pad(parsed.season)}E${pad(parsed.episode)}) eltér a Jellyfin adatától`);
      }
      if (seen.get(`${e.SeriesId}|${e.ParentIndexNumber}|${e.IndexNumber}`) > 1) review('Több fájl is ugyanarra az epizódra mutat');
      if (!safeName(seriesName)) review('A sorozatcím fájlnévnek nem használható');
    }

    const newStem =
      status === 'kihagyva' || !safeName(seriesName)
        ? null
        : [safeName(seriesName), `S${pad(e.ParentIndexNumber)}E${pad(e.IndexNumber)}`, safeName(title)].filter(Boolean).join(' - ');
    if (newStem && newStem === stem && status === 'javasolt') status = 'már megfelelő';

    return {
      status,
      reasons,
      jellyfinId: e.Id,
      series: seriesName,
      seriesTmdbId: tmdbSeries,
      season: e.ParentIndexNumber ?? null,
      episode: e.IndexNumber ?? null,
      title,
      episodeTmdbId: tmdbEpisode,
      played: Boolean(e.UserData?.Played),
      path,
      sizeBytes: size,
      runtimeMinutes: e.RunTimeTicks ? Math.round(e.RunTimeTicks / 600000000) : null,
      newPath: newStem ? dirOf(path) + newStem + ext : null,
      newName: newStem ? newStem + ext : null,
    };
  });

  const counts = rows.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
  return {
    generatedAt: new Date().toISOString(),
    note:
      'Csak terv: nem módosít semmit. A „javasolt” sorok minden jelenleg ellenőrizhető feltételen átmentek; ' +
      'a TMDb-epizódhossz egyeztetése még hátra van (runtimeChecked=false), és a seedelő fájlokat a végrehajtás előtt ki kell hagyni.',
    runtimeChecked: false,
    counts,
    items: rows,
  };
}
