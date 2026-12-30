import React, { useEffect, useRef, useState } from 'react';
import { LogOut, RotateCw, Undo2 } from 'lucide-react';
import { titleOf } from '../services/tekaLogic';
import { createStore } from './store3d';

const touch = () => window.matchMedia?.('(pointer: coarse)').matches;
const btn = 'inline-flex items-center justify-center gap-2 rounded-full bg-black/60 border border-white/20 text-white text-sm font-semibold backdrop-blur-md active:scale-95 transition-transform';

function Joystick({ stick }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const id = useRef(null);
  const set = (x, y) => {
    setKnob({ x, y });
    stick.x = x;
    stick.y = -y;
  };
  const track = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = ((e.clientY - r.top) / r.height) * 2 - 1;
    const k = Math.max(1, Math.hypot(x, y));
    set(x / k, y / k);
  };
  const end = () => {
    id.current = null;
    set(0, 0);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => end, []);
  return (
    <div
      aria-hidden="true"
      onPointerDown={(e) => {
        id.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        track(e);
      }}
      onPointerMove={(e) => e.pointerId === id.current && track(e)}
      onPointerUp={end}
      onPointerCancel={end}
      className="absolute left-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] w-28 h-28 rounded-full bg-white/10 border border-white/25 backdrop-blur-sm touch-none"
    >
      <span className="absolute left-1/2 top-1/2 w-12 h-12 -ml-6 -mt-6 rounded-full bg-white/40 border border-white/60" style={{ transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` }} />
    </div>
  );
}

export default function TekaStore({ films, onClose }) {
  const host = useRef(null);
  const [store, setStore] = useState(null);
  const [film, setFilm] = useState(null);
  const [error, setError] = useState('');
  const [covers, setCovers] = useState(null);
  const [hint, setHint] = useState(true);
  const opened = useRef(films); // a bolt a belépéskori listával dolgozik

  useEffect(() => {
    let alive = true;
    let made = null;
    const total = opened.current.length;
    createStore(host.current, opened.current, {
      onHold: (f) => {
        setFilm(f);
        setHint(false);
      },
      onProgress: (done) => (done % 25 === 0 || done === total) && setCovers(done === total ? null : `${Math.round((done / total) * 100)}%`),
      onLost: () => setError('A telefon elvette a 3D nézet memóriáját. Lépj ki, és gyere be újra.'),
    }).then(
      (s) => {
        if (!alive) return s.dispose();
        made = s;
        if (import.meta.env.DEV) window.__teka = s;
        return setStore(s);
      },
      (e) => alive && setError(e.message || 'A 3D nézet nem indítható el ezen az eszközön.')
    );
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      alive = false;
      made?.dispose();
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (film) store.putBack();
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [film, store, onClose]);
  useEffect(() => {
    if (!store) return undefined;
    const t = setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(t);
  }, [store]);

  return (
    <div role="dialog" aria-modal="true" aria-label="3D videotéka" className="!mt-0 fixed inset-0 z-[60] bg-black select-none [-webkit-touch-callout:none]">
      <div ref={host} className="absolute inset-0" />
      {!store && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
          <p className="text-3xl font-black tracking-widest text-violet-300 [text-shadow:0_0_18px_#8b5cf6] motion-safe:animate-pulse">DÖMETÉKA</p>
          <p className="text-sm text-slate-300">Nyit a videotéka…</p>
        </div>
      )}
      {error && <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-white">{error}</p>}

      <button type="button" onClick={onClose} className={`${btn} absolute left-4 top-[calc(0.75rem+var(--safe-top))] h-11 px-4`}>
        <LogOut className="w-4 h-4 -scale-x-100" /> Kilépés
      </button>
      {covers && !film && <p className="absolute right-4 top-[calc(1.4rem+var(--safe-top))] text-xs text-white/70">Borítók: {covers}</p>}
      {store && hint && !film && (
        <p className="pointer-events-none absolute inset-x-6 top-[calc(4.75rem+var(--safe-top))] mx-auto max-w-sm rounded-2xl bg-black/60 px-4 py-2.5 text-center text-sm text-white">
          {touch() ? 'Húzással nézel körül, a körrel vagy a padlóra bökve jársz. Bökj egy kazettára!' : 'Nézelődés: egérhúzás. Járás: WASD, nyilak vagy kattintás a padlóra. Kattints egy kazettára!'}
          {store.left > 0 && ` ${store.left} film nem fért fel a polcokra.`}
        </p>
      )}
      {store && !film && touch() && <Joystick stick={store.stick} />}
      {film && (
        <>
          <div className="sr-only" aria-live="polite">
            {titleOf(film)}, {film.year}. {film.overview} Rendezte: {film.directors?.join(', ')}.
          </div>
          <div className="absolute inset-x-0 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] flex justify-center gap-3">
            <button type="button" onClick={() => store.putBack()} className={`${btn} h-12 px-5`}>
              <Undo2 className="w-4 h-4" /> Visszateszem
            </button>
            <button type="button" onClick={() => store.flip()} className={`${btn} h-12 px-5 !bg-violet-600 !border-violet-400`}>
              <RotateCw className="w-4 h-4" /> Megfordítom
            </button>
          </div>
        </>
      )}
    </div>
  );
}
