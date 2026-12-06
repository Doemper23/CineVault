import React, { useState } from 'react';
import { Trash2, X, AlertTriangle } from 'lucide-react';

const GB = 1073741824;

// Tömeges törlés: a megerősítéshez be kell gépelni a „TÖRLÉS” szót.
export default function BulkDeleteModal({ movies, specsMap, busy, progress, onCancel, onConfirm }) {
  const [typed, setTyped] = useState('');
  if (!movies?.length) return null;
  const sizeOf = (m) => (specsMap.get(m.id)?.sources || []).reduce((a, s) => a + (s.raw?.sizeBytes || 0), 0);
  const total = movies.reduce((a, m) => a + sizeOf(m), 0);
  const ok = typed.trim().toLocaleUpperCase('hu') === 'TÖRLÉS';

  return (
    <div onClick={busy ? undefined : onCancel} className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4">
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-slate-900 border border-red-500/40 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 mb-3">
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            {movies.length} film végleges törlése
          </h3>
          <button type="button" onClick={onCancel} disabled={busy} aria-label="Bezárás" className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-red-200 leading-relaxed">
          A Jellyfin a fájlokat a <b>lemezről is törli</b> (saját mappában lévő filmnél a mappát is). Ez nem vonható vissza.
          {total > 0 && <> Felszabaduló hely: <b>{(total / GB).toFixed(1)} GB</b>.</>}
        </p>
        <ul className="mt-3 max-h-48 overflow-y-auto space-y-1 rounded-lg bg-slate-950/70 border border-slate-800 p-2">
          {movies.map((m) => (
            <li key={m.id} className="flex justify-between gap-2 text-[11px] text-slate-300">
              <span className="truncate">
                {m.name} {m.year ? <span className="text-slate-500">({m.year})</span> : null}
              </span>
              <span className="shrink-0 text-slate-500">{sizeOf(m) ? `${(sizeOf(m) / GB).toFixed(1)} GB` : ''}</span>
            </li>
          ))}
        </ul>
        <label className="block mt-3 text-xs text-slate-400">
          A megerősítéshez írd be: <b className="text-slate-200">TÖRLÉS</b>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy}
            className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-red-500 outline-none px-3 py-2 text-sm text-white"
          />
        </label>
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
            disabled={busy || !ok}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 py-2 text-sm font-bold text-white"
          >
            <Trash2 className="w-4 h-4" />
            {busy ? `Törlés… ${progress.done}/${progress.total}` : 'Végleges törlés'}
          </button>
        </div>
      </div>
    </div>
  );
}
