import React, { useState } from 'react';
import { X, Search, Check } from 'lucide-react';
import { remoteSearchMovie, applyRemoteSearch, refreshItemMetadata } from '../services/jellyfinApi';
import { guessFromName } from './IdentifyPanel';

const INPUT =
  'rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none';

// A Jellyfin saját "Azonosítás" funkciója egy filmre vagy sorozatra (kind: 'Movie' | 'Series'); admin jog kell.
export default function IdentifyModal({ item, kind, connection, onClose, onDone }) {
  const guess = guessFromName(item.name, item.year);
  const [title, setTitle] = useState(guess.title);
  const [year, setYear] = useState(guess.year || '');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const conn = { baseUrl: connection.baseUrl, accessToken: connection.accessToken };

  const search = async () => {
    const q = title.trim();
    const byTmdb = /^\d+$/.test(q) ? q : null;
    const byImdb = /^tt\d+$/i.test(q) ? q : null;
    setBusy(true);
    setError('');
    setResults(null);
    try {
      const r = await remoteSearchMovie({
        ...conn,
        kind,
        itemId: item.id,
        name: byTmdb || byImdb ? '' : q,
        year: year ? Number(year) : null,
        tmdbId: byTmdb,
        imdbId: byImdb,
      });
      setResults(r.slice(0, 8));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const apply = async (r) => {
    setBusy(true);
    setError('');
    try {
      await applyRemoteSearch({ ...conn, itemId: item.id, result: r });
      // A találat csak magát az elemet frissíti: sorozatnál az évadok és epizódok is az új azonosító alapján töltődjenek újra.
      if (kind === 'Series') await refreshItemMetadata({ ...conn, itemId: item.id, replace: true });
      setDone(`${r.Name}${r.ProductionYear ? ` (${r.ProductionYear})` : ''}`);
      setResults(null);
      onDone?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div onClick={onClose} className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl max-h-[88vh] overflow-y-auto space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-white">Azonosítás</h3>
            <p className="text-xs text-slate-400 break-all">{item.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-full p-1.5 text-slate-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <p className="text-sm text-emerald-300">
            <Check className="inline w-4 h-4 mr-1" />
            Azonosítva: {done}. A Jellyfin a háttérben tölti le az adatokat{kind === 'Series' ? ' (az epizódokét is)' : ''}, pár perc múlva frissül a lista.
          </p>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="identify-modal-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && search()}
                className={`flex-1 min-w-0 ${INPUT}`}
              />
              <input
                id="identify-modal-year"
                type="number"
                value={year}
                placeholder="Év"
                onChange={(e) => setYear(e.target.value)}
                className={`w-24 ${INPUT}`}
              />
              <button
                type="button"
                disabled={busy}
                onClick={search}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-500 to-violet-600 disabled:opacity-40 text-white font-bold px-4 py-2 text-sm"
              >
                <Search className="w-4 h-4" />
                {busy ? '…' : 'Keresés'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">Írhatsz TMDB-azonosítót (pl. 12345) vagy IMDb-azonosítót (pl. tt0123456) is.</p>
            {busy && results && (
              <p className="text-xs text-brand-300">Azonosítás folyamatban… sorozatnál ez akár percekig is eltarthat, ne zárd be.</p>
            )}
            {error && <p className="text-xs text-rose-400">{error}</p>}
            {results && results.length === 0 && (
              <p className="text-xs text-slate-400">Nincs találat. Próbáld az eredeti (angol) címmel, év nélkül, vagy azonosítóval.</p>
            )}
            {results && results.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {results.map((r, i) => (
                  <button
                    key={`${r.SearchProviderName}-${i}`}
                    type="button"
                    disabled={busy}
                    onClick={() => apply(r)}
                    className="text-left rounded-lg border border-slate-700 hover:border-brand-500 bg-slate-950 p-2 min-w-0"
                  >
                    {r.ImageUrl ? (
                      <img src={r.ImageUrl} alt="" loading="lazy" className="w-full aspect-[2/3] object-cover rounded mb-1.5 bg-slate-800" />
                    ) : (
                      <div className="w-full aspect-[2/3] rounded mb-1.5 bg-slate-800" />
                    )}
                    <div className="text-[11px] font-semibold text-white leading-tight">{r.Name}</div>
                    <div className="text-[10px] text-slate-400">{r.ProductionYear || 'év ?'} · {r.SearchProviderName}</div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
