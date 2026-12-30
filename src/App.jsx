import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  Film,
  Tv,
  Sparkles,
  FolderHeart,
  Bookmark,
  Search,
  Dices,
  BarChart3,
  SlidersHorizontal,
  ArrowUpDown,
  Server,
  Plus,
  Trash2,
  Edit3,
  UploadCloud,
  Download,
  ArrowUp,
  ArrowDown,
  Check,
  X,
  Wand2,
  Tag,
  RefreshCw,
  LogOut,
  LayoutGrid,
  List as ListIcon,
  HardDrive,
  BookOpen,
  Trophy,
  Videotape,
} from 'lucide-react';
import { BASIC_GENRES, DEMO_MOVIES, JELLYFIN_SORT_OPTIONS } from './data/demoLibrary';
import {
  authenticateJellyfin,
  fetchJellyfinMovies,
  fetchMovieDetails,
  mergeDetails,
  pickDetails,
  peopleOf,
  syncListToJellyfinCollection,
  setDeviceId,
  getCurrentDeviceId,
  isAppleDevice,
  infusePlayUrl,
  setPlayedState,
  deleteItem,
  searchSubtitles,
  downloadSubtitle,
  fetchSubtitleSetup,
  fetchSeriesCount,
  fetchSeriesList,
} from './services/jellyfinApi';
import { readSeriesCount, writeSeriesCount, readSeriesList, writeSeriesList } from './services/seriesCache';
import { generateSmartListFromPrompt } from './services/smartListEngine';
import MoviePosterCard from './components/MoviePosterCard';
import MovieListRow from './components/MovieListRow';
import ListRow from './components/ListRow';
import { fetchTechSpecs, fetchLibrarySpecs, primeTechSpecs, invalidateTechSpecs } from './services/techSpecs';
import { loadImdb, refreshImdb, IMDB_MAX_AGE_MS } from './services/imdbData';
import { loadLetterboxd, fetchMissingLetterboxd, isLetterboxdStale } from './services/letterboxdData';
import { combinedScore, compareNullable, tmdbValue } from './services/ratings';
import SortModal from './components/SortModal';
import AddToListModal from './components/AddToListModal';
import MovieDetailModal from './components/MovieDetailModal';
import { supabase } from './services/supabaseClient';
import { signIn, signOut, loadTags, parseQuery, runSync, searchWithTags, describeFilters, TAG_SCHEMA_VERSION } from './services/tagSearch';
import IdentifyPanel from './components/IdentifyPanel';
import SlotMachineModal from './components/SlotMachineModal';
import StatsModal from './components/StatsModal';
import BulkDeleteModal from './components/BulkDeleteModal';
import SubtitleSearchModal from './components/SubtitleSearchModal';
import IdentifyModal from './components/IdentifyModal';
import ListAddSearch from './components/ListAddSearch';
import DeleteMovieModal from './components/DeleteMovieModal';
import SeriesPage from './components/SeriesPage';
import BooksPage from './components/BooksPage';
import { readLibrary, writeLibrary, readCached, writeCached } from './services/libraryCache';
import { loadBooks } from './services/booksData';
import { preloadToplists } from './services/toplists';
import { preloadTeka } from './services/teka';
import { hideSplash } from './services/splash';
import SpecsPage from './components/SpecsPage';
import ToplistsPage from './components/ToplistsPage';
import TekaPage from './components/TekaPage';
import ToplistBuilder from './components/ToplistBuilder';
import { loadCrew, fetchMissingCrew } from './services/crewData';
import ServerConnectModal from './components/ServerConnectModal';
import {
  loadUserData,
  saveUserData,
  saveJellyfin,
  readLegacyData,
  clearLegacyData,
  readLegacySession,
  clearLegacySession,
} from './services/userData';


const DEFAULT_SERVER_URL = 'https://doemper.indigo.usbx.me/jellyfin';

const INITIAL_LISTS = [];

const INITIAL_WATCHLIST = [];

// A Könyvtár nézetének beállításai (rendezés, nézet) eszközönként megmaradnak.
const VIEW_PREFS_KEY = 'dometeka_library_view';
function readViewPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(VIEW_PREFS_KEY) || '{}');
    return {
      sortBy: JELLYFIN_SORT_OPTIONS.some((o) => o.id === p.sortBy) ? p.sortBy : 'SortName',
      sortOrder: p.sortOrder === 'desc' ? 'desc' : 'asc',
      viewMode: p.viewMode === 'list' ? 'list' : 'grid',
    };
  } catch {
    return { sortBy: 'SortName', sortOrder: 'asc', viewMode: 'grid' };
  }
}

// Fokozatos kirajzolás: egyszerre csak ennyi kártya kerül a DOM-ba, görgetéskor jön a többi.
const RENDER_CHUNK = 60;

// Közvetlen link a 3D videotékába: 3dteka.domapp.link, vagy bármelyik címen ?3dteka
const OPEN_STORE = window.location.hostname.startsWith('3dteka.') || new URLSearchParams(window.location.search).has('3dteka');

