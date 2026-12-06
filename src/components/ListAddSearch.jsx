import React, { useMemo, useState } from 'react';
import { Search, Plus, Check } from 'lucide-react';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// Film hozzáadása a megnyitott listához: gépelésre találatok a könyvtárból (cím, eredeti cím, év, rendező), kattintásra hozzáadja.
export default function ListAddSearch({ movies, inListIds, onAdd }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const out = [];
    for (const m of movies) {
      const hay = norm(`${m.name} ${m.originalTitle || ''} ${m.year || ''} ${(m.directors || []).join(' ')}`);
      if (terms.every((t) => hay.includes(t))) {
        out.push(m);
        if (out.length >= 30) break;
      }
    }
    return out;
  }, [q, movies]);
  const inList = useMemo(() => new Set(inListIds), [inListIds]);

  return (
    <div className="mb-4">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Film hozzáadása a listához – kezdj el gépelni…"
          className="w-full rounded-xl bg-slate-900 border border-slate-800 focus:border-brand-500 outline-none pl-9 pr-3 py-2 text-sm text-slate-100"
        />
      </div>
      {q.trim() && (
        <div className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/90 divide-y divide-slate-800">
          {results.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">Nincs találat a könyvtárban.</p>
          ) : (
            results.map((m) => {
              const added = inList.has(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={added}
                  onClick={() => onAdd(m.id)}
                  className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-slate-800/70 disabled:opacity-60 disabled:hover:bg-transparent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-slate-100 truncate">{m.name}</span>
                    <span className="block text-[11px] text-slate-500 truncate">
                      {[m.year, m.originalTitle && m.originalTitle !== m.name ? m.originalTitle : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {added ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 shrink-0">
                      <Check className="w-4 h-4" /> a listán
                    </span>
                  ) : (
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-600 text-white shrink-0">
                      <Plus className="w-4 h-4" />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
