import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, RotateCcw, X, Shuffle } from 'lucide-react';
import { JELLYFIN_SORT_OPTIONS } from '../data/demoLibrary';

// A választás csak az „OK” gombbal lép érvénybe; a háttérre vagy az X-re kattintás elveti.
export default function SortModal({ isOpen, onClose, sortBy, sortOrder, onApply }) {
  const [draftBy, setDraftBy] = useState(sortBy);
  const [draftOrder, setDraftOrder] = useState(sortOrder);

  useEffect(() => {
    if (isOpen) {
      setDraftBy(sortBy);
      setDraftOrder(sortOrder);
    }
  }, [isOpen, sortBy, sortOrder]);

  if (!isOpen) return null;

  const select = (optionId) => {
    if (optionId === draftBy) {
      if (optionId !== 'Random') setDraftOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    const def = JELLYFIN_SORT_OPTIONS.find((o) => o.id === optionId);
    setDraftBy(optionId);
    setDraftOrder(def?.defaultDir || 'asc');
  };

  const apply = () => {
    onApply(draftBy, draftOrder);
    onClose();
  };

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
              onClick={() => {
                setDraftBy('SortName');
                setDraftOrder('asc');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 text-xs font-medium transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Visszaállítás
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Bezárás mentés nélkül"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          {JELLYFIN_SORT_OPTIONS.map((option) => {
            const isActive = draftBy === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => select(option.id)}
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
                      <Shuffle className="w-4 h-4 text-brand-600" />
                    ) : draftOrder === 'asc' ? (
                      <ArrowUp className="w-4 h-4 text-brand-600 stroke-[2.5]" />
                    ) : (
                      <ArrowDown className="w-4 h-4 text-brand-600 stroke-[2.5]" />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={apply}
          className="mt-4 w-full rounded-xl bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 text-white font-bold px-4 py-2.5 text-sm transition"
        >
          OK
        </button>
      </div>
    </div>
  );
}
