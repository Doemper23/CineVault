import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Egy kis plakát a sávban; képhiba vagy hiányzó plakát esetén színátmenetes cím.
function CarouselPoster({ movie, onSelectMovie }) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => onSelectMovie(movie)}
      title={`${movie.name}${movie.year ? ` (${movie.year})` : ''}`}
      className="snap-start shrink-0 w-24 sm:w-28 text-left group"
    >
      <div
        className="relative aspect-[2/3] rounded-lg overflow-hidden border border-slate-800 group-hover:border-brand-500/50 transition-colors flex items-center justify-center text-center p-1"
        style={{ background: `linear-gradient(135deg, ${movie.palette?.[0] || '#1e293b'}, #020617)` }}
      >
        {movie.posterUrl && !failed ? (
          <img
            src={movie.posterUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <span className="text-[10px] font-bold text-slate-200 leading-tight [overflow-wrap:anywhere] line-clamp-5">{movie.name}</span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-slate-300 truncate group-hover:text-brand-300">{movie.name}</p>
      <p className="text-[10px] text-slate-500">{movie.year || ''}</p>
    </button>
  );
}

// A „Listáim” oldal egy sora: a lista neve (kattintásra megnyílik a csempés nézet) és alatta
// egy vízszintesen húzható sáv a rajta lévő filmekkel.
function ListRow({ list, movieById, onOpen, onSelectMovie }) {
  const scroller = useRef(null);
  const items = list.movieIds.map((id) => movieById.get(id)).filter(Boolean);

  const scrollBy = (dir) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };

  return (
    <section className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3.5">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <button
          type="button"
          onClick={() => onOpen(list.id)}
          title="Megnyitás csempés nézetben"
          className="min-w-0 flex items-baseline gap-2 text-left group"
        >
          <h3 className="text-base font-bold text-white truncate group-hover:text-brand-300 transition-colors">{list.name}</h3>
          <span className="shrink-0 text-xs text-slate-500">{list.movieIds.length} film</span>
          <ChevronRight className="w-4 h-4 shrink-0 self-center text-slate-500 group-hover:text-brand-300" />
        </button>
        {items.length > 3 && (
          <div className="hidden md:flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => scrollBy(-1)}
              aria-label="Balra"
              className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1 text-slate-300"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollBy(1)}
              aria-label="Jobbra"
              className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1 text-slate-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-500 py-3">
          {list.movieIds.length ? 'A lista filmjei még töltődnek, vagy nincsenek a könyvtárban.' : 'Ez a lista még üres.'}
        </p>
      ) : (
        <div
          ref={scroller}
          className="flex gap-2.5 overflow-x-auto snap-x snap-proximity no-scrollbar pb-1 -mx-1 px-1 overscroll-x-contain"
        >
          {items.map((movie) => (
            <CarouselPoster key={movie.id} movie={movie} onSelectMovie={onSelectMovie} />
          ))}
        </div>
      )}
    </section>
  );
}

export default React.memo(ListRow);
