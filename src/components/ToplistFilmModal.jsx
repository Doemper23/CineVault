import React, { useEffect, useRef } from 'react';
import { X, Eye, ExternalLink } from 'lucide-react';
import { IMG } from '../services/toplistLogic';
import Ticket from './Ticket';

const hours = (m) => (m >= 60 ? `${Math.floor(m / 60)} ó ${m % 60} p` : `${m} p`);
const hu = (n) => String(n).replace('.', ',');
const regions = new Intl.DisplayNames(['hu'], { type: 'region' });

function Row({ label, children }) {
  return children ? (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-slate-200">{children}</dd>
    </div>
  ) : null;
}

export default function ToplistFilmModal({ film, year, seen, libraryMovie, onToggleSeen, onOpenLibrary, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const links = [
    film.imdb_id && ['IMDb', `https://www.imdb.com/title/${film.imdb_id}/`],
    film.tmdb_id && !film.tv && ['Letterboxd', `https://letterboxd.com/tmdb/${film.tmdb_id}/`],
    film.tmdb_id && ['TMDb', `https://www.themoviedb.org/${film.tv ? 'tv' : 'movie'}/${film.tmdb_id}`],
  ].filter(Boolean);
  const places = Object.entries(film.sources || {}).sort((a, b) => (a[1] ?? 999) - (b[1] ?? 999));

  return (
    <div onClick={onClose} className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="toplist-film-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl max-h-[88vh] overflow-y-auto"
      >
        <div className="sticky top-0 h-0 z-10">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Bezárás"
            className="absolute top-3 right-3 rounded-full p-2.5 bg-slate-950/70 text-slate-200 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {film.backdrop && (
          <div className="relative h-44 overflow-hidden rounded-t-2xl">
            <img src={`${IMG}/w780${film.backdrop}`} alt="" className="w-full h-full object-cover opacity-70" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-900 to-transparent" />
          </div>
        )}
        <div className="p-5 space-y-5">
          <div className="flex gap-4">
            {film.poster && (
              <img src={`${IMG}/w342${film.poster}`} alt={`${film.title} plakátja`} className="w-28 shrink-0 self-start rounded-lg border border-slate-800" />
            )}
            <div className="min-w-0">
              {film.rank && <p className="text-sm font-bold text-brand-300">{film.rank}. hely</p>}
              <h2 id="toplist-film-title" className="text-2xl font-extrabold text-white leading-tight">{film.title_hu || film.title}</h2>
              {film.title_hu && film.title_hu !== film.title && <p className="text-sm text-slate-400 italic">{film.title}</p>}
              <p className="mt-1 text-sm text-slate-300">
                {[year, film.directors?.join(', '), film.runtime && hours(film.runtime)].filter(Boolean).join(' · ')}
              </p>
              {film.genres?.length > 0 && <p className="mt-1 text-xs text-slate-400">{film.genres.join(', ')}</p>}
            </div>
          </div>

          {/* A Tékában az adatlap csak olvasható: nincs onToggleSeen. */}
          {onToggleSeen && <div className="grid grid-cols-2 gap-2 text-sm font-semibold">
            <button
              type="button"
              onClick={onToggleSeen}
              aria-pressed={seen}
              className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 ${seen ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
            >
              <Eye className="w-4 h-4" /> {seen ? 'Láttam' : 'Még nem láttam'}
            </button>
            {libraryMovie ? (
              <button type="button" onClick={onOpenLibrary} className="inline-flex items-center justify-center gap-2 rounded-xl py-2.5 bg-slate-800 hover:bg-slate-700 text-white">
                <Ticket torn={seen} className="w-7" /> Megnyitás
              </button>
            ) : (
              <span className="inline-flex items-center justify-center rounded-xl py-2.5 border border-slate-800 text-xs text-slate-400">Nincs a Dömetékában</span>
            )}
          </div>}

          {(film.overview || film.plot || film.plot_en) && <p className="text-sm text-slate-200 leading-relaxed">{film.overview || film.plot || film.plot_en}</p>}

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <Row label="Forgatókönyv">{film.writers?.join(', ')}</Row>
            <Row label="Ország">{film.countries?.map((c) => regions.of(c)).join(', ')}</Row>
            <Row label="Eredeti cím">{film.original_title !== film.title && film.original_title}</Row>
            <Row label="Első bemutató">{film.release}</Row>
            <Row label="Magyar premier">{film.hu_release}</Row>
          </dl>

          {film.cast?.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-white mb-1.5">Szereplők</h3>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {film.cast.map((c) => (
                  <li key={c.name} className="text-slate-200">
                    {c.name}
                    {c.as && <span className="text-slate-500"> ({c.as})</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {film.awards && <p className="text-sm text-slate-300">Díj vagy jelölés: {film.awards.join(', ')}</p>}
          {film.basis === 'C' && <p className="text-sm text-slate-300">Közönségkedvenc: az IMDb és a TMDb értékelése alapján került a listára (IMDb {hu(film.imdb_rating.toFixed(1))}).</p>}
          {places.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-white mb-1.5">Helyezések ({places.length} forrás{film.score ? `, ${hu(film.score)} pont` : ''})</h3>
              <ul className="flex flex-wrap gap-1.5 text-xs">
                {places.map(([name, rank]) => (
                  <li key={name} className="rounded-md bg-slate-800 px-2 py-1 text-slate-300">
                    {name} <strong className="text-white">{rank ? `${rank}.` : 'említés'}</strong>
                    {name === 'CriticsTop10' && film.lists && ` (${film.lists} kritikus listáján)`}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {links.length > 0 && (
            <div className="flex flex-wrap gap-3 text-sm">
              {links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-300 hover:underline">
                  {label} <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
