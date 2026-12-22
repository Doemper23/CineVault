import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, ArrowUpAZ, BookOpen, Camera, ChevronDown, Plus, RefreshCw, Search } from 'lucide-react';
import { BOOK_GENRES, KINDS, STATUSES, emptyBook, formatAuthor, visibleBooks } from '../services/bookLogic';
import { addBooks, deleteBook, loadBooks, setCover, updateBook } from '../services/booksData';
import { matchAll } from '../services/openLibrary';
import BookForm, { PRIMARY, SECONDARY, languageName } from './BookForm';
import BookScanModal from './BookScanModal';

const STATUS_TONE = { started: 'bg-amber-400/15 text-amber-300', finished: 'bg-emerald-400/15 text-emerald-300' };

function Select({ label, value, onChange, children }) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="appearance-none w-full rounded-xl bg-slate-900 border border-slate-800 pl-3 pr-8 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
    </div>
  );
}

function BookRow({ b, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(b)} className="w-full flex gap-3 text-left rounded-xl bg-slate-900/70 border border-slate-800 hover:border-brand-500/50 p-3 transition min-w-0">
      {b.cover_url ? (
        <img src={b.cover_url} alt="" loading="lazy" className="w-14 h-[5.25rem] object-cover rounded-md bg-slate-800 shrink-0" />
      ) : (
        <span className="w-14 h-[5.25rem] rounded-md bg-slate-800 shrink-0 flex items-center justify-center text-slate-600">
          <BookOpen className="w-5 h-5" />
        </span>
      )}
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-bold text-white leading-snug line-clamp-2">{b.title}</span>
        <span className="block text-xs text-slate-300 mt-0.5 truncate">{formatAuthor(b) || 'Ismeretlen szerző'}</span>
        <span className="block text-[11px] text-slate-500 mt-1 truncate">
          {[KINDS[b.kind], b.language && languageName(b.language), ...b.genres].filter(Boolean).join(' · ')}
        </span>
        {b.status !== 'none' && (
          <span className={`inline-block mt-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[b.status]}`}>{STATUSES[b.status]}</span>
        )}
        {b.status === 'finished' && b.note && <span className="block text-xs text-slate-400 mt-1.5 line-clamp-2">{b.note}</span>}
      </span>
    </button>
  );
}

