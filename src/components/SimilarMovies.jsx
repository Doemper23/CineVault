import React, { useMemo } from 'react';
import { combinedScore, scoreTone } from '../services/ratings';

const overlap = (a = [], b = []) => {
  if (!a.length || !b.length) return 0;
  const set = new Set(b);
  return a.filter((x) => set.has(x)).length;
};

// „Hasonló a könyvtáradból”: közös rendező, operatőr, műfaj és színészek alapján, külső ajánló nélkül.
export function similarTo(movie, movies, limit = 10) {
  const genres = movie.genres || [];
  const out = [];
  for (const m of movies) {
    if (m.id === movie.id) continue;
    const dir = overlap(movie.directors, m.directors);
    const cin = overlap(movie.cinematographers, m.cinematographers);
    const act = Math.min(3, overlap(movie.actors?.slice(0, 8), m.actors?.slice(0, 8)));
    const union = new Set([...genres, ...(m.genres || [])]).size || 1;
    const gen = overlap(genres, m.genres) / union;
    let score = dir * 4 + cin * 2 + act * 0.7 + gen * 3;
    if (movie.year && m.year && Math.abs(movie.year - m.year) <= 7) score += 0.5;
    if (dir || cin || act || gen >= 0.5) out.push({ movie: m, score });
  }
  return out.filter((x) => x.score >= 2.5).sort((a, b) => b.score - a.score).slice(0, limit);
}

export default function SimilarMovies({ movie, movies, onSelect }) {
  const items = useMemo(() => similarTo(movie, movies), [movie, movies]);
  if (!items.length) return null;
  return (
    <div className="border-t border-slate-800 pt-3">
      <span className="text-slate-500 block mb-2">Hasonló a könyvtáradból</span>
      <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1 overscroll-x-contain">
        {items.map(({ movie: m }) => {
          const score = combinedScore(m);
          return (
            <button key={m.id} type="button" onClick={() => onSelect(m)} className="shrink-0 w-20 text-left group" title={m.name}>
              <div
                className="relative aspect-[2/3] rounded-lg overflow-hidden border border-slate-800 group-hover:border-brand-500/50 flex items-center justify-center text-center p-1"
                style={{ background: `linear-gradient(135deg, ${m.palette?.[0] || '#1e293b'}, #020617)` }}
              >
                {m.posterUrl ? (
                  <img src={m.posterUrl} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  <span className="text-[10px] font-bold text-slate-200 leading-tight line-clamp-4">{m.name}</span>
                )}
                {score !== null && (
                  <span className={`absolute top-1 left-1 rounded bg-slate-950/90 px-1 text-[10px] font-bold ${scoreTone(score).text}`}>
                    {score.toFixed(1)}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[10px] text-slate-300 truncate group-hover:text-brand-300">{m.name}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
