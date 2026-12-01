import React from 'react';
import { X, Star, Globe, Tag, Plus, Check, Eye, ExternalLink } from 'lucide-react';

export default function MovieDetailModal({
  movie,
  onClose,
  isInAnyList,
  onOpenAddList,
  onTogglePlayed,
  jellyfinUrl,
}) {
  if (!movie) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
              <span>{movie.year}</span>
              <span>•</span>
              <span>{movie.runtimeMinutes} perc</span>
              {movie.officialRating && (
                <>
                  <span>•</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 font-medium">
                    {movie.officialRating}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-xl font-bold text-white">{movie.name}</h2>
            {movie.originalTitle && movie.originalTitle !== movie.name && (
              <p className="text-sm text-slate-400 italic">{movie.originalTitle}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 my-4">
          {movie.communityRating > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500/15 border border-brand-500/30 px-3 py-1.5 text-xs font-bold text-brand-300">
              <Star className="w-3.5 h-3.5 fill-brand-400 text-brand-400" />
              IMDb: {movie.communityRating.toFixed(1)}
            </span>
          )}
          {movie.criticRating > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-bold text-emerald-300">
              Kritikusok: {movie.criticRating}%
            </span>
          )}

          {jellyfinUrl && (
            <a
              href={jellyfinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-violet-500 hover:bg-violet-400 text-white transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Megnézem Jellyfinben
            </a>
          )}

          <button
            type="button"
            onClick={() => onTogglePlayed(movie.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
              movie.played
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {movie.played ? 'Látva' : 'Megjelölés látottként'}
          </button>

          <button
            type="button"
            onClick={() => onOpenAddList(movie)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isInAnyList
                ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
            }`}
          >
            {isInAnyList ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            + Lista
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed mb-5">{movie.overview}</p>

        <div className="space-y-3 text-xs border-t border-slate-800 pt-4">
          <div>
            <span className="text-slate-500 block mb-0.5">Rendező</span>
            <span className="text-slate-200 font-medium">{movie.director}</span>
          </div>

          {movie.actors?.length > 0 && (
            <div>
              <span className="text-slate-500 block mb-0.5">Szereplők</span>
              <span className="text-slate-200">{movie.actors.join(', ')}</span>
            </div>
          )}

          {movie.countries?.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              {movie.countries.map((c) => (
                <span key={c} className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                  {c}
                </span>
              ))}
            </div>
          )}

          {movie.tags?.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <Tag className="w-3.5 h-3.5 text-brand-400" />
              {movie.tags.map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-brand-500/10 border border-brand-500/25 px-2.5 py-0.5 text-brand-300"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
