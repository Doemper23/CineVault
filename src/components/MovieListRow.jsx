import React, { useState } from 'react';
import { Plus, Check, Eye } from 'lucide-react';
import { combinedScore, tmdbValue, scoreTone } from '../services/ratings';
import { directorsOf } from '../services/jellyfinApi';

// Vízszintes sávos listanézet egy sora: kis plakát, cím, alapadatok és az összes értékelés egy pillantásra.
function MovieListRow({ movie, isInAnyList, onOpenAddList, onSelectMovie, onTogglePlayed }) {
  const [imgFailed, setImgFailed] = useState(false);
  const combined = combinedScore(movie);
  const meta = [
    movie.year || null,
    movie.runtimeMinutes ? `${movie.runtimeMinutes} perc` : null,
    movie.genres?.slice(0, 3).join(', ') || null,
  ].filter(Boolean);

  return (
    <div
      onClick={() => onSelectMovie(movie)}
      className="group flex items-center gap-3 rounded-xl bg-slate-900/80 border border-slate-800/90 p-2 pr-3 cursor-pointer hover:border-brand-500/50 transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_88px]"
    >
      <div
        className="w-12 sm:w-14 aspect-[2/3] shrink-0 rounded-md overflow-hidden flex items-center justify-center text-center"
        style={{ background: `linear-gradient(135deg, ${movie.palette?.[0] || '#1e293b'}, #020617)` }}
      >
        {movie.posterUrl && !imgFailed ? (
          <img
            src={movie.posterUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-[9px] font-bold text-slate-200 leading-tight p-0.5 line-clamp-4 [overflow-wrap:anywhere]">{movie.name}</span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-slate-100 truncate group-hover:text-brand-400 transition-colors">
            {movie.name}
          </h3>
        </div>
        {movie.originalTitle && movie.originalTitle !== movie.name && (
          <p className="text-[11px] text-slate-500 italic truncate">{movie.originalTitle}</p>
        )}
        <p className="text-[11px] text-slate-400 truncate">
          {meta.join(' · ')}
          {directorsOf(movie).length ? <span className="text-slate-500"> · {directorsOf(movie).join(', ')}</span> : null}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-bold">
          {movie.imdbRating > 0 && (
            <span className="rounded bg-yellow-500/15 border border-yellow-500/30 px-1.5 py-0.5 text-yellow-300">
              IMDb {movie.imdbRating.toFixed(1)}
            </span>
          )}
          {!(movie.imdbRating > 0) && tmdbValue(movie) !== null && (
            <span className="rounded bg-brand-500/15 border border-brand-500/30 px-1.5 py-0.5 text-brand-300">
              TMDb {tmdbValue(movie).toFixed(1)}
            </span>
          )}
          {movie.letterboxdRating > 0 && (
            <span className="rounded bg-orange-500/15 border border-orange-500/30 px-1.5 py-0.5 text-orange-300">
              LB {movie.letterboxdRating.toFixed(2)}
            </span>
          )}
          {movie.criticRating > 0 && (
            <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-emerald-300">
              RT {movie.criticRating}%
            </span>
          )}
        </div>
      </div>

      {combined !== null && (
        <div className="flex flex-col items-center shrink-0 w-10 sm:w-12" title="Értékelés: az IMDb, a Letterboxd, a TMDb és a Rotten Tomatoes szavazatszámmal súlyozott átlaga, kevés szavazatnál a semleges 6.5 felé húzva (0–10)">
          <span className={`text-base font-extrabold leading-none ${scoreTone(combined).text}`}>{combined.toFixed(1)}</span>
          <span className="text-[9px] uppercase tracking-wide text-slate-500 mt-0.5">érték.</span>
        </div>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onTogglePlayed?.(movie.id);
        }}
        aria-label={movie.played ? 'Látva – kattintásra nem látott' : 'Nem látott – kattintásra látott'}
        aria-pressed={!!movie.played}
        title={movie.played ? 'Látva (kattints a visszavonáshoz)' : 'Megjelölés látottként'}
        className={`shrink-0 inline-flex items-center justify-center rounded-lg w-8 h-8 border transition active:scale-95 ${
          movie.played
            ? 'bg-violet-600 border-violet-400 text-white shadow-md shadow-violet-900/40'
            : 'bg-slate-900/90 border-slate-700 text-slate-500 hover:text-slate-300'
        }`}
      >
        <Eye className="w-4 h-4" />
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenAddList(movie);
        }}
        aria-label="Listához adás"
        className={`shrink-0 inline-flex items-center justify-center rounded-lg w-8 h-8 transition active:scale-95 ${
          isInAnyList
            ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white'
            : 'bg-slate-800 text-slate-200 border border-slate-700 hover:border-brand-400 hover:text-brand-300'
        }`}
      >
        {isInAnyList ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Plus className="w-4 h-4" />}
      </button>
    </div>
  );
}

export default React.memo(MovieListRow);