export default function BooksPage({ showToast }) {
  const [books, setBooks] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState({ q: '', kind: '', language: '', genre: '', status: '', sort: 'author', desc: false });
  const [editing, setEditing] = useState(null);
  const [scanning, setScanning] = useState(false);
  const set = (p) => setView((v) => ({ ...v, ...p }));

  const load = () => {
    setError('');
    loadBooks().then(setBooks, (e) => setError(e.message));
  };
  useEffect(load, []);
  const [covers, setCovers] = useState(''); // a borítópótlás állása
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const visible = useMemo(() => visibleBooks(books || [], view), [books, view]);
  const languages = [...new Set((books || []).map((b) => b.language).filter(Boolean))].sort((a, b) => languageName(a).localeCompare(languageName(b), 'hu'));
  const genres = BOOK_GENRES.filter((g) => books?.some((b) => b.genres.includes(g)));

  const save = async (b) => {
    if (b.id) {
      const row = await updateBook(b);
      setBooks((prev) => prev.map((x) => (x.id === row.id ? row : x)));
    } else {
      const rows = await addBooks([b]);
      setBooks((prev) => [...prev, ...rows]);
    }
    setEditing(null);
    showToast('Mentve.');
  };
  const remove = async (b) => {
    await deleteBook(b.id);
    setBooks((prev) => prev.filter((x) => x.id !== b.id));
    setEditing(null);
    showToast('Törölve.');
  };
  const noCover = (books || []).filter((b) => !b.cover_url);
  const fillCovers = async () => {
    const list = noCover;
    let done = 0;
    let failed = 0;
    setCovers(`0/${list.length}`);
    // onResult nem várható be, ezért a mentések ígéreteit gyűjti
    const saves = [];
    await matchAll(
      list,
      (i, { state, hit }) => {
        setCovers(`${i + 1}/${list.length}`);
        if (state === 'error') failed++;
        if (!hit?.cover_url) return;
        const { id } = list[i];
        saves.push(
          setCover(id, hit.cover_url).then(
            () => {
              done++;
              setBooks((prev) => prev.map((x) => (x.id === id ? { ...x, cover_url: hit.cover_url } : x)));
            },
            () => failed++
          )
        );
      },
      () => closed.current
    );
    await Promise.all(saves);
    if (closed.current) return;
    setCovers('');
    showToast(`${done} borító megvan a ${list.length} hiányzóból.${failed ? ` ${failed} kötetnél hiba volt, próbáld újra.` : ''}`);
  };
  const saveScan = async (list) => {
    const rows = await addBooks(list);
    setBooks((prev) => [...prev, ...rows]);
    setScanning(false);
    showToast(`${rows.length} kötet felvéve.`);
  };

  if (error) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-400">{error}</p>
        <button type="button" onClick={load} className={SECONDARY}>Újra</button>
      </div>
    );
  }
  if (!books) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-400">
        <RefreshCw className="w-4 h-4 animate-spin" /> Könyvek betöltése…
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:flex gap-2">
        <button type="button" onClick={() => setScanning(true)} className={PRIMARY}>
          <Camera className="w-4 h-4" /> Beolvasás
        </button>
        <button type="button" onClick={() => setEditing(emptyBook())} className={SECONDARY}>
          <Plus className="w-4 h-4" /> Kézi felvétel
        </button>
      </div>

      {books.length === 0 ? (
        <p className="text-sm text-slate-400">Még üres a könyvtárad. Fotózz le egy polcot, vagy vedd fel az első kötetet kézzel.</p>
      ) : (
        <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="search"
              value={view.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="Cím vagy szerző…"
              aria-label="Könyv keresése"
              className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <Select label="Típus" value={view.kind} onChange={(kind) => set({ kind })}>
              <option value="">Minden típus</option>
              {Object.entries(KINDS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
            </Select>
            <Select label="Műfaj" value={view.genre} onChange={(genre) => set({ genre })}>
              <option value="">Minden műfaj</option>
              {genres.map((g) => <option key={g} value={g}>{g}</option>)}
            </Select>
            <Select label="Nyelv" value={view.language} onChange={(language) => set({ language })}>
              <option value="">Minden nyelv</option>
              {languages.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
            </Select>
            <Select label="Állapot" value={view.status} onChange={(status) => set({ status })}>
              <option value="">Minden állapot</option>
              {Object.entries(STATUSES).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
            </Select>
            <div className="col-span-2 sm:col-span-1 flex gap-2">
              <div className="flex-1">
                <Select label="Rendezés" value={view.sort} onChange={(sort) => set({ sort })}>
                  <option value="author">Szerző</option>
                  <option value="title">Cím</option>
                </Select>
              </div>
              <button
                type="button"
                onClick={() => set({ desc: !view.desc })}
                aria-label={view.desc ? 'Csökkenő sorrend' : 'Növekvő sorrend'}
                className="inline-flex items-center justify-center w-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:border-brand-500/50"
              >
                {view.desc ? <ArrowUpAZ className="w-4 h-4" /> : <ArrowDownAZ className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
            <span>{visible.length} kötet</span>
            {(covers || noCover.length > 0) && (
              <button type="button" onClick={fillCovers} disabled={Boolean(covers)} className="py-1 font-semibold text-brand-400 hover:text-brand-300 disabled:text-slate-400">
                {covers ? `Borítók keresése… ${covers}` : `Hiányzó borítók keresése (${noCover.length})`}
              </button>
            )}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visible.map((b) => <BookRow key={b.id} b={b} onOpen={setEditing} />)}
          </div>
          {visible.length === 0 && <p className="text-sm text-slate-500">Nincs a szűrésnek megfelelő kötet.</p>}
        </>
      )}

      {editing && <BookForm key={editing.id || 'new'} initial={editing} library={books} onSave={save} onDelete={remove} onClose={() => setEditing(null)} />}
      {scanning && <BookScanModal library={books} onSave={saveScan} onClose={() => setScanning(false)} />}
    </div>
  );
}
