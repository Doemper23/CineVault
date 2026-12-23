// Minden böngésző saját, tartós eszközazonosítót kap. A Jellyfin egy eszközazonosítóhoz egyszerre egy
// bejelentkezést tart meg: a korábbi közös azonosító miatt egy másik eszközön (pl. telefonon) való belépés
// érvénytelenítette a többi böngésző munkamenetét, ezért kellett újra és újra belépni.
function getDeviceId() {
  const KEY = 'cinevault_device_id';
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = `cinevault-${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'cinevault-web-client-01';
  }
}

let DEVICE_ID = getDeviceId();

// A fiókban tárolt Jellyfin-kapcsolat eszközazonosítója: minden eszköz ugyanazt használja, így a közös
// Jellyfin-kulcs mindenhol érvényes (a kulcs az eszközazonosítóhoz tartozik).
export function setDeviceId(id) {
  if (!id || id === DEVICE_ID) return;
  DEVICE_ID = id;
  try {
    localStorage.setItem('cinevault_device_id', id);
  } catch {
    /* ignore */
  }
}

export function getCurrentDeviceId() {
  return DEVICE_ID;
}

// A Client="CineVault" szándékosan változatlan (Jellyfin-eszközazonosság).
// Az újabb Jellyfin (12.x) az elavult X-Emby-* fejléceket 400-zal utasítja el; a szabványos
// „Authorization: MediaBrowser …” fejléc minden verzión működik (a tokent is ez hordozza).
const clientHeaders = (token) => ({
  'Content-Type': 'application/json',
  Authorization: `MediaBrowser Client="CineVault", Device="WebBrowser", DeviceId="${DEVICE_ID}", Version="1.0.0"${
    token ? `, Token="${token}"` : ''
  }`,
});

// Apple-eszköz (iPhone, iPad – az iPadOS Mac-nek hazudja magát, ezért az érintőpont is számít, –, Mac).
export function isAppleDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

// Az Infuse (Apple) közvetlen lejátszási linkje: az eredeti fájl streamje a Jellyfin szerverről. A videó szándékosan
// NEM a Cloudflare-továbbítón megy át (csak API-hívásokhoz való), hanem a valódi szervercímről; az Infuse natív
// alkalmazás, ezért CORS nem akadály. Figyelem: a link tartalmazza a Jellyfin-kulcsot, ezért csak az eszközön belül
// nyílik meg, és nem kerül naplóba vagy tárolásba.
export function infusePlayUrl({ serverUrl, accessToken, itemId, name }) {
  const base = String(serverUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base) || !accessToken || !itemId) return null;
  const stream = `${base}/Videos/${encodeURIComponent(itemId)}/stream?static=true&MediaSourceId=${encodeURIComponent(
    itemId
  )}&api_key=${encodeURIComponent(accessToken)}`;
  const params = [`url=${encodeURIComponent(stream)}`];
  if (name) params.push(`filename=${encodeURIComponent(name)}`);
  return `infuse://x-callback-url/play?${params.join('&')}`;
}

export function resolveBaseUrl(serverUrl, useProxy = false) {
  if (useProxy) {
    return '/jellyfin-proxy';
  }
  return (serverUrl || '').replace(/\/+$/, '');
}

export async function authenticateJellyfin({ serverUrl, username, password, useProxy = false }) {
  const baseUrl = resolveBaseUrl(serverUrl, useProxy);
  const res = await fetch(`${baseUrl}/Users/AuthenticateByName`, {
    method: 'POST',
    headers: clientHeaders(),
    body: JSON.stringify({
      Username: username,
      Pw: password,
    }),
  });

  if (!res.ok) {
    throw new Error(`Belépési hiba (${res.status}): Ellenőrizd a felhasználónevet, jelszót vagy a CORS proxy beállítást.`);
  }

  const data = await res.json();
  return {
    accessToken: data.AccessToken,
    userId: data.User?.Id,
    userName: data.User?.Name || username,
    serverId: data.ServerId,
    baseUrl,
  };
}

const LANG_NAMES = {
  ita: 'Italian', eng: 'English', fra: 'French', fre: 'French', deu: 'German', ger: 'German', spa: 'Spanish',
  jpn: 'Japanese', kor: 'Korean', zho: 'Chinese', chi: 'Chinese', hun: 'Hungarian', rus: 'Russian', por: 'Portuguese',
  swe: 'Swedish', dan: 'Danish', nor: 'Norwegian', fin: 'Finnish', pol: 'Polish', ces: 'Czech', cze: 'Czech',
  nld: 'Dutch', dut: 'Dutch', tur: 'Turkish', ell: 'Greek', gre: 'Greek', heb: 'Hebrew', ara: 'Arabic', hin: 'Hindi',
  tha: 'Thai', fas: 'Persian', per: 'Persian', ron: 'Romanian', rum: 'Romanian', cat: 'Catalan', isl: 'Icelandic',
};

