import React from 'react';
import { Trash2, X, AlertTriangle } from 'lucide-react';

// Törlés megerősítése: kiírja, mi törlődik pontosan, és hogy a fájl a lemezről is eltűnik.
export default function DeleteMovieModal({ movie, specs, busy, error, onCancel, onConfirm }) {
  if (!movie) return null;
  const sources = specs?.sources || [];
  return (
    <div
      onClick={busy ? undefined : onCancel}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-red-500/40 p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            Film végleges törlése
          </h3>
          <button type="button" onClick={onCancel} disabled={busy} aria-label="Bezárás" className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-sm text-slate-100 font-semibold">
          {movie.name} {movie.year ? <span className="text-slate-400 font-normal">({movie.year})</span> : null}
        </p>
        <p className="mt-2 text-xs text-red-200 leading-relaxed">
          A Jellyfin a fájlt a <b>lemezről is törli</b>, és ha a film saját mappában van, a mappát is a tartalmával együtt.
          Ez nem vonható vissza.
        </p>
        {sources.length > 0 ? (
          <ul className="mt-3 space-y-1.5">
            {sources.map((src, i) => (
              <li key={i} className="rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-1.5">
                <p className="text-[11px] text-slate-300 break-all">{src.path || src.fileName || src.name}</p>
                <p className="text-[10px] text-slate-500">{[src.container, src.size].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[11px] text-slate-500">A fájl adatai még nincsenek betöltve (Spec & Settings fül).</p>
        )}
        {sources.length > 1 && (
          <p className="mt-2 text-[11px] text-amber-300">Ennek a tételnek több verziója van: mind törlődik.</p>
        )}
        {busy && <p className="mt-3 text-[11px] text-slate-400">Törlés folyamatban… nagy fájlnál vagy lassú tárhelyen eltarthat egy ideig (legfeljebb 60 mp).</p>}
        {error && !busy && (
          <p role="alert" className="mt-3 rounded-lg bg-red-950/60 border border-red-500/40 px-2.5 py-2 text-xs text-red-200">{error}</p>
        )}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="flex-1 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 py-2 text-sm font-semibold text-slate-200"
          >
            Mégse
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 py-2 text-sm font-bold text-white"
          >
            <Trash2 className="w-4 h-4" />
            {busy ? 'Törlés…' : 'Végleges törlés'}
          </button>
        </div>
      </div>
    </div>
  );
}
