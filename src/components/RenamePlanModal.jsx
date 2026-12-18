import React, { useEffect, useMemo, useState } from 'react';
import { X, Download, RefreshCw, FileText } from 'lucide-react';
import { buildRenamePlan } from '../services/renamePlan';

const TABS = [
  ['javasolt', 'Javasolt', 'text-emerald-300'],
  ['átnézendő', 'Átnézendő', 'text-amber-300'],
  ['már megfelelő', 'Már jó', 'text-slate-300'],
  ['kihagyva', 'Kihagyva', 'text-slate-400'],
];

export default function RenamePlanModal({ conn, onClose }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [tab, setTab] = useState('javasolt');

  useEffect(() => {
    let alive = true;
    buildRenamePlan(conn, (n, t) => alive && setProgress(`${n} / ${t}`))
      .then((p) => alive && setPlan(p))
      .catch((e) => alive && setError(e.message));
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo(() => (plan ? plan.items.filter((r) => r.status === tab) : []), [plan, tab]);
  const shown = rows.slice(0, 200);

  const download = () => {
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dometeka-atnevezesi-terv-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-slate-950/90 backdrop-blur-sm p-3 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl bg-slate-900 border border-slate-700 p-4 my-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <FileText className="w-5 h-5 text-brand-400" /> Átnevezési terv
          </h3>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
          Csak terv: semmit nem módosít a szerveren. Formátum: <span className="text-slate-300">Sorozat - S01E02 - Cím.kiterjesztés</span>, ékezetek nélkül.
        </p>

        {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
        {!plan && !error && (
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin" /> Epizódfájlok beolvasása… {progress}
          </p>
        )}

        {plan && (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {TABS.map(([id, label, tone]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border transition ${
                    tab === id ? 'bg-slate-800 border-brand-500/60 text-white' : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  <span className={tab === id ? tone : ''}>{label}</span> {plan.counts[id] || 0}
                </button>
              ))}
              <button
                type="button"
                onClick={download}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border bg-gradient-to-r from-blue-500 to-violet-600 border-transparent text-white"
              >
                <Download className="w-3.5 h-3.5" /> Terv letöltése (JSON)
              </button>
            </div>
            <p className="mt-2 text-[11px] text-amber-300/90 leading-relaxed">
              A TMDb-epizódhossz egyeztetése még nincs benne, és az app nem látja, mely fájlok seedelnek: ezeket a végrehajtás előtt külön kell kezelni.
            </p>
            <ul className="mt-3 space-y-1.5">
              {shown.map((r) => (
                <li key={r.jellyfinId} className="rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-2 text-[11px] leading-relaxed">
                  <p className="text-slate-500 break-all">{r.path.split(/[\\/]/).pop() || '(nincs útvonal)'}</p>
                  {r.newName && r.newName !== r.path.split(/[\\/]/).pop() && (
                    <p className="text-emerald-300 break-all">→ {r.newName}</p>
                  )}
                  {r.reasons.map((x) => (
                    <p key={x} className="text-amber-300/90">• {x}</p>
                  ))}
                </li>
              ))}
              {rows.length === 0 && <li className="text-xs text-slate-500">Nincs ilyen tétel.</li>}
              {rows.length > shown.length && (
                <li className="text-[11px] text-slate-500">…és még {rows.length - shown.length} tétel (a letöltött JSON mindet tartalmazza).</li>
              )}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
