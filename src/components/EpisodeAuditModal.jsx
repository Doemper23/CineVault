import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { fetchAllItems, placeEpisode } from '../services/jellyfinApi';
import { auditSeries, epCode, fileOf } from '../services/episodeAudit';
import { loadStructure } from '../services/seriesCache';
import { PRIMARY, SECONDARY, Sheet } from './BookForm';

const toEpisode = (e) => ({
  id: e.Id,
  name: e.Name || '',
  season: e.ParentIndexNumber ?? null,
  episode: e.IndexNumber ?? null,
  episodeEnd: e.IndexNumberEnd ?? null,
  minutes: e.RunTimeTicks ? Math.round(e.RunTimeTicks / 600000000) : 0,
  path: e.Path || e.MediaSources?.[0]?.Path || '',
  identified: Object.values(e.ProviderIds || {}).some(Boolean),
});

// Minden sorozat epizódjait összeveti a TMDb-vel. { series: [{ id, name, tmdbId, error, rows }], total }
async function runAudit(conn, onProgress, isCancelled) {
  const [series, items] = await Promise.all([
    fetchAllItems({ ...conn, params: { IncludeItemTypes: 'Series', Recursive: 'true', Fields: 'ProviderIds,OriginalTitle' } }),
    fetchAllItems({ ...conn, params: { IncludeItemTypes: 'Episode', Recursive: 'true', Fields: 'Path,ProviderIds,MediaSources', IsMissing: 'false' }, onProgress: (n, t) => onProgress(`Epizódok beolvasása: ${n}/${t}`) }),
  ]);
  // A Harmontown számozását a saját wikije adja, nem a TMDb.
  const queue = series.filter((s) => !/^harmontown$/i.test(s.OriginalTitle || s.Name));
  const total = queue.length;
  const out = [];
  let done = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let s = queue.shift(); s && !isCancelled(); s = queue.shift()) {
        const tmdbId = s.ProviderIds?.Tmdb || '';
        let seasons = null;
        let error = '';
        const name = s.OriginalTitle || s.Name;
        try {
          seasons = await loadStructure({ tmdbId, name, year: s.ProductionYear || 0 });
          if (!seasons) error = tmdbId ? 'A TMDb nem ismeri a sorozat azonosítóját.' : 'A sorozat nincs azonosítva: nyisd meg az adatlapját, és használd az „Azonosítás” gombot.';
        } catch {
          error = 'A TMDb-adatokat nem sikerült letölteni, ezért csak részben ellenőriztem.';
        }
        const episodes = items.filter((e) => e.SeriesId === s.Id).map(toEpisode);
        const rows = auditSeries(episodes, seasons, name);
        if (rows.length || error) out.push({ id: s.Id, name, tmdbId, error, tmdbSeasons: (seasons || []).map((x) => [x.number, x.episodes.length]), episodes: episodes.length, rows });
        onProgress(`Összevetés: ${++done}/${total} sorozat`);
      }
    })
  );
  return { total, series: out.sort((a, b) => a.name.localeCompare(b.name, 'hu')) };
}

export default function EpisodeAuditModal({ conn, onClose }) {
  const args = { baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId };
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState('Epizódok beolvasása…');
  const [error, setError] = useState('');
  const [off, setOff] = useState(() => new Set());
  const [saving, setSaving] = useState('');
  const [saved, setSaved] = useState('');
  const closed = useRef(false);

  const audit = () =>
    runAudit(args, (p) => !closed.current && setProgress(p), () => closed.current)
      .then((r) => !closed.current && setResult(r))
      .catch((e) => !closed.current && setError(e.message));
  useEffect(() => {
    closed.current = false;
    audit();
    return () => {
      closed.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fixes = (result?.series || []).flatMap((s) => s.rows.filter((r) => r.target));
  const chosen = fixes.filter((r) => !off.has(r.ep.id));
  const toggle = (ids, on) =>
    setOff((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.delete(id) : next.add(id)));
      return next;
    });

  const apply = async () => {
    setError('');
    let ok = 0;
    const failed = [];
    for (const r of chosen) {
      if (closed.current) return;
      setSaving(`${ok + failed.length + 1}/${chosen.length}`);
      try {
        await placeEpisode({ ...args, itemId: r.ep.id, target: r.target });
        ok++;
      } catch (e) {
        failed.push(e.message);
      }
    }
    if (closed.current) return;
    setSaving('');
    setSaved(ok ? `${ok} epizód a helyére került.` : '');
    if (failed.length) setError(`${failed.length} epizódot nem sikerült menteni: ${failed[0]}`);
    // A javítás más jelzéseket is megold (pl. a kettős részeket), ezért újra ellenőriz.
    setResult(null);
    audit();
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `dometeka-epizodok-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Sheet title="Epizódok ellenőrzése" onClose={onClose}>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      {!result && (!error || saved) && (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin" /> {progress}
        </p>
      )}
      {result && (
        <>
          <p role="status" className="text-sm text-slate-300">
            {saved} {result.total} sorozatból {result.series.length} szorul figyelemre, {fixes.length} epizódra van biztos javaslat.
          </p>
          {fixes.length > 0 && (
            <>
              <p className="text-xs text-slate-400">A Dömetékában a sorrend és a címek e nélkül is a helyükön vannak. Ez a javítás a Jellyfinben (így az Infusében is) írja át az évadot, a sorszámot, a címet és a leírást, majd zárolja az epizódot, hogy egy frissítés ne rontsa vissza. A fájlokhoz nem nyúl. Előtte töltsd le a listát: abban benne vannak a mostani számok.</p>
              <button type="button" onClick={apply} disabled={Boolean(saving) || !chosen.length} className={`w-full ${PRIMARY}`}>
                {saving ? `Javítás… ${saving}` : `Kijelöltek javítása (${chosen.length})`}
              </button>
            </>
          )}
          {result.series.length > 0 && (
            <button type="button" onClick={download} className={`w-full ${SECONDARY}`}>
              <Download className="w-4 h-4" /> Lista letöltése
            </button>
          )}
          {result.series.map((s) => {
            const ids = s.rows.filter((r) => r.target).map((r) => r.ep.id);
            return (
              <details key={s.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-100">
                  {s.name} <span className="font-normal text-slate-400">· {s.rows.length} jelzés{ids.length ? `, ${ids.length} javítható` : ''}</span>
                </summary>
                {s.error && <p className="mt-2 text-xs text-amber-300">{s.error}</p>}
                {ids.length > 1 && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={ids.every((id) => !off.has(id))} onChange={(e) => toggle(ids, e.target.checked)} className="w-4 h-4 accent-violet-600" /> A sorozat összes javaslata
                  </label>
                )}
                <ul className="mt-2 space-y-2">
                  {s.rows.map((r) => (
                    <li key={r.ep.id} className="text-xs text-slate-400">
                      <label className="flex items-start gap-2">
                        {r.target && <input type="checkbox" checked={!off.has(r.ep.id)} onChange={(e) => toggle([r.ep.id], e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-violet-600" />}
                        <span className="min-w-0">
                          <span className="block text-slate-300 break-all">{fileOf(r.ep) || r.ep.name}{r.ep.minutes ? ` · ${r.ep.minutes} perc` : ''}</span>
                          <span className="block">{epCode(r.ep.season, r.ep.episode)}{r.target && <span className="text-emerald-300"> → {epCode(r.target.season, r.target.episode)} {r.target.name}</span>}</span>
                          <span className="block text-amber-300/90">{r.problems.join(' · ')}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </>
      )}
    </Sheet>
  );
}
