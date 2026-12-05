import React, { useState } from 'react';
import { X, Star, Globe, Tag, Plus, Check, Eye, ExternalLink } from 'lucide-react';
import { directorsOf } from '../services/jellyfinApi';
import { combinedScore, tmdbValue } from '../services/ratings';

const formatVotes = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}e szavazat` : `${n} szavazat`);

const ACTORS_SHOWN = 8;

// Kattintható névsor: a névre kattintva a Könyvtár erre a személyre szűr.
function PeopleRow({ label, role, names, onSelectPerson, limit }) {
  const [expanded, setExpanded] = useState(false);
  if (!names?.length) return null;
  const shown = limit && !expanded ? names.slice(0, limit) : names;
  const hidden = names.length - shown.length;
  return (
    <div>
      <span className="text-slate-500 block mb-1">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => onSelectPerson?.(name, role)}
            title={`${name} filmjei a könyvtárban`}
            className="rounded-md bg-slate-800 hover:bg-violet-500/25 border border-slate-700 hover:border-violet-500/50 px-2 py-0.5 text-slate-200 hover:text-white transition"
          >
            {name}
          </button>
        ))}
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="px-1.5 py-0.5 text-brand-400 hover:underline"
          >
            +{hidden} további
          </button>
        )}
      </div>
    </div>
  );
}

export default function MovieDetailModal({
  movie,
  onClose,
  isInAnyList,
  onOpenAddList,
  onTogglePlayed,
  onSelectPerson,
  jellyfinUrl,
}) {
  if (!movie) return null;
  const directors = directorsOf(movie);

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
          {movie.imdbRating > 0 && (
            <a
              href={movie.imdbKey ? `https://www.imdb.com/title/${movie.imdbKey}/` : undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-yellow-500/15 border border-yellow-500/30 px-3 py-1.5 text-xs font-bold text-yellow-300 hover:bg-yellow-500/25"
            >
              IMDb: {movie.imdbRating.toFixed(1)}
              {movie.imdbVotes > 0 && <span className="font-normal text-yellow-300/70">({formatVotes(movie.imdbVotes)})</span>}
            </a>
          )}
          {tmdbValue(movie) !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500/15 border border-brand-500/30 px-3 py-1.5 text-xs font-bold text-brand-300">
              <Star className="w-3.5 h-3.5 fill-brand-400 text-brand-400" />
              TMDb: {tmdbValue(movie).toFixed(1)}
              {movie.tmdbVotes > 0 && <span className="font-normal text-brand-300/70">({formatVotes(movie.tmdbVotes)})</span>}
            </span>
          )}
          {movie.letterboxdRating > 0 && (
            <a
              href={movie.letterboxdSlug ? `https://letterboxd.com/film/${movie.letterboxdSlug}/` : undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500/15 border border-orange-500/30 px-3 py-1.5 text-xs font-bold text-orange-300 hover:bg-orange-500/25"
            >
              Letterboxd: {movie.letterboxdRating.toFixed(2)}
              {movie.letterboxdVotes > 0 && (
                <span className="font-normal text-orange-300/70">({formatVotes(movie.letterboxdVotes)})</span>
              )}
            </a>
          )}
          {movie.criticRating > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-bold text-emerald-300">
              Rotten Tomatoes: {movie.criticRating}%
            </span>
          )}
          {combinedScore(movie) !== null && (
            <span
              title="Értékelés: az IMDb, a Letterboxd, a TMDb és a Rotten Tomatoes szavazatszámmal súlyozott átlaga, kevés szavazatnál a semleges 6.5 felé húzva (0–10)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-100"
            >
              Értékelés: {combinedScore(movie).toFixed(1)}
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
          {directors.length > 0 ? (
            <PeopleRow label="Rendező" role="Rendező" names={directors} onSelectPerson={onSelectPerson} />
          ) : (
            <div>
              <span className="text-slate-500 block mb-0.5">Rendező</span>
              <span className="text-slate-400">{movie.detailsLoaded === false ? 'Betöltés…' : 'Ismeretlen rendező'}</span>
            </div>
          )}
          <PeopleRow label="Írók" role="Író" names={movie.writers} onSelectPerson={onSelectPerson} />
          <PeopleRow label="Operatőr" role="Operatőr" names={movie.cinematographers} onSelectPerson={onSelectPerson} />
          <PeopleRow
            key={movie.id}
            label="Szereplők"
            role="Színész"
            names={movie.actors}
            onSelectPerson={onSelectPerson}
            limit={ACTORS_SHOWN}
          />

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
