import React, { useState } from 'react';
import { X, Bookmark, FolderHeart, Plus, Check } from 'lucide-react';

export default function AddToListModal({
  movie,
  onClose,
  watchlist,
  onToggleWatchlist,
  customLists,
  onToggleMovieInList,
  onCreateListWithMovie,
}) {
  const [newListName, setNewListName] = useState('');

  if (!movie) return null;

  const isInWatchlist = watchlist.some((w) => w.movieId === movie.id);

  const handleCreate = (e) => {
    e.preventDefault();
    const trimmed = newListName.trim();
    if (!trimmed) return;
    onCreateListWithMovie(trimmed, movie.id);
    setNewListName('');
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <p className="text-xs font-medium text-brand-400 uppercase tracking-wider">Hozzáadás listához</p>
            <h3 className="text-base font-bold text-white mt-0.5">
              {movie.name} <span className="text-slate-400 font-normal">({movie.year})</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-1 mb-4">
          <button
            type="button"
            onClick={() => onToggleWatchlist(movie.id)}
            className={`w-full flex items-center justify-between rounded-xl px-3.5 py-3 border text-left transition ${
              isInWatchlist
                ? 'bg-brand-500/15 border-brand-500/50 text-brand-200'
                : 'bg-slate-950/70 border-slate-800 text-slate-200 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Bookmark className={`w-4 h-4 ${isInWatchlist ? 'fill-brand-400 text-brand-400' : 'text-slate-400'}`} />
              <div>
                <div className="text-sm font-semibold">Watchlist</div>
                <div className="text-[11px] text-slate-400">Megnézendő filmek várólistája</div>
              </div>
            </div>
            <div
              className={`w-5 h-5 rounded-md flex items-center justify-center ${
                isInWatchlist ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white' : 'border border-slate-600'
              }`}
            >
              {isInWatchlist && <Check className="w-3.5 h-3.5 stroke-[3]" />}
            </div>
          </button>

          {customLists.map((list) => {
            const included = list.movieIds.includes(movie.id);
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => onToggleMovieInList(list.id, movie.id)}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 border text-left transition ${
                  included
                    ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200'
                    : 'bg-slate-950/70 border-slate-800 text-slate-200 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FolderHeart className={`w-4 h-4 shrink-0 ${included ? 'text-indigo-400' : 'text-slate-400'}`} />
                  <div className="truncate">
                    <div className="text-sm font-medium truncate">{list.name}</div>
                    <div className="text-[11px] text-slate-400">{list.movieIds.length} film</div>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                    included ? 'bg-indigo-500 text-white' : 'border border-slate-600'
                  }`}
                >
                  {included && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCreate} className="flex items-center gap-2 pt-3 border-t border-slate-800">
          <input
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="Új lista neve..."
            className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-brand-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newListName.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 disabled:opacity-40 text-white font-semibold px-3.5 py-2 text-sm transition"
          >
            <Plus className="w-4 h-4" />
            Létrehoz
          </button>
        </form>
      </div>
    </div>
  );
}
