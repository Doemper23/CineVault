import React, { useMemo, useState } from 'react';
import { Search, Check, RefreshCw } from 'lucide-react';
import { remoteSearchMovie, applyRemoteSearch, updateItemMetadata, setPosterFromUrl, uploadPoster } from '../services/jellyfinApi';

const FIELD =
  'w-full min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none';

const RELEASE_TOKENS =
  /\b(s\d{1,2}(?:e\d{1,3})?|2160p|1080p|720p|480p|4k|uhd|hdr|dv|bluray|blu-ray|bdrip|brrip|web-?dl|webrip|hdtv|dvdrip|remux|x26[45]|h\.?26[45]|hevc|avc|aac|ac3|dts|truehd|atmos|ddp?\d?\.?\d?|\d\.\d|extended|unrated|remastered|proper|repack)\b/i;

// Fájlnévszerű címből keresési javaslat: pontok/aláhúzások ki, a kiadási jelölések és az év utáni rész le.
export function guessFromName(name, fallbackYear) {
  const raw = String(name || '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  const yearMatch = raw.match(/\b(19[0-9]{2}|20[0-9]{2})\b/);
  let title = raw;
  if (yearMatch) title = raw.slice(0, yearMatch.index);
  const cut = title.search(RELEASE_TOKENS);
  if (cut > 0) title = title.slice(0, cut);
  title = title.replace(/[-–(\[]+\s*$/, '').trim() || raw;
  return { title, year: yearMatch ? Number(yearMatch[1]) : fallbackYear || '' };
}

const looksLikeFileName = (name) => /[._]/.test(name) && RELEASE_TOKENS.test(String(name).replace(/[._]+/g, ' '));

export default function IdentifyPanel({ movies, connection, onReload, showToast }) {
  const [includeSparse, setIncludeSparse] = useState(false);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({}); // itemId -> { title, year, results, busy, error, done }

  const candidates = useMemo(() => {
    const unidentified = movies.filter((m) => !m.tmdbId || looksLikeFileName(m.name));
    const sparse = movies.filter((m) => m.detailsLoaded && m.tmdbId && !looksLikeFileName(m.name) && (!m.hasOverview || m.genres.length === 0));
    return { unidentified, sparse };
  }, [movies]);

  const list = includeSparse ? [...candidates.unidentified, ...candidates.sparse] : candidates.unidentified;

  const patch = (id, p) => setState((prev) => ({ ...prev, [id]: { ...prev[id], ...p } }));

  const getForm = (m) => {
    const st = state[m.id] || {};
    const guess = guessFromName(m.name, m.year);
    return { title: st.title ?? guess.title, year: st.year ?? guess.year };
  };

  const search = async (m) => {
    const form = getForm(m);
    const q = String(form.title).trim();
    const byTmdb = /^\d+$/.test(q) ? q : null;
    const byImdb = /^tt\d+$/i.test(q) ? q : null;
    patch(m.id, { busy: true, error: '', results: null });
    try {
      const results = await remoteSearchMovie({
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        itemId: m.id,
        name: byTmdb || byImdb ? '' : q,
        year: form.year ? Number(form.year) : null,
        tmdbId: byTmdb,
        imdbId: byImdb,
      });
      patch(m.id, { busy: false, results: results.slice(0, 8) });
    } catch (err) {
      patch(m.id, { busy: false, error: err.message });
    }
  };

  const apply = async (m, result) => {
    patch(m.id, { busy: true, error: '' });
    try {
      await applyRemoteSearch({ baseUrl: connection.baseUrl, accessToken: connection.accessToken, itemId: m.id, result });
      patch(m.id, { busy: false, done: `${result.Name}${result.ProductionYear ? ` (${result.ProductionYear})` : ''}`, results: null });
      showToast(`Azonosítva: ${result.Name}. A Jellyfin a háttérben tölti le a plakátot és az adatokat.`);
    } catch (err) {
      patch(m.id, { busy: false, error: err.message });
    }
  };

  const saveManual = async (m) => {
    const man = (state[m.id] || {}).manual || {};
    patch(m.id, { busy: true, error: '' });
    try {
      await updateItemMetadata({
        baseUrl: connection.baseUrl,
        accessToken: connection.accessToken,
        userId: connection.userId,
        itemId: m.id,
        fields: {
          name: String(man.name || '').trim(),
          year: man.year,
          overview: String(man.overview || '').trim() || undefined,
          genres: String(man.genres || '').split(',').map((g) => g.trim()).filter(Boolean),
          tags: String(man.tags || '').split(',').map((g) => g.trim()).filter(Boolean),
        },
      });
      if (man.file) {
        await uploadPoster({ baseUrl: connection.baseUrl, accessToken: connection.accessToken, itemId: m.id, file: man.file });
      } else if (String(man.posterUrl || '').trim()) {
        await setPosterFromUrl({
          baseUrl: connection.baseUrl,
          accessToken: connection.accessToken,
          itemId: m.id,
          imageUrl: man.posterUrl.trim(),
        });
      }
      patch(m.id, { busy: false, done: `${man.name || m.name} (kézi adatok)`, results: null, manual: null });
      showToast('Kézi adatok elmentve a Jellyfinbe, zárolva a felülírás ellen.');
    } catch (err) {
      patch(m.id, { busy: false, error: err.message });
    }
  };

  const setManual = (m, p) =>
    setState((prev) => {
      const cur = prev[m.id] || {};
      const guess = guessFromName(m.name, m.year);
      const base = cur.manual || { name: guess.title, year: guess.year, overview: '', genres: '', tags: '', posterUrl: '', file: null };
      return { ...prev, [m.id]: { ...cur, manual: { ...base, ...p } } };
    });

  const doneCount = Object.values(state).filter((s) => s.done).length;

  return (
    <section className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-white">Azonosítatlan filmek</h2>
          <p className="text-xs text-slate-400">
            {candidates.unidentified.length} film nincs azonosítva, {candidates.sparse.length} filmnél hiányos a leírás vagy a
            műfaj. A javítás a Jellyfinbe íródik, így minden lejátszóban látszik.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold px-3.5 py-2 text-xs transition"
        >
          {open ? 'Bezárás' : 'Megnyitás'}
        </button>
      </div>

      {open && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300">
              <input
                id="identify-include-sparse"
                type="checkbox"
                checked={includeSparse}
                onChange={(e) => setIncludeSparse(e.target.checked)}
              />
              Hiányos metaadatú filmek is
            </label>
            {doneCount > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await onReload();
                  setState({});
                  showToast('Könyvtár újratöltve.');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 text-slate-200 px-3 py-1.5 text-xs hover:border-slate-500 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Könyvtár újratöltése ({doneCount} javítva)
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Tipp: a keresőmezőbe TMDB-azonosítót (pl. 12345) vagy IMDb-azonosítót (pl. tt0123456) is írhatsz.
          </p>

          {list.length === 0 && <p className="text-xs text-emerald-300">Nincs azonosításra váró film.</p>}

          <ul className="space-y-3">
            {list.map((m) => {
              const st = state[m.id] || {};
              const form = getForm(m);
              return (
                <li key={m.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2 min-w-0">
                  <div className="text-xs text-slate-300 break-all">
                    <span className="font-semibold text-white">{m.name}</span>
                    {m.year ? ` · ${m.year}` : ''}
                    {!m.tmdbId ? ' · nincs TMDB-azonosító' : ''}
                    {m.tmdbId && !m.hasOverview ? ' · nincs leírás' : ''}
                  </div>
                  {st.done ? (
                    <p className="text-xs text-emerald-300">
                      <Check className="inline w-3.5 h-3.5 mr-1" />
                      Azonosítva: {st.done}
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id={`identify-title-${m.id}`}
                          type="text"
                          value={form.title}
                          onChange={(e) => patch(m.id, { title: e.target.value })}
                          onKeyDown={(e) => e.key === 'Enter' && search(m)}
                          className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
                        />
                        <input
                          id={`identify-year-${m.id}`}
                          type="number"
                          value={form.year}
                          placeholder="Év"
                          onChange={(e) => patch(m.id, { year: e.target.value })}
                          className="w-24 rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={st.busy}
                          onClick={() => search(m)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-500 to-violet-600 hover:from-blue-400 hover:to-violet-500 disabled:opacity-40 text-white font-bold px-3 py-1.5 text-xs transition"
                        >
                          <Search className="w-3.5 h-3.5" />
                          {st.busy ? 'Keresés…' : 'Keresés'}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => (st.manual ? patch(m.id, { manual: null }) : setManual(m, {}))}
                        className="text-[11px] text-brand-300 hover:text-brand-200 underline"
                      >
                        {st.manual ? 'Kézi kitöltés bezárása' : 'Nincs jó találat? Kézi kitöltés'}
                      </button>
                      {st.manual && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input id={`man-name-${m.id}`} className={FIELD} placeholder="Cím" value={st.manual.name} onChange={(e) => setManual(m, { name: e.target.value })} />
                          <input id={`man-year-${m.id}`} className={FIELD} placeholder="Év" type="number" value={st.manual.year} onChange={(e) => setManual(m, { year: e.target.value })} />
                          <input id={`man-genres-${m.id}`} className={FIELD} placeholder="Műfajok vesszővel (pl. Music, Documentary)" value={st.manual.genres} onChange={(e) => setManual(m, { genres: e.target.value })} />
                          <input id={`man-tags-${m.id}`} className={FIELD} placeholder="Címkék vesszővel (pl. koncertfilm, metal)" value={st.manual.tags} onChange={(e) => setManual(m, { tags: e.target.value })} />
                          <textarea id={`man-overview-${m.id}`} className={`${FIELD} sm:col-span-2`} rows={3} placeholder="Leírás" value={st.manual.overview} onChange={(e) => setManual(m, { overview: e.target.value })} />
                          <input id={`man-poster-${m.id}`} className={FIELD} placeholder="Plakát képlinkje (https://…jpg)" value={st.manual.posterUrl} onChange={(e) => setManual(m, { posterUrl: e.target.value })} />
                          <input id={`man-file-${m.id}`} type="file" accept="image/*" className="text-[11px] text-slate-300" onChange={(e) => setManual(m, { file: e.target.files?.[0] || null })} />
                          <button
                            type="button"
                            disabled={st.busy}
                            onClick={() => saveManual(m)}
                            className="sm:col-span-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold px-3 py-1.5 text-xs transition"
                          >
                            {st.busy ? 'Mentés…' : 'Mentés a Jellyfinbe'}
                          </button>
                        </div>
                      )}
                      {st.error && <p className="text-xs text-rose-400">{st.error}</p>}
                      {st.results && st.results.length === 0 && (
                        <p className="text-xs text-slate-400">
                          Nincs találat. Próbáld az eredeti (angol) címmel, év nélkül, vagy TMDB/IMDb-azonosítóval.
                        </p>
                      )}
                      {st.results && st.results.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {st.results.map((r, idx) => (
                            <button
                              key={`${r.SearchProviderName}-${idx}`}
                              type="button"
                              disabled={st.busy}
                              onClick={() => apply(m, r)}
                              className="text-left rounded-lg border border-slate-700 hover:border-brand-500 bg-slate-900 p-2 transition min-w-0"
                            >
                              {r.ImageUrl ? (
                                <img
                                  src={r.ImageUrl}
                                  alt=""
                                  loading="lazy"
                                  className="w-full aspect-[2/3] object-cover rounded mb-1.5 bg-slate-800"
                                />
                              ) : (
                                <div className="w-full aspect-[2/3] rounded mb-1.5 bg-slate-800" />
                              )}
                              <div className="text-[11px] font-semibold text-white leading-tight">{r.Name}</div>
                              <div className="text-[10px] text-slate-400">
                                {r.ProductionYear || 'év ?'} · {r.SearchProviderName}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
