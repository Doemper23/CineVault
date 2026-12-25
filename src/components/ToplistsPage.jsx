import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownUp, Eye, Trophy } from 'lucide-react';
import { loadSeen, loadToplist, loadYears, saveSeen } from '../services/toplists';
import { IMG, findInLibrary, isSeen, libraryIndex, seenKey } from '../services/toplistLogic';
import ToplistFilmModal from './ToplistFilmModal';

const FILTERS = [
  ['all', 'Mind', () => true],
  ['unseen', 'Nem láttam', (r) => !r.seen],
  ['seen', 'Láttam', (r) => r.seen],
  ['library', 'Fent van', (r) => r.lib],
  ['missing', 'Nincs fent', (r) => !r.lib],
];

export default function ToplistsPage({ movies, user, onTogglePlayed, onSelectMovie, showToast }) {
  const [years, setYears] = useState([]);
  const [year, setYear] = useState(null);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [seenFilms, setSeenFilms] = useState(null); // null: még nincs betöltve, ilyenkor nem menthető
  const [filter, setFilter] = useState('all');
  const [bestFirst, setBestFirst] = useState(false);
  const [openRank, setOpenRank] = useState(null);

  useEffect(() => {
    loadYears()
      .then((y) => {
        setYears(y);
        setYear((cur) => cur ?? y[0]);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!year) return undefined;
    let alive = true;
    setList(null);
    setError('');
    loadToplist(year)
      .then((l) => alive && setList(l))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [year]);
  useEffect(() => {
    setSeenFilms(null);
    if (!user) return undefined;
    let alive = true;
    loadSeen()
      .then((s) => alive && setSeenFilms(s))
      .catch((e) => alive && showToast(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const index = useMemo(() => libraryIndex(movies), [movies]);
  const rows = useMemo(() => {
    const seenSet = new Set(seenFilms || []);
    return (list?.films || []).map((film) => ({ film, lib: findInLibrary(index, film, year), seen: isSeen(film, year, index, seenSet) }));
  }, [list, index, seenFilms, year]);
  const seenCount = rows.filter((r) => r.seen).length;
  const libCount = rows.filter((r) => r.lib).length;
  const shown = rows.filter(FILTERS.find((f) => f[0] === filter)[2]);
  if (!bestFirst) shown.reverse();
  const open = rows.find((r) => r.film.rank === openRank);

  const toggleSeen = async ({ film, lib }) => {
    if (lib) return onTogglePlayed(lib.id);
    if (!seenFilms) return showToast(user ? 'A látott filmek még töltődnek.' : 'A jelöléshez lépj be.');
    const key = seenKey(film, year);
    const next = seenFilms.includes(key) ? seenFilms.filter((k) => k !== key) : [...seenFilms, key];
    setSeenFilms(next);
    try {
      await saveSeen(user.id, next);
    } catch (e) {
      setSeenFilms(seenFilms);
      showToast(e.message);
    }
    return undefined;
  };
  const close = useCallback(() => setOpenRank(null), []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Trophy className="w-5 h-5 text-brand-400" /> Toplisták
        </h2>
        <label className="text-sm text-slate-300 flex items-center gap-2">
          Év
          <select
            value={year ?? ''}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-base font-bold text-white"
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="text-sm text-rose-300">{error}</p>}
      {!list && !error && <p className="text-sm text-slate-400">Toplista betöltése…</p>}
      {list && (
        <>
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2.5">
            <div className="flex items-end justify-between gap-3">
              <p className="text-sm text-slate-300">
                <strong className="text-3xl font-extrabold text-white mr-1.5">{Math.round((seenCount / rows.length) * 100)}%</strong>
                látva, {seenCount} / {rows.length} film
              </p>
              <p className="text-sm text-emerald-300 text-right">{libCount} fent van a Dömetékában</p>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-label="Látottság" aria-valuenow={seenCount} aria-valuemin={0} aria-valuemax={rows.length}>
              <div className="h-full bg-gradient-to-r from-blue-500 to-violet-600" style={{ width: `${(seenCount / rows.length) * 100}%` }} />
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                aria-pressed={filter === id}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold ${
                  filter === id ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white' : 'bg-slate-900 text-slate-300 border border-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setBestFirst((v) => !v)}
              className="ml-auto shrink-0 inline-flex items-center gap-1.5 rounded-full bg-slate-900 border border-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200"
            >
              <ArrowDownUp className="w-3.5 h-3.5" /> {bestFirst ? '1 → 100' : '100 → 1'}
            </button>
          </div>

          {shown.length === 0 && <p className="text-sm text-slate-400 py-6 text-center">Ebben a szűrésben nincs film.</p>}
          <ol className="space-y-2">
            {shown.map((r) => {
              const { film, lib, seen } = r;
              return (
                <li key={film.rank} className="flex gap-3 rounded-2xl bg-slate-900/80 border border-slate-800 p-2.5 [content-visibility:auto] [contain-intrinsic-size:auto_132px]">
                  <span className="w-9 shrink-0 self-center text-center text-xl font-extrabold text-brand-300">{film.rank}</span>
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => setOpenRank(film.rank)} className="w-[4.5rem] shrink-0">
                    <span className="flex items-center justify-center aspect-[2/3] rounded-lg overflow-hidden bg-slate-950 border border-slate-800 text-[10px] font-bold text-slate-300 p-1">
                      {film.poster ? <img src={`${IMG}/w185${film.poster}`} alt="" loading="lazy" decoding="async" className="-m-1 w-[calc(100%+0.5rem)] max-w-none h-[calc(100%+0.5rem)] object-cover" /> : film.title}
                    </span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <button type="button" onClick={() => setOpenRank(film.rank)} className="block w-full text-left text-base font-bold text-white leading-snug hover:text-brand-300">
                      {film.title_hu || film.title}
                    </button>
                    <p className="text-xs text-slate-400 truncate">
                      {[film.title_hu && film.title_hu !== film.title && film.title, film.directors?.join(', ')].filter(Boolean).join(' · ')}
                    </p>
                    <p className="mt-1 text-xs text-slate-300 leading-relaxed line-clamp-5">{film.plot || film.plot_en}</p>
                    {lib && <span className="mt-1.5 inline-block rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">Fent van a Dömetékában</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleSeen(r)}
                    aria-pressed={seen}
                    aria-label={`${film.title}: láttam`}
                    title={seen ? 'Láttam' : 'Még nem láttam'}
                    className={`shrink-0 self-start inline-flex items-center justify-center w-11 h-11 rounded-xl ${seen ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                  >
                    <Eye className="w-5 h-5" />
                  </button>
                </li>
              );
            })}
          </ol>

          <details className="text-xs text-slate-400">
            <summary className="cursor-pointer text-slate-300">Miből készült a lista?</summary>
            <p className="mt-2">
              A pontszám az országonkénti átlagok súlyozott átlaga (USA 40, brit 25, francia 12, olasz 12, magyar 6, skót 5). Egy listán az első hely 100 pont, a század 1 pont.
            </p>
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {list.sources.map((s) => (
                <li key={s.name}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-brand-300 hover:underline">{s.name}</a>
                </li>
              ))}
            </ul>
            <p className="mt-2">A plakátok és a filmadatok forrása a TMDB. Ez a termék a TMDB API-t használja, de a TMDB nem támogatja vagy hagyja jóvá.</p>
          </details>
        </>
      )}

      {open && (
        <ToplistFilmModal
          film={open.film}
          year={year}
          seen={open.seen}
          libraryMovie={open.lib}
          onToggleSeen={() => toggleSeen(open)}
          onOpenLibrary={() => {
            close();
            onSelectMovie(open.lib);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}