// Két lépésben töltünk: a könnyű lista (cím, év, műfaj, plakát) gyorsan megjelenik, a nehéz mezők
// (szereplők, leírás) utána érkeznek a fetchMovieDetails-szel.
// ids: csak ezeket a filmeket kéri le (pl. az új filmek részleteihez); nélküle a teljes könyvtárat.
export async function fetchJellyfinMovies({ baseUrl, accessToken, userId, withDetails = false, ids = null }) {
  const fields = [
    ...(withDetails ? ['Overview', 'People'] : []),
    'Genres',
    'Tags',
    'ProductionLocations',
    'CommunityRating',
    'CriticRating',
    'OfficialRating',
    'PremiereDate',
    'DateCreated',
    'RunTimeTicks',
    'UserData',
    'OriginalTitle',
    'ProviderIds',
  ].join(',');

  // Az első lap megadja az összes darabszámot, a többi lapot párhuzamosan kérjük le.
  const PAGE_SIZE = 250;
  const CONCURRENCY = 4;

  const fetchPage = async (startIndex, idChunk = null) => {
    const params = new URLSearchParams({
      IncludeItemTypes: 'Movie',
      Recursive: 'true',
      Fields: fields,
      SortBy: 'SortName',
      SortOrder: 'Ascending',
      StartIndex: String(startIndex),
      Limit: String(PAGE_SIZE),
      EnableImageTypes: 'Primary',
      ImageTypeLimit: '1',
    });
    if (idChunk) params.set('Ids', idChunk.join(','));
    const res = await fetch(`${baseUrl}/Users/${userId}/Items?${params.toString()}`, {
      headers: clientHeaders(accessToken),
    });
    if (!res.ok) {
      throw Object.assign(new Error(`Könyvtár lekérési hiba (${res.status})`), { status: res.status });
    }
    return res.json();
  };

  const items = [];
  if (ids) {
    const ID_CHUNK = 80;
    const chunks = [];
    for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
      const pages = await Promise.all(chunks.slice(i, i + CONCURRENCY).map((c) => fetchPage(0, c)));
      for (const p of pages) items.push(...(p.Items || []));
    }
  } else {
    const first = await fetchPage(0);
    items.push(...(first.Items || []));
    const total = typeof first.TotalRecordCount === 'number' ? first.TotalRecordCount : items.length;
    const starts = [];
    for (let i = items.length; i < total; i += PAGE_SIZE) starts.push(i);
    for (let i = 0; i < starts.length; i += CONCURRENCY) {
      const pages = await Promise.all(starts.slice(i, i + CONCURRENCY).map((st) => fetchPage(st)));
      for (const p of pages) items.push(...(p.Items || []));
    }
  }

  const palettes = [
    ['#1e3a8a', '#3b82f6', '#dbeafe'],
    ['#7c2d12', '#f59e0b', '#fef3c7'],
    ['#064e3b', '#10b981', '#d1fae5'],
    ['#581c87', '#c084fc', '#f3e8ff'],
    ['#881337', '#fb7185', '#ffe4e6'],
  ];

  return items.map((item, idx) => {
    const people = item.People || [];
    const namesOf = (pred) => [...new Set(people.filter(pred).map((p) => p.Name).filter(Boolean))];
    const directors = namesOf((p) => p.Type === 'Director');
    const writers = namesOf((p) => p.Type === 'Writer');
    // A Jellyfin alapból nem tárol operatőrt; ha egy szolgáltató mégis felvesz (külön típusként vagy
    // „Director of Photography” szerepként), azt is felismerjük.
    const cinematographers = namesOf(
      (p) => p.Type === 'Cinematographer' || /director of photography|cinematograph/i.test(p.Role || '')
    );
    const actors = namesOf((p) => p.Type === 'Actor' || p.Type === 'GuestStar').slice(0, 15);

    const runtimeMinutes = item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600000000) : 0;

    return {
      id: item.Id,
      name: item.Name,
      originalTitle: item.OriginalTitle || item.Name,
      year: item.ProductionYear || (item.PremiereDate ? new Date(item.PremiereDate).getFullYear() : 0),
      premiereDate: item.PremiereDate || '',
      dateCreated: item.DateCreated || '',
      datePlayed: item.UserData?.LastPlayedDate || null,
      playCount: item.UserData?.PlayCount || 0,
      runtimeMinutes,
      communityRating: item.CommunityRating || 0,
      criticRating: item.CriticRating || 0,
      officialRating: item.OfficialRating || 'NR',
      genres: item.Genres || [],
      tags: item.Tags || [],
      countries: item.ProductionLocations || [],
      director: withDetails ? directors.join(', ') || 'Ismeretlen rendező' : '',
      directors,
      writers,
      cinematographers,
      actors,
      overview: withDetails ? item.Overview || 'Nincs elérhető szinopszis a Jellyfin metaadatokban.' : '',
      played: Boolean(item.UserData?.Played),
      hasPrimaryImage: Boolean(item.ImageTags?.Primary),
      posterUrl: item.ImageTags?.Primary
        ? `${baseUrl}/Items/${item.Id}/Images/Primary?fillHeight=450&fillWidth=300&quality=80&tag=${item.ImageTags.Primary}&api_key=${accessToken}`
        : null,
      backdropUrl: item.BackdropImageTags?.length
        ? `${baseUrl}/Items/${item.Id}/Images/Backdrop/0?maxWidth=900&quality=70&tag=${item.BackdropImageTags[0]}&api_key=${accessToken}`
        : null,
      tmdbId: item.ProviderIds?.Tmdb || item.ProviderIds?.tmdb || null,
      imdbId: item.ProviderIds?.Imdb || item.ProviderIds?.imdb || null,
      hasOverview: Boolean(item.Overview),
      detailsLoaded: withDetails,
      audioLanguages: [
        ...new Set(
          (item.MediaStreams || [])
            .filter((st) => st.Type === 'Audio' && st.Language)
            .map((st) => LANG_NAMES[String(st.Language).toLowerCase()])
            .filter(Boolean)
        ),
      ],
      palette: palettes[idx % palettes.length],
    };
  });
}