export default function App() {
  const [activeTab, setActiveTab] = useState(OPEN_STORE ? 'teka' : 'library');

  const [rawMovies, setMovies] = useState([]);
  // Operatőrök a TMDb-ből (tmdbId -> nevek); a Jellyfin-adatokra ráépítve adja a „movies” listát.
  const [crewMap, setCrewMap] = useState(new Map());
  // Letterboxd-értékelések (tmdbId -> { rating, count, slug, fetchedAt }).
  const [lbMap, setLbMap] = useState(new Map());
  // IMDb-értékelések (imdbId -> { rating, votes, fetchedAt }).
  const [imdbMap, setImdbMap] = useState(new Map());
  // A dúsított filmobjektumokat újrahasznosítjuk, amíg a forrásuk nem változik: így a háttérben érkező
  // adagok csak az érintett kártyákat rajzoltatják újra (React.memo), nem az egész könyvtárat.
  const enrichCache = useRef(new Map());
  const movies = useMemo(() => {
    const prev = enrichCache.current;
    const next = new Map();
    const out = rawMovies.map((m) => {
      const key = m.tmdbId ? String(m.tmdbId) : null;
      const crew = key ? crewMap.get(key) : undefined;
      const lb = key ? lbMap.get(key) : undefined;
      const imdbKey = m.imdbId || crew?.imdbId || null;
      const imdb = imdbKey ? imdbMap.get(imdbKey) : undefined;
      const hit = prev.get(m.id);
      if (hit && hit.src === m && hit.crew === crew && hit.lb === lb && hit.imdb === imdb) {
        next.set(m.id, hit);
        return hit.out;
      }
      let res = m;
      if (crew?.dop?.length) res = { ...res, cinematographers: crew.dop };
      if (crew && crew.tmdbVotes !== null && crew.tmdbVotes !== undefined) {
        res = { ...res, tmdbRating: crew.tmdbRating, tmdbVotes: crew.tmdbVotes };
      }
      if (lb?.rating) res = { ...res, letterboxdRating: lb.rating, letterboxdSlug: lb.slug, letterboxdVotes: lb.count };
      if (imdb?.rating) res = { ...res, imdbRating: imdb.rating, imdbVotes: imdb.votes, imdbKey };
      next.set(m.id, { src: m, crew, lb, imdb, out: res });
      return res;
    });
    enrichCache.current = next;
    return out;
  }, [rawMovies, crewMap, lbMap, imdbMap]);
  const [connection, setConnection] = useState({
    mode: 'disconnected',
    serverUrl: DEFAULT_SERVER_URL,
    username: 'doemper',
    useProxy: import.meta.env.PROD,
    accessToken: '',
    userId: '',
    baseUrl: '',
  });
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  // Filmek / Sorozatok / Könyvek kapcsoló: a sorozat csak akkor választható, ha a szerveren van, a könyv belépés után.
  const [seriesCount, setSeriesCount] = useState(readSeriesCount);
  const [mediaMode, setMediaMode] = useState(() => {
    try {
      const m = localStorage.getItem('dometeka.mediaMode');
      return m === 'series' || m === 'books' ? m : 'movies';
    } catch {
      return 'movies';
    }
  });
  const [seriesReady, setSeriesReady] = useState(false);
  const [seriesRefreshNonce, setSeriesRefreshNonce] = useState(0);
  const chooseMediaMode = (m) => {
    setMediaMode(m);
    // A Sorozatok gomb minden megnyomása frissíti a sorozatadatbázist (új bejegyzések, hiányzó TMDb-adatok).
    if (m === 'series') setSeriesRefreshNonce((n) => n + 1);
    try {
      localStorage.setItem('dometeka.mediaMode', m);
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    if (connection.mode !== 'live' || !connection.accessToken || !connection.userId) return undefined;
    let alive = true;
    const args = { baseUrl: connection.baseUrl, accessToken: connection.accessToken, userId: connection.userId };
    if (readSeriesList(args.userId)) setSeriesReady(true);
    fetchSeriesCount(args)
      .then((n) => {
        if (!alive) return;
        setSeriesCount(n);
        writeSeriesCount(n);
        // A sorozatlistát előre betöltjük, így a Sorozatok nézetre váltáskor már kész.
        return n > 0 ? fetchSeriesList(args).then((l) => writeSeriesList(args.userId, l)) : null;
      })
      .catch(() => {})
      .finally(() => alive && setSeriesReady(true));
    return () => {
      alive = false;
    };
  }, [connection.mode, connection.baseUrl, connection.accessToken, connection.userId]);
  const seriesMode = mediaMode === 'series' && connection.mode === 'live' && seriesCount !== 0;

  const [searchQuery, setSearchQuery] = useState('');
  // Az adatlapon kattintott személy (rendező, író, operatőr, színész): pontos névegyezésre szűr.
  const [personFilter, setPersonFilter] = useState(null);
  const [selectedGenre, setSelectedGenre] = useState('all');
  const [initialPrefs] = useState(readViewPrefs);
  const [sortBy, setSortBy] = useState(initialPrefs.sortBy);
  const [sortOrder, setSortOrder] = useState(initialPrefs.sortOrder);
  const [viewMode, setViewMode] = useState(initialPrefs.viewMode);
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_PREFS_KEY, JSON.stringify({ sortBy, sortOrder, viewMode }));
    } catch {
      /* privát mód: nem marad meg */
    }
  }, [sortBy, sortOrder, viewMode]);
  const [randomSeed, setRandomSeed] = useState(1);
  const [isSortModalOpen, setIsSortModalOpen] = useState(false);

  // A saját listák és a figyelőlista a Supabase-ben tárolódnak (services/userData.js),
  // a böngészőben csak a munkamenet idejére vannak a memóriában.
  const [customLists, setCustomLists] = useState(INITIAL_LISTS);
  const [watchlist, setWatchlist] = useState(INITIAL_WATCHLIST);
  // 'signed-out' | 'loading' | 'ready' | 'error'
  const [dataState, setDataState] = useState('signed-out');
  const [dataError, setDataError] = useState('');

  // A fiókban tárolt Jellyfin-kapcsolattal csatlakozik (a betöltést a fiókadatok effectje indítja).
  const [librarySettled, setLibrarySettled] = useState(false);
  const jfRunRef = useRef(0);
  const connectStored = async (saved) => {
    const run = ++jfRunRef.current;
    const isCancelled = () => run !== jfRunRef.current;
    setDeviceId(saved.deviceId);
    // A fiókban tárolt szervercím még a régi (ocean) host lehet; a link-alapú lejátszás (Infuse, Jellyfin-megnyitás) ezt használja.
    const serverUrl = String(saved.serverUrl || '').replace('doemper.ocean.usbx.me', 'doemper.indigo.usbx.me');
    const liveConnection = {
      mode: 'live',
      serverUrl,
      username: saved.username,
      useProxy: saved.useProxy,
      accessToken: saved.accessToken,
      userId: saved.userId,
      baseUrl: saved.baseUrl,
      serverId: saved.serverId,
    };
    // 1) Azonnal: a legutóbb betöltött könyvtár a böngésző gyorsítótárából.
    const cached = await readLibrary(saved.userId);
    if (isCancelled()) return;
    if (cached?.movies?.length) setMovies(cached.movies);
    setConnection(liveConnection);
    // 2) A háttérben: friss lista a Jellyfinből (előbb könnyű lista, aztán a részletek).
    try {
      await loadLibrary(liveConnection, cached?.movies, isCancelled, cached?.detailsAt);
    } catch (err) {
      if (isCancelled()) return;
      if (err?.status === 401 || err?.status === 403) {
        // A kulcsot a Jellyfin visszavonta: csak ekkor kell újra megadni a Jellyfin-jelszót.
        setMovies([]);
        setConnection((prev) => ({ ...prev, mode: 'disconnected', accessToken: '', userId: '' }));
        setJfNeeded(true);
        setIsServerModalOpen(true);
      } else {
        // Hálózati vagy szerverhiba: a mentett kapcsolat megmarad, a következő megnyitáskor újra próbálja.
        if (!cached?.movies?.length) setConnection((prev) => ({ ...prev, mode: 'disconnected' }));
        showToast('A Jellyfin szerver most nem érhető el. Frissítsd később az oldalt.');
      }
    } finally {
      setLibrarySettled(true);
    }
  };
  const [jfNeeded, setJfNeeded] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  const [sbUser, setSbUser] = useState(null);
  const booksMode = mediaMode === 'books' && Boolean(sbUser);
  const movieMode = !seriesMode && !booksMode;
  const mediaModes = [
    ['movies', 'Filmek', Film, movieMode],
    ...(connection.mode === 'live' && seriesCount > 0 ? [['series', 'Sorozatok', Tv, seriesMode]] : []),
    ...(sbUser ? [['books', 'Könyvek', BookOpen, booksMode]] : []),
  ];
  // Könyvek és toplisták: belépéskor előre betöltjük, hogy a váltás azonnali legyen.
  const [books, setBooks] = useState(null);
  const [extrasReady, setExtrasReady] = useState(false);
  useEffect(() => {
    setBooks(null);
    setExtrasReady(false);
    if (!sbUser) return undefined;
    let alive = true;
    Promise.allSettled([loadBooks().then((l) => alive && setBooks((prev) => prev ?? l)), preloadToplists(sbUser.id), preloadTeka()]).then(() => alive && setExtrasReady(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sbUser?.id]);
  const [tagMap, setTagMap] = useState(new Map());
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');

  const refreshTags = async () => {
    try {
      setTagMap(await loadTags());
    } catch (err) {
      setSyncStatus(err.message);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSbUser(data.session?.user ?? null);
      setAuthChecked(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, session) => {
      setSbUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // --- Listák és figyelőlista: betöltés/mentés a Supabase-ből/be ---
  const listsRef = useRef(customLists);
  const watchRef = useRef(watchlist);
  listsRef.current = customLists;
  watchRef.current = watchlist;
  const loadedForRef = useRef(null); // annak a felhasználónak az id-ja, akinek az adatai a memóriában vannak
  const skipSaveRef = useRef(false); // a távoli adat betöltése ne indítson mentést
  const pendingSaveRef = useRef(null); // időzített mentés

  const applyRemote = (lists, watch) => {
    skipSaveRef.current = true;
    setCustomLists(Array.isArray(lists) ? lists : []);
    setWatchlist(Array.isArray(watch) ? watch : []);
  };

  const mergeLists = (base, extra) => {
    const out = base.map((l) => ({ ...l, movieIds: [...(l.movieIds || [])] }));
    for (const l of extra) {
      const hit = out.find((x) => x.id === l.id);
      if (!hit) out.push(l);
      else hit.movieIds = [...new Set([...hit.movieIds, ...(l.movieIds || [])])];
    }
    return out;
  };
  const mergeWatch = (base, extra) => [...base, ...extra.filter((w) => !base.some((b) => b.movieId === w.movieId))];

  const flushSave = async () => {
    if (!pendingSaveRef.current) return;
    clearTimeout(pendingSaveRef.current);
    pendingSaveRef.current = null;
    const uid = loadedForRef.current;
    if (!uid) return;
    try {
      await saveUserData(uid, { customLists: listsRef.current, watchlist: watchRef.current });
      setDataError('');
    } catch (err) {
      setDataError(err.message);
      showToast(err.message);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!sbUser) {
      // Kijelentkezéskor a memóriából is törlődik (más ne lássa ugyanazon a gépen).
      if (loadedForRef.current) {
        applyRemote([], []);
        jfRunRef.current++;
        setMovies([]);
        setSpecsMap(new Map());
        specsLoadedFor.current = null;
        setConnection((prev) => ({ ...prev, mode: 'disconnected', accessToken: '', userId: '' }));
      }
      loadedForRef.current = null;
      setJfNeeded(false);
      setIsServerModalOpen(false);
      setDataState('signed-out');
      return undefined;
    }
    setDataState('loading');
    (async () => {
      try {
        const row = await loadUserData();
        if (cancelled) return;
        const legacy = readLegacyData();
        // A belépés előtt (memóriában) és a régen böngészőben tárolt tételek nem vesznek el: összefésüljük.
        const extraLists = mergeLists(legacy.customLists, listsRef.current);
        const extraWatch = mergeWatch(legacy.watchlist, watchRef.current);
        const baseLists = Array.isArray(row?.custom_lists) ? row.custom_lists : [];
        const baseWatch = Array.isArray(row?.watchlist) ? row.watchlist : [];
        const lists = mergeLists(baseLists, extraLists);
        const watch = mergeWatch(baseWatch, extraWatch);
        const changed = !row || JSON.stringify(lists) !== JSON.stringify(baseLists) || JSON.stringify(watch) !== JSON.stringify(baseWatch);
        if (changed) await saveUserData(sbUser.id, { customLists: lists, watchlist: watch });
        if (cancelled) return;
        clearLegacyData();
        applyRemote(lists, watch);
        loadedForRef.current = sbUser.id;
        setDataError('');
        setDataState('ready');
        // Jellyfin-kapcsolat: a fiókból; ha ott nincs, a böngészőben maradt régi belépésből (egyszer átmásoljuk).
        let jf = row?.jellyfin?.accessToken ? row.jellyfin : null;
        const legacySession = readLegacySession();
        if (!jf && legacySession) {
          jf = { ...legacySession, deviceId: getCurrentDeviceId() };
          await saveJellyfin(sbUser.id, jf);
        }
        clearLegacySession();
        if (cancelled) return;
        if (jf) {
          setJfNeeded(false);
          connectStored(jf);
        } else {
          setJfNeeded(true);
          setIsServerModalOpen(true);
        }
      } catch (err) {
        if (cancelled) return;
        setDataError(err.message);
        setDataState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sbUser?.id]);

  // Minden változás után rövid késleltetéssel mentünk.
  useEffect(() => {
    if (dataState !== 'ready' || !sbUser || loadedForRef.current !== sbUser.id) return;
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      return;
    }
    clearTimeout(pendingSaveRef.current);
    pendingSaveRef.current = setTimeout(flushSave, 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customLists, watchlist, dataState]);

  // Lap elrejtésekor azonnal mentünk; visszatéréskor frissítünk (ha közben másik eszközön változott).
  useEffect(() => {
    const onVis = async () => {
      if (document.visibilityState === 'hidden') {
        flushSave();
        return;
      }
      if (dataState !== 'ready' || pendingSaveRef.current || !loadedForRef.current) return;
      try {
        const row = await loadUserData();
        if (pendingSaveRef.current || !row) return;
        if (
          JSON.stringify(row.custom_lists) !== JSON.stringify(listsRef.current) ||
          JSON.stringify(row.watchlist) !== JSON.stringify(watchRef.current)
        ) {
          applyRemote(row.custom_lists, row.watchlist);
        }
      } catch {
        /* a következő alkalommal újra próbálja */
      }
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flushSave);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flushSave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataState]);

  useEffect(() => {
    if (sbUser) refreshTags();
    else setTagMap(new Map());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sbUser?.id]);

  // Operatőrök: belépéskor betöltjük a tárolt adatokat, a könyvtár hiányzó filmjeit pedig a háttérben
  // lekérjük a TMDb-ről (egy munkamenetben minden azonosítót legfeljebb egyszer).
  const crewLoadedFor = useRef(null);
  const crewRequested = useRef(new Set());
  const crewBusy = useRef(false);
  const [crewReadyFor, setCrewReadyFor] = useState(null);
  useEffect(() => {
    if (!sbUser) {
      crewLoadedFor.current = null;
      setCrewReadyFor(null);
      setCrewMap(new Map());
      return;
    }
    if (crewLoadedFor.current === sbUser.id) return;
    const uid = sbUser.id;
    crewLoadedFor.current = uid;
    loadCrew()
      .then((map) => setCrewMap((prev) => new Map([...map, ...prev])))
      .catch((err) => console.warn(err.message))
      .finally(() => setCrewReadyFor(uid));
  }, [sbUser?.id]);

  useEffect(() => {
    if (!sbUser || crewReadyFor !== sbUser.id || crewBusy.current) return;
    const missing = [
      ...new Set(
        rawMovies
          .map((m) => (m.tmdbId ? String(m.tmdbId) : null))
          // Új film, vagy régi sor szavazatszám nélkül (a súlyozáshoz kell).
          .filter(
            (id) =>
              id &&
              /^\d+$/.test(id) &&
              !crewRequested.current.has(id) &&
              (crewMap.get(id)?.tmdbVotes === null || crewMap.get(id)?.tmdbVotes === undefined)
          )
      ),
    ];
    if (!missing.length) return;
    missing.forEach((id) => crewRequested.current.add(id));
    crewBusy.current = true;
    fetchMissingCrew(missing, (crew) =>
      setCrewMap((prev) => {
        const next = new Map(prev);
        for (const [id, v] of Object.entries(crew)) next.set(id, v);
        return next;
      })
    )
      .catch((err) => console.warn(err.message))
      .finally(() => {
        crewBusy.current = false;
      });
  }, [sbUser?.id, crewReadyFor, rawMovies, crewMap]);

  // IMDb-értékelések: a tárolt adatok azonnal; ha van a könyvtárban olyan film, amelyről nincs adat, vagy a
  // legutóbbi frissítés egy hétnél régebbi, egyetlen hívással frissítjük az egészet (munkamenetenként egyszer).
  const imdbLoadedFor = useRef(null);
  const imdbRefreshed = useRef(false);
  const [imdbReadyFor, setImdbReadyFor] = useState(null);
  useEffect(() => {
    if (!sbUser) {
      imdbLoadedFor.current = null;
      imdbRefreshed.current = false;
      setImdbReadyFor(null);
      setImdbMap(new Map());
      return;
    }
    if (imdbLoadedFor.current === sbUser.id) return;
    const uid = sbUser.id;
    imdbLoadedFor.current = uid;
    loadImdb()
      .then((map) => setImdbMap((prev) => new Map([...map, ...prev])))
      .catch((err) => console.warn(err.message))
      .finally(() => setImdbReadyFor(uid));
  }, [sbUser?.id]);

  useEffect(() => {
    if (!sbUser || imdbReadyFor !== sbUser.id || crewReadyFor !== sbUser.id || imdbRefreshed.current || !rawMovies.length) return;
    const ids = [
      ...new Set(
        rawMovies
          .map((m) => m.imdbId || crewMap.get(String(m.tmdbId))?.imdbId)
          .filter((id) => id && /^tt\d+$/.test(id))
      ),
    ];
    if (!ids.length) return;
    const newest = Math.max(0, ...[...imdbMap.values()].map((v) => v.fetchedAt));
    const missing = ids.some((id) => !imdbMap.has(id));
    if (!missing && Date.now() - newest < IMDB_MAX_AGE_MS) return;
    imdbRefreshed.current = true;
    refreshImdb(ids)
      .then((fresh) => setImdbMap((prev) => new Map([...prev, ...fresh])))
      .catch((err) => console.warn(err.message));
  }, [sbUser?.id, imdbReadyFor, crewReadyFor, rawMovies, crewMap, imdbMap]);

  // Letterboxd-értékelések: ugyanúgy, mint az operatőrök – a tárolt adatok azonnal, a hiányzók és elavultak
  // a háttérben (egy munkamenetben minden azonosítót legfeljebb egyszer kérünk).
  const lbLoadedFor = useRef(null);
  const lbRequested = useRef(new Set());
  const lbBusy = useRef(false);
  const [lbReadyFor, setLbReadyFor] = useState(null);
  const [lbStatus, setLbStatus] = useState('');
  useEffect(() => {
    if (!sbUser) {
      lbLoadedFor.current = null;
      setLbReadyFor(null);
      setLbMap(new Map());
      return;
    }
    if (lbLoadedFor.current === sbUser.id) return;
    const uid = sbUser.id;
    lbLoadedFor.current = uid;
    loadLetterboxd()
      .then((map) => setLbMap((prev) => new Map([...map, ...prev])))
      .catch((err) => console.warn(err.message))
      .finally(() => setLbReadyFor(uid));
  }, [sbUser?.id]);

  useEffect(() => {
    if (!sbUser || lbReadyFor !== sbUser.id || lbBusy.current) return;
    const now = Date.now();
    const missing = [
      ...new Set(
        rawMovies
          .map((m) => (m.tmdbId ? String(m.tmdbId) : null))
          .filter((id) => id && /^\d+$/.test(id) && !lbRequested.current.has(id) && isLetterboxdStale(lbMap.get(id), now))
      ),
    ];
    if (!missing.length) return;
    missing.forEach((id) => lbRequested.current.add(id));
    lbBusy.current = true;
    const uid = sbUser.id;
    let done = 0;
    setLbStatus(`Letterboxd-értékelések: 0 / ${missing.length}`);
    fetchMissingLetterboxd(
      missing,
      (ratings) => {
        done += Object.keys(ratings).length;
        setLbStatus(`Letterboxd-értékelések: ${done} / ${missing.length}`);
        setLbMap((prev) => {
          const next = new Map(prev);
          for (const [id, v] of Object.entries(ratings)) next.set(id, v);
          return next;
        });
      },
      () => lbLoadedFor.current !== uid
    )
      .catch((err) => console.warn(err.message))
      .finally(() => {
        lbBusy.current = false;
        setLbStatus('');
      });
  }, [sbUser?.id, lbReadyFor, rawMovies, lbMap]);

  const handleSbLogin = async () => {
    setLoginError('');
    if (!loginEmail.includes('@')) {
      setLoginError(
        'Ide az e-mail címed kell (a Dömetéka-fiókodé, ugyanaz, mint a régi CineBro-belépés), nem felhasználónév. A „cinebro” a Jellyfin-felhasználó neve, az itt nem működik.'
      );
      return;
    }
    try {
      await signIn(loginEmail.trim(), loginPassword);
      setLoginPassword('');
      setSbLoginOpen(false);
    } catch (err) {
      setLoginError(err.message);
    }
  };

  const handleSync = async (limit) => {
    if (connection.mode !== 'live') {
      setSyncStatus('Előbb csatlakozz a Jellyfin szerverhez, a címkézés az élő könyvtárból dolgozik.');
      return;
    }
    setSyncBusy(true);
    setSyncStatus('Indítás…');
    try {
      const res = await runSync({ movies, tagMap, limit, onProgress: setSyncStatus });
      await refreshTags();
      const msg =
        res.attempted === 0
          ? 'Nincs új vagy elavult címkéjű film, minden naprakész.'
          : `Kész: ${res.tagged} film címkézve${res.refined ? `, ${res.refined} pontosítva Opusszal` : ''}${res.remaining ? `, ${res.remaining} még hátra` : ''}${res.failed ? ` (${res.failed} film hibás válasz miatt kimaradt, a következő frissítés újrapróbálja)` : ''}.${
              res.usedTmdb === false ? ' (TMDB nélkül futott.)' : ''
            }`;
      setSyncStatus(msg);
      showToast(msg);
    } catch (err) {
      await refreshTags();
      const msg = 'Hiba: ' + err.message + ' Az eddig elkészült címkék megmaradtak, a frissítés folytatható.';
      setSyncStatus(msg);
      showToast(msg);
    } finally {
      setSyncBusy(false);
    }
  };

  const taggedCount = useMemo(
    () => movies.filter((m) => (tagMap.get(m.id)?.schema_version ?? 0) >= TAG_SCHEMA_VERSION).length,
    [movies, tagMap]
  );

  const jellyfinItemUrl = (movie) => {
    if (connection.mode !== 'live' || !movie || String(movie.id).startsWith('demo-')) return null;
    const base = (connection.serverUrl || '').replace(/\/+$/, '');
    const sid = connection.serverId ? `&serverId=${encodeURIComponent(connection.serverId)}` : '';
    return `${base}/web/#/details?id=${encodeURIComponent(movie.id)}${sid}`;
  };

  // Az adatlap technikai adatai (csak élő Jellyfin-kapcsolatnál; demóban nincs fájladat).
  const loadTechSpecs = React.useCallback(
    (itemId) =>
      fetchTechSpecs({
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        userId: connection.userId,
        itemId,
      }),
    [connection.baseUrl, connection.accessToken, connection.userId]
  );
  const techSpecsLoader = connection.mode === 'live' ? loadTechSpecs : null;

  // Feliratkeresés: a Jellyfin felirat-szolgáltatóin át; letöltés után a film technikai adatai frissülnek.
  const [subtitleMovie, setSubtitleMovie] = useState(null);
  const [specsNonce, setSpecsNonce] = useState(0);
  const subtitleApi = useMemo(
    () => ({
      search: (itemId, language, perfectOnly) =>
        searchSubtitles({ baseUrl: connection.baseUrl, accessToken: connection.accessToken, itemId, language, perfectOnly }),
      download: (itemId, subtitleId) =>
        downloadSubtitle({ baseUrl: connection.baseUrl, accessToken: connection.accessToken, itemId, subtitleId }),
      loadSpecs: loadTechSpecs,
      setup: () => fetchSubtitleSetup({ baseUrl: connection.baseUrl, accessToken: connection.accessToken }),
    }),
    [connection.baseUrl, connection.accessToken, loadTechSpecs]
  );
  const handleSubtitleDownloaded = (itemId) => {
    // A Jellyfin a letöltés után sorba állítja a film frissítését: kétszer is újratöltjük az adatokat.
    [4000, 15000].forEach((ms) =>
      setTimeout(() => {
        invalidateTechSpecs(connection.userId, itemId);
        setSpecsNonce((n) => n + 1);
      }, ms)
    );
  };

  const [libraryStatus, setLibraryStatus] = useState('');
  const [smartQuery, setSmartQuery] = useState('');
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartResult, setSmartResult] = useState(null);
  const [createListOpen, setCreateListOpen] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [showIdentify, setShowIdentify] = useState(false);
  const [sbLoginOpen, setSbLoginOpen] = useState(false);

  // Könyvtár betöltése két lépésben, időméréssel. A korábbi (gyorsítótárból jövő) részleteket megtartja,
  // amíg a frissek meg nem érkeznek. Friss gyorsítótárnál (fullRefresh nélkül) a nehéz részleteket csak az
  // új filmekhez kéri le, nem az egész könyvtárhoz.
  const DETAILS_MAX_AGE_MS = 12 * 3600 * 1000;
  async function loadLibrary(conn, previous, isCancelled = () => false, detailsAt = 0, fullRefresh = false) {
    const args = { baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId };
    setLibraryStatus('Könyvtár betöltése…');
    try {
      const t0 = performance.now();
      const light = await fetchJellyfinMovies(args);
      if (isCancelled()) return null;
      const prevDetails = new Map(
        (previous || [])
          .filter((m) => m.detailsLoaded)
          .map((m) => [m.id, pickDetails(m)])
      );
      const lightMerged = mergeDetails(light, prevDetails);
      setMovies(lightMerged);
      const lightSec = ((performance.now() - t0) / 1000).toFixed(1);
      const t1 = performance.now();
      const cacheFresh = !fullRefresh && prevDetails.size > 0 && Date.now() - (detailsAt || 0) < DETAILS_MAX_AGE_MS;
      const missingIds = cacheFresh ? light.filter((m) => !prevDetails.has(m.id)).map((m) => m.id) : null;
      if (!missingIds || missingIds.length) setLibraryStatus('Szereplők és leírások betöltése…');
      const details = await fetchMovieDetails({ ...args, ids: missingIds });
      if (isCancelled()) return null;
      const full = cacheFresh ? mergeDetails(lightMerged, details) : mergeDetails(light, details);
      setMovies(full);
      writeLibrary(conn.userId, full, cacheFresh ? detailsAt : Date.now());
      return { count: full.length, lightSec, detailSec: ((performance.now() - t1) / 1000).toFixed(1) };
    } finally {
      setLibraryStatus('');
    }
  }

  // Specs oldal: a teljes könyvtár fájladatai. A gyorsítótárból azonnal, naponta (vagy kérésre) frissítve.
  const SPECS_MAX_AGE_MS = 24 * 3600 * 1000;
  const [specsMap, setSpecsMap] = useState(new Map());
  const [specsStatus, setSpecsStatus] = useState({ busy: false, text: '', error: '' });
  const specsLoadedFor = useRef(null);
  const specsBusyRef = useRef(false);
  const loadSpecs = async (force) => {
    if (connection.mode !== 'live' || specsBusyRef.current) return;
    const uid = connection.userId;
    const cacheKey = `specs2:${uid}`;
    let fresh = false;
    if (specsLoadedFor.current !== uid) {
      const cached = await readCached(cacheKey);
      if (Array.isArray(cached?.value)) {
        for (const [id, specs] of cached.value) primeTechSpecs(uid, id, specs);
        setSpecsMap(new Map(cached.value));
        fresh = Date.now() - (cached.savedAt || 0) < SPECS_MAX_AGE_MS;
      }
      specsLoadedFor.current = uid;
    } else if (!force) {
      return;
    }
    if (fresh && !force) return;
    specsBusyRef.current = true;
    setSpecsStatus({ busy: true, text: 'Fájladatok betöltése…', error: '' });
    try {
      const list = await fetchLibrarySpecs({
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        userId: uid,
        onProgress: (n, total, label = 'Fájladatok') => setSpecsStatus({ busy: true, text: `${label}: ${n} / ${total}`, error: '' }),
      });
      const entries = list.map((x) => [x.id, x.specs]);
      setSpecsMap(new Map(entries));
      writeCached(cacheKey, entries);
      setSpecsStatus({ busy: false, text: '', error: '' });
    } catch (err) {
      setSpecsStatus({ busy: false, text: '', error: err.message });
    } finally {
      specsBusyRef.current = false;
    }
  };

  const reloadLibrary = async () => {
    if (connection.mode !== 'live') return;
    await loadLibrary(connection, rawMovies, undefined, 0, true);
  };

  const [addListMovie, setAddListMovie] = useState(null);
  const [detailMovie, setDetailMovie] = useState(null);
  const [identifyMovie, setIdentifyMovie] = useState(null);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [selectedAiIds, setSelectedAiIds] = useState([]);
  const [aiSaveName, setAiSaveName] = useState('');

  const [ruleCountry, setRuleCountry] = useState('');
  const [ruleTag, setRuleTag] = useState('');
  const [ruleMinRating, setRuleMinRating] = useState(0);
  const [ruleWatchedFilter, setRuleWatchedFilter] = useState('all');

  // A megnyitott lista (csempés nézet); null = csak a sorok látszanak.
  const [openListId, setOpenListId] = useState(null);
  const [editingListMeta, setEditingListMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTags, setEditTags] = useState('');
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const handleConnectLive = async ({ serverUrl, username, password, useProxy }) => {
    const t0 = performance.now();
    const auth = await authenticateJellyfin({ serverUrl, username, password, useProxy });
    const authSec = ((performance.now() - t0) / 1000).toFixed(1);
    const conn = {
      mode: 'live',
      serverUrl,
      username,
      useProxy,
      accessToken: auth.accessToken,
      userId: auth.userId,
      baseUrl: auth.baseUrl,
      serverId: auth.serverId,
    };
    setConnection(conn);
    setJfNeeded(false);
    if (sbUser) {
      try {
        await saveJellyfin(sbUser.id, { serverUrl, username, useProxy, ...auth, deviceId: getCurrentDeviceId() });
      } catch (err) {
        showToast(err.message + ' A következő megnyitáskor újra meg kell adnod a Jellyfin-jelszót.');
      }
    }
    // A belépés kész: az ablak bezárul, a könyvtár a háttérben töltődik.
    const cached = await readLibrary(auth.userId);
    if (cached?.movies?.length) setMovies(cached.movies);
    loadLibrary(conn, cached?.movies, undefined, cached?.detailsAt)
      .then((r) => showToast(`Belépés ${authSec} mp · ${r.count} film ${r.lightSec} mp alatt, részletek ${r.detailSec} mp alatt.`))
      .catch((err) => showToast('A könyvtár betöltése nem sikerült: ' + err.message));
  };

  const handleSwitchToDemo = () => {
    jfRunRef.current++;
    setMovies(DEMO_MOVIES);
    setConnection((prev) => ({ ...prev, mode: 'demo', accessToken: '', userId: '' }));
    showToast('Váltás Demo Könyvtár módra.');
  };

  // A rendezési ablak „OK” gombja hívja. A Véletlenszerű minden alkalommal új sorrendet ad.
  const handleApplySort = (by, order) => {
    if (by === 'Random') setRandomSeed((s) => s + 1);
    setSortBy(by);
    setSortOrder(order);
  };

  const filteredLibraryMovies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const genreDef = BASIC_GENRES.find((g) => g.id === selectedGenre);

    const list = movies.filter((m) => {
      if (genreDef && genreDef.id !== 'all') {
        const hasGenre =
          m.genres.some((g) => genreDef.match.some((target) => g.toLowerCase().includes(target.toLowerCase()))) ||
          Boolean(genreDef.themes && genreDef.themes.some((th) => tagMap.get(m.id)?.themes?.includes(th))) ||
          Boolean(genreDef.tags && m.tags.some((t) => genreDef.tags.includes(t.toLowerCase())));
        if (!hasGenre) return false;
      }

      if (personFilter && !peopleOf(m).includes(personFilter.name)) return false;

      if (q) {
        const hay = `${m.name} ${m.originalTitle} ${peopleOf(m).join(' ')} ${m.year} ${m.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'Random') {
      sorted.sort((a, b) => {
        const ha = ((a.id.charCodeAt(a.id.length - 1) * 31 + randomSeed * 17) % 97);
        const hb = ((b.id.charCodeAt(b.id.length - 1) * 31 + randomSeed * 17) % 97);
        return ha - hb;
      });
      return sorted;
    }

    const dir = sortOrder === 'asc' ? 1 : -1;
    sorted.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name, 'hu'));
    function cmp(a, b) {
      switch (sortBy) {
        case 'CommunityRating':
          return compareNullable(tmdbValue(a), tmdbValue(b), dir);
        case 'CriticRating':
          return compareNullable(a.criticRating || null, b.criticRating || null, dir);
        case 'ImdbRating':
          return compareNullable(a.imdbRating || null, b.imdbRating || null, dir);
        case 'LetterboxdRating':
          return compareNullable(a.letterboxdRating || null, b.letterboxdRating || null, dir);
        case 'CombinedScore':
          return compareNullable(combinedScore(a), combinedScore(b), dir);
        case 'DateCreated':
          return (new Date(a.dateCreated || 0) - new Date(b.dateCreated || 0)) * dir;
        case 'PremiereDate':
          return (new Date(a.premiereDate || `${a.year}-01-01`) - new Date(b.premiereDate || `${b.year}-01-01`)) * dir;
        case 'Runtime':
          return (a.runtimeMinutes - b.runtimeMinutes) * dir;
        case 'SortName':
        default:
          return a.name.localeCompare(b.name, 'hu') * dir;
      }
    }

    return sorted;
  }, [movies, searchQuery, personFilter, selectedGenre, sortBy, sortOrder, randomSeed, tagMap]);

  // Fokozatos kirajzolás: az első adag azonnal, a többi akkor, amikor a lista alja a képernyő közelébe ér.
  const [renderLimit, setRenderLimit] = useState(RENDER_CHUNK);
  const sentinelRef = useRef(null);
  useEffect(() => {
    setRenderLimit(RENDER_CHUNK);
  }, [searchQuery, personFilter, selectedGenre, sortBy, sortOrder, randomSeed, viewMode]);
  const hasMoreToRender = renderLimit < filteredLibraryMovies.length;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMoreToRender) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setRenderLimit((n) => n + RENDER_CHUNK);
      },
      { rootMargin: '1200px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMoreToRender, renderLimit, activeTab, movieMode]);
  const visibleLibraryMovies = useMemo(
    () => filteredLibraryMovies.slice(0, renderLimit),
    [filteredLibraryMovies, renderLimit]
  );

  const handleSelectPerson = (name, role) => {
    setPersonFilter({ name, role });
    setSearchQuery('');
    setSelectedGenre('all');
    setDetailMovie(null);
    setActiveTab('library');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const availableCountries = useMemo(() => {
    const set = new Set();
    movies.forEach((m) => m.countries.forEach((c) => set.add(c)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'hu'));
  }, [movies]);

  const availableTags = useMemo(() => {
    const set = new Set();
    movies.forEach((m) => m.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'hu'));
  }, [movies]);

  const ruleMatchedMovies = useMemo(() => {
    if (!ruleCountry && !ruleTag && ruleMinRating === 0 && ruleWatchedFilter === 'all') {
      return [];
    }
    return movies.filter((m) => {
      if (ruleCountry && !m.countries.includes(ruleCountry)) return false;
      if (ruleTag && !m.tags.includes(ruleTag)) return false;
      if (ruleMinRating > 0 && m.communityRating < ruleMinRating) return false;
      if (ruleWatchedFilter === 'unwatched' && m.played) return false;
      if (ruleWatchedFilter === 'watched' && !m.played) return false;
      return true;
    });
  }, [movies, ruleCountry, ruleTag, ruleMinRating, ruleWatchedFilter]);

  const handleSmartSearch = async () => {
    const query = smartQuery.trim();
    if (!query) return;
    setSmartLoading(true);
    setCreateListOpen(false);
    try {
      if (sbUser && tagMap.size > 0) {
        const filters = await parseQuery(query);
        const { picks, untagged, empty } = searchWithTags(filters, movies, tagMap);
        const understood = describeFilters(filters);
        setSmartResult({
          title: filters.title || query,
          note: [understood ? `Értelmezés: ${understood}` : '', empty ? 'Ebből nem tudtam szűrőt készíteni, fogalmazd meg másképp.' : '', filters.note]
            .filter(Boolean)
            .join(' — '),
          picks,
          untagged,
          source: 'tags',
        });
      } else {
        const r = await generateSmartListFromPrompt(query, movies);
        setSmartResult({ title: r.suggestedTitle || query, note: '', picks: r.picks, untagged: 0, source: 'local' });
      }
    } catch (err) {
      showToast('A keresés nem sikerült: ' + err.message);
    } finally {
      setSmartLoading(false);
    }
  };

  const handleCreateSmartList = () => {
    if (!smartResult || !newListName.trim()) return;
    handleSaveCuratedList(
      newListName.trim(),
      `Okoskeresés: „${smartQuery.trim()}”`,
      [],
      smartResult.picks.map((p) => p.movie.id)
    );
    setCreateListOpen(false);
  };

  const handleRunAiPrompt = async (customQuery) => {
    const query = (customQuery ?? aiPrompt).trim();
    if (!query) return;
    if (customQuery) setAiPrompt(customQuery);
    setAiLoading(true);
    try {
      let result = null;
      if (sbUser && tagMap.size > 0) {
        try {
          const filters = await parseQuery(query);
          const { picks, untagged } = searchWithTags(filters, movies, tagMap);
          result = {
            suggestedTitle: filters.title || query,
            description:
              `${filters.title || query}: ${picks.length} találat.` +
              (filters.note ? ` ${filters.note}` : '') +
              (untagged ? ` (${untagged} film még címkézetlen.)` : ''),
            picks,
            source: 'tags',
          };
        } catch (err) {
          showToast('Okoskeresés nem elérhető, helyi keresés fut: ' + err.message);
        }
      }
      if (!result) result = await generateSmartListFromPrompt(query, movies);
      setAiResult(result);
      setSelectedAiIds(result.picks.map((p) => p.movie.id));
      setAiSaveName(result.suggestedTitle);
    } finally {
      setAiLoading(false);
    }
  };

  const isMovieInAnyList = (movieId) =>
    watchlist.some((w) => w.movieId === movieId) ||
    customLists.some((l) => l.movieIds.includes(movieId));

  const handleToggleWatchlist = (movieId) => {
    setWatchlist((prev) => {
      const exists = prev.some((w) => w.movieId === movieId);
      if (exists) {
        showToast('Eltávolítva a Watchlistről.');
        return prev.filter((w) => w.movieId !== movieId);
      }
      showToast('Hozzáadva a Watchlisthez.');
      return [
        { movieId, note: '', addedAt: new Date().toISOString().slice(0, 10) },
        ...prev,
      ];
    });
  };

  const handleToggleMovieInList = (listId, movieId) => {
    setCustomLists((prev) =>
      prev.map((list) => {
        if (list.id !== listId) return list;
        const exists = list.movieIds.includes(movieId);
        return {
          ...list,
          movieIds: exists
            ? list.movieIds.filter((id) => id !== movieId)
            : [...list.movieIds, movieId],
        };
      })
    );
  };

  const handleCreateListWithMovie = (name, movieId) => {
    const newList = {
      id: `list-${Date.now()}`,
      name,
      description: 'Egyéni válogatás',
      tags: [],
      movieIds: movieId ? [movieId] : [],
    };
    setCustomLists((prev) => [newList, ...prev]);
    showToast(`„${name}” lista létrehozva.`);
    return newList.id;
  };

  const handleSaveCuratedList = (name, description, tags, movieIds) => {
    if (!movieIds.length) return;
    const cleanName = name.trim() || 'Új okos lista';
    const newList = {
      id: `list-${Date.now()}`,
      name: cleanName,
      description,
      tags,
      movieIds,
    };
    setCustomLists((prev) => [newList, ...prev]);
    setActiveTab('lists');
    showToast(`„${cleanName}” (${movieIds.length} film) elmentve a listáid közé.`);
  };

  // Látott-jelölés: azonnal látszik, élő kapcsolatnál a Jellyfinbe is visszaíródik; hiba esetén visszaáll.
  const applyPlayed = (movieId, played) => {
    setMovies((prev) => prev.map((m) => (m.id === movieId ? { ...m, played } : m)));
    setDetailMovie((prev) => (prev && prev.id === movieId ? { ...prev, played } : prev));
  };
  const handleTogglePlayed = async (movieId) => {
    const current = movies.find((m) => m.id === movieId)?.played ?? false;
    const next = !current;
    applyPlayed(movieId, next);
    if (connection.mode !== 'live' || String(movieId).startsWith('demo-')) return;
    try {
      await setPlayedState({
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        userId: connection.userId,
        itemId: movieId,
        played: next,
      });
    } catch (err) {
      applyPlayed(movieId, current);
      showToast(err.message);
    }
  };

  // Film törlése a Jellyfinből (fájllal együtt); siker után a film minden listából és a helyi adatokból is kikerül.
  const removeMoviesLocally = (ids) => {
    const gone = new Set(ids);
    setMovies((prev) => prev.filter((m) => !gone.has(m.id)));
    setSpecsMap((prev) => {
      const next = new Map(prev);
      gone.forEach((id) => next.delete(id));
      return next;
    });
    setWatchlist((prev) => prev.filter((w) => !gone.has(w.movieId)));
    setCustomLists((prev) =>
      prev.map((l) => (l.movieIds.some((id) => gone.has(id)) ? { ...l, movieIds: l.movieIds.filter((id) => !gone.has(id)) } : l))
    );
    setDetailMovie((prev) => (prev && gone.has(prev.id) ? null : prev));
  };

  // Tömeges törlés a Specs oldalról: egyenként, sorban; a sikertelenek (pl. jogosultság) a végén kerülnek jelzésre.
  const [bulkTargets, setBulkTargets] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const handleBulkConfirm = async () => {
    const targets = bulkTargets;
    if (!targets?.length || bulkBusy) return;
    setBulkBusy(true);
    setBulkProgress({ done: 0, total: targets.length });
    const removed = [];
    let firstError = null;
    for (const m of targets) {
      try {
        if (connection.mode === 'live' && !String(m.id).startsWith('demo-')) {
          await deleteItem({ baseUrl: connection.baseUrl, accessToken: connection.accessToken, itemId: m.id });
        }
        removed.push(m.id);
      } catch (err) {
        firstError = firstError || err.message;
      }
      setBulkProgress({ done: removed.length, total: targets.length });
    }
    if (removed.length) removeMoviesLocally(removed);
    setBulkBusy(false);
    setBulkTargets(null);
    showToast(
      firstError
        ? `${removed.length} film törölve, ${targets.length - removed.length} nem sikerült: ${firstError}`
        : `${removed.length} film törölve.`
    );
  };

  const [slotOpen, setSlotOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  useEffect(() => {
    setDeleteError('');
  }, [deleteTarget]);
  const handleConfirmDelete = async () => {
    const movie = deleteTarget;
    if (!movie || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      if (connection.mode === 'live' && !String(movie.id).startsWith('demo-')) {
        await deleteItem({ baseUrl: connection.baseUrl, accessToken: connection.accessToken, itemId: movie.id });
      }
      removeMoviesLocally([movie.id]);
      setDeleteTarget(null);
      showToast(`„${movie.name}” törölve.`);
    } catch (err) {
      setDeleteError(err.message || 'A törlés nem sikerült.');
    } finally {
      setDeleteBusy(false);
    }
  };

  // Stabil hivatkozás a kártyáknak, hogy a memoizált csempék ne rajzolódjanak újra minden renderkor.
  const togglePlayedRef = useRef(handleTogglePlayed);
  togglePlayedRef.current = handleTogglePlayed;
  const togglePlayedStable = useCallback((id) => togglePlayedRef.current(id), []);

  const activeCustomList = customLists.find((l) => l.id === openListId) || null;
  // Listáim: ábécé szerint (magyar rendezés), a filmek gyors elérése azonosító szerint.
  const sortedLists = useMemo(
    () => [...customLists].sort((a, b) => a.name.localeCompare(b.name, 'hu', { sensitivity: 'base', numeric: true })),
    [customLists]
  );
  const movieById = useMemo(() => new Map(movies.map((m) => [m.id, m])), [movies]);
  const closeList = () => {
    setOpenListId(null);
    setEditingListMeta(false);
  };
  // Esc zárja a csempés nézetet; amíg nyitva van, a háttér nem görgethető.
  useEffect(() => {
    if (!openListId) return undefined;
    const onKey = (e) => e.key === 'Escape' && !detailMovie && !addListMovie && closeList();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openListId, detailMovie, addListMovie]);

  const startEditListMeta = (list) => {
    setEditName(list.name);
    setEditDesc(list.description || '');
    setEditTags((list.tags || []).join(', '));
    setEditingListMeta(true);
  };

  const saveEditListMeta = () => {
    if (!activeCustomList) return;
    setCustomLists((prev) =>
      prev.map((l) =>
        l.id === activeCustomList.id
          ? {
              ...l,
              name: editName.trim() || l.name,
              description: editDesc.trim(),
              tags: editTags
                .split(',')
                .map((t) => t.trim().replace(/^#/, ''))
                .filter(Boolean),
            }
          : l
      )
    );
    setEditingListMeta(false);
    showToast('Lista adatai frissítve.');
  };

  const handleSyncCollection = async (list) => {
    if (connection.mode !== 'live') {
      const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${list.name.toLowerCase().replace(/\s+/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Demo mód: lista exportálva JSON fájlként.');
      return;
    }

    try {
      await syncListToJellyfinCollection({
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        listName: list.name,
        movieIds: list.movieIds,
      });
      showToast(`„${list.name}” szinkronizálva Jellyfin Collectionként!`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const moveWatchlistItem = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= watchlist.length) return;
    const copy = [...watchlist];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setWatchlist(copy);
  };

  const updateWatchlistNote = (movieId, note) => {
    setWatchlist((prev) =>
      prev.map((w) => (w.movieId === movieId ? { ...w, note } : w))
    );
  };


  const storageBanner =
    dataState === 'ready' ? null : (
      <div
        className={`rounded-xl border px-4 py-3 text-sm ${
          dataState === 'error' ? 'border-rose-500/40 bg-rose-500/10 text-rose-200' : 'border-brand-500/30 bg-brand-500/10 text-slate-200'
        }`}
      >
        {dataState === 'signed-out' && (
          <>
            A listák és a Watchlist a fiókodban tárolódnak. <strong>Lépj be</strong> a fejléc „Belépés” gombjával,
            különben az itt végzett változtatások csak addig maradnak meg, amíg a lap nyitva van (belépéskor hozzáadódnak a fiókodhoz).
          </>
        )}
        {dataState === 'loading' && 'Listák betöltése a fiókodból…'}
        {dataState === 'error' && <>A listák betöltése nem sikerült: {dataError}. Frissítsd az oldalt, vagy lépj ki és be.</>}
      </div>
    );

  // A korábban a fejlécben lévő kapcsolat- és szinkronállapotok, gombok – a Specs oldal tetején.
  const syncPanel = (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
      <p className="text-xs font-semibold text-slate-300">Kapcsolat és szinkron</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setIsServerModalOpen(true)}
          className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
            connection.mode === 'live'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${connection.mode === 'live' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <Server className="w-3.5 h-3.5" />
          <span>{connection.mode === 'live' ? 'Jellyfin Élő' : connection.mode === 'demo' ? 'Demo Könyvtár' : 'Nincs kapcsolat'}</span>
        </button>
        {connection.mode === 'live' && (
          <button
            type="button"
            disabled={Boolean(libraryStatus)}
            onClick={() => reloadLibrary().catch((err) => showToast('A könyvtár betöltése nem sikerült: ' + err.message))}
            className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition bg-slate-900 border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300 disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${libraryStatus ? 'animate-spin' : ''}`} />
            <span>{libraryStatus || 'Könyvtár újratöltése'}</span>
          </button>
        )}
        <button
          type="button"
          disabled={syncBusy}
          onClick={() => (sbUser ? handleSync(null) : setSbLoginOpen(true))}
          title={sbUser ? 'Új és elavult filmek címkézése az okoskeresőhöz' : 'Belépés a Dömetéka-fiókodba'}
          className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition bg-slate-900 border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300 disabled:opacity-70"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
          <span>{sbUser ? (syncBusy ? 'Frissítés…' : 'Adatbázis frissítése (okoskereső)') : 'Belépés'}</span>
        </button>
      </div>
      <div className="text-[11px] text-slate-400 space-y-0.5">
        {syncStatus && <p>Okoskereső: {syncStatus}</p>}
        {sbUser && (
          <p>
            Címkézett filmek: {taggedCount} / {movies.length} · Operatőr/TMDb: {crewMap.size} · Letterboxd: {lbMap.size} · IMDb:{' '}
            {imdbMap.size}
          </p>
        )}
        {lbStatus && <p>{lbStatus}</p>}
      </div>
    </div>
  );

  const currentSortOption = JELLYFIN_SORT_OPTIONS.find((o) => o.id === sortBy);
  // A nyitóképernyő addig marad, amíg minden nézet adata megvan (a hibás kérés is lezártnak számít).
  const appReady =
    authChecked &&
    (!sbUser ||
      dataState === 'error' ||
      (dataState === 'ready' &&
        extrasReady &&
        [crewReadyFor, imdbReadyFor, lbReadyFor].every((id) => id === sbUser.id) &&
        (jfNeeded || ((librarySettled || rawMovies.length > 0) && (seriesReady || connection.mode !== 'live')))));
  useEffect(() => {
    if (appReady) hideSplash();
  }, [appReady]);

  const currentSortLabel = currentSortOption?.short || currentSortOption?.label || 'Név';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="fixed top-0 inset-x-0 z-40 h-16 box-content pt-[var(--safe-top)] bg-slate-950 border-b border-slate-800/90">
        <div className="max-w-7xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          <div
            onClick={() => setActiveTab('library')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <img src="/icon.svg" alt="" className="w-9 h-9 rounded-xl" />
            <div className="max-[399px]:hidden">
              <h1 className="whitespace-nowrap text-base sm:text-lg font-extrabold tracking-tight text-white leading-none">
                <span className="bg-gradient-to-r from-blue-400 to-violet-400 bg-clip-text text-transparent">Dömetéka</span>
                <small className="block mt-1 sm:inline sm:ml-1.5 text-[10px] font-medium tracking-normal text-slate-400">v{__VERSION__}</small>
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5 hidden sm:block">
                Személyes mozikatalógus & okos gyűjteménykezelő
              </p>
            </div>
          </div>

          {mediaModes.length > 1 && (
            <div
              role="group"
              aria-label="Filmek, sorozatok vagy könyvek"
              className="relative flex rounded-full bg-slate-900 border border-slate-700 p-0.5 text-[11px] font-semibold shrink-0"
            >
              <span
                aria-hidden="true"
                className="absolute top-0.5 bottom-0.5 left-0.5 w-8 rounded-full bg-gradient-to-r from-blue-500 to-violet-600 shadow transition-transform duration-200"
                style={{ transform: `translateX(${mediaModes.findIndex((m) => m[3]) * 100}%)` }}
              />
              {mediaModes.map(([id, label, Icon, on]) => {
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => chooseMediaMode(id)}
                    aria-pressed={on}
                    aria-label={label}
                    title={label}
                    className={`relative z-10 inline-flex items-center justify-center rounded-full w-8 h-7 transition-colors ${
                      on ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {libraryStatus && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <RefreshCw className="w-3 h-3 animate-spin" />
                {libraryStatus}
              </span>
            )}
            {movies.length > 0 && movieMode && (
              <>
                <button
                  type="button"
                  onClick={() => setSlotOpen(true)}
                  title="Mit nézzek? (nyerőgép)"
                  aria-label="Mit nézzek? nyerőgép"
                  className="inline-flex items-center justify-center rounded-full w-8 h-8 border bg-gradient-to-br from-amber-400/20 to-red-500/20 border-amber-400/50 text-amber-300 hover:border-amber-300 transition"
                >
                  <Dices className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setStatsOpen(true)}
                  title="Statisztika"
                  aria-label="Statisztika"
                  className="inline-flex items-center justify-center rounded-full w-8 h-8 border bg-slate-900 border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300 transition"
                >
                  <BarChart3 className="w-4 h-4" />
                </button>
              </>
            )}
            {!sbUser && (
              <button
                type="button"
                onClick={() => setSbLoginOpen(true)}
                className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition bg-slate-900 border-slate-700 text-slate-300 hover:border-brand-500/50 hover:text-brand-300"
              >
                Belépés
              </button>
            )}
          {sbUser && (
            <button
              type="button"
              onClick={() => signOut()}
              title={`Kilépés (${sbUser.email})`}
              aria-label="Kilépés"
              className="inline-flex items-center justify-center rounded-full w-8 h-8 border bg-slate-900 border-slate-700 text-slate-400 hover:border-brand-500/50 hover:text-brand-300 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
          </div>
        </div>
      </header>

      {!sbUser && (sbLoginOpen || (authChecked && connection.mode !== 'demo')) && (
        <div
          onClick={() => connection.mode === 'demo' && setSbLoginOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3"
          >
            <h2 className="text-base font-bold text-white">
              Belépés a <span className="bg-gradient-to-r from-blue-400 to-violet-400 bg-clip-text text-transparent">Dömetékába</span>
            </h2>
            <p className="text-xs text-slate-400">
              A Dömetéka-fiókod (a régi CineBro-belépés) <strong className="text-slate-200">e-mail címe</strong> és jelszava.
              Ezzel minden eszközön betöltődik a könyvtárad, a listáid és az okoskereső.
            </p>
            <input
              id="sb-email"
              type="email"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="pl. nev@gmail.com"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
            <input
              id="sb-password"
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSbLogin()}
              placeholder="Jelszó"
              autoComplete="current-password"
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
            {loginError && <p className="text-xs text-rose-400">{loginError}</p>}
            <button
              type="button"
              onClick={handleSbLogin}
              className="w-full rounded-xl bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 text-white font-bold px-4 py-2 text-sm transition"
            >
              Belépés
            </button>
            <button
              type="button"
              onClick={() => {
                handleSwitchToDemo();
                setSbLoginOpen(false);
              }}
              className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium px-4 py-2 text-xs transition"
            >
              Demo mód (belépés nélkül)
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-[calc(5rem+var(--safe-top))] right-4 z-50 rounded-xl bg-slate-900 border border-brand-500/50 px-4 py-2.5 text-xs font-medium text-brand-200 shadow-2xl">
          {toast}
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 pt-[calc(5rem+var(--safe-top))] pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {booksMode && <BooksPage key={sbUser.id} books={books} setBooks={setBooks} showToast={showToast} />}
        {seriesMode && <SeriesPage conn={connection} showToast={showToast} onOpenSubtitles={setSubtitleMovie} refreshNonce={seriesRefreshNonce} />}
        {movieMode && activeTab === 'library' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Keresés cím, rendező, író, színész vagy év alapján..."
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-10 pr-9 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-brand-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsSortModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition"
                >
                  <ArrowUpDown className="w-4 h-4 text-brand-400" />
                  <span>{currentSortLabel}</span>
                  {sortBy !== 'Random' &&
                    (sortOrder === 'asc' ? (
                      <ArrowUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ArrowDown className="w-3.5 h-3.5 text-slate-400" />
                    ))}
                </button>

                <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-0.5" role="group" aria-label="Nézet">
                  {[
                    { id: 'grid', icon: LayoutGrid, label: 'Plakátrács' },
                    { id: 'list', icon: ListIcon, label: 'Sávos lista' },
                  ].map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setViewMode(id)}
                      title={label}
                      aria-label={label}
                      aria-pressed={viewMode === id}
                      className={`rounded-lg p-1.5 transition ${
                        viewMode === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('advanced')}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 px-3 py-2 text-xs font-semibold text-indigo-300 transition"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Advanced</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {BASIC_GENRES.map((genre) => {
                const active = selectedGenre === genre.id;
                return (
                  <button
                    key={genre.id}
                    type="button"
                    onClick={() => setSelectedGenre(genre.id)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white shadow-sm'
                        : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {genre.label}
                  </button>
                );
              })}
            </div>

            {personFilter && (
              <div className="flex items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 border border-violet-500/40 pl-3 pr-1.5 py-1 text-violet-200">
                  <span className="text-violet-300/80">{personFilter.role}:</span>
                  <span className="font-semibold">{personFilter.name}</span>
                  <button
                    type="button"
                    onClick={() => setPersonFilter(null)}
                    className="rounded-full p-0.5 hover:bg-violet-500/30 hover:text-white"
                    aria-label="Személyszűrő törlése"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                {filteredLibraryMovies.length} film megjelenítve
                {libraryStatus && <span className="text-slate-500"> · {libraryStatus}</span>}
                {lbStatus && (sortBy === 'LetterboxdRating' || sortBy === 'CombinedScore') && (
                  <span className="text-slate-500"> · {lbStatus}</span>
                )}
              </span>
              {selectedGenre !== 'all' || searchQuery || personFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGenre('all');
                    setSearchQuery('');
                    setPersonFilter(null);
                  }}
                  className="text-brand-400 hover:underline"
                >
                  Szűrők törlése
                </button>
              ) : null}
            </div>

            {filteredLibraryMovies.length === 0 ? (
              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-10 text-center">
                <p className="text-slate-300 font-medium mb-1">Nincs találat a megadott szűrőkre.</p>
                <p className="text-xs text-slate-500">
                  Próbálj más kulcsszót, vagy válts az Advanced nézetre összetett kereséshez.
                </p>
              </div>
            ) : (
              <>
                {viewMode === 'list' ? (
                  <div className="flex flex-col gap-2">
                    {visibleLibraryMovies.map((movie) => (
                      <MovieListRow
                        key={movie.id}
                        movie={movie}
                        isInAnyList={isMovieInAnyList(movie.id)}
                        onOpenAddList={setAddListMovie}
                        onTogglePlayed={togglePlayedStable}
                        onSelectMovie={setDetailMovie}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
                    {visibleLibraryMovies.map((movie) => (
                      <MoviePosterCard
                        key={movie.id}
                        movie={movie}
                        isInAnyList={isMovieInAnyList(movie.id)}
                        onOpenAddList={setAddListMovie}
                        onTogglePlayed={togglePlayedStable}
                        onSelectMovie={setDetailMovie}
                      />
                    ))}
                  </div>
                )}
                {hasMoreToRender && <div ref={sentinelRef} className="h-px" aria-hidden="true" />}
              </>
            )}
          </div>
        )}

        {movieMode && activeTab === 'advanced' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Sparkles className="w-4 h-4 text-brand-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="smart-search"
                  type="text"
                  value={smartQuery}
                  onChange={(e) => setSmartQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSmartSearch()}
                  placeholder="Okoskeresés, pl. Olaszország, magyar film, koncertfilmek, gasztro..."
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-10 pr-9 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-brand-500 focus:outline-none"
                />
                {smartQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSmartQuery('');
                      setSmartResult(null);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleSmartSearch()}
                disabled={smartLoading || !smartQuery.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 text-sm transition"
              >
                <Search className="w-4 h-4" />
                {smartLoading ? 'Keresés…' : 'Keresés'}
              </button>
            </div>

            {!sbUser && (
              <p className="text-xs text-slate-400">
                Az okoskereséshez lépj be a Dömetéka-fiókoddal a fejléc „Belépés” gombjával. Addig egyszerű
                kulcsszavas keresés fut.
              </p>
            )}

            {smartResult && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">
                      {smartResult.picks.length} találat
                      {smartResult.source === 'local' ? ' (egyszerű keresés)' : ''}
                    </p>
                    {smartResult.note && <p className="text-xs text-slate-400">{smartResult.note}</p>}
                    {smartResult.untagged > 0 && (
                      <p className="text-xs text-slate-500">
                        {smartResult.untagged} film még nincs címkézve, ezek kimaradhattak. Futtasd az adatbázis frissítését.
                      </p>
                    )}
                  </div>
                  {smartResult.picks.length > 0 && !createListOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewListName(smartResult.title || smartQuery);
                        setCreateListOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2 text-xs transition shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Lista létrehozása a találatokkal
                    </button>
                  )}
                </div>

                {createListOpen && (
                  <div className="rounded-xl border border-emerald-500/40 bg-slate-900 p-3 flex flex-col sm:flex-row gap-2 sm:items-center">
                    <label htmlFor="new-list-name" className="text-xs text-slate-300 shrink-0">
                      Mi legyen a lista neve?
                    </label>
                    <input
                      id="new-list-name"
                      type="text"
                      autoFocus
                      value={newListName}
                      onChange={(e) => setNewListName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleCreateSmartList()}
                      className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleCreateSmartList}
                        disabled={!newListName.trim()}
                        className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-4 py-2 text-xs transition"
                      >
                        Létrehozás ({smartResult.picks.length} film)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreateListOpen(false)}
                        className="rounded-lg border border-slate-700 text-slate-300 px-3 py-2 text-xs hover:border-slate-500 transition"
                      >
                        Mégse
                      </button>
                    </div>
                  </div>
                )}

                {smartResult.picks.length === 0 ? (
                  <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-10 text-center">
                    <p className="text-slate-300 font-medium">Nincs találat.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
                    {smartResult.picks.map(({ movie, reason }) => (
                      <div key={movie.id} className="space-y-1 min-w-0">
                        <MoviePosterCard
                          movie={movie}
                          isInAnyList={isMovieInAnyList(movie.id)}
                          onOpenAddList={setAddListMovie}
                          onTogglePlayed={togglePlayedStable}
                          onSelectMovie={setDetailMovie}
                        />
                        {reason && <p className="text-[10px] text-slate-500 leading-snug">{reason}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {connection.mode === 'live' && (
              <div className="pt-4 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setShowIdentify((v) => !v)}
                  className="text-xs text-slate-400 hover:text-slate-200 underline"
                >
                  {showIdentify ? 'Azonosítatlan filmek elrejtése' : 'Azonosítatlan filmek javítása'}
                </button>
                {showIdentify && (
                  <div className="mt-3">
                    <IdentifyPanel movies={movies} connection={connection} onReload={reloadLibrary} showToast={showToast} />
                  </div>
                )}
              </div>
            )}

            {sbUser && (
              <p className="text-[11px] text-slate-500">
                Okoskereső: belépve ({sbUser.email}), címkézett filmek: {taggedCount} / {movies.length}.{' '}
                <button type="button" onClick={() => signOut()} className="underline hover:text-slate-300">
                  Kilépés
                </button>
              </p>
            )}
            <p className="text-[10px] text-slate-600">
              A filmadatok egy része a TMDB-ből származik. Ez a termék a TMDB API-t használja, de a TMDB nem támogatja
              vagy hagyja jóvá. Az IMDb-értékelések forrása: Information courtesy of IMDb (https://www.imdb.com),
              nem kereskedelmi célú felhasználással. A Letterboxd-értékelések forrása: letterboxd.com.
            </p>
          </div>
        )}

        {movieMode && activeTab === 'lists' && (
          <div className="space-y-5">
            {storageBanner}
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Listáim</h2>
              <button
                type="button"
                onClick={() => {
                  const id = handleCreateListWithMovie(`Új lista #${customLists.length + 1}`, null);
                  setOpenListId(id);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-dashed border-slate-700 px-3.5 py-2 text-xs font-semibold text-brand-400 transition"
              >
                <Plus className="w-4 h-4" />
                Új lista
              </button>
            </div>

            {sortedLists.length === 0 ? (
              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center text-sm text-slate-400">
                Még nincs saját listád. Hozz létre egyet fent, vagy az Advanced nézetben!
              </div>
            ) : (
              <div className="space-y-3.5">
                {sortedLists.map((list) => (
                  <ListRow key={list.id} list={list} movieById={movieById} onOpen={setOpenListId} onSelectMovie={setDetailMovie} />
                ))}
              </div>
            )}
          </div>
        )}

        {movieMode && activeTab === 'specs' && (
          <SpecsPage
            movies={movies}
            specsMap={specsMap}
            specsStatus={specsStatus}
            onLoadSpecs={loadSpecs}
            onSelectMovie={setDetailMovie}
            isLive={connection.mode === 'live'}
            syncPanel={
              <>
                {syncPanel}
                <ToplistBuilder user={sbUser} showToast={showToast} />
              </>
            }
            onDeleteMovie={setDeleteTarget}
            onBulkDelete={setBulkTargets}
          />
        )}

        {movieMode && activeTab === 'toplists' && (
          <ToplistsPage movies={movies} user={sbUser} onTogglePlayed={togglePlayedStable} onSelectMovie={setDetailMovie} showToast={showToast} />
        )}

        {movieMode && activeTab === 'teka' && <TekaPage movies={movies} user={sbUser} showToast={showToast} autoEnter={OPEN_STORE} />}

        {movieMode && activeTab === 'watchlist' && (
          <div className="space-y-4">
            {storageBanner}
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Watchlist</h2>
                <p className="text-xs text-slate-400">
                  Állítsd sorrendbe a megnézendő filmeket, és fűzz hozzájuk személyes megjegyzést.
                </p>
              </div>
              <span className="rounded-full bg-brand-500/15 border border-brand-500/30 px-3 py-1 text-xs font-bold text-brand-300">
                {watchlist.length} film
              </span>
            </div>

            {watchlist.length === 0 ? (
              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-10 text-center text-sm text-slate-400">
                A Watchlisted jelenleg üres. A plakátok „+ Lista” gombjával tudsz filmeket felvenni rá.
              </div>
            ) : (
              <div className="space-y-3">
                {watchlist.map((entry, idx) => {
                  const movie = movies.find((m) => m.id === entry.movieId);
                  if (!movie) return null;
                  return (
                    <div
                      key={movie.id}
                      className="flex items-center gap-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 p-3"
                    >
                      <div className="w-14 sm:w-16 shrink-0">
                        <div
                          onClick={() => setDetailMovie(movie)}
                          className="aspect-[2/3] rounded-lg overflow-hidden bg-slate-950 cursor-pointer border border-slate-800 flex items-center justify-center text-center p-1"
                          style={{
                            background: `linear-gradient(135deg, ${movie.palette?.[0] || '#1e293b'}, #020617)`,
                          }}
                        >
                          {movie.posterUrl ? (
                            <img
                              src={movie.posterUrl}
                              alt={movie.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] font-bold text-slate-200 leading-tight">
                              {movie.name}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-brand-400">#{idx + 1}</span>
                          <h3
                            onClick={() => setDetailMovie(movie)}
                            className="text-sm font-bold text-white truncate cursor-pointer hover:text-brand-300"
                          >
                            {movie.name}
                          </h3>
                          <span className="text-xs text-slate-500">({movie.year})</span>
                        </div>

                        <input
                          type="text"
                          value={entry.note || ''}
                          onChange={(e) => updateWatchlistNote(movie.id, e.target.value)}
                          placeholder="Személyes megjegyzés (pl. kivel nézed, hangulat)..."
                          className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:border-brand-500 focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-col sm:flex-row items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveWatchlistItem(idx, -1)}
                          disabled={idx === 0}
                          className="rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 p-1.5 text-slate-300"
                          title="Feljebb"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveWatchlistItem(idx, 1)}
                          disabled={idx === watchlist.length - 1}
                          className="rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 p-1.5 text-slate-300"
                          title="Lejjebb"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleWatchlist(movie.id)}
                          className="rounded-lg bg-red-950/60 hover:bg-red-900/70 p-1.5 text-red-300"
                          title="Eltávolítás"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {movieMode && (
      <nav className="fixed bottom-0 inset-x-0 z-40 h-[4.5rem] box-content pb-[env(safe-area-inset-bottom)] bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/90">
        <div className="max-w-2xl mx-auto h-full px-2 py-1.5 grid grid-cols-6 gap-1">
          {[
            { id: 'library', label: 'Könyvtár', icon: Film, count: movies.length },
            { id: 'lists', label: 'Listáim', icon: FolderHeart, count: customLists.length },
            { id: 'watchlist', label: 'Watchlist', icon: Bookmark, count: watchlist.length },
            { id: 'toplists', label: 'Toplisták', icon: Trophy, count: null },
            { id: 'teka', label: 'Téka', icon: Videotape, count: null },
            { id: 'specs', label: 'Spec & Settings', icon: HardDrive, count: null },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center rounded-xl py-1.5 transition ${
                  active
                    ? 'bg-brand-500/15 text-brand-400'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/70'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : ''}`} />
                  {item.count !== null && (
                    <span
                      className={`absolute -top-1.5 -right-3 rounded-full px-1.5 text-[10px] font-bold ${
                        active
                          ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </div>
                <span className="text-[10px] sm:text-[11px] font-semibold mt-1 leading-tight text-center">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {movieMode && activeTab === 'lists' && activeCustomList && (
        <div className="fixed inset-0 z-[45] bg-slate-950 overflow-y-auto" role="dialog" aria-label={activeCustomList.name}>
          <div className="max-w-7xl mx-auto px-4 py-4 pb-10">
            <div className="flex justify-end mb-2">
              <button
                type="button"
                onClick={closeList}
                aria-label="Lista bezárása"
                title="Bezárás"
                className="rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 p-2 text-slate-300 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-5 space-y-5">
                {editingListMeta ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2 text-sm font-bold text-white"
                    />
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Lista leírása..."
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2 text-xs text-slate-200"
                    />
                    <input
                      type="text"
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="Címkék vesszővel elválasztva (pl. olasz, hétvége)"
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2 text-xs text-slate-200"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={saveEditListMeta}
                        className="rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-1.5 text-xs"
                      >
                        Mentés
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingListMeta(false)}
                        className="rounded-xl bg-slate-800 text-slate-300 px-4 py-1.5 text-xs"
                      >
                        Mégse
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-white">{activeCustomList.name}</h2>
                      {activeCustomList.description && (
                        <p className="text-xs text-slate-400 mt-0.5">{activeCustomList.description}</p>
                      )}
                      {activeCustomList.tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {activeCustomList.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded-full bg-brand-500/10 border border-brand-500/30 px-2.5 py-0.5 text-[11px] text-brand-300"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startEditListMeta(activeCustomList)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-medium text-slate-200"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Szerkesztés
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSyncCollection(activeCustomList)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white"
                      >
                        {connection.mode === 'live' ? (
                          <>
                            <UploadCloud className="w-3.5 h-3.5" />
                            Szinkronizálás Jellyfinbe
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            Export JSON
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCustomLists((prev) => prev.filter((l) => l.id !== activeCustomList.id));
                          closeList();
                          showToast('Lista törölve.');
                        }}
                        className="rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/30 p-2 text-red-300"
                        title="Lista törlése"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                <ListAddSearch
                  key={activeCustomList.id}
                  movies={movies}
                  inListIds={activeCustomList.movieIds}
                  onAdd={(id) => handleToggleMovieInList(activeCustomList.id, id)}
                />

                {activeCustomList.movieIds.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Ez a lista még üres. A fenti keresőben gépelve, vagy a Könyvtárban a „+ Lista” gombbal adhatsz hozzá filmeket.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {activeCustomList.movieIds
                      .map((id) => movies.find((m) => m.id === id))
                      .filter(Boolean)
                      .map((movie) => (
                        <div key={movie.id} className="relative">
                          <button
                            type="button"
                            onClick={() => handleToggleMovieInList(activeCustomList.id, movie.id)}
                            className="absolute -top-2 -right-2 z-20 w-7 h-7 rounded-full bg-slate-900 hover:bg-red-600 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center shadow-lg transition"
                            title="Eltávolítás a listából"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <MoviePosterCard
                            movie={movie}
                            isInAnyList={isMovieInAnyList(movie.id)}
                            onOpenAddList={setAddListMovie}
                            onTogglePlayed={togglePlayedStable}
                            onSelectMovie={setDetailMovie}
                          />
                        </div>
                      ))}
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      <SortModal
        isOpen={isSortModalOpen}
        onClose={() => setIsSortModalOpen(false)}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onApply={handleApplySort}
      />

      <AddToListModal
        movie={addListMovie}
        onClose={() => setAddListMovie(null)}
        watchlist={watchlist}
        onToggleWatchlist={handleToggleWatchlist}
        customLists={customLists}
        onToggleMovieInList={handleToggleMovieInList}
        onCreateListWithMovie={handleCreateListWithMovie}
      />

      <MovieDetailModal
        movie={detailMovie ? movies.find((m) => m.id === detailMovie.id) || detailMovie : null}
        onClose={() => setDetailMovie(null)}
        isInAnyList={detailMovie ? isMovieInAnyList(detailMovie.id) : false}
        onOpenAddList={setAddListMovie}
        onTogglePlayed={handleTogglePlayed}
        onSelectPerson={handleSelectPerson}
        jellyfinUrl={jellyfinItemUrl(detailMovie)}
        infuseUrl={
          connection.mode === 'live' && detailMovie && isAppleDevice() && !String(detailMovie.id).startsWith('demo-')
            ? infusePlayUrl({
                serverUrl: connection.serverUrl,
                accessToken: connection.accessToken,
                itemId: detailMovie.id,
                name: detailMovie.name,
              })
            : null
        }
        loadTechSpecs={techSpecsLoader}
        onDelete={setDeleteTarget}
        onOpenSubtitles={connection.mode === 'live' ? setSubtitleMovie : null}
        onIdentify={connection.mode === 'live' ? setIdentifyMovie : null}
        specsNonce={specsNonce}
        allMovies={movies}
        onSelectMovie={setDetailMovie}
      />

      {identifyMovie && (
        <IdentifyModal
          item={identifyMovie}
          kind="Movie"
          connection={connection}
          onClose={() => setIdentifyMovie(null)}
          onDone={() => setTimeout(reloadLibrary, 4000)}
        />
      )}
      {subtitleMovie && (
        <SubtitleSearchModal
          movie={subtitleMovie}
          api={subtitleApi}
          onClose={() => setSubtitleMovie(null)}
          onDownloaded={handleSubtitleDownloaded}
        />
      )}
      {slotOpen && (
        <SlotMachineModal
          movies={movies}
          onClose={() => setSlotOpen(false)}
          onOpenMovie={(m) => {
            setSlotOpen(false);
            setDetailMovie(m);
          }}
        />
      )}
      {statsOpen && <StatsModal movies={movies} specsMap={specsMap} onClose={() => setStatsOpen(false)} />}
      <BulkDeleteModal
        key={bulkTargets ? 'open' : 'closed'}
        movies={bulkTargets}
        specsMap={specsMap}
        busy={bulkBusy}
        progress={bulkProgress}
        onCancel={() => setBulkTargets(null)}
        onConfirm={handleBulkConfirm}
      />

      <DeleteMovieModal
        movie={deleteTarget}
        specs={deleteTarget ? specsMap.get(deleteTarget.id) : null}
        busy={deleteBusy}
        error={deleteError}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <ServerConnectModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        connection={connection}
        onConnectLive={handleConnectLive}
        note={
          jfNeeded
            ? 'Egyszeri lépés: a Jellyfin-kapcsolat a fiókodba mentődik, más eszközön már nem kell megadni.'
            : ''
        }
        onSwitchToDemo={handleSwitchToDemo}
      />
    </div>
  );
}
