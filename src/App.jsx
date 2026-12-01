import React, { useState, useMemo, useEffect } from 'react';
import {
  Film,
  Sparkles,
  FolderHeart,
  Bookmark,
  Search,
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
} from 'lucide-react';
import { BASIC_GENRES, DEMO_MOVIES, JELLYFIN_SORT_OPTIONS } from './data/demoLibrary';
import {
  authenticateJellyfin,
  fetchJellyfinMovies,
  fetchMovieDetails,
  mergeDetails,
  syncListToJellyfinCollection,
} from './services/jellyfinApi';
import { generateSmartListFromPrompt } from './services/smartListEngine';
import MoviePosterCard from './components/MoviePosterCard';
import SortModal from './components/SortModal';
import AddToListModal from './components/AddToListModal';
import MovieDetailModal from './components/MovieDetailModal';
import { supabase } from './services/supabaseClient';
import { signIn, signOut, loadTags, parseQuery, runSync, searchWithTags, TAG_SCHEMA_VERSION } from './services/tagSearch';
import IdentifyPanel from './components/IdentifyPanel';
import { readLibrary, writeLibrary } from './services/libraryCache';
import ServerConnectModal from './components/ServerConnectModal';

const STORAGE_LISTS_KEY = 'cinevault_custom_lists_v1';
const STORAGE_WATCHLIST_KEY = 'cinevault_watchlist_v1';
const STORAGE_SESSION_KEY = 'cinevault_session_v1';

const DEFAULT_SERVER_URL = 'https://doemper.ocean.usbx.me/jellyfin';

const INITIAL_LISTS = [];

const INITIAL_WATCHLIST = [];

