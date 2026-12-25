import React, { useEffect, useMemo } from 'react';
import { X, BarChart3 } from 'lucide-react';
import { combinedScore } from '../services/ratings';

const gb = (bytes) => (bytes / 1073741824).toFixed(bytes >= 1073741824 * 100 ? 0 : 1);

function Bars({ title, rows, unit = '' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="rounded-2xl bg-slate-900/80 border border-slate-800 p-3.5">
      <h3 className="text-sm font-bold text-white mb-2.5">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">Nincs adat.</p>
      ) : (
        <div className="space-y-1.5">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center gap-2 text-xs">
              <span className="w-28 shrink-0 truncate text-slate-300" title={r.label}>
                {r.label}
              </span>
              <div className="flex-1 h-3 rounded bg-slate-800 overflow-hidden">
                <div className="h-full rounded bg-gradient-to-r from-blue-500 to-violet-500" style={{ width: `${(r.value / max) * 100}%` }} />
              </div>
              <span className="w-12 shrink-0 text-right text-slate-400 tabular-nums">
                {r.value}
                {unit}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const topCounts = (items, limit, min = 1) => {
  const map = new Map();
  for (const name of items) map.set(name, (map.get(name) || 0) + 1);
  return [...map.entries()]
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'hu'))
    .slice(0, limit)
    .map(([label, value]) => ({ label, value }));
};

function Card({ label, value, sub }) {
  return (
    <div className="rounded-2xl bg-slate-900/80 border border-slate-800 p-3">
      <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-xl font-extrabold text-white mt-0.5">{value}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

export default function StatsModal({ movies, specsMap, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const s = useMemo(() => {
    const total = movies.length;
    const played = movies.filter((m) => m.played).length;
    const minutes = movies.reduce((a, m) => a + (m.runtimeMinutes || 0), 0);
    const scores = movies.map((m) => combinedScore(m)).filter((v) => v !== null);
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    const decades = new Map();
    for (const m of movies) if (m.year) decades.set(`${Math.floor(m.year / 10) * 10}-es évek`, (decades.get(`${Math.floor(m.year / 10) * 10}-es évek`) || 0) + 1);
    const buckets = Array.from({ length: 5 }, (_, i) => ({ label: `${i * 2}–${i * 2 + 2}`, value: 0 }));
    for (const v of scores) buckets[Math.min(4, Math.floor(v / 2))].value += 1;

    let files = null;
    if (specsMap.size) {
      let bytes = 0;
      let replaceBytes = 0;
      let replaceCount = 0;
      let hdr = 0;
      const res = { '4K': 0, '1080p': 0, '720p': 0, SD: 0 };
      for (const sp of specsMap.values()) {
        if (!sp?.best) continue;
        for (const src of sp.sources) bytes += src.raw.sizeBytes || 0;
        if (sp.best.raw.resKey in res) res[sp.best.raw.resKey] += 1;
        if (sp.best.raw.hdr) hdr += 1;
        if (sp.best.replaceReasons.length) {
          replaceCount += 1;
          replaceBytes += sp.best.raw.sizeBytes || 0;
        }
      }
      files = { bytes, replaceBytes, replaceCount, hdr, res };
    }
    return {
      total,
      played,
      minutes,
      avg,
      genres: topCounts(movies.flatMap((m) => m.genres || []), 8),
      directors: topCounts(movies.flatMap((m) => m.directors || []), 8, 2),
      actors: topCounts(movies.flatMap((m) => (m.actors || []).slice(0, 8)), 8, 2),
      decades: [...decades.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([label, value]) => ({ label, value })),
      buckets,
      files,
    };
  }, [movies, specsMap]);

  const days = Math.floor(s.minutes / 1440);
  const hours = Math.round((s.minutes % 1440) / 60);

  return (
    <div className="fixed inset-0 z-[55] bg-slate-950 overflow-y-auto" role="dialog" aria-label="Statisztika">
      <div className="max-w-3xl mx-auto px-4 py-4 pb-10 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <BarChart3 className="w-5 h-5 text-brand-400" /> Statisztika
          </h2>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Card label="Filmek" value={s.total} />
          <Card label="Látott" value={s.played} sub={s.total ? `${Math.round((s.played / s.total) * 100)}%` : null} />
          <Card label="Összes játékidő" value={days ? `${days} nap ${hours} ó` : `${hours} óra`} sub={`${Math.round(s.minutes / 60)} óra`} />
          <Card label="Átlag Értékelés" value={s.avg !== null ? s.avg.toFixed(1) : '–'} />
        </div>

        {s.files ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <Card label="Lemezterület" value={`${gb(s.files.bytes)} GB`} sub={`${(s.files.bytes / 1099511627776).toFixed(2)} TB`} />
            <Card label="4K / 1080p" value={`${s.files.res['4K']} / ${s.files.res['1080p']}`} sub={`720p: ${s.files.res['720p']} · SD: ${s.files.res.SD}`} />
            <Card label="HDR / Dolby Vision" value={s.files.hdr} />
            <Card label="Cserére jelölt" value={s.files.replaceCount} sub={`${gb(s.files.replaceBytes)} GB szabadulna fel`} />
          </div>
        ) : (
          <p className="text-xs text-slate-500">A fájladatok (lemezterület, felbontás) a Spec & Settings fül első megnyitása után jelennek meg itt.</p>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <Bars title="Műfajok" rows={s.genres} />
          <Bars title="Évtizedek" rows={s.decades} />
          <Bars title="Értékelés eloszlása" rows={s.buckets} />
          <Bars title="Leggyakoribb rendezők (min. 2 film)" rows={s.directors} />
          <Bars title="Leggyakoribb színészek (min. 2 film)" rows={s.actors} />
        </div>
      </div>
    </div>
  );
}
