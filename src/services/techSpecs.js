// Technikai adatok egy filmről (felbontás, HDR, kódekek, hangsávok, feliratok) a Jellyfin MediaSources/MediaStreams
// mezőiből, egységes, ember által olvasható formára hozva. Csak az adatlap megnyitásakor kérjük le (egy kérés),
// és a munkamenet idejére megjegyezzük.
import { getCurrentDeviceId } from './jellyfinApi';

const cache = new Map();

const headers = (accessToken) => ({
  Authorization: `MediaBrowser Client="CineVault", Device="WebBrowser", DeviceId="${getCurrentDeviceId()}", Version="1.0.0", Token="${accessToken}"`,
});

// Egy film gyorsítótárazott adatainak eldobása (pl. felirat letöltése után, hogy a friss állapot töltődjön be).
export function invalidateTechSpecs(userId, itemId) {
  cache.delete(`${userId}:${itemId}`);
}

export async function fetchTechSpecs({ baseUrl, accessToken, userId, itemId }) {
  const key = `${userId}:${itemId}`;
  if (cache.has(key)) return cache.get(key);
  // Az újabb Jellyfin a /Items/{id}?userId= alakot, a régebbi a /Users/{userId}/Items/{id} alakot ismeri.
  let res = await fetch(`${baseUrl}/Items/${itemId}?userId=${encodeURIComponent(userId)}`, { headers: headers(accessToken) });
  if (!res.ok) res = await fetch(`${baseUrl}/Users/${userId}/Items/${itemId}`, { headers: headers(accessToken) });
  if (!res.ok) throw new Error(`A technikai adatok nem tölthetők be (${res.status})`);
  const item = await res.json();
  const specs = normalizeSpecs(item);
  cache.set(key, specs);
  return specs;
}

// ---------- Egységesítés ----------

let langNames = null;
function languageName(code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c || c === 'und' || c === 'mis' || c === 'zxx') return null;
  try {
    langNames = langNames || new Intl.DisplayNames(['hu'], { type: 'language' });
    const name = langNames.of(c);
    return name && name !== c && name !== 'root' ? name : c.toUpperCase();
  } catch {
    return c.toUpperCase();
  }
}

// Felbontási osztály a szélességből (szélesvásznú filmeknél a magasság kisebb, pl. 1920×800 is 1080p).
function resolutionClass(w, h) {
  if (!w && !h) return null;
  if (w >= 3200 || h >= 1800) return '4K (2160p)';
  if (w >= 1800 || h >= 1000) return 'Full HD (1080p)';
  if (w >= 1200 || h >= 700) return 'HD (720p)';
  // SD-nél a 480p/576p a levágott (szélesvásznú) képből nem dönthető el biztosan: a pontos méret mellette áll.
  return 'SD';
}
const resolutionShort = (w, h) => {
  if (w >= 3200 || h >= 1800) return '4K';
  if (w >= 1800 || h >= 1000) return '1080p';
  if (w >= 1200 || h >= 700) return '720p';
  return 'SD';
};

const HDR_NAMES = {
  DOVI: 'Dolby Vision',
  DOVIWithHDR10: 'Dolby Vision + HDR10',
  DOVIWithHDR10Plus: 'Dolby Vision + HDR10+',
  DOVIWithHLG: 'Dolby Vision + HLG',
  DOVIWithSDR: 'Dolby Vision',
  HDR10: 'HDR10',
  HDR10Plus: 'HDR10+',
  HLG: 'HLG',
  SDR: 'SDR',
};
function dynamicRange(v) {
  if (v.VideoRangeType && HDR_NAMES[v.VideoRangeType]) return HDR_NAMES[v.VideoRangeType];
  if (v.VideoDoViTitle) return 'Dolby Vision';
  if (v.VideoRange === 'HDR') return 'HDR';
  return 'SDR';
}

const VIDEO_CODECS = {
  hevc: 'HEVC (H.265)',
  h265: 'HEVC (H.265)',
  h264: 'H.264 (AVC)',
  avc: 'H.264 (AVC)',
  av1: 'AV1',
  vp9: 'VP9',
  vp8: 'VP8',
  mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4 Part 2',
  vc1: 'VC-1',
};

