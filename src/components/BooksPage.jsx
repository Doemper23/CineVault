import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, ArrowUpAZ, BookOpen, Camera, Check, ChevronDown, Download, Plus, RefreshCw, Search } from 'lucide-react';
import { BOOK_GENRES, KINDS, STATUSES, emptyBook, formatAuthor, visibleBooks } from '../services/bookLogic';
import { addBooks, deleteBook, loadBooks, patchBook, updateBook } from '../services/booksData';
import { syncBooks } from '../services/bookSync';
import { searchMore } from '../services/catalog';
import { downloadExcel, downloadGoodreads } from '../services/bookExport';
import BookForm, { PRIMARY, SECONDARY, Sheet, languageName } from './BookForm';
import BookScanModal from './BookScanModal';

const SOURCES = { google: 'Google Books', moly: 'Moly', gcd: 'Grand Comics Database', wikidata: 'Wikidata' };
const sourceNames = (ids) => ids.map((id) => SOURCES[id] || id).join(', ');
const STATUS_ICONS = [
  ['started', BookOpen, 'bg-amber-400/20 text-amber-300'],
  ['finished', Check, 'bg-emerald-400/20 text-emerald-300'],
];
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

function BookRow({ b, onOpen, onStatus }) {
  return (
    <div className="flex rounded-xl bg-slate-900/70 border border-slate-800 hover:border-brand-500/50 transition min-w-0">
      <button type="button" onClick={() => onOpen(b)} className="flex-1 min-w-0 flex gap-3 text-left p-3">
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
      <div role="group" aria-label={`${b.title} állapota`} className="shrink-0 flex flex-col justify-center gap-1 pr-2">
        {STATUS_ICONS.map(([id, Icon, tone]) => {
          const on = b.status === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              aria-label={STATUSES[id]}
              title={STATUSES[id]}
              onClick={() => onStatus(b, on ? 'none' : id)}
              className={`w-10 h-10 rounded-lg flex items-center justify-center transition ${on ? tone : 'text-slate-600 hover:text-slate-300 hover:bg-slate-800'}`}
            >
              <Icon className="w-5 h-5" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

// A meglévő adatot átíró javaslatok: mind be van jelölve, ami nem kell, az kivehető.
function CorrectionsSheet({ items, onApply, onClose }) {
  const [off, setOff] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const chosen = items.filter((_, i) => !off.has(i));
  const toggle = (i) => setOff((prev) => {
    const next = new Set(prev);
    if (!next.delete(i)) next.add(i);
    return next;
  });
  const show = (label, v) => (label === 'Borító' ? <img src={v} alt="" className="inline-block w-10 h-[3.75rem] object-cover rounded bg-slate-800" /> : v || '–');
  return (
    <Sheet title="Javasolt javítások" onClose={onClose}>
      <p className="text-xs text-slate-400">Ezek a már kitöltött adataidat írnák át. Vedd ki a pipát annál, amit nem kérsz.</p>
      <div className="space-y-2">
        {items.map(({ book, change }, i) => (
          <label key={i} className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
            <input type="checkbox" checked={!off.has(i)} onChange={() => toggle(i)} className="mt-0.5 w-4 h-4 accent-violet-600" />
            <span className="min-w-0 text-xs text-slate-400">
              <span className="block font-semibold text-slate-200">{book.title}</span>
              <span className="block mt-1">
                {change.label}: {show(change.label, change.from)} → <span className="text-white">{show(change.label, change.to)}</span>
              </span>
            </span>
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={busy || !chosen.length}
        onClick={async () => {
          setBusy(true);
          await onApply(chosen);
        }}
        className={`w-full ${PRIMARY}`}
      >
        {busy ? 'Mentés…' : `Kijelöltek javítása (${chosen.length})`}
      </button>
    </Sheet>
  );
}

export default function BooksPage({ books, setBooks, showToast }) {
  const [error, setError] = useState('');
  const [view, setView] = useState({ q: '', kind: '', language: '', genre: '', status: '', sort: 'author', desc: false });
  const [editing, setEditing] = useState(null);
  const [scanning, setScanning] = useState(false);
  const set = (p) => setView((v) => ({ ...v, ...p }));

  const load = () => {
    setError('');
    // Ha a frissítés közben módosult valami, a régebbi válasz nem írja felül.
    loadBooks().then((fresh) => setBooks((prev) => (prev === books ? fresh : prev)), (e) => setError(e.message));
  };
  useEffect(load, []);
  const [sync, setSync] = useState(null); // az adatbázis-frissítés állása: { done, total }
  const [corrections, setCorrections] = useState([]);
  const [reviewing, setReviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const stopped = useRef(false);
  const latest = useRef([]);
  latest.current = books || [];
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
  const patch = async (id, fields) => {
    const row = await patchBook(id, fields);
    setBooks((prev) => prev.map((x) => (x.id === id ? row : x)));
  };
  const setStatus = async (b, status) => {
    const show = (value) => setBooks((prev) => prev.map((x) => (x.id === b.id ? { ...x, status: value } : x)));
    show(status);
    try {
      await patchBook(b.id, { status });
    } catch (e) {
      show(b.status);
      showToast(e.message);
    }
  };
  // Amit a keresés közben kézzel átírtál, azt nem bántja.
  const untouched = (book, change) => {
    const now = latest.current.find((x) => x.id === book.id);
    return now && Object.keys(change.patch).every((k) => JSON.stringify(now[k]) === JSON.stringify(book[k]));
  };
  // Az üres mezőket azonnal kitölti, a meglévő adat átírását jóváhagyásra gyűjti.
  const runSync = async () => {
    const list = [...books].sort((a, b) => Boolean(a.cover_url) - Boolean(b.cover_url)); // a hiányosak előre
    const review = [];
    const saves = [];
    const n = { done: 0, matched: 0, filled: 0, failed: 0 };
    stopped.current = false;
    setCorrections([]);
    setSync({ done: 0, total: list.length });
    const { missing, down } = await syncBooks(
      list,
      (book, { matched, changes, failed }) => {
        setSync({ done: ++n.done, total: list.length });
        if (matched) n.matched++;
        if (failed) n.failed++;
        const fills = changes.filter((c) => (!c.from || c.label === 'Műfaj') && untouched(book, c));
        review.push(...changes.filter((c) => c.from && c.label !== 'Műfaj').map((change) => ({ book, change })));
        if (fills.length) {
          saves.push(patch(book.id, Object.assign({}, ...fills.map((c) => c.patch))).then(() => n.filled++, () => n.failed++));
        }
      },
      () => closed.current || stopped.current,
      searchMore
    );
    await Promise.all(saves);
    if (closed.current) return;
    setSync(null);
    setCorrections(review);
    setReviewing(review.length > 0);
    showToast(
      `${n.done} kötetből ${n.matched} egyezett, ${n.filled} kiegészült.${n.failed ? ` ${n.failed} kötetnél hiba volt, próbáld újra.` : ''}${down.length ? ` Hibát adott: ${sourceNames(down)}.` : ''}${missing.length ? ` Kulcs nélkül kimaradt: ${sourceNames(missing)}.` : ''}`
    );
  };
  const applyCorrections = async (list) => {
    let failed = 0;
    for (const { book, change } of list) {
      if (untouched(book, change)) await patch(book.id, change.patch).catch(() => failed++);
    }
    setReviewing(false);
    setCorrections([]);
    showToast(failed ? `${failed} javítás mentése nem sikerült.` : 'Javítások mentve.');
  };
  const runExport = async (fn) => {
    setExporting(false);
    try {
      await fn(books);
    } catch (e) {
      showToast(`Az exportálás nem sikerült: ${e.message}`);
    }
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
        {books.length > 0 && (
          <>
            <button type="button" onClick={runSync} disabled={Boolean(sync)} className={`${SECONDARY} !px-2 whitespace-nowrap`}>
              <RefreshCw className={`w-4 h-4 ${sync ? 'animate-spin' : ''}`} /> Adatbázis frissítés
            </button>
            <button type="button" onClick={() => setExporting(true)} className={SECONDARY}>
              <Download className="w-4 h-4" /> Exportálás
            </button>
          </>
        )}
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
            {sync ? (
              <span role="status" className="flex items-center gap-3">
                Összevetés… {sync.done}/{sync.total}
                <button type="button" onClick={() => (stopped.current = true)} className="py-1 font-semibold text-brand-400 hover:text-brand-300">Leállítás</button>
              </span>
            ) : (
              corrections.length > 0 && (
                <button type="button" onClick={() => setReviewing(true)} className="py-1 font-semibold text-brand-400 hover:text-brand-300">
                  Javasolt javítások ({corrections.length})
                </button>
              )
            )}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visible.map((b) => <BookRow key={b.id} b={b} onOpen={setEditing} onStatus={setStatus} />)}
          </div>
          {visible.length === 0 && <p className="text-sm text-slate-500">Nincs a szűrésnek megfelelő kötet.</p>}
        </>
      )}

      {editing && <BookForm key={editing.id || 'new'} initial={editing} library={books} onSave={save} onDelete={remove} onClose={() => setEditing(null)} />}
      {reviewing && <CorrectionsSheet items={corrections} onApply={applyCorrections} onClose={() => setReviewing(false)} />}
      {exporting && (
        <Sheet title="Könyvtár exportálása" onClose={() => setExporting(false)}>
          <button type="button" onClick={() => runExport(downloadExcel)} className={`w-full ${SECONDARY}`}>Excel (.xlsx)</button>
          <button type="button" onClick={() => runExport(downloadGoodreads)} className={`w-full ${SECONDARY}`}>Goodreads és Moly (.csv)</button>
          <p className="text-xs text-slate-400">A teljes könyvtár kerül a fájlba, a szűréstől függetlenül. A CSV-ben az állapot nélküli kötetek az „Olvasni szeretném” (to-read) polcra kerülnek.</p>
        </Sheet>
      )}
      {scanning && <BookScanModal library={books} onSave={saveScan} onClose={() => setScanning(false)} />}
    </div>
  );
}