export async function fetchMovieDetails({ baseUrl, accessToken, userId, ids = null }) {
  if (ids && !ids.length) return new Map();
  const full = await fetchJellyfinMovies({ baseUrl, accessToken, userId, withDetails: true, ids });
  return new Map(
    full.map((m) => [m.id, pickDetails(m)])
  );
}

// A „director” mező vesszővel összefűzött szöveg (a demóban és a régi gyorsítótárban csak ez van).
export function directorsOf(m) {
  if (m.directors?.length) return m.directors;
  if (!m.director || m.director === 'Ismeretlen rendező') return [];
  return m.director.split(',').map((d) => d.trim()).filter(Boolean);
}

// Egy film összes ismert közreműködője (rendező, író, operatőr, színész) – a kereséshez és a személyszűrőhöz.
export function peopleOf(m) {
  return [...directorsOf(m), ...(m.writers || []), ...(m.cinematographers || []), ...(m.actors || [])];
}

// A második betöltési lépésben érkező (nehéz) mezők.
export function pickDetails(m) {
  return {
    director: m.director,
    directors: m.directors || [],
    writers: m.writers || [],
    cinematographers: m.cinematographers || [],
    actors: m.actors,
    overview: m.overview,
    hasOverview: m.hasOverview,
    detailsLoaded: true,
  };
}

export function mergeDetails(movies, details) {
  if (!details) return movies;
  return movies.map((m) => (details.has(m.id) ? { ...m, ...details.get(m.id) } : m));
}

export async function syncListToJellyfinCollection({ baseUrl, accessToken, listName, movieIds }) {
  const realIds = movieIds.filter((id) => !id.startsWith('demo-'));
  if (realIds.length === 0) {
    throw new Error('Csak élő Jellyfin szerverről származó filmek szinkronizálhatók Collectionként.');
  }

  const params = new URLSearchParams({
    Name: listName,
    Ids: realIds.join(','),
    IsLocked: 'false',
  });

  const res = await fetch(`${baseUrl}/Collections?${params.toString()}`, {
    method: 'POST',
    headers: clientHeaders(accessToken),
  });

  if (!res.ok) {
    throw new Error(`Jellyfin Collection létrehozási hiba (${res.status})`);
  }

  return await res.json();
}