function audioCodec(a) {
  const codec = String(a.Codec || '').toLowerCase();
  const extra = `${a.Profile || ''} ${a.DisplayTitle || ''} ${a.Title || ''}`.toLowerCase();
  const atmos = /atmos|joc/.test(extra);
  switch (codec) {
    case 'truehd':
      return atmos ? 'Dolby TrueHD Atmos' : 'Dolby TrueHD';
    case 'eac3':
      return atmos ? 'Dolby Digital Plus Atmos' : 'Dolby Digital Plus';
    case 'ac3':
      return 'Dolby Digital';
    case 'dts':
    case 'dca':
      if (/dts:x|dts-x/.test(extra)) return 'DTS:X';
      if (/hd ma|hd-ma|master audio/.test(extra)) return 'DTS-HD Master Audio';
      if (/hra|high resolution/.test(extra)) return 'DTS-HD High Resolution';
      if (/express/.test(extra)) return 'DTS Express';
      return 'DTS';
    case 'aac':
      return 'AAC';
    case 'flac':
      return 'FLAC';
    case 'opus':
      return 'Opus';
    case 'vorbis':
      return 'Vorbis';
    case 'mp3':
      return 'MP3';
    case 'mp2':
      return 'MP2';
    case 'alac':
      return 'ALAC';
    default:
      if (codec.startsWith('pcm')) return 'PCM (tömörítetlen)';
      return codec ? codec.toUpperCase() : 'Ismeretlen';
  }
}
const LOSSLESS = new Set(['Dolby TrueHD', 'Dolby TrueHD Atmos', 'DTS-HD Master Audio', 'DTS:X', 'FLAC', 'ALAC', 'PCM (tömörítetlen)']);

function channelLabel(a) {
  const n = a.Channels || 0;
  const layout = String(a.ChannelLayout || '').toLowerCase();
  if (/7\.1/.test(layout) || n === 8) return '7.1';
  if (/6\.1/.test(layout) || n === 7) return '6.1';
  if (/5\.1/.test(layout) || n === 6) return '5.1';
  if (/5\.0/.test(layout) || n === 5) return '5.0';
  if (/stereo/.test(layout) || n === 2) return '2.0 sztereó';
  if (/mono/.test(layout) || n === 1) return '1.0 mono';
  return n ? `${n} csatorna` : null;
}

const kbps = (bps) => (bps > 0 ? `${Math.round(bps / 1000)} kb/s` : null);
const mbps = (bps) => (bps > 0 ? `${(bps / 1e6).toFixed(bps >= 1e7 ? 0 : 1)} Mb/s` : null);
const gb = (bytes) => (bytes > 0 ? `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB` : null);

// ---------- Cserére jelölés ----------
// Szándékosan egyszerű, kiírt szabályok; a küszöbök a VIDEÓ bitrátájára vonatkoznak (ha nincs, a teljesre).
const LEGACY_VIDEO = new Set(['mpeg4', 'msmpeg4v3', 'msmpeg4v2', 'msmpeg4', 'mpeg2video', 'mpeg1video', 'vc1', 'wmv3', 'wmv2', 'wmv1', 'h263', 'rv40', 'rv30', 'theora']);
const LEGACY_CONTAINER = new Set(['avi', 'wmv', 'asf', 'mpg', 'mpeg', 'vob', 'rm', 'rmvb', 'flv', '3gp']);
const EFFICIENT = new Set(['hevc', 'h265', 'av1', 'vp9']);
export const REPLACE_RULES = [
  'SD felbontás (720 képpontnál keskenyebb)',
  '720p felbontás',
  'Elavult videókodek (XviD/DivX, MPEG-1/2, VC-1, WMV, RealVideo…)',
  'Elavult konténer (AVI, WMV, MPG, VOB, RMVB, FLV…)',
  'Alacsony videóbitráta: 1080p H.264 < 5 Mb/s, 1080p HEVC/AV1 < 3 Mb/s, 4K < 12 Mb/s',
];
function replaceReasons(src) {
  const out = [];
  const v = src.raw;
  if (v.resKey === 'SD') out.push('SD felbontás');
  else if (v.resKey === '720p') out.push('csak 720p');
  if (LEGACY_VIDEO.has(v.codecKey)) out.push(`elavult kódek (${src.video?.codec || v.codecKey})`);
  if (LEGACY_CONTAINER.has(v.containerKey)) out.push(`elavult konténer (${v.containerKey.toUpperCase()})`);
  const bps = v.videoBps || v.totalBps;
  if (bps > 0) {
    const efficient = EFFICIENT.has(v.codecKey);
    if (v.resKey === '4K' && bps < 12e6) out.push(`alacsony bitráta 4K-hoz (${mbps(bps)})`);
    if (v.resKey === '1080p' && bps < (efficient ? 3e6 : 5e6)) out.push(`alacsony bitráta 1080p-hez (${mbps(bps)})`);
  }
  return out;
}

const RES_ORDER = { '4K': 4, '1080p': 3, '720p': 2, SD: 1 };

// Kódekcsoport a szűrőhöz.
export function codecGroup(codecKey) {
  if (codecKey === 'hevc' || codecKey === 'h265') return 'HEVC';
  if (codecKey === 'h264' || codecKey === 'avc') return 'H.264';
  if (codecKey === 'av1') return 'AV1';
  if (LEGACY_VIDEO.has(codecKey)) return 'Elavult';
  return 'Egyéb';
}
export const formatSize = (bytes) => gb(bytes);
export const formatBitrate = (bps) => mbps(bps);

