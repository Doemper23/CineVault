// Technikai adatok egy filmről (felbontás, HDR, kódekek, hangsávok, feliratok) a Jellyfin MediaSources/MediaStreams
// mezőiből, egységes, ember által olvasható formára hozva. Csak az adatlap megnyitásakor kérjük le (egy kérés),
// és a munkamenet idejére megjegyezzük.
import { getCurrentDeviceId } from './jellyfinApi';

const cache = new Map();

const headers = (accessToken) => ({
  'X-Emby-Authorization': `MediaBrowser Client="CineVault", Device="WebBrowser", DeviceId="${getCurrentDeviceId()}", Version="1.0.0"`,
  'X-Emby-Token': accessToken,
});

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

  return {
    name: src.Name || null,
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
  };
}

export function normalizeSpecs(item) {
  const sources = (item.MediaSources || []).map(normalizeSource);
  return { sources };
}
