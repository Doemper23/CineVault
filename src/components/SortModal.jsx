import React from 'react';
import { ArrowUp, ArrowDown, RotateCcw, X, Shuffle } from 'lucide-react';
import { JELLYFIN_SORT_OPTIONS } from '../data/demoLibrary';

export default function SortModal({
  isOpen,
  onClose,
  sortBy,
  sortOrder,
  onSelectSort,
  onResetSort,
}) {
  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-white tracking-tight">Rendezési sorrend</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetSort}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 text-xs font-medium transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Visszaállítás
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
          {JELLYFIN_SORT_OPTIONS.map((option) => {
            const isActive = sortBy === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onSelectSort(option.id)}
                className={`w-full flex items-center justify-between rounded-full px-5 py-2.5 text-sm font-semibold transition ${
                  isActive
                    ? 'bg-slate-100 text-slate-950 shadow-md'
                    : 'bg-slate-800/75 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <span>{option.label}</span>
                {isActive && (
                  <span className="inline-flex items-center">
                    {option.id === 'Random' ? (
                      <Shuffle className="w-4 h-4 text-amber-600" />
                    ) : sortOrder === 'asc' ? (
                      <ArrowUp className="w-4 h-4 text-amber-600 stroke-[2.5]" />
                    ) : (
                      <ArrowDown className="w-4 h-4 text-amber-600 stroke-[2.5]" />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
