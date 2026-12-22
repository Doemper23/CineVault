import React, { useState } from 'react';
import { ArrowLeftRight, Search, Trash2, X } from 'lucide-react';
import { BOOK_GENRES, KINDS, STATUSES, findDuplicate, splitName } from '../services/bookLogic';
import { searchMore } from '../services/catalog';
import { searchCatalog, searchEditions } from '../services/openLibrary';

export const FIELD =
  'w-full min-w-0 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';
export const PRIMARY =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 disabled:opacity-40 text-white font-bold px-4 py-2 text-sm transition';
export const SECONDARY =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 font-semibold px-4 py-2 text-sm transition';

const names = new Intl.DisplayNames(['hu'], { type: 'language', fallback: 'code' });
export const languageName = (code) => {
  try {
    return names.of(code);
  } catch {
    return code;
  }
};
const LANGUAGES = ['hu', 'en', 'de', 'fr', 'es', 'it', 'ja', 'la', 'pl', 'cs', 'sk', 'ro', 'ru'];

export function Sheet({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
      <div role="dialog" aria-label={title} className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl max-h-[88vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-full p-1.5 text-slate-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Segmented({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl bg-slate-950 border border-slate-700 p-0.5">
      {Object.entries(options).map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${value === id ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// Új kötet kézi felvétele és meglévő szerkesztése.
export default function BookForm({ initial, library, onSave, onDelete, onClose }) {
  const [b, setB] = useState(initial);
  const [found, setFound] = useState(null); // { hits, note }
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (p) => setB((prev) => ({ ...prev, ...p }));
  const duplicate = b.title.trim() && findDuplicate(b, library.filter((x) => x.id !== b.id));

  const run = async (what, fn) => {
    setBusy(what);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const byEdition = Boolean(b.publisher.trim() || b.edition_year || b.isbn.trim());
  const search = () =>
    run('search', async () => {
      setFound(null);
      const { editions: more } = await searchMore(b);
      if (!byEdition) {
        const found = await searchCatalog(b).catch((e) => {
          if (!more.length) throw e;
          return [];
        });
        const hits = [...more.slice(0, 6), ...found];
        return setFound({ hits, note: hits.length ? '' : 'Egyik katalógus sem ismeri. A kötet így is menthető.' });
      }
      const { exact, editions } = await searchEditions(b, more);
      setFound({
        hits: editions,
        note: exact ? 'Ezek a kiadások egyeznek a megadott adatokkal.' : editions.length ? 'Pontos egyezés nincs. A legközelebbi kiadások:' : 'Ezt a kiadást egyik katalógus sem ismeri. Az adatok így is menthetők.',
      });
    });
  // A beírt szerzőt nem írja felül: a katalógus névsorrendje magyar szerzőknél bizonytalan.
  const applyHit = (h) => {
    set({
      title: h.title || b.title,
      year: h.year || b.year,
      language: h.language || b.language,
      publisher: h.publisher || b.publisher,
      edition_year: h.edition_year || b.edition_year,
      isbn: h.isbn || b.isbn,
      cover_url: h.cover_url || b.cover_url,
      ...(b.author_last || b.author_first ? {} : splitName(h.authors[0])),
    });
    setFound(null);
  };

  return (
    <Sheet title={b.id ? 'Kötet adatai' : 'Új kötet'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run('save', () => onSave(b));
        }}
      >
        <Segmented label="Állapot" options={STATUSES} value={b.status} onChange={(status) => set({ status })} />
        {b.status === 'finished' && (
          <label className="block space-y-1 text-xs text-slate-400">
            Pár mondat róla
            <textarea rows={3} maxLength={2000} value={b.note} onChange={(e) => set({ note: e.target.value })} className={FIELD} />
          </label>
        )}
        <Segmented label="Típus" options={KINDS} value={b.kind} onChange={(kind) => set({ kind })} />
        <label className="block space-y-1 text-xs text-slate-400">
          Cím
          <input required maxLength={300} value={b.title} onChange={(e) => set({ title: e.target.value })} className={FIELD} />
        </label>
        <div className="flex items-end gap-2">
          <label className="flex-1 min-w-0 space-y-1 text-xs text-slate-400">
            Szerző vezetékneve
            <input maxLength={120} value={b.author_last} onChange={(e) => set({ author_last: e.target.value })} className={FIELD} />
          </label>
          <button
            type="button"
            onClick={() => set({ author_last: b.author_first, author_first: b.author_last })}
            aria-label="Vezetéknév és utónév cseréje"
            title="Vezetéknév és utónév cseréje"
            className="mb-0.5 rounded-lg p-2 text-slate-400 hover:text-white"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
          <label className="flex-1 min-w-0 space-y-1 text-xs text-slate-400">
            Utóneve
            <input maxLength={120} value={b.author_first} onChange={(e) => set({ author_first: e.target.value })} className={FIELD} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs text-slate-400">
            Kiadó
            <input maxLength={200} value={b.publisher} onChange={(e) => set({ publisher: e.target.value })} className={FIELD} />
          </label>
          <label className="space-y-1 text-xs text-slate-400">
            Kiadás éve
            <input type="number" min="1400" max="2100" value={b.edition_year ?? ''} onChange={(e) => set({ edition_year: e.target.value })} className={FIELD} />
          </label>
          <label className="col-span-2 space-y-1 text-xs text-slate-400">
            ISBN
            <input maxLength={20} value={b.isbn} onChange={(e) => set({ isbn: e.target.value })} className={FIELD} />
          </label>
        </div>
        <button type="button" onClick={search} disabled={!b.title.trim() || Boolean(busy)} className={`w-full ${SECONDARY}`}>
          <Search className="w-4 h-4" />
          {busy === 'search' ? 'Keresés…' : byEdition ? 'Ennek a kiadásnak a keresése' : 'Borító és adatok keresése'}
        </button>
        {found?.note && <p role="status" className="text-xs text-slate-300">{found.note}</p>}
        {found?.hits.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {found.hits.map((h, i) => (
              <button key={i} type="button" onClick={() => applyHit(h)} className="text-left rounded-lg border border-slate-700 hover:border-brand-500 bg-slate-950 p-2 min-w-0">
                {h.cover_url ? <img src={h.cover_url} alt="" className="w-full aspect-[2/3] object-cover rounded mb-1.5" /> : <span className="block w-full aspect-[2/3] rounded mb-1.5 bg-slate-800" />}
                <span className="block text-[11px] font-semibold text-white leading-tight">{h.title}</span>
                <span className="block text-[10px] text-slate-400">{(byEdition ? [h.publisher, h.edition_year, h.language && languageName(h.language)] : [h.authors[0], h.year || h.edition_year]).filter(Boolean).join(' · ')}</span>
              </button>
            ))}
          </div>
        )}
        <label className="block space-y-1 text-xs text-slate-400">
          További szerzők, rajzoló
          <input maxLength={300} value={b.contributors} onChange={(e) => set({ contributors: e.target.value })} className={FIELD} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs text-slate-400">
            Nyelv
            <select value={b.language} onChange={(e) => set({ language: e.target.value })} className={FIELD}>
              <option value="">Nincs megadva</option>
              {[...new Set([...LANGUAGES, b.language].filter(Boolean))].map((l) => (
                <option key={l} value={l}>{languageName(l)}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-slate-400">
            Első megjelenés éve
            <input type="number" min="-3000" max="2100" value={b.year ?? ''} onChange={(e) => set({ year: e.target.value })} className={FIELD} />
          </label>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs text-slate-400">Műfajok</p>
          <div className="flex flex-wrap gap-1.5">
            {BOOK_GENRES.map((g) => {
              const on = b.genres.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ genres: on ? b.genres.filter((x) => x !== g) : [...b.genres, g] })}
                  className={`rounded-full border px-2.5 py-1 text-xs transition ${on ? 'bg-violet-600 border-violet-500 text-white' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}
                >
                  {g}
                </button>
              );
            })}
          </div>
        </div>
        {duplicate && <p className="text-xs text-amber-300">Ez a cím ettől a szerzőtől már megvan a könyvtáradban.</p>}
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={Boolean(busy)} className={`flex-1 ${PRIMARY}`}>{busy === 'save' ? 'Mentés…' : 'Mentés'}</button>
          {b.id && (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => (confirmDelete ? run('delete', () => onDelete(b)) : setConfirmDelete(true))}
              className={`${SECONDARY} ${confirmDelete ? '!bg-rose-600' : ''}`}
            >
              <Trash2 className="w-4 h-4" />
              {confirmDelete ? 'Biztosan törlöd?' : 'Törlés'}
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
