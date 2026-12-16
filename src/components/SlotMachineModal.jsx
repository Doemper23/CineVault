import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Dices, Lock, Unlock, Eye } from 'lucide-react';
import { combinedScore, scoreTone } from '../services/ratings';

const REELS = 3;
const DURATIONS = [1800, 2500, 3200];
const STRIP_LEN = 22;

const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];

function Cell({ movie }) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className="w-full h-full relative flex items-center justify-center text-center p-1"
      style={{ background: `linear-gradient(135deg, ${movie.palette?.[0] || '#1e293b'}, #020617)` }}
    >
      {movie.posterUrl && !failed ? (
        <img
          src={movie.posterUrl}
          alt=""
          decoding="async"
          draggable="false"
          onError={() => setFailed(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <span className="text-[11px] font-bold text-slate-100 leading-tight [overflow-wrap:anywhere] line-clamp-5">{movie.name}</span>
      )}
    </div>
  );
}

// Egy henger: pörgés közben a hosszú plakátcsík gördül le, a végén a nyertes film áll meg.
function Reel({ strip, go, duration, picked }) {
  if (!strip) {
    return picked ? <Cell movie={picked} /> : <div className="w-full h-full bg-slate-900" />;
  }
  const len = strip.length;
  return (
    <div
      className="w-full"
      style={{
        height: `${len * 100}%`,
        transform: go ? `translateY(-${((len - 1) / len) * 100}%)` : 'translateY(0)',
        transition: go ? `transform ${duration}ms cubic-bezier(0.12, 0.62, 0.12, 1)` : 'none',
        willChange: 'transform',
      }}
    >
      {strip.map((m, i) => (
        <div key={i} style={{ height: `${100 / len}%` }}>
          <Cell movie={m} />
        </div>
      ))}
    </div>
  );
}

// Játékos randomizer: három henger, „tartom” gombokkal, mint egy igazi nyerőgépen.
export default function SlotMachineModal({ movies, onClose, onOpenMovie }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const unseenCount = useMemo(() => movies.filter((m) => !m.played).length, [movies]);
  const [unseenOnly, setUnseenOnly] = useState(unseenCount >= 3);
  const pool = useMemo(() => {
    const base = unseenOnly ? movies.filter((m) => !m.played) : movies;
    return base.length ? base : movies;
  }, [movies, unseenOnly]);

  const [picks, setPicks] = useState(Array(REELS).fill(null));
  const [held, setHeld] = useState(Array(REELS).fill(false));
  const [strips, setStrips] = useState(Array(REELS).fill(null));
  const [spinning, setSpinning] = useState(false);
  const [go, setGo] = useState(false);
  const [round, setRound] = useState(0);
  const timer = useRef(null);

  const spin = () => {
    if (spinning || !pool.length) return;
    // Három különböző film, ha a készlet engedi; a „tartott” hengerek filmjét nem húzzuk újra.
    const taken = new Set(picks.filter((p, i) => held[i] && p).map((p) => p.id));
    const fresh = pool.filter((m) => !taken.has(m.id));
    const source = fresh.length ? fresh : pool;
    const shuffled = [...source].sort(() => Math.random() - 0.5);
    let k = 0;
    const nextStrips = [];
    const finals = [];
    for (let i = 0; i < REELS; i++) {
      if (held[i] && picks[i]) {
        nextStrips.push(null);
        finals.push(picks[i]);
        continue;
      }
      const final = shuffled[k++ % shuffled.length];
      const start = picks[i] || rnd(pool);
      const middle = Array.from({ length: STRIP_LEN - 2 }, () => rnd(pool));
      nextStrips.push([start, ...middle, final]);
      finals.push(final);
    }
    setStrips(nextStrips);
    setPicks(finals);
    setGo(false);
    setSpinning(true);
    setRound((r) => r + 1);
  };

  // A csíkok 0 állásban kerülnek a DOM-ba, majd egy képkockával később indul az animáció.
  useEffect(() => {
    if (!spinning) return undefined;
    let r1;
    let r2;
    r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setGo(true));
    });
    timer.current = setTimeout(() => {
      setSpinning(false);
      setGo(false);
      setStrips(Array(REELS).fill(null));
      if (navigator.vibrate) navigator.vibrate(40);
    }, Math.max(...DURATIONS) + 150);
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
      clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  // Megnyitáskor azonnal pörög.
  useEffect(() => {
    spin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleHold = (i) => setHeld((h) => h.map((v, idx) => (idx === i ? !v : v)));

  return (
    <div onClick={onClose} className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border-4 border-amber-400/70 bg-gradient-to-b from-fuchsia-950 via-slate-950 to-indigo-950 p-4 shadow-[0_0_60px_rgba(251,191,36,0.25)]"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-wide text-amber-300">
            <Dices className="w-5 h-5" /> MIT NÉZZEK?
          </h2>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-2xl bg-black/60 border-2 border-amber-400/40 p-2.5 grid grid-cols-3 gap-2">
          {Array.from({ length: REELS }, (_, i) => (
            <div
              key={i}
              className={`aspect-[2/3] overflow-hidden rounded-lg border-2 bg-slate-900 ${held[i] ? 'border-amber-400' : 'border-slate-700'}`}
            >
              <Reel strip={strips[i]} go={go} duration={DURATIONS[i]} picked={picks[i]} />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 mt-2">
          {Array.from({ length: REELS }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => toggleHold(i)}
              disabled={spinning || !picks[i]}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold border transition ${
                held[i] ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:border-amber-400/60'
              }`}
            >
              {held[i] ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              {held[i] ? 'Tartom' : 'Tartom?'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={spin}
          disabled={spinning}
          className="mt-3 w-full rounded-2xl bg-gradient-to-b from-red-500 to-red-700 hover:from-red-400 hover:to-red-600 disabled:opacity-60 py-3 text-base font-extrabold tracking-wider text-white shadow-lg shadow-red-900/50 active:scale-[0.99] transition"
        >
          {spinning ? 'PÖRÖG…' : 'PÖRGETÉS'}
        </button>

        <label className="mt-3 flex items-center gap-2 text-xs text-slate-300 select-none">
          <input type="checkbox" checked={unseenOnly} onChange={(e) => setUnseenOnly(e.target.checked)} className="accent-amber-400" />
          Csak a még nem látott filmek közül ({unseenCount})
        </label>

        {!spinning && picks.every(Boolean) && (
          <ul className="mt-3 space-y-1.5">
            {picks.map((m, i) => {
              const score = combinedScore(m);
              return (
                <li key={`${m.id}-${i}`}>
                  <button
                    type="button"
                    onClick={() => onOpenMovie(m)}
                    className="w-full flex items-center gap-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-2 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-white truncate">{m.name}</span>
                      <span className="block text-[11px] text-slate-400 truncate">
                        {[m.year, m.runtimeMinutes ? `${m.runtimeMinutes} perc` : null, m.genres?.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {m.played && <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-label="Látva" />}
                    {score !== null && <span className={`text-sm font-extrabold ${scoreTone(score).text}`}>{score.toFixed(1)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
