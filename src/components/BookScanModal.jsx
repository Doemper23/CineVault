import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw } from 'lucide-react';
import { KINDS, emptyBook, findDuplicate } from '../services/bookLogic';
import { matchAll, readPhoto } from '../services/booksData';
import { FIELD, PRIMARY, SECONDARY, Sheet } from './BookForm';

const BADGE = {
  found: ['Megtalálva', 'text-emerald-300'],
  missing: ['Kiolvasva, a katalógusban nincs', 'text-amber-300'],
  error: ['Kiolvasva, a katalógus nem válaszolt', 'text-amber-300'],
  pending: ['Keresés a katalógusban…', 'text-slate-400'],
  unreadable: ['Nem kivehető', 'text-rose-300'],
};

// Fotó egy borítóról vagy egy polcról: felismerés, ellenőrző lista, mentés.
export default function BookScanModal({ library, onSave, onClose }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const patch = (key, p) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const scan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // ugyanaz a kép újra kiválasztható legyen
    if (!file) return;
    setBusy(true);
    setError('');
    setRows(null);
    try {
      const books = await readPhoto(file);
      if (closed.current) return;
      const next = books.map(({ readable, seen_text, ...b }, i) => {
        const ok = readable && b.title.trim();
        const book = { ...emptyBook(), ...b };
        const have = Boolean(ok && findDuplicate(book, library));
        return { ...book, key: i, seen: seen_text, state: ok ? 'pending' : 'unreadable', have, on: Boolean(ok && !have) };
      });
      setRows(next);
      setBusy(false);
      const readableRows = next.filter((r) => r.state === 'pending');
      await matchAll(
        readableRows,
        (i, { state, hit }) => patch(readableRows[i].key, { state, ...(hit ? { cover_url: hit.cover_url, year: hit.year } : {}) }),
        () => closed.current
      );
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const count = (...states) => rows.filter((r) => states.includes(r.state)).length;
  const selected = rows?.filter((r) => r.on && r.title.trim()) || [];
  const matching = rows ? count('pending') > 0 : false;
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave(selected);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Sheet title="Beolvasás fotóról" onClose={onClose}>
      {!busy && (
        <>
          {!rows && (
            <p className="text-sm text-slate-300">
              Fotózz le egy borítót, vagy egy polcot úgy, hogy a gerincek olvashatók legyenek. Hosszú polcot több képen érdemes.
              A képet az Anthropic AI olvassa ki, a Dömetéka nem tárolja.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[['Fotózás', Camera, true], ['Kép választása', ImagePlus, false]].map(([label, Icon, camera]) => (
              <label key={label} className={`${rows ? SECONDARY : PRIMARY} cursor-pointer focus-within:ring-2 focus-within:ring-brand-400`}>
                <Icon className="w-4 h-4" />
                {label}
                <input type="file" accept="image/*" capture={camera ? 'environment' : undefined} onChange={scan} className="sr-only" />
              </label>
            ))}
          </div>
        </>
      )}
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-300">
          <RefreshCw className="w-4 h-4 animate-spin" /> A kép olvasása… teli polcnál egy-két percig is tarthat.
        </p>
      )}
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {rows?.length === 0 && <p className="text-sm text-slate-300">Nem láttam könyvet a képen.</p>}
      {rows?.length > 0 && (
        <>
          <p role="status" className="text-sm text-slate-200">
            A fotón <strong>{rows.length}</strong> kötet látszik.{' '}
            {matching
              ? `Keresés a katalógusban, még ${count('pending')} van hátra…`
              : `Megtalálva: ${count('found')}. Csak kiolvasva: ${count('missing', 'error')}. Nem kivehető: ${count('unreadable')}.`}
          </p>
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.key} className="flex gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <input
                  type="checkbox"
                  checked={r.on}
                  disabled={!r.title.trim()}
                  onChange={(e) => patch(r.key, { on: e.target.checked })}
                  aria-label={`Felvétel: ${r.title || r.seen}`}
                  className="mt-2.5 w-4 h-4 shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <input
                    value={r.title}
                    maxLength={300}
                    placeholder="Írd be a címet"
                    aria-label="Cím"
                    onChange={(e) => patch(r.key, { title: e.target.value, on: Boolean(e.target.value.trim()) })}
                    className={FIELD}
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <input value={r.author_last} maxLength={120} placeholder="Vezetéknév" aria-label="Szerző vezetékneve" onChange={(e) => patch(r.key, { author_last: e.target.value })} className={FIELD} />
                    <input value={r.author_first} maxLength={120} placeholder="Utónév" aria-label="Szerző utóneve" onChange={(e) => patch(r.key, { author_first: e.target.value })} className={FIELD} />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    <span className={BADGE[r.state][1]}>{BADGE[r.state][0]}</span>
                    {r.state === 'unreadable' ? ` · ${r.key + 1}. a sorban: ${r.seen}` : ` · ${KINDS[r.kind]}`}
                    {r.have && <span className="text-amber-300"> · már megvan</span>}
                  </p>
                </div>
                {r.cover_url && <img src={r.cover_url} alt="" className="w-12 h-[4.5rem] object-cover rounded shrink-0" />}
              </li>
            ))}
          </ul>
          <button type="button" onClick={save} disabled={saving || matching || selected.length === 0} className={`w-full ${PRIMARY}`}>
            {saving ? 'Mentés…' : `${selected.length} kötet felvétele`}
          </button>
        </>
      )}
    </Sheet>
  );
}
