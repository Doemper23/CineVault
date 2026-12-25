import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const FIRST_YEAR = 2000;

// Kattintható évszám: évrácsot nyit, a még el nem készült évek szürkék.
export default function YearPicker({ years, year, onChange }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!year) return null;
  const last = Math.max(...years);
  const all = Array.from({ length: last - Math.min(FIRST_YEAR, ...years) + 1 }, (_, i) => last - i);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Év: ${year}, másik év választása`}
        className="inline-flex items-center gap-1 rounded-lg px-1.5 py-2 text-lg font-bold text-brand-300 hover:text-white"
      >
        {year} <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-30 w-64 max-h-80 overflow-y-auto grid grid-cols-4 gap-1 rounded-2xl bg-slate-900 border border-slate-700 p-2 shadow-2xl">
            {all.map((y) => (
              <button
                key={y}
                type="button"
                disabled={!years.includes(y)}
                aria-current={y === year || undefined}
                onClick={() => {
                  onChange(y);
                  setOpen(false);
                }}
                className={`rounded-lg py-2.5 text-sm font-semibold ${
                  y === year ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white' : 'text-slate-200 hover:bg-slate-800 disabled:text-slate-600 disabled:hover:bg-transparent'
                }`}
              >
                {y}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