export default function App() {
  const [activeTab, setActiveTab] = useState('library');

  const [movies, setMovies] = useState([]);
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

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const [sortBy, setSortBy] = useState('SortName');
  const [sortOrder, setSortOrder] = useState('asc');
  const [randomSeed, setRandomSeed] = useState(1);
  const [isSortModalOpen, setIsSortModalOpen] = useState(false);

  const [customLists, setCustomLists] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LISTS_KEY);
      return saved ? JSON.parse(saved) : INITIAL_LISTS;
    } catch {
      return INITIAL_LISTS;
    }
  });

  const [watchlist, setWatchlist] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_WATCHLIST_KEY);
      return saved ? JSON.parse(saved) : INITIAL_WATCHLIST;
    } catch {
      return INITIAL_WATCHLIST;
    }
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_LISTS_KEY, JSON.stringify(customLists));
  }, [customLists]);

  useEffect(() => {
    localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(watchlist));
  }, [watchlist]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let saved = null;
      try {
        saved = JSON.parse(localStorage.getItem(STORAGE_SESSION_KEY) || 'null');
      } catch {
        saved = null;
      }
      if (!saved?.accessToken) {
        setIsServerModalOpen(true);
        return;
      }
      const liveConnection = {
        mode: 'live',
        serverUrl: saved.serverUrl,
        username: saved.username,
        useProxy: saved.useProxy,
        accessToken: saved.accessToken,
        userId: saved.userId,
        baseUrl: saved.baseUrl,
        serverId: saved.serverId,
      };
      // 1) Azonnal: a legutóbb betöltött könyvtár a böngésző gyorsítótárából.
      const cached = await readLibrary(saved.userId);
      if (cancelled) return;
      if (cached?.movies?.length) setMovies(cached.movies);
      setConnection(liveConnection);
      // 2) A háttérben: friss lista a Jellyfinből (előbb könnyű lista, aztán a részletek).
      try {
        await loadLibrary(liveConnection, cached?.movies, () => cancelled);
      } catch (err) {
        if (cancelled) return;
        if (err?.status === 401 || err?.status === 403) {
          // A token lejárt vagy visszavonták: csak ekkor kell újra belépni.
          try {
            localStorage.removeItem(STORAGE_SESSION_KEY);
          } catch {
            /* ignore */
          }
          setMovies([]);
          setConnection((prev) => ({ ...prev, mode: 'disconnected', accessToken: '', userId: '' }));
          setIsServerModalOpen(true);
        } else {
          // Hálózati vagy szerverhiba: a mentett belépés megmarad, a következő megnyitáskor újra próbálja.
          if (!cached?.movies?.length) setConnection((prev) => ({ ...prev, mode: 'disconnected' }));
          showToast('A Jellyfin szerver most nem érhető el. A belépésed megmaradt, frissítsd később az oldalt.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [sbUser, setSbUser] = useState(null);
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
    supabase.auth.getSession().then(({ data }) => setSbUser(data.session?.user ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, session) => {
      setSbUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (sbUser) refreshTags();
    else setTagMap(new Map());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sbUser?.id]);

  const handleSbLogin = async () => {
    setLoginError('');
    try {
      await signIn(loginEmail.trim(), loginPassword);
      setLoginPassword('');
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
      setSyncStatus(
        res.attempted === 0
          ? 'Nincs új vagy elavult címkéjű film, minden naprakész.'
          : `Kész: ${res.tagged} film címkézve${res.remaining ? `, ${res.remaining} még hátra` : ''}.${
              res.usedTmdb === false ? ' (TMDB nélkül futott.)' : ''
            }`
      );
    } catch (err) {
      await refreshTags();
      setSyncStatus('Hiba: ' + err.message + ' Az eddig elkészült címkék megmaradtak, a szinkron folytatható.');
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

  const [libraryStatus, setLibraryStatus] = useState('');

  // Könyvtár betöltése két lépésben, időméréssel. A korábbi (gyorsítótárból jövő) részleteket megtartja,
  // amíg a frissek meg nem érkeznek.
  async function loadLibrary(conn, previous, isCancelled = () => false) {
    const args = { baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId };
    setLibraryStatus('Könyvtár betöltése…');
    try {
      const t0 = performance.now();
      const light = await fetchJellyfinMovies(args);
      if (isCancelled()) return null;
      const prevDetails = new Map(
        (previous || [])
          .filter((m) => m.detailsLoaded)
          .map((m) => [m.id, { director: m.director, actors: m.actors, overview: m.overview, hasOverview: m.hasOverview, detailsLoaded: true }])
      );
      setMovies(mergeDetails(light, prevDetails));
      const lightSec = ((performance.now() - t0) / 1000).toFixed(1);
      setLibraryStatus('Szereplők és leírások betöltése…');
      const t1 = performance.now();
      const details = await fetchMovieDetails(args);
      if (isCancelled()) return null;
      const full = mergeDetails(light, details);
      setMovies(full);
      writeLibrary(conn.userId, full);
      return { count: full.length, lightSec, detailSec: ((performance.now() - t1) / 1000).toFixed(1) };
    } finally {
      setLibraryStatus('');
    }
  }

  const reloadLibrary = async () => {
    if (connection.mode !== 'live') return;
    await loadLibrary(connection, movies);
  };

  const [addListMovie, setAddListMovie] = useState(null);
  const [detailMovie, setDetailMovie] = useState(null);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [selectedAiIds, setSelectedAiIds] = useState([]);
  const [aiSaveName, setAiSaveName] = useState('');

  const [ruleCountry, setRuleCountry] = useState('');
  const [ruleTag, setRuleTag] = useState('');
  const [ruleMinRating, setRuleMinRating] = useState(0);
  const [ruleWatchedFilter, setRuleWatchedFilter] = useState('all');

  const [selectedListId, setSelectedListId] = useState(INITIAL_LISTS[0]?.id || null);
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
    try {
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify({ serverUrl, username, useProxy, ...auth }));
    } catch {
      /* ignore */
    }
    // A belépés kész: az ablak bezárul, a könyvtár a háttérben töltődik.
    const cached = await readLibrary(auth.userId);
    if (cached?.movies?.length) setMovies(cached.movies);
    loadLibrary(conn, cached?.movies)
      .then((r) => showToast(`Belépés ${authSec} mp · ${r.count} film ${r.lightSec} mp alatt, részletek ${r.detailSec} mp alatt.`))
      .catch((err) => showToast('A könyvtár betöltése nem sikerült: ' + err.message));
  };

  const handleSwitchToDemo = () => {
    try {
      localStorage.removeItem(STORAGE_SESSION_KEY);
    } catch {
      /* ignore */
    }
    setMovies(DEMO_MOVIES);
    setConnection((prev) => ({ ...prev, mode: 'demo', accessToken: '', userId: '' }));
    showToast('Váltás Demo Könyvtár módra.');
  };

  const handleSelectSort = (optionId) => {
    if (optionId === 'Random') {
      setSortBy('Random');
      setRandomSeed((s) => s + 1);
      return;
    }
    if (sortBy === optionId) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      const def = JELLYFIN_SORT_OPTIONS.find((o) => o.id === optionId);
      setSortBy(optionId);
      setSortOrder(def?.defaultDir || 'asc');
    }
  };

  const handleResetSort = () => {
    setSortBy('SortName');
    setSortOrder('asc');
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

      if (q) {
        const hay = `${m.name} ${m.originalTitle} ${m.director} ${m.actors.join(' ')} ${m.year} ${m.tags.join(' ')}`.toLowerCase();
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
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'CommunityRating':
          return (a.communityRating - b.communityRating) * dir;
        case 'CriticRating':
          return (a.criticRating - b.criticRating) * dir;
        case 'DateCreated':
          return (new Date(a.dateCreated || 0) - new Date(b.dateCreated || 0)) * dir;
        case 'DatePlayed':
          return (new Date(a.datePlayed || 0) - new Date(b.datePlayed || 0)) * dir;
        case 'OfficialRating':
          return (a.officialRating || '').localeCompare(b.officialRating || '') * dir;
        case 'PlayCount':
          return (a.playCount - b.playCount) * dir;
        case 'PremiereDate':
          return (new Date(a.premiereDate || `${a.year}-01-01`) - new Date(b.premiereDate || `${b.year}-01-01`)) * dir;
        case 'Runtime':
          return (a.runtimeMinutes - b.runtimeMinutes) * dir;
        case 'SortName':
        default:
          return a.name.localeCompare(b.name, 'hu') * dir;
      }
    });

    return sorted;
  }, [movies, searchQuery, selectedGenre, sortBy, sortOrder, randomSeed, tagMap]);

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
    setSelectedListId(newList.id);
    showToast(`„${name}” lista létrehozva.`);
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
    setSelectedListId(newList.id);
    setActiveTab('lists');
    showToast(`„${cleanName}” (${movieIds.length} film) elmentve a listáid közé.`);
  };

  const handleTogglePlayed = (movieId) => {
    setMovies((prev) =>
      prev.map((m) => (m.id === movieId ? { ...m, played: !m.played } : m))
    );
    setDetailMovie((prev) => (prev && prev.id === movieId ? { ...prev, played: !prev.played } : prev));
  };

  const activeCustomList = customLists.find((l) => l.id === selectedListId) || customLists[0] || null;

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

  const currentSortLabel =
    JELLYFIN_SORT_OPTIONS.find((o) => o.id === sortBy)?.label || 'Név';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="fixed top-0 inset-x-0 z-40 h-16 bg-slate-950/90 backdrop-blur-xl border-b border-slate-800/90">
        <div className="max-w-7xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          <div
            onClick={() => setActiveTab('library')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/20">
              <Film className="w-5 h-5 stroke-[2.4]" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white leading-none">
                CineVault <span className="text-amber-400 font-semibold">for Jellyfin</span>
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5 hidden sm:block">
                Személyes mozikatalógus & okos gyűjteménykezelő
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsServerModalOpen(true)}
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
              connection.mode === 'live'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-500/50 hover:text-amber-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                connection.mode === 'live' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <Server className="w-3.5 h-3.5" />
            <span>{libraryStatus || (connection.mode === 'live' ? 'Jellyfin Élő' : connection.mode === 'demo' ? 'Demo Könyvtár' : 'Nincs kapcsolat')}</span>
          </button>
        </div>
      </header>

      {toast && (
        <div className="fixed top-20 right-4 z-50 rounded-xl bg-slate-900 border border-amber-500/50 px-4 py-2.5 text-xs font-medium text-amber-200 shadow-2xl">
          {toast}
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 pt-20 pb-24">
        {activeTab === 'library' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Keresés cím, rendező, színész vagy év alapján..."
                  className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-10 pr-9 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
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

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsSortModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-200 transition"
                >
                  <ArrowUpDown className="w-4 h-4 text-amber-400" />
                  <span>{currentSortLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('advanced')}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-indigo-300 transition"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Advanced</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {BASIC_GENRES.map((genre) => {
                const active = selectedGenre === genre.id;
                return (
                  <button
                    key={genre.id}
                    type="button"
                    onClick={() => setSelectedGenre(genre.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {genre.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{filteredLibraryMovies.length} film megjelenítve</span>
              {selectedGenre !== 'all' || searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGenre('all');
                    setSearchQuery('');
                  }}
                  className="text-amber-400 hover:underline"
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
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
                {filteredLibraryMovies.map((movie) => (
                  <MoviePosterCard
                    key={movie.id}
                    movie={movie}
                    isInAnyList={isMovieInAnyList(movie.id)}
                    onOpenAddList={setAddListMovie}
                    onSelectMovie={setDetailMovie}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'advanced' && (
          <div className="space-y-6">
            <section className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
              <h2 className="text-sm font-bold text-white">Okoskeresés: címkeadatbázis</h2>
              {!sbUser ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-400">
                    Lépj be a CineBro-fiókoddal, hogy a keresés a címkézett adatbázist használja.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="E-mail"
                      autoComplete="username"
                      className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                    <input
                      type="password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSbLogin()}
                      placeholder="Jelszó"
                      autoComplete="current-password"
                      className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSbLogin}
                      className="rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2 text-sm transition"
                    >
                      Belépés
                    </button>
                  </div>
                  {loginError && <p className="text-xs text-rose-400">{loginError}</p>}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-slate-400">
                    Belépve: {sbUser.email}. Címkézett filmek: {taggedCount} / {movies.length}.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={syncBusy}
                      onClick={() => handleSync(30)}
                      className="rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 font-semibold px-3.5 py-2 text-xs transition"
                    >
                      Próba (30 film)
                    </button>
                    <button
                      type="button"
                      disabled={syncBusy}
                      onClick={() => handleSync(null)}
                      className="rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold px-3.5 py-2 text-xs transition"
                    >
                      Szinkron (összes új film)
                    </button>
                    <button
                      type="button"
                      onClick={() => signOut()}
                      className="rounded-xl border border-slate-700 text-slate-300 px-3.5 py-2 text-xs hover:border-slate-500 transition"
                    >
                      Kilépés
                    </button>
                  </div>
                  {syncStatus && <p className="text-xs text-amber-300">{syncStatus}</p>}
                </div>
              )}
              <p className="text-[10px] text-slate-500">
                A filmadatok egy része a TMDB-ből származik. Ez a termék a TMDB API-t használja, de a TMDB nem támogatja
                vagy hagyja jóvá.
              </p>
            </section>

            {connection.mode === 'live' && (
              <IdentifyPanel movies={movies} connection={connection} onReload={reloadLibrary} showToast={showToast} />
            )}

            <section className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 border border-indigo-500/30 p-5">
              <div className="flex items-center gap-2 mb-2">
                <Wand2 className="w-5 h-5 text-amber-400" />
                <h2 className="text-base sm:text-lg font-bold text-white">
                  AI Okos Lista & Collection Generátor
                </h2>
              </div>
              <p className="text-xs text-slate-400 mb-4">
                Írd le természetes nyelven, milyen hangulatú, nemzetiségű vagy témájú listát állítson össze a katalógusodból.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 mb-3">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRunAiPrompt()}
                  placeholder="Pl. Olasz filmek, Gasztro filmek, Meg nem nézett európai drámák 7.5 felett..."
                  className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleRunAiPrompt()}
                  disabled={aiLoading || !aiPrompt.trim()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold px-5 py-2.5 text-sm transition"
                >
                  <Sparkles className="w-4 h-4" />
                  {aiLoading ? 'Válogatás...' : 'Lista generálása'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Olasz filmek',
                  'Gasztro filmek',
                  'Meg nem nézett európai drámák 7.5 felett',
                  '90-es évek kultfilmjei',
                  'Ázsiai mozi',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => handleRunAiPrompt(sample)}
                    className="rounded-full bg-slate-950/80 hover:bg-slate-800 border border-slate-800 px-3 py-1 text-xs text-slate-300 transition"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {aiResult && (
                <div className="mt-5 pt-5 border-t border-slate-800/80 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-amber-300">{aiResult.description}</h3>
                      <p className="text-xs text-slate-400">
                        Kattints a pipára, ha mentés előtt kivennél vagy visszatennél egy filmet.
                      </p>
                    </div>

                    {aiResult.picks.length > 0 && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={aiSaveName}
                          onChange={(e) => setAiSaveName(e.target.value)}
                          className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleSaveCuratedList(
                              aiSaveName,
                              aiResult.description,
                              ['ai-válogatás'],
                              selectedAiIds
                            )
                          }
                          disabled={selectedAiIds.length === 0}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-3.5 py-2 text-xs transition shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Mentés ({selectedAiIds.length})
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {aiResult.picks.map(({ movie, reason }) => {
                      const checked = selectedAiIds.includes(movie.id);
                      return (
                        <div key={movie.id} className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAiIds((prev) =>
                                prev.includes(movie.id)
                                  ? prev.filter((id) => id !== movie.id)
                                  : [...prev, movie.id]
                              )
                            }
                            className={`absolute -top-2 -right-2 z-20 w-7 h-7 rounded-full flex items-center justify-center shadow-lg border transition ${
                              checked
                                ? 'bg-emerald-500 border-emerald-300 text-slate-950'
                                : 'bg-slate-900 border-slate-600 text-slate-400'
                            }`}
                            title="Belevétel a mentendő listába"
                          >
                            <Check className="w-4 h-4 stroke-[2.8]" />
                          </button>
                          <div className={checked ? '' : 'opacity-45'}>
                            <MoviePosterCard
                              movie={movie}
                              isInAnyList={isMovieInAnyList(movie.id)}
                              onOpenAddList={setAddListMovie}
                              onSelectMovie={setDetailMovie}
                              badgeText={reason}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4 text-amber-400" />
                  <h2 className="text-base font-bold text-white">Manuális Címke & Szabályépítő</h2>
                </div>
                {(ruleCountry || ruleTag || ruleMinRating > 0 || ruleWatchedFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setRuleCountry('');
                      setRuleTag('');
                      setRuleMinRating(0);
                      setRuleWatchedFilter('all');
                    }}
                    className="text-xs text-amber-400 hover:underline"
                  >
                    Szabályok alaphelyzetbe
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Gyártási ország</label>
                  <select
                    value={ruleCountry}
                    onChange={(e) => setRuleCountry(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="">Bármely ország</option>
                    {availableCountries.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Címke (#tag)</label>
                  <select
                    value={ruleTag}
                    onChange={(e) => setRuleTag(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="">Bármely címke</option>
                    {availableTags.map((t) => (
                      <option key={t} value={t}>
                        #{t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Minimum IMDb: <span className="text-amber-400 font-bold">{ruleMinRating || 'Nincs'}</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="9"
                    step="0.5"
                    value={ruleMinRating}
                    onChange={(e) => setRuleMinRating(parseFloat(e.target.value))}
                    className="w-full accent-amber-500 mt-2"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Megtekintettség</label>
                  <select
                    value={ruleWatchedFilter}
                    onChange={(e) => setRuleWatchedFilter(e.target.value)}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="all">Mindegy</option>
                    <option value="unwatched">Csak meg nem nézett</option>
                    <option value="watched">Csak látott</option>
                  </select>
                </div>
              </div>

              {ruleMatchedMovies.length > 0 && (
                <div className="pt-4 border-t border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">
                      {ruleMatchedMovies.length} film felel meg a szabályoknak
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleSaveCuratedList(
                          [ruleCountry, ruleTag ? `#${ruleTag}` : ''].filter(Boolean).join(' ') ||
                            'Szűrt gyűjtemény',
                          'Manuális szabályépítővel mentett lista',
                          [ruleTag].filter(Boolean),
                          ruleMatchedMovies.map((m) => m.id)
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3.5 py-1.5 text-xs transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Mentés új listaként
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {ruleMatchedMovies.map((movie) => (
                      <MoviePosterCard
                        key={movie.id}
                        movie={movie}
                        isInAnyList={isMovieInAnyList(movie.id)}
                        onOpenAddList={setAddListMovie}
                        onSelectMovie={setDetailMovie}
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'lists' && (
          <div className="space-y-5">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {customLists.map((list) => {
                const active = activeCustomList?.id === list.id;
                return (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => {
                      setSelectedListId(list.id);
                      setEditingListMeta(false);
                    }}
                    className={`shrink-0 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold border transition ${
                      active
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {list.name} ({list.movieIds.length})
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => handleCreateListWithMovie(`Új lista #${customLists.length + 1}`, null)}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-dashed border-slate-700 px-3.5 py-2 text-xs font-semibold text-amber-400 transition"
              >
                <Plus className="w-4 h-4" />
                Új lista
              </button>
            </div>

            {activeCustomList ? (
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
                              className="rounded-full bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 text-[11px] text-amber-300"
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
                          setSelectedListId(null);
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

                {activeCustomList.movieIds.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Ez a lista még üres. A Könyvtárban a plakátok „+ Lista” gombjával adhatsz hozzá filmeket.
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
                            onSelectMovie={setDetailMovie}
                          />
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-8 text-center text-sm text-slate-400">
                Még nincs saját listád. Hozz létre egyet fent vagy az Advanced nézetben!
              </div>
            )}
          </div>
        )}

        {activeTab === 'watchlist' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Watchlist</h2>
                <p className="text-xs text-slate-400">
                  Állítsd sorrendbe a megnézendő filmeket, és fűzz hozzájuk személyes megjegyzést.
                </p>
              </div>
              <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-3 py-1 text-xs font-bold text-amber-300">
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
                          <span className="text-xs font-bold text-amber-400">#{idx + 1}</span>
                          <h3
                            onClick={() => setDetailMovie(movie)}
                            className="text-sm font-bold text-white truncate cursor-pointer hover:text-amber-300"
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
                          className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-slate-200 placeholder-slate-600 focus:border-amber-500 focus:outline-none"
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

      <nav className="fixed bottom-0 inset-x-0 z-40 h-[4.5rem] bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/90">
        <div className="max-w-2xl mx-auto h-full px-2 py-1.5 grid grid-cols-4 gap-1">
          {[
            { id: 'library', label: 'Könyvtár', icon: Film, count: movies.length },
            { id: 'advanced', label: 'Advanced', icon: Sparkles, count: null },
            { id: 'lists', label: 'Listáim', icon: FolderHeart, count: customLists.length },
            { id: 'watchlist', label: 'Watchlist', icon: Bookmark, count: watchlist.length },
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
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/70'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : ''}`} />
                  {item.count !== null && (
                    <span
                      className={`absolute -top-1.5 -right-3 rounded-full px-1.5 text-[10px] font-bold ${
                        active
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold mt-1">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <SortModal
        isOpen={isSortModalOpen}
        onClose={() => setIsSortModalOpen(false)}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSelectSort={handleSelectSort}
        onResetSort={handleResetSort}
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
        movie={detailMovie}
        onClose={() => setDetailMovie(null)}
        isInAnyList={detailMovie ? isMovieInAnyList(detailMovie.id) : false}
        onOpenAddList={setAddListMovie}
        onTogglePlayed={handleTogglePlayed}
        jellyfinUrl={jellyfinItemUrl(detailMovie)}
      />

      <ServerConnectModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        connection={connection}
        onConnectLive={handleConnectLive}
        onSwitchToDemo={handleSwitchToDemo}
      />
    </div>
  );
}