// ---------- Azonosítás (Jellyfin saját metaadat-keresője; admin jog kell) ----------
export async function remoteSearchMovie({ baseUrl, accessToken, itemId, name, year, tmdbId, imdbId, kind = 'Movie' }) {
  const providerIds = {};
  if (tmdbId) providerIds.Tmdb = String(tmdbId);
  if (imdbId) providerIds.Imdb = String(imdbId);
  const res = await fetch(`${baseUrl}/Items/RemoteSearch/${kind}`, {
    method: 'POST',
    headers: clientHeaders(accessToken),
    body: JSON.stringify({
      SearchInfo: { Name: name || '', Year: year || null, ProviderIds: providerIds },
      ItemId: itemId,
      IncludeDisabledProviders: true,
    }),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('A Jellyfin megtagadta a keresést: ehhez admin jogú Jellyfin-felhasználó kell.');
  }
  if (!res.ok) throw new Error(`Jellyfin keresési hiba (${res.status})`);
  return await res.json();
}

export async function applyRemoteSearch({ baseUrl, accessToken, itemId, result }) {
  const res = await fetch(`${baseUrl}/Items/RemoteSearch/Apply/${itemId}?replaceAllImages=true`, {
    method: 'POST',
    headers: clientHeaders(accessToken),
    body: JSON.stringify(result),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('A Jellyfin megtagadta a módosítást: ehhez admin jogú Jellyfin-felhasználó kell.');
  }
  if (!res.ok) throw new Error(`Jellyfin azonosítási hiba (${res.status})`);
}

// ---------- Látott / nem látott visszaírása a Jellyfinbe (a felhasználó saját állapota, nem kell admin jog) ----------
// A régebbi útvonal (/Users/{id}/PlayedItems/{id}) az újabb szervereken elavult; ha 404/405, az újat próbáljuk.
export async function setPlayedState({ baseUrl, accessToken, userId, itemId, played }) {
  const method = played ? 'POST' : 'DELETE';
  const headers = clientHeaders(accessToken);
  const attempt = (path) => fetch(`${baseUrl}${path}`, { method, headers });
  let res = await attempt(`/Users/${encodeURIComponent(userId)}/PlayedItems/${encodeURIComponent(itemId)}`);
  if (res.status === 404 || res.status === 405) {
    res = await attempt(`/UserPlayedItems/${encodeURIComponent(itemId)}?userId=${encodeURIComponent(userId)}`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('A Jellyfin-munkamenet lejárt, vagy nincs jogod a művelethez. Lépj be újra a Jellyfinbe.');
  }
  if (!res.ok) throw new Error(`A látott-állapot mentése nem sikerült (${res.status}).`);
}

// ---------- Feliratkeresés és -letöltés (a Jellyfin felirat-szolgáltatóin át, pl. Open Subtitles bővítmény) ----------
// A letöltött felirat a szerverre, a film mellé kerül, így minden lejátszó (Infuse, Jellyfin) látja.
// Jogosultság: „Feliratok kezelése” (vagy admin) a Jellyfin-felhasználón.
const SUB_DENIED =
  'A Jellyfin megtagadta: a felhasználódnak kell a „Feliratok kezelésének engedélyezése” jog (Jellyfin → Felhasználók → a felhasználó).';
export async function searchSubtitles({ baseUrl, accessToken, itemId, language, perfectOnly }) {
  const q = perfectOnly ? '?isPerfectMatch=true' : '';
  const res = await fetch(
    `${baseUrl}/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(language)}${q}`,
    { headers: clientHeaders(accessToken) }
  );
  if (res.status === 401 || res.status === 403) throw new Error(SUB_DENIED);
  if (!res.ok) throw new Error(`A feliratkeresés nem sikerült (${res.status}).`);
  const list = await res.json();
  return (Array.isArray(list) ? list : []).sort(
    (a, b) => (b.IsHashMatch ? 1 : 0) - (a.IsHashMatch ? 1 : 0) || (b.DownloadCount || 0) - (a.DownloadCount || 0)
  );
}
// A Jellyfinre telepített felirat-szolgáltatók (bővítmények) nevei és a szerver verziója.
// A kézi keresés az összes telepített szolgáltatót egyszerre kérdezi (SearchAllProviders), az eredményt összefésüli.
export async function fetchSubtitleSetup({ baseUrl, accessToken }) {
  const h = { headers: clientHeaders(accessToken) };
  const [opts, info] = await Promise.all([
    fetch(`${baseUrl}/Libraries/AvailableOptions?libraryContentType=movies`, h).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${baseUrl}/System/Info/Public`, h).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return {
    providers: opts ? (opts.SubtitleFetchers || []).map((f) => f.Name).filter(Boolean) : null,
    version: info?.Version || null,
  };
}

export async function downloadSubtitle({ baseUrl, accessToken, itemId, subtitleId }) {
  const res = await fetch(
    `${baseUrl}/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(subtitleId)}`,
    { method: 'POST', headers: clientHeaders(accessToken) }
  );
  if (res.status === 401 || res.status === 403) throw new Error(SUB_DENIED);
  if (!res.ok) throw new Error(`A felirat letöltése nem sikerült (${res.status}).`);
}

// ---------- Film végleges törlése (a Jellyfin a fájlt a lemezről is törli; admin vagy törlési jog kell) ----------
// Létezik-e még az elem a Jellyfinben (időtúllépés / hálózati hiba után ezzel ellenőrizzük, törlődött-e).
export async function itemExists({ baseUrl, accessToken, itemId }) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${baseUrl}/Items?Ids=${encodeURIComponent(itemId)}&Recursive=true`, {
      headers: clientHeaders(accessToken),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return (data.Items || []).length > 0;
  } catch {
    return null; // nem tudtuk megállapítani
  } finally {
    clearTimeout(t);
  }
}

export async function deleteItem({ baseUrl, accessToken, itemId }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  let res;
  try {
    res = await fetch(`${baseUrl}/Items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
      headers: clientHeaders(accessToken),
      signal: ctrl.signal,
    });
  } catch (err) {
    // Időtúllépés vagy hálózati/CORS hiba: lehet, hogy a Jellyfin közben mégis törölt.
    const gone = await itemExists({ baseUrl, accessToken, itemId });
    if (gone === false) return;
    if (err.name === 'AbortError') {
      throw new Error('A Jellyfin 60 másodperc alatt sem válaszolt a törlésre (lassú vagy lekapcsolt tárhely?). A film még megvan; ellenőrizd a Jellyfin naplóját.');
    }
    throw new Error('A törlési kérés nem jutott el a Jellyfinhez (hálózati vagy CORS hiba – a DELETE metódust a szerver/proxy talán nem engedi).');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('A Jellyfin megtagadta a törlést: a felhasználódnak kell a „Médiatartalmak törlése” jog (Jellyfin → Felhasználók → Jogosultságok).');
  }
  if (res.status === 404) throw new Error('A film már nincs a Jellyfinben (frissítsd a könyvtárat).');
  if (!res.ok) {
    const gone = await itemExists({ baseUrl, accessToken, itemId });
    if (gone === false) return;
    throw new Error(`A törlés nem sikerült (a Jellyfin ${res.status} hibát adott – valószínűleg a fájlrendszer jogosultsága: a Jellyfin-felhasználónak írási joga kell a film mappájára).`);
  }
}

// ---------- Kézi metaadat (ha sem a Jellyfin, sem a TMDB nem ismeri a filmet; admin jog kell) ----------
async function jfFetch(baseUrl, accessToken, path, init = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { ...clientHeaders(accessToken), ...(init.headers || {}) },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('A Jellyfin megtagadta a műveletet: ehhez admin jogú Jellyfin-felhasználó kell.');
  }
  return res;
}

export async function updateItemMetadata({ baseUrl, accessToken, userId, itemId, fields }) {
  let res = await jfFetch(baseUrl, accessToken, `/Items/${itemId}?userId=${encodeURIComponent(userId)}`);
  if (!res.ok) res = await jfFetch(baseUrl, accessToken, `/Users/${userId}/Items/${itemId}`);
  if (!res.ok) throw new Error(`A film adatai nem tölthetők be (${res.status})`);
  const item = await res.json();
  const next = {
    ...item,
    Name: fields.name || item.Name,
    ProductionYear: fields.year ? Number(fields.year) : item.ProductionYear,
    Overview: fields.overview ?? item.Overview,
    Genres: fields.genres?.length ? fields.genres : item.Genres,
    Tags: fields.tags?.length ? fields.tags : item.Tags,
    // Zárolás: a Jellyfin következő metaadat-frissítése ne írja felül a kézi adatokat.
    LockData: true,
  };
  const up = await jfFetch(baseUrl, accessToken, `/Items/${itemId}`, { method: 'POST', body: JSON.stringify(next) });
  if (!up.ok) throw new Error(`A mentés nem sikerült (${up.status})`);
}

// Egy epizód áthelyezése a helyes évadba és sorszámra, a TMDb adataival. A zárolás kell: enélkül egy későbbi
// teljes frissítés a fájlnévből újra a rossz számot olvasná ki.
export async function placeEpisode({ baseUrl, accessToken, userId, itemId, target }) {
  let res = await jfFetch(baseUrl, accessToken, `/Items/${itemId}?userId=${encodeURIComponent(userId)}`);
  if (!res.ok) res = await jfFetch(baseUrl, accessToken, `/Users/${userId}/Items/${itemId}`);
  if (!res.ok) throw new Error(`Az epizód nem tölthető be (${res.status})`);
  const item = await res.json();
  const next = {
    ...item,
    ParentIndexNumber: target.season,
    IndexNumber: target.episode,
    Name: target.name || item.Name,
    OriginalTitle: '',
    Overview: target.overview || '',
    PremiereDate: target.date ? `${target.date}T00:00:00.0000000Z` : null,
    ProductionYear: target.date ? Number(target.date.slice(0, 4)) : null,
    ProviderIds: target.tmdbId ? { Tmdb: String(target.tmdbId) } : {},
    LockData: true,
  };
  const up = await jfFetch(baseUrl, accessToken, `/Items/${itemId}`, { method: 'POST', body: JSON.stringify(next) });
  if (!up.ok) throw new Error(`A mentés nem sikerült (${up.status})`);
}

export async function setPosterFromUrl({ baseUrl, accessToken, itemId, imageUrl }) {
  const q = new URLSearchParams({ type: 'Primary', imageUrl });
  const res = await jfFetch(baseUrl, accessToken, `/Items/${itemId}/RemoteImages/Download?${q.toString()}`, { method: 'POST' });
  if (!res.ok) {
    throw new Error(`A plakát letöltése nem sikerült (${res.status}). Ellenőrizd, hogy a link közvetlenül képre mutat-e.`);
  }
}

export async function uploadPoster({ baseUrl, accessToken, itemId, file }) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('A kép beolvasása nem sikerült.'));
    r.readAsDataURL(file);
  });
  const base64 = String(dataUrl).split(',')[1] || '';
  const res = await jfFetch(baseUrl, accessToken, `/Items/${itemId}/Images/Primary`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'image/jpeg' },
    body: base64,
  });
  if (!res.ok) throw new Error(`A plakát feltöltése nem sikerült (${res.status})`);
}

// ---------- Sorozatok (egyszerű böngészés, epizódszintű látott-állapottal) ----------
const authHeaders = (accessToken) => (clientHeaders(accessToken));

async function getJson(url, accessToken) {
  const res = await fetch(url, { headers: authHeaders(accessToken) });
  if (!res.ok) throw Object.assign(new Error(`Jellyfin hiba (${res.status})`), { status: res.status });
  return res.json();
}

// Hány sorozat van a szerveren (a Filmek/Sorozatok kapcsoló csak akkor jelenik meg, ha > 0).
export async function fetchSeriesCount({ baseUrl, accessToken, userId }) {
  const p = new URLSearchParams({ IncludeItemTypes: 'Series', Recursive: 'true', Limit: '0' });
  const data = await getJson(`${baseUrl}/Users/${userId}/Items?${p}`, accessToken);
  return data.TotalRecordCount || 0;
}

export async function fetchSeriesList({ baseUrl, accessToken, userId }) {
  const p = new URLSearchParams({
    IncludeItemTypes: 'Series',
    Recursive: 'true',
    Fields: 'Overview,Genres,PremiereDate,DateCreated,ChildCount,RecursiveItemCount,Status,EndDate,OriginalTitle,ProviderIds,Tags,ProductionLocations',
    SortBy: 'SortName',
    SortOrder: 'Ascending',
    EnableImageTypes: 'Primary,Backdrop',
    ImageTypeLimit: '1',
  });
  const data = await getJson(`${baseUrl}/Users/${userId}/Items?${p}`, accessToken);
  return (data.Items || []).map((it) => ({
    id: it.Id,
    // Az angol cím a TMDb-ből jön (applyEnglish); addig / ha nincs, az eredeti cím látszik.
    name: it.OriginalTitle || it.Name,
    localName: it.Name,
    tmdbId: it.ProviderIds?.Tmdb || null,
    sortName: it.OriginalTitle || it.SortName || it.Name,
    year: it.ProductionYear || (it.PremiereDate ? new Date(it.PremiereDate).getFullYear() : 0),
    endYear: it.EndDate ? new Date(it.EndDate).getFullYear() : 0,
    status: it.Status || '',
    dateCreated: it.DateCreated || '',
    overview: it.Overview || '',
    genres: it.Genres || [],
    tags: it.Tags || [],
    countries: it.ProductionLocations || [],
    seasonCount: it.ChildCount || 0,
    episodeCount: it.RecursiveItemCount || 0,
    unplayed: it.UserData?.UnplayedItemCount ?? null,
    posterTag: it.ImageTags?.Primary || '',
    backdropTag: it.BackdropImageTags?.[0] || '',
  }));
}

// A sorozat szereplői/alkotói (az egyedi elem végpont mindig adja a People mezőt).
export async function fetchSeriesPeople({ baseUrl, accessToken, userId, seriesId }) {
  const it = await getJson(`${baseUrl}/Users/${userId}/Items/${encodeURIComponent(seriesId)}`, accessToken);
  const people = it.People || [];
  const names = (pred) => [...new Set(people.filter(pred).map((p) => p.Name).filter(Boolean))];
  return {
    actors: names((p) => p.Type === 'Actor').slice(0, 24),
    creators: names((p) => p.Type === 'Director' || p.Type === 'Producer' || p.Type === 'Creator').slice(0, 6),
  };
}

// Egy sorozat összes epizódja (évad szerint csoportosítható az seasonNumber mezővel).
export async function fetchSeriesEpisodes({ baseUrl, accessToken, userId, seriesId }) {
  const p = new URLSearchParams({
    userId,
    Fields: 'Overview,People,PremiereDate,RunTimeTicks,DateCreated,OriginalTitle,Path,ProviderIds',
    EnableImageTypes: 'Primary',
    ImageTypeLimit: '1',
    IsMissing: 'false',
  });
  const data = await getJson(`${baseUrl}/Shows/${encodeURIComponent(seriesId)}/Episodes?${p}`, accessToken);
  return (data.Items || []).map((e) => {
    const people = e.People || [];
    const names = (pred) => [...new Set(people.filter(pred).map((x) => x.Name).filter(Boolean))];
    return {
      id: e.Id,
      name: e.Name || 'Epizód',
      baseTitle: baseTitleOf(e.Name, e.OriginalTitle),
      seasonId: e.SeasonId || '',
      seasonNumber: typeof e.ParentIndexNumber === 'number' ? e.ParentIndexNumber : 0,
      noSeason: typeof e.ParentIndexNumber !== 'number',
      episodeIndex: e.IndexNumber ?? null,
      path: e.Path || '',
      identified: Object.values(e.ProviderIds || {}).some(Boolean),
      seasonName: e.SeasonName || '',
      number: typeof e.IndexNumber === 'number' ? e.IndexNumber : titleNumberOf(e.Name),
      titleNumber: titleNumberOf(e.Name),
      numberEnd: typeof e.IndexNumberEnd === 'number' ? e.IndexNumberEnd : null,
      overview: e.Overview || '',
      premiereDate: e.PremiereDate || '',
      runtimeMinutes: e.RunTimeTicks ? Math.round(e.RunTimeTicks / 600000000) : 0,
      played: Boolean(e.UserData?.Played),
      thumbUrl: e.ImageTags?.Primary
        ? `${baseUrl}/Items/${e.Id}/Images/Primary?fillWidth=400&quality=75&api_key=${accessToken}`
        : null,
      directors: names((x) => x.Type === 'Director'),
      writers: names((x) => x.Type === 'Writer'),
      // A comptrollerek „Actor” típusú szereplőként, „Comptroller” szereppel vannak mentve (az NFO-ban is szerepként).
      actors: names((x) => x.Type === 'Actor' && x.Role !== COMPTROLLER_ROLE),
      guests: names((x) => x.Type === 'GuestStar'),
      comptrollers: names((x) => x.Type === 'Actor' && x.Role === COMPTROLLER_ROLE),
    };
  });
}

// A képek URL-je nem kerül a gyorsítótárba (a token változhat), ezért futáskor állítjuk össze.
// A tag paraméter miatt a Jellyfin hosszú lejáratú gyorsítótár-fejlécet küld, így a képek másodszorra azonnal megjelennek.
export function withSeriesImages(list, { baseUrl, accessToken }) {
  return (list || []).map((s) => ({
    ...s,
    posterUrl: s.posterTag
      ? `${baseUrl}/Items/${s.id}/Images/Primary?fillHeight=450&fillWidth=300&quality=80&tag=${s.posterTag}&api_key=${accessToken}`
      : null,
    backdropUrl: s.backdropTag
      ? `${baseUrl}/Items/${s.id}/Images/Backdrop/0?maxWidth=1000&quality=70&tag=${s.backdropTag}&api_key=${accessToken}`
      : null,
  }));
}

// ---------- Sorozatok frissítése: új fájlok keresése a szerveren és hiányzó metaadatok (TMDb) pótlása ----------
// Mindkettő a Jellyfin saját feladata (admin jog kell hozzá); a hibát a hívó elnyeli, a lista frissítése így is megtörténik.
export async function scanLibrary({ baseUrl, accessToken }) {
  const res = await fetch(`${baseUrl}/Library/Refresh`, { method: 'POST', headers: authHeaders(accessToken) });
  return res.ok;
}

// Csak a hiányzó adatokat pótolja (ReplaceAll*=false), az epizódokkal együtt.
export async function refreshItemMetadata({ baseUrl, accessToken, itemId, replace = false }) {
  const p = new URLSearchParams({
    Recursive: 'true',
    MetadataRefreshMode: 'FullRefresh',
    ImageRefreshMode: 'FullRefresh',
    ReplaceAllMetadata: String(replace),
    ReplaceAllImages: String(replace),
  });
  const res = await fetch(`${baseUrl}/Items/${encodeURIComponent(itemId)}/Refresh?${p}`, {
    method: 'POST',
    headers: authHeaders(accessToken),
  });
  return res.ok;
}

// Egy lekérdezés összes találata, lapozva (a sorozatfájlok tervéhez ~1000 epizód).
export async function fetchAllItems({ baseUrl, accessToken, userId, params, onProgress }) {
  const PAGE = 300;
  const items = [];
  let total = Infinity;
  while (items.length < total) {
    const p = new URLSearchParams({ ...params, StartIndex: String(items.length), Limit: String(PAGE) });
    const data = await getJson(`${baseUrl}/Users/${userId}/Items?${p}`, accessToken);
    const got = data.Items || [];
    total = typeof data.TotalRecordCount === 'number' ? data.TotalRecordCount : items.length + got.length;
    items.push(...got);
    onProgress?.(items.length, total);
    if (!got.length) break;
  }
  return items;
}

// ---------- Harmontown: vendégek az epizód címében és a szereplők között ----------
// A cím alapja az OriginalTitle mezőbe kerül (így a művelet ismételhető és visszafordítható), a Name pedig
// „Alapcím (Vendég1, Vendég2)” lesz. A vendégek GuestStar szereplőként kerülnek az epizódhoz, a Name és a Cast
// mezők zárolva vannak, így a Jellyfin metaadat-frissítése nem írja felül. A Jellyfin az NFO-mentést bekapcsolt
// könyvtárnál maga végzi. Admin jog kell hozzá.
// Az alapcím: az OriginalTitle csak akkor, ha a Name abból épül („Alapcím (Vendégek)” vagy azonos); különben a Name.
// Így egy idegen eredetű OriginalTitle nem írja felül a megjelenített címet.
// Az RSS-ből jövő címek előtagja („Harmontown Podcast Episode 150:   Cím”): kulcsszó (Podcast / Episode / Ep) + sorszám + elválasztó.
// Egységesítés: NFKC (teljes szélességű kettőspont stb.), láthatatlan karakterek törlése, szóközök összevonása.
const normSpaces = (s) =>
  String(s || '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const TITLE_PREFIX = /^(?:(?:harmontown\W*)?(?:(?:podcast\W*)?(?:episode|ep)|podcast)\W*?(\d{1,3})(?!\d)[^\p{L}\p{N}]*|(\d{3})(?= - ) - )/iu;
export function titleNumberOf(name) {
  const m = TITLE_PREFIX.exec(normSpaces(name));
  return m ? Number(m[1] || m[2]) : null;
}
export function cleanTitle(name) {
  return normSpaces(name).replace(TITLE_PREFIX, '').trim();
}
export function baseTitleOf(name, originalTitle) {
  const n = String(name || '').trim();
  const o = String(originalTitle || '').trim();
  const base = o && (n === o || n.startsWith(`${o} (`) || n.endsWith(` - ${o}`)) ? o : n;
  return cleanTitle(base);
}

// Egységes cím: „043 - Cím” (podcast-sorszám), sorszám nélküli résznél „2013-05-01 - Cím” (dátum). A vendégek nem kerülnek a címbe.
export function episodeLabel(number, date) {
  if (number != null && /^\d+$/.test(String(number))) return String(number).padStart(3, '0');
  return /^\d{4}-\d{2}-\d{2}/.test(date || '') ? String(date).slice(0, 10) : '';
}
export function composeEpisodeTitle(base, label) {
  const b = String(base || '').trim();
  return label ? `${label} - ${b}` : b;
}

// overview: csak akkor kerül be, ha a Jellyfinben még nincs leírás (a meglévőt nem írjuk felül).
export const COMPTROLLER_ROLE = 'Comptroller';
export async function setEpisodeGuests({ baseUrl, accessToken, userId, itemId, guests, overview, label, title, comptrollers }) {
  let res = await jfFetch(baseUrl, accessToken, `/Items/${itemId}?userId=${encodeURIComponent(userId)}`);
  if (!res.ok) res = await jfFetch(baseUrl, accessToken, `/Users/${userId}/Items/${itemId}`);
  if (!res.ok) throw new Error(`Az epizód adatai nem tölthetők be (${res.status})`);
  const item = await res.json();
  const clean = [...new Set(guests.map((g) => String(g).trim()).filter(Boolean))];
  const base = String(title || '').trim() || baseTitleOf(item.Name, item.OriginalTitle) || item.Name;
  // Comptrollert csak akkor írunk felül, ha kaptunk listát (undefined = a meglévők maradnak).
  const comps = Array.isArray(comptrollers) ? [...new Set(comptrollers.map((g) => String(g).trim()).filter(Boolean))] : null;
  const people = (item.People || []).filter(
    (p) => p.Type !== 'GuestStar' && !(comps && p.Type === 'Actor' && p.Role === COMPTROLLER_ROLE)
  );
  clean.forEach((name) => people.push({ Name: name, Type: 'GuestStar', Role: 'Vendég' }));
  (comps || []).forEach((name) => people.push({ Name: name, Type: 'Actor', Role: COMPTROLLER_ROLE }));
  const locked = new Set([...(item.LockedFields || []), 'Name', 'Cast']);
  const addOverview = Boolean(overview && !String(item.Overview || '').trim());
  if (addOverview) locked.add('Overview');
  const next = {
    ...item,
    ...(addOverview ? { Overview: overview } : {}),
    OriginalTitle: base,
    Name: composeEpisodeTitle(base, label),
    People: people,
    LockedFields: [...locked],
  };
  const up = await jfFetch(baseUrl, accessToken, `/Items/${itemId}`, { method: 'POST', body: JSON.stringify(next) });
  if (!up.ok) throw new Error(`A mentés nem sikerült (${up.status})`);
  return { name: next.Name, baseTitle: base, guests: clean, comptrollers: comps, overview: next.Overview || '' };
}
