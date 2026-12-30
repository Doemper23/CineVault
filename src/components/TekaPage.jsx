import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Videotape } from 'lucide-react';
import { loadSeen, readSeen } from '../services/toplists';
import { loadTeka, readTeka } from '../services/teka';
import { sortTeka, tekaKeys, titleOf } from '../services/tekaLogic';
import { IMG } from '../services/toplistLogic';
import ToplistFilmModal from './ToplistFilmModal';

const TekaStore = lazy(() => import('../teka/TekaStore')); // a 3D motor csak belépéskor töltődik le

const SORTS = [
  ['title', 'ABC', 'A → Z', 'Z → A'],
  ['year', 'Év', 'legrégebbi elöl', 'legújabb elöl'],
];

export default function TekaPage({ movies, user, showToast, autoEnter }) {
  const [seen, setSeen] = useState(() => readSeen(user?.id));
  const [films, setFilms] = useState(readTeka);
  const [busy, setBusy] = useState(true);
  const [sort, setSort] = useState({ by: 'title', desc: false });
  const [open, setOpen] = useState(null);
  const [inStore, setInStore] = useState(false);

  useEffect(() => {
    let alive = true;
    if (user) loadSeen(user.id).then((s) => alive && setSeen(s), (e) => alive && showToast(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const keyList = useMemo(() => tekaKeys(seen, movies).join(' '), [seen, movies]);
  const keys = useMemo(() => (keyList ? keyList.split(' ') : []), [keyList]);
  useEffect(() => {
    if (!keys.length) return undefined;
    let alive = true;
    setBusy(true);
    loadTeka(keys, (f) => alive && setFilms(f), () => alive)
      .then((left) => alive && left && showToast(`${left} filmhez most nem érkezett adatlap.`), (e) => alive && showToast(e.message))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  const list = useMemo(() => sortTeka(keys.filter((k) => films[k]).map((k) => films[k]), sort.by, sort.desc), [keys, films, sort]);
  // Közvetlen linknél magától belép, amint minden adatlap megvan (a bolt a belépéskori listával dolgozik).
  const entered = useRef(!autoEnter);
  useEffect(() => {
    if (entered.current || busy || !list.length) return;
    entered.current = true;
    setInStore(true);
  }, [busy, list.length]);
  const close = useCallback(() => setOpen(null), []);
  const leave = useCallback(() => setInStore(false), []);

  return (
    <div className="space-y-4">
      <div className="sticky top-[calc(4rem+1px+var(--safe-top))] z-20 -mx-4 -mt-4 px-4 py-2 flex items-center gap-2 bg-slate-950 border-b border-slate-800/90">
        <div className="min-w-0 mr-auto">
          <h2 className="text-lg font-bold text-white leading-tight">Téka</h2>
          <p className="text-xs text-slate-400" aria-live="polite">
            {busy && list.length < keys.length ? `Adatlapok: ${list.length} / ${keys.length}` : `${list.length} látott film`}
          </p>
        </div>
        {SORTS.map(([by, label, asc, desc]) => {
          const active = sort.by === by;
          const Arrow = active && sort.desc ? ArrowUp : ArrowDown;
          return (
            <button
              key={by}
              type="button"
              onClick={() => setSort(active ? { by, desc: !sort.desc } : { by, desc: by === 'year' })}
              aria-pressed={active}
              aria-label={`Rendezés: ${label}${active ? `, ${sort.desc ? desc : asc}` : ''}`}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                active ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white' : 'bg-slate-900 text-slate-300 border border-slate-800'
              }`}
            >
              {label} {active && <Arrow className="w-3.5 h-3.5" />}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setInStore(true)}
          disabled={!list.length}
          aria-label="Belépés a 3D videotékába"
          title="Belépés a 3D videotékába"
          className="ml-1 inline-flex items-center justify-center w-12 h-11 rounded-xl bg-violet-600 hover:bg-violet-500 text-white shadow-[0_0_18px_rgba(139,92,246,0.55)] disabled:opacity-50 disabled:shadow-none"
        >
          <Videotape className="w-7 h-7" />
        </button>
      </div>

      {!list.length && !busy && <p className="py-10 text-center text-sm text-slate-400">Még nincs látott film a Tékában.</p>}
      <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
        {list.map((f) => (
          <li key={`${f.tv}${f.tmdb_id}`} className="[content-visibility:auto] [contain-intrinsic-size:auto_210px]">
            <button type="button" onClick={() => setOpen(f)} className="block w-full text-left group">
              <span className="flex items-center justify-center aspect-[2/3] rounded-lg overflow-hidden bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 text-center">
                {f.poster ? <img src={`${IMG}/w185${f.poster}`} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" /> : titleOf(f)}
              </span>
              <span className="mt-1 block truncate text-xs font-semibold text-slate-100 group-hover:text-brand-300">{titleOf(f)}</span>
              <span className="block text-[11px] text-slate-400">{f.year}</span>
            </button>
          </li>
        ))}
      </ul>

      {open && <ToplistFilmModal film={open} year={open.year} onClose={close} />}
      {inStore && (
        <Suspense fallback={<div className="!mt-0 fixed inset-0 z-[60] bg-black" />}>
          <TekaStore films={list} onClose={leave} />
        </Suspense>
      )}
    </div>
  );
}
