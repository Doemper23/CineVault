import React, { useState } from 'react';
import { Plus, Check, Star, Eye } from 'lucide-react';
import { combinedScore, scoreTone } from '../services/ratings';

function MoviePosterCard({
  movie,
  isInAnyList,
  onOpenAddList,
  onSelectMovie,
  badgeText,
  onTogglePlayed,
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const score = combinedScore(movie);
  const [c1, c2, c3] = movie.palette || ['#1e293b', '#f59e0b', '#fef3c7'];

  return (
    <div className="group relative flex flex-col rounded-xl bg-slate-900/80 border border-slate-800/90 overflow-hidden shadow-lg hover:border-brand-500/50 transition-colors duration-200">
      <div
        onClick={() => onSelectMovie(movie)}
        className="relative aspect-[2/3] w-full cursor-pointer overflow-hidden bg-slate-950"
      >
        {movie.posterUrl && !imgFailed ? (
          <img
            src={movie.posterUrl}
            alt={movie.name}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <svg
            viewBox="0 0 300 450"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient id={`grad-${movie.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={c1} />
                <stop offset="65%" stopColor="#090d16" />
                <stop offset="100%" stopColor={c2} stopOpacity="0.45" />
              </linearGradient>
              <radialGradient id={`glow-${movie.id}`} cx="50%" cy="32%" r="55%">
                <stop offset="0%" stopColor={c2} stopOpacity="0.42" />
                <stop offset="100%" stopColor="#020617" stopOpacity="0" />
              </radialGradient>
              <linearGradient id={`fade-${movie.id}`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#020617" stopOpacity="0" />
                <stop offset="100%" stopColor="#020617" stopOpacity="0.92" />
              </linearGradient>
            </defs>
            <rect width="300" height="450" fill={`url(#grad-${movie.id})`} />
            <rect width="300" height="450" fill={`url(#glow-${movie.id})`} />
            <rect
              x="14"
              y="14"
              width="272"
              height="422"
              rx="10"
              fill="none"
              stroke={c3}
              strokeOpacity="0.18"
              strokeWidth="1.5"
            />
            <circle cx="150" cy="155" r="74" fill="none" stroke={c2} strokeOpacity="0.32" strokeWidth="1.5" />
            <circle cx="150" cy="155" r="52" fill={c2} fillOpacity="0.12" />
            <text
              x="150"
              y="162"
              textAnchor="middle"
              fill={c3}
              fillOpacity="0.85"
              fontSize="24"
              fontWeight="800"
              letterSpacing="3"
            >
              {movie.year || 'FILM'}
            </text>
            <text
              x="150"
              y="52"
              textAnchor="middle"
              fill={c3}
              fillOpacity="0.6"
              fontSize="10"
              fontWeight="700"
              letterSpacing="2.5"
            >
              {(movie.countries?.[0] || 'JELLYFIN').toUpperCase()}
            </text>
            <rect x="0" y="245" width="300" height="205" fill={`url(#fade-${movie.id})`} />
            <foreignObject x="18" y="255" width="264" height="145">
              <div
                xmlns="http://www.w3.org/1999/xhtml"
                style={{
                  color: '#f8fafc',
                  fontFamily: 'Inter, sans-serif',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  height: '100%',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    fontSize: '18px',
                    fontWeight: 800,
                    lineHeight: 1.18,
                    letterSpacing: '-0.02em',
                    textShadow: '0 2px 10px rgba(0,0,0,0.85)',
                  }}
                >
                  {movie.name}
                </div>
                {movie.originalTitle && movie.originalTitle !== movie.name && (
                  <div
                    style={{
                      fontSize: '11px',
                      color: '#cbd5e1',
                      marginTop: '4px',
                      opacity: 0.85,
                    }}
                  >
                    {movie.originalTitle}
                  </div>
                )}
                <div
                  style={{
                    fontSize: '10px',
                    color: c3,
                    marginTop: '8px',
                    textTransform: 'uppercase',
                    letterSpacing: '0.12em',
                    opacity: 0.85,
                  }}
                >
                  {movie.director}
                </div>
              </div>
            </foreignObject>
          </svg>
        )}

        <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
          {score !== null ? (
            <span
              title="Értékelés: az IMDb, a Letterboxd, a TMDb és a Rotten Tomatoes szavazatszámmal súlyozott átlaga, kevés szavazatnál a semleges 6.5 felé húzva (0–10)"
              className={`inline-flex items-center gap-1 rounded-md bg-slate-950/90 px-2 py-0.5 text-xs font-bold border ${scoreTone(score).text} ${scoreTone(score).border}`}
            >
              <Star className="w-3 h-3 fill-current" />
              {score.toFixed(1)}
            </span>
          ) : (
            <span />
          )}

        </div>

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent p-2.5 pt-8 flex items-end justify-end gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePlayed?.(movie.id);
            }}
            aria-label={movie.played ? 'Látva – kattintásra nem látott' : 'Nem látott – kattintásra látott'}
            aria-pressed={!!movie.played}
            title={movie.played ? 'Látva (kattints a visszavonáshoz)' : 'Megjelölés látottként'}
            className={`inline-flex items-center justify-center rounded-lg w-[30px] h-[30px] border transition active:scale-95 ${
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
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold shadow-md transition active:scale-95 ${
              isInAnyList
                ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white hover:from-blue-400 hover:to-violet-500'
                : 'bg-slate-900/90 text-slate-100 border border-slate-700 hover:border-brand-400 hover:text-brand-300'
            }`}
          >
            {isInAnyList ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5" />}
            <span>Lista</span>
          </button>
        </div>
      </div>

      <div
        onClick={() => onSelectMovie(movie)}
        className="flex flex-col gap-0.5 p-2.5 cursor-pointer bg-slate-900/95"
      >
        <h3 className="text-xs sm:text-sm font-semibold text-slate-100 truncate group-hover:text-brand-400 transition-colors">
          {movie.name}
        </h3>
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>{movie.year}</span>
          <span>{movie.runtimeMinutes ? `${movie.runtimeMinutes} perc` : movie.genres?.[0] || ''}</span>
        </div>
        {badgeText && (
          <div className="mt-1 rounded bg-indigo-500/15 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] text-indigo-300 truncate">
            {badgeText}
          </div>
        )}
      </div>
    </div>
  );
}

// Memo: a lista frissülésekor (pl. háttérben érkező adatok) csak a ténylegesen változott kártyák rajzolódnak újra.
export default React.memo(MoviePosterCard);