// A „nincs kép” többnyire azt jelenti, hogy a Jellyfin nem tudta elemezni a fájlt, nem azt, hogy tényleg nincs benne.
function noVideoReason(src, streams) {
  if (/\.iso$/i.test(src.Path || '') || /^(iso|bluray|dvd)$/i.test(src.VideoType || '')) return 'lemezkép (ISO/BDMV), a Jellyfin nem elemzi';
  return streams.length ? 'csak hang vagy felirat van benne, kép nincs' : 'a Jellyfin nem tudta elemezni: hiányos, sérült vagy még másolódik';
}

function normalizeSource(src) {
  const streams = src.MediaStreams || [];
  const v = streams.find((s) => s.Type === 'Video');
  const audio = streams
    .filter((s) => s.Type === 'Audio')
    .map((a) => {
      const format = audioCodec(a);
      return {
        language: languageName(a.Language),
        format,
        channels: channelLabel(a),
        lossless: LOSSLESS.has(format),
        bitrate: kbps(a.BitRate),
        isDefault: Boolean(a.IsDefault),
        commentary: /comment/i.test(`${a.Title || ''} ${a.DisplayTitle || ''}`),
      };
    });
  const subs = streams.filter((s) => s.Type === 'Subtitle');
  const subtitleLanguages = [...new Set(subs.map((s) => languageName(s.Language)).filter(Boolean))];

  const video = v
    ? {
        resolution: resolutionClass(v.Width, v.Height),
        short: resolutionShort(v.Width, v.Height),
        pixels: v.Width && v.Height ? `${v.Width}×${v.Height}` : null,
        range: dynamicRange(v),
        codec: VIDEO_CODECS[String(v.Codec || '').toLowerCase()] || (v.Codec ? String(v.Codec).toUpperCase() : null),
        bitDepth: v.BitDepth ? `${v.BitDepth} bit` : null,
        frameRate: v.RealFrameRate || v.AverageFrameRate ? `${Math.round((v.RealFrameRate || v.AverageFrameRate) * 1000) / 1000} fps` : null,
        bitrate: mbps(v.BitRate),
      }
    : null;

  // Rövid összefoglaló: a legjobb (nem kommentár) hangsáv a formátum és a csatornaszám alapján.
  const rank = (a) => (a.lossless ? 100 : 0) + (/atmos|dts:x/i.test(a.format) ? 50 : 0) + parseFloat(a.channels || '0');
  const best = [...audio].filter((a) => !a.commentary).sort((x, y) => rank(y) - rank(x))[0];

  const fileName = src.Path ? String(src.Path).split(/[\\/]/).pop() : null;
  const out = {
    id: src.Id || null,
    minutes: src.RunTimeTicks ? Math.round(src.RunTimeTicks / 600000000) : 0,
    name: src.Name || null,
    path: src.Path || null,
    fileName,
    container: src.Container ? String(src.Container).toUpperCase() : null,
    size: gb(src.Size),
    totalBitrate: mbps(src.Bitrate),
    video,
    audio,
    subtitleLanguages,
    subtitleCount: subs.length,
    summary: [
      video?.short,
      video && video.range !== 'SDR' ? video.range : null,
      best ? `${best.format} ${best.channels || ''}`.trim() : null,
    ].filter(Boolean),
    bestAudio: best || null,
    // Nyers értékek a szűréshez és rendezéshez.
    raw: {
      resKey: v ? resolutionShort(v.Width, v.Height) : null,
      resRank: v ? RES_ORDER[resolutionShort(v.Width, v.Height)] : 0,
      pixels: v ? (v.Width || 0) * (v.Height || 0) : 0,
      hdr: v ? dynamicRange(v) !== 'SDR' : false,
      codecKey: v ? String(v.Codec || '').toLowerCase() : '',
      containerKey: String(src.Container || '').toLowerCase().split(',')[0],
      videoBps: v?.BitRate || 0,
      totalBps: src.Bitrate || 0,
      sizeBytes: src.Size || 0,
      lossless: audio.some((a) => a.lossless),
      immersive: audio.some((a) => /atmos|dts:x/i.test(a.format)),
      maxChannels: Math.max(0, ...streams.filter((x) => x.Type === 'Audio').map((x) => x.Channels || 0)),
    },
  };
  out.replaceReasons = v ? replaceReasons(out) : [noVideoReason(src, streams)];
  return out;
}

