import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownUp, Eye } from 'lucide-react';
import { discardToplist, loadSeen, loadToplist, loadYears, publishToplist, readSeen, readToplist, readYears, saveSeen } from '../services/toplists';
import { IMG, filmYear, findInLibrary, isSeen, libraryIndex, seenKey } from '../services/toplistLogic';
import Ticket from './Ticket';
import ToplistFilmModal from './ToplistFilmModal';
import YearPicker from './YearPicker';

const FILTERS = [
  ['all', 'Mind', () => true],
  ['unseen', 'Nem láttam', (r) => !r.seen],
  ['seen', 'Láttam', (r) => r.seen],
  ['library', 'Fent van', (r) => r.lib],
  ['missing', 'Nincs fent', (r) => !r.lib],
];

export default function ToplistsPage({ movies, user, onTogglePlayed, onSelectMovie, showToast }) {
  const [years, setYears] = useState(readYears);
  const [year, setYear] = useState(() => readYears()[0] ?? null);
  const [list, setList] = useState(() => readToplist(year));
  const [error, setError] = useState('');
  const [seenFilms, setSeenFilms] = useState(null); // null: még nincs betöltve, ilyenkor nem menthető
  const [filter, setFilter] = useState('all');
  const [order, setOrder] = useState('worst'); // worst: 100 → 1 (a régi alap), best: 1 → 100, abc: cím szerint
  const [openRank, setOpenRank] = useState(null);
  const [deciding, setDeciding] = useState(false);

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
    setList(readToplist(year));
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
    loadSeen(user.id)
      .then((s) => alive && setSeenFilms(s))
      .catch((e) => alive && showToast(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const index = useMemo(() => libraryIndex(movies), [movies]);
  const rows = useMemo(() => {
    const seenSet = new Set(seenFilms || readSeen(user?.id) || []);
    return (list?.films || []).map((film) => ({ film, lib: findInLibrary(index, film, year), seen: isSeen(film, year, index, seenSet) }));
  }, [list, index, seenFilms, year, user?.id]);
  const seenCount = rows.filter((r) => r.seen).length;
  const libCount = rows.filter((r) => r.lib).length;
  const shown = rows.filter(FILTERS.find((f) => f[0] === filter)[2]);
  const titleOf = (r) => r.film.title_hu || r.film.title;
  if (order === 'worst') shown.reverse();
  else if (order === 'abc') shown.sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'hu'));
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
  const decide = async (publish) => {
    setDeciding(true);
    try {
      await (publish ? publishToplist : discardToplist)(year);
      if (publish) setList((l) => ({ ...l, published: true }));
      else {
        const y = await loadYears();
        setYears(y);
        setYear(y[0]);
      }
      showToast(publish ? `A ${year}-es toplista élesítve.` : `A ${year}-es vázlat törölve.`);
    } catch (e) {
      showToast(e.message);
    }
    setDeciding(false);
  };
  const close = useCallback(() => setOpenRank(null), []);

  return (
    <div className="space-y-4">
      {/* Az app fejléce alá tapad. Elmosott háttér nem lehet: az évválasztó teljes képernyős fedőrétege elromlana tőle. */}
      <div className="sticky top-[calc(4rem+1px+env(safe-area-inset-top))] z-20 -mx-4 -mt-4 px-4 pt-2 pb-2.5 space-y-1.5 bg-slate-950 border-b border-slate-800/90">
        <div className="flex items-center gap-1">
          <h2 className="text-lg font-bold text-white">Toplisták</h2>
          <YearPicker years={years} year={year} onChange={setYear} />
          {list && (
            <p className="ml-auto flex items-center gap-3 text-sm text-slate-300">
              <span title="Látottság">
                <strong className="text-white">{Math.round((seenCount / rows.length) * 100)}%</strong> látva
              </span>
              <span className="inline-flex items-center gap-1.5" title="Fent van a Dömetékában">
                <Ticket className="w-5" />
                <strong className="text-white">{libCount}</strong>
                <span className="sr-only">fent van a Dömetékában</span>
              </span>
            </p>
          )}
        </div>
        {list && (
          <div className="flex items-center gap-2">
            <div className="flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto no-scrollbar">
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                aria-pressed={filter === id}
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  filter === id ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white' : 'bg-slate-900 text-slate-300 border border-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
            </div>
            <button
              type="button"
              onClick={() => setOrder((o) => ({ worst: 'best', best: 'abc', abc: 'worst' })[o])}
              aria-label="Rendezés váltása"
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-slate-900 border border-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-200"
            >
              <ArrowDownUp className="w-3.5 h-3.5" /> {{ best: `1 → ${rows.length}`, worst: `${rows.length} → 1`, abc: 'A → Z' }[order]}
            </button>
          </div>
        )}
        {list && (
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-800 overflow-hidden" role="progressbar" aria-label="Látottság" aria-valuenow={seenCount} aria-valuemin={0} aria-valuemax={rows.length}>
            <div className="h-full bg-gradient-to-r from-blue-500 to-violet-600 transition-all" style={{ width: `${(seenCount / rows.length) * 100}%` }} />
          </div>
        )}
      </div>

      {error && <p className="text-sm text-rose-300">{error}</p>}
      {!list && !error && <p className="text-sm text-slate-400">Toplista betöltése…</p>}
      {list?.published === false && (
        <div className="rounded-2xl border border-violet-500/50 bg-violet-950/40 p-3 space-y-2">
          <p className="text-sm text-slate-200">Ez vázlat, csak te látod. Jóváhagyás után mindenki látja, és nem módosul többé.</p>
          <div className="flex gap-2 text-sm font-semibold">
            <button type="button" disabled={deciding} onClick={() => decide(true)} className="rounded-xl px-4 py-2.5 bg-violet-600 text-white disabled:opacity-60">Jóváhagyom</button>
            <button type="button" disabled={deciding} onClick={() => decide(false)} className="rounded-xl px-4 py-2.5 bg-slate-800 text-slate-200 disabled:opacity-60">Elvetem</button>
          </div>
        </div>
      )}
      {list && (
        <>
          {shown.length === 0 && <p className="text-sm text-slate-400 py-6 text-center">Ebben a szűrésben nincs film.</p>}
          <ol className="space-y-2">
            {shown.map((r) => {
              const { film, lib, seen } = r;
              return (
                <li key={film.rank} onClick={() => setOpenRank(film.rank)} className="cursor-pointer flex gap-3 rounded-2xl bg-slate-900/80 border border-slate-800 p-2.5 [content-visibility:auto] [contain-intrinsic-size:auto_132px]">
                  <span className="w-9 shrink-0 self-center text-center text-xl font-extrabold text-brand-300">{film.rank}</span>
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => setOpenRank(film.rank)} className="w-[4.5rem] shrink-0">
                    <span className="flex items-center justify-center aspect-[2/3] rounded-lg overflow-hidden bg-slate-950 border border-slate-800 text-[10px] font-bold text-slate-300 p-1">
                      {film.poster ? <img src={`${IMG}/w185${film.poster}`} alt="" loading="lazy" decoding="async" className="-m-1 w-[calc(100%+0.5rem)] max-w-none h-[calc(100%+0.5rem)] object-cover" /> : film.title}
                    </span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <button type="button" onClick={() => setOpenRank(film.rank)} className="block w-full text-left text-base font-bold text-white leading-snug hover:text-brand-300">
                      {film.title_hu || film.title} <span className="text-sm font-normal text-slate-400">({filmYear(film, year)})</span>
                    </button>
                    {film.title_hu && film.title_hu !== film.title && <p className="text-xs text-slate-400 truncate">{film.title}</p>}
                    {film.directors?.length > 0 && <p className="text-xs text-slate-300">{film.directors.join(', ')}</p>}
                    {film.basis === 'C' && <p className="text-xs text-sky-300">Közönségkedvenc · {film.imdb_rating.toFixed(1).replace('.', ',')}</p>}
                    <p className="mt-1 text-xs text-slate-300 leading-relaxed line-clamp-5">{film.plot || film.plot_en}</p>
                  </div>
                  <div className="shrink-0 flex flex-col items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSeen(r);
                      }}
                      aria-pressed={seen}
                      aria-label={`${film.title}: láttam`}
                      title={seen ? 'Láttam' : 'Még nem láttam'}
                      className={`inline-flex items-center justify-center w-11 h-11 rounded-xl ${seen ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                    >
                      <Eye className="w-5 h-5" />
                    </button>
                    {lib && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMovie(lib);
                        }}
                        aria-label={`${film.title}: fent van, megnyitás a könyvtárban`}
                        title="Fent van a Dömetékában"
                        className="inline-flex items-center justify-center w-11 h-11 transition-transform hover:-rotate-12 active:scale-90 motion-reduce:transform-none"
                      >
                        <Ticket torn={seen} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          <details className="text-xs text-slate-400">
            <summary className="cursor-pointer text-slate-300">Miből készült a lista?</summary>
            <p className="mt-2">
              {/* A 2026-os lista még a korábbi pontozással készült. */}
              {year === 2026
                ? 'A pontszám az országonkénti átlagok súlyozott átlaga (USA 40, brit 25, francia 12, olasz 12, magyar 6, skót 5). Egy listán az első hely 100 pont, a század 1 pont.'
                : 'Elöl az elismert év végi listák filmjei állnak: a pontszám az amerikai (45), brit (30), európai (15) és kanadai (10) listák súlyozott átlaga, az élmezőny sokkal többet ér, mint a lista vége. Ahol ebből nem telik ki az év, egyetlen szaklista, a Metacritic vagy nagy díj (Oscar, BAFTA, Európai Filmdíj, Cannes, Velence, Berlin) alapján következnek filmek, végül az IMDb és a TMDb legjobbra értékelt filmjei. Újrabemutató, rövidfilm és sorozat nem szerepel.'}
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
          year={filmYear(open.film, year)}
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
