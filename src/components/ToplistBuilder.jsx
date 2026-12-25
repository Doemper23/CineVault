import React, { useEffect, useState } from 'react';
import { Trophy, RefreshCw } from 'lucide-react';
import { buildToplist, nextBuild } from '../services/toplists';

// Spec & Settings: a következő évi toplista összeállítása az év végi kritikusi listákból.
export default function ToplistBuilder({ user, showToast }) {
  const [next, setNext] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => nextBuild().then(setNext).catch((e) => setStatus(e.message));
  useEffect(() => {
    refresh();
  }, [user?.id]);

  const run = async () => {
    setBusy(true);
    setStatus('A kritikusi listák összegyűjtése…');
    try {
      await buildToplist(next, (n, total) => setStatus(`Plakátok és leírások: ${n} / ${total}`));
      setStatus('');
      showToast(`Elkészült a ${next.year}-es toplista vázlata.`);
    } catch (e) {
      setStatus(e.message);
    }
    await refresh();
    setBusy(false);
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
      <p className="text-xs font-semibold text-slate-300">Toplisták</p>
      <button
        type="button"
        disabled={!user || !next || next.draft || busy}
        onClick={run}
        className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold border bg-slate-900 border-slate-700 text-slate-200 hover:border-brand-500/50 disabled:opacity-60"
      >
        {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trophy className="w-3.5 h-3.5" />}
        Következő év toplistájának elkészítése
      </button>
      <p className="text-[11px] text-slate-400" aria-live="polite">
        {status || (next?.draft && `A ${next.year}-es vázlat jóváhagyásra vár a Toplisták fülön.`) || (next && `${next.resume ? 'Félbemaradt, folytatható' : 'Következő'}: ${next.year}. Amerikai, brit, kanadai és európai év végi listákból készül, december közepétől érdemes. Előbb vázlat lesz, amit a Toplisták fülön hagyhatsz jóvá. A hiányzó magyar leírásokat a Claude fordítja, ez pár centes API-költség.`)}
      </p>
    </div>
  );
}