export function normalizeSpecs(item) {
  let raw = item.MediaSources || [];
  // Ha a lista csak MediaStreams-et ad (forrás nélkül), egyetlen forrásként kezeljük.
  if (!raw.length && item.MediaStreams?.length) {
    raw = [{ MediaStreams: item.MediaStreams, Container: item.Container, Path: item.Path, Size: item.Size }];
  }
  const sources = raw.map(normalizeSource);
  // A legjobb verzió: legnagyobb képpontszám, azon belül nagyobb bitráta.
  const best = [...sources].sort(
    (a, b) => b.raw.pixels - a.raw.pixels || (b.raw.videoBps || b.raw.totalBps) - (a.raw.videoBps || a.raw.totalBps)
  )[0] || null;
  return { sources, best };
}

// Egy már ismert eredmény az adatlap gyorsítótárába (a Specs oldal betöltése után nem kell újra kérni).
export function primeTechSpecs(userId, itemId, specs) {
  cache.set(`${userId}:${itemId}`, specs);
}

// Egy sorozat epizódjainak hangsávjai: Map epizódazonosító → hangsávok (ugyanaz az alak, mint a filmeknél).
export async function fetchSeriesAudio({ baseUrl, accessToken, userId, seriesId }) {
  const p = new URLSearchParams({ userId, Fields: 'MediaStreams', EnableImages: 'false', EnableUserData: 'false', IsMissing: 'false' });
  const res = await fetch(`${baseUrl}/Shows/${encodeURIComponent(seriesId)}/Episodes?${p}`, { headers: headers(accessToken) });
  if (!res.ok) throw new Error(`A hangsávok nem tölthetők be (${res.status})`);
  const data = await res.json();
  return new Map((data.Items || []).map((e) => [e.Id, normalizeSpecs(e).best?.audio || []]));
}

// Ahol nincs videósáv, a lejátszási adatok lekérése új elemzésre bírja a Jellyfint; ha ettől meglesz a kép, azt használjuk.
const hasVideo = (src) => (src.MediaStreams || []).some((s) => s.Type === 'Video');
async function probeUnread(items, { baseUrl, accessToken, userId, onProgress }) {
  // shortcut: betöltésenként legfeljebb 60 fájl, hogy sok hibás fájlnál se tartson percekig
  const queue = items.flatMap((it) => (it.MediaSources || []).map((src, i) => ({ it, src, i }))).filter((x) => !hasVideo(x.src)).slice(0, 60);
  const total = queue.length;
  let done = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let x = queue.shift(); x; x = queue.shift()) {
        try {
          const res = await fetch(`${baseUrl}/Items/${encodeURIComponent(x.src.Id || x.it.Id)}/PlaybackInfo?userId=${encodeURIComponent(userId)}`, { headers: headers(accessToken), signal: AbortSignal.timeout(30000) });
          const list = res.ok ? (await res.json()).MediaSources || [] : [];
          const found = list.find((s) => s.Id === x.src.Id) || (x.it.MediaSources.length === 1 ? list[0] : null);
          if (found && hasVideo(found)) x.it.MediaSources[x.i] = { ...x.src, ...found };
        } catch {
          /* marad a jelzés: nem olvasható */
        }
        onProgress?.(++done, total, 'Olvashatatlan fájlok újraelemzése');
      }
    })
  );
}

// A teljes könyvtár fájladatai lapozva, néhány párhuzamos kéréssel. Visszaad: [{ id, specs }].
export async function fetchLibrarySpecs({ baseUrl, accessToken, userId, onProgress }) {
  const PAGE = 200;
  const CONCURRENCY = 3;
  const page = async (start) => {
    const params = new URLSearchParams({
      IncludeItemTypes: 'Movie',
      Recursive: 'true',
      Fields: 'MediaSources,MediaStreams,Path',
      SortBy: 'SortName',
      StartIndex: String(start),
      Limit: String(PAGE),
      EnableImages: 'false',
      EnableUserData: 'false',
    });
    const res = await fetch(`${baseUrl}/Users/${userId}/Items?${params.toString()}`, { headers: headers(accessToken) });
    if (!res.ok) throw new Error(`A fájladatok lekérése nem sikerült (${res.status})`);
    return res.json();
  };
  const first = await page(0);
  const items = [...(first.Items || [])];
  const total = typeof first.TotalRecordCount === 'number' ? first.TotalRecordCount : items.length;
  onProgress?.(items.length, total);
  const starts = [];
  for (let i = items.length; i < total; i += PAGE) starts.push(i);
  for (let i = 0; i < starts.length; i += CONCURRENCY) {
    const pages = await Promise.all(starts.slice(i, i + CONCURRENCY).map(page));
    for (const p of pages) items.push(...(p.Items || []));
    onProgress?.(items.length, total);
  }
  await probeUnread(items, { baseUrl, accessToken, userId, onProgress });
  return items.map((it) => {
    const specs = normalizeSpecs(it);
    primeTechSpecs(userId, it.Id, specs);
    return { id: it.Id, specs };
  });
}
