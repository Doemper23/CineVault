import { FitIcon } from './FitBadge';
import { adviseDuplicates, setupFit } from '../services/setupFit';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, RefreshCw, Copy, AlertTriangle, HardDrive, Trash2 } from 'lucide-react';
import { codecGroup, formatBitrate, formatSize, REPLACE_RULES } from '../services/techSpecs';

const RENDER_CHUNK = 80;

const RES_FILTERS = ['Mind', '4K', '1080p', '720p', 'SD'];
const RANGE_FILTERS = ['Mind', 'HDR', 'SDR'];
const CODEC_FILTERS = ['Mind', 'HEVC', 'H.264', 'AV1', 'Elavult', 'Egyéb'];
const AUDIO_FILTERS = ['Mind', 'Veszteségmentes', 'Atmos / DTS:X', 'Csak veszteséges'];
const SORTS = [
  { id: 'name', label: 'Név' },
  { id: 'quality', label: 'Minőség (rosszabb elöl)' },
  { id: 'size', label: 'Méret (nagyobb elöl)' },
  { id: 'bitrate', label: 'Bitráta (alacsonyabb elöl)' },
];

function Chips({ label, options, value, onChange }) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
      <span className="text-[11px] text-slate-500 shrink-0 w-16">{label}</span>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
            value === o
              ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white'
              : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700'
          }`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

function Tag({ children, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-800 border-slate-700 text-slate-200',
    sky: 'bg-sky-500/15 border-sky-500/30 text-sky-300',
    violet: 'bg-violet-500/15 border-violet-500/30 text-violet-300',
    emerald: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
  };
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${tones[tone]}`}>{children}</span>;
}

const sourceTags = (src) => {
  const r = src.raw;
  return [
    r.resKey && { text: src.video?.pixels ? `${r.resKey} · ${src.video.pixels}` : r.resKey, tone: 'sky' },
    r.hdr && { text: src.video.range, tone: 'violet' },
    src.video?.codec && { text: src.video.codec },
    (r.videoBps || r.totalBps) > 0 && { text: formatBitrate(r.videoBps || r.totalBps) },
    src.bestAudio && {
      text: `${src.bestAudio.format} ${src.bestAudio.channels || ''}`.trim(),
      tone: src.bestAudio.lossless ? 'emerald' : 'slate',
    },
    src.container && { text: src.container },
    src.size && { text: src.size },
  ].filter(Boolean);
};

const VERDICT = {
  keep: { label: 'Ezt tartsd meg', className: 'text-emerald-300', box: 'border-emerald-500/40' },
  delete: { label: 'Törölhető', className: 'text-red-300', box: 'border-red-500/30' },
  check: { label: 'Törlés előtt nézd meg', className: 'text-amber-300', box: 'border-amber-500/30' },
};

function DeleteButton({ movie, onDelete, className = '' }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onDelete(movie);
      }}
      aria-label={`Törlés: ${movie.name}`}
      title="Film törlése (fájllal együtt)"
      className={`shrink-0 rounded-lg p-1 text-slate-500 hover:text-red-400 hover:bg-red-500/10 ${className}`}
    >
      <Trash2 className="w-4 h-4" />
    </button>
  );
}

function SpecRow({ movie, specs, loaded, onSelectMovie, onDelete, selecting, selected, onToggle }) {
  const best = specs?.best;
  const versions = specs?.sources?.length || 0;
  return (
    <div
      onClick={() => (selecting ? onToggle(movie.id) : onSelectMovie(movie))}
      className={`rounded-xl bg-slate-900/80 border px-3 py-2 cursor-pointer transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_72px] ${
        selected ? 'border-red-500/70 bg-red-950/20' : 'border-slate-800/90 hover:border-brand-500/50'
      }`}
    >
      <div className="flex items-baseline gap-2 min-w-0">
        {selecting && (
          <input type="checkbox" readOnly checked={!!selected} className="accent-red-500 self-center shrink-0 w-4 h-4" aria-label={`Kijelölés: ${movie.name}`} />
        )}
        {best && <FitIcon src={best} className="w-4 h-4 self-center" />}
        <h3 className="text-sm font-semibold text-slate-100 truncate">{movie.name}</h3>
        <span className="text-[11px] text-slate-500 shrink-0">{movie.year || ''}</span>
        {versions > 1 && <span className="ml-auto shrink-0"><Tag tone="violet">{versions} verzió</Tag></span>}
        {onDelete && !selecting && <DeleteButton movie={movie} onDelete={onDelete} className={versions > 1 ? '' : 'ml-auto'} />}
      </div>
      {best ? (
        <>
          <div className="flex flex-wrap gap-1 mt-1">
            {sourceTags(best).map((t) => (
              <Tag key={t.text} tone={t.tone}>
                {t.text}
              </Tag>
            ))}
          </div>
          {best.replaceReasons.length > 0 && (
            <p className="mt-1 text-[11px] text-amber-300 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              {best.replaceReasons.join(' · ')}
            </p>
          )}
        </>
      ) : (
        <p className="text-[11px] text-slate-500 mt-1">{specs || loaded ? 'Nincs fájladat a Jellyfinben.' : 'Fájladat betöltése…'}</p>
      )}
    </div>
  );
}

const normTitle = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '');

// Duplikációk: (1) egy Jellyfin-tételen belül több fájl, (2) külön tételek ugyanarra a filmre
// (azonos TMDb- vagy IMDb-azonosító, ennek híján azonos cím + év).
function findDuplicates(movies, specsMap) {
  const groups = new Map();
  for (const m of movies) {
    const key = m.tmdbId ? `t:${m.tmdbId}` : m.imdbId ? `i:${m.imdbId}` : `n:${normTitle(m.originalTitle || m.name)}:${m.year}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const out = [];
  for (const items of groups.values()) {
    const files = items.flatMap((m) =>
      (specsMap.get(m.id)?.sources || [{ missing: true }]).map((src) => ({ movie: m, src }))
    );
    if (items.length > 1 || files.length > 1) {
      const advice = adviseDuplicates(files.map((f) => f.src), items.length > 1);
      const order = { keep: 0, delete: 1, check: 2 };
      out.push({
        title: items[0].name,
        year: items[0].year,
        separateItems: items.length > 1,
        files: files.map((f, i) => ({ ...f, advice: advice[i] })).sort((a, b) => order[a.advice.verdict] - order[b.advice.verdict]),
      });
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'hu'));
}

export default function SpecsPage({ movies, specsMap, specsStatus, onLoadSpecs, onSelectMovie, syncPanel, isLive, onDeleteMovie, onBulkDelete }) {
  const [query, setQuery] = useState('');
  const [res, setRes] = useState('Mind');
  const [range, setRange] = useState('Mind');
  const [codec, setCodec] = useState('Mind');
  const [audio, setAudio] = useState('Mind');
  const [onlyReplace, setOnlyReplace] = useState(false);
  const [fit, setFit] = useState('Mind');
  const [sort, setSort] = useState('name');
  const [showRules, setShowRules] = useState(false);
  const [showDupes, setShowDupes] = useState(false);
  const dupes = useMemo(() => (showDupes ? findDuplicates(movies, specsMap) : null), [showDupes, movies, specsMap]);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const toggleSelected = (id) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Első megnyitáskor betöltjük (vagy a gyorsítótárból mutatjuk) a fájladatokat.
  useEffect(() => {
    if (isLive) onLoadSpecs(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive]);

  const rows = useMemo(() => movies.map((m) => ({ movie: m, specs: specsMap.get(m.id) })), [movies, specsMap]);

  const stats = useMemo(() => {
    const byRes = { '4K': 0, '1080p': 0, '720p': 0, SD: 0 };
    let size = 0;
    let replace = 0;
    let multi = 0;
    for (const { specs } of rows) {
      if (!specs) continue;
      const b = specs.best;
      if (b?.raw.resKey) byRes[b.raw.resKey]++;
      if (b?.replaceReasons.length) replace++;
      if (specs.sources.length > 1) multi++;
      for (const s of specs.sources) size += s.raw.sizeBytes;
    }
    return { byRes, size, replace, multi };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter(({ movie, specs }) => {
      if (q && !`${movie.name} ${movie.originalTitle} ${movie.year}`.toLowerCase().includes(q)) return false;
      const b = specs?.best;
      const anyFilter = res !== 'Mind' || range !== 'Mind' || codec !== 'Mind' || audio !== 'Mind' || onlyReplace || fit !== 'Mind';
      if (!b) return !anyFilter;
      if (res !== 'Mind' && b.raw.resKey !== res) return false;
      if (range === 'HDR' && !b.raw.hdr) return false;
      if (range === 'SDR' && b.raw.hdr) return false;
      if (codec !== 'Mind' && codecGroup(b.raw.codecKey) !== codec) return false;
      if (audio === 'Veszteségmentes' && !b.raw.lossless) return false;
      if (audio === 'Atmos / DTS:X' && !b.raw.immersive) return false;
      if (audio === 'Csak veszteséges' && b.raw.lossless) return false;
      if (onlyReplace && !b.replaceReasons.length) return false;
      if (fit !== 'Mind') {
        const t = setupFit(b).tier;
        if (fit === 'Ideális' && t !== 'ideal') return false;
        if (fit === 'Nem ideális' && t === 'ideal') return false;
      }
      return true;
    });
    const key = {
      quality: (r) => [r.specs?.best?.raw.resRank ?? 9, r.specs?.best?.raw.videoBps || r.specs?.best?.raw.totalBps || 0],
      size: (r) => [-(r.specs?.sources.reduce((a, s) => a + s.raw.sizeBytes, 0) || 0), 0],
      bitrate: (r) => [r.specs?.best ? r.specs.best.raw.videoBps || r.specs.best.raw.totalBps || 0 : Infinity, 0],
    }[sort];
    return [...list].sort((a, b) => {
      if (key) {
        const [a1, a2] = key(a);
        const [b1, b2] = key(b);
        if (a1 !== b1) return a1 - b1;
        if (a2 !== b2) return a2 - b2;
      }
      return a.movie.name.localeCompare(b.movie.name, 'hu');
    });
  }, [rows, query, res, range, codec, audio, onlyReplace, fit, sort]);

  // Fokozatos kirajzolás, mint a Könyvtárban.
  const [limit, setLimit] = useState(RENDER_CHUNK);
  const sentinel = useRef(null);
  useEffect(() => setLimit(RENDER_CHUNK), [query, res, range, codec, audio, onlyReplace, fit, sort]);
  const hasMore = limit < filtered.length;
  // Csak a még létező filmek számítanak kijelöltnek (törlés után automatikusan kiesnek).
  const selectedMovies = useMemo(() => movies.filter((m) => selectedIds.has(m.id)), [movies, selectedIds]);
  const selectedBytes = useMemo(
    () => selectedMovies.reduce((a, m) => a + (specsMap.get(m.id)?.sources || []).reduce((x, src) => x + (src.raw?.sizeBytes || 0), 0), 0),
    [selectedMovies, specsMap]
  );
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return undefined;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setLimit((n) => n + RENDER_CHUNK), {
      rootMargin: '1200px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, limit]);

  const anyFilter = query || res !== 'Mind' || range !== 'Mind' || codec !== 'Mind' || audio !== 'Mind' || onlyReplace || fit !== 'Mind';

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-white">Spec & Settings</h1>
      {syncPanel}

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <HardDrive className="w-5 h-5 text-brand-400" />
          Fájlok és minőség
        </h2>
        {isLive && (
          <button
            type="button"
            onClick={() => onLoadSpecs(true)}
            disabled={specsStatus.busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 px-3 py-1.5 text-xs text-slate-300 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${specsStatus.busy ? 'animate-spin' : ''}`} />
            {specsStatus.busy ? specsStatus.text || 'Betöltés…' : 'Fájladatok frissítése'}
          </button>
        )}
      </div>

      {!isLive ? (
        <p className="text-sm text-slate-400">A fájladatokhoz élő Jellyfin-kapcsolat kell (demó módban nincsenek fájlok).</p>
      ) : (
        <>
          {specsStatus.error && <p className="text-xs text-rose-300">{specsStatus.error}</p>}

          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(stats.byRes).map(([k, n]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRes(res === k ? 'Mind' : k)}
                className={`rounded-xl border px-3 py-2 text-left ${res === k ? 'border-brand-500 bg-brand-500/10' : 'border-slate-800 bg-slate-900'}`}
              >
                <span className="block text-base font-extrabold text-white leading-none">{n}</span>
                <span className="text-slate-400">{k}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlyReplace((v) => !v)}
              className={`rounded-xl border px-3 py-2 text-left ${onlyReplace ? 'border-amber-500 bg-amber-500/10' : 'border-slate-800 bg-slate-900'}`}
            >
              <span className="block text-base font-extrabold text-amber-300 leading-none">{stats.replace}</span>
              <span className="text-slate-400">cserére jelölt</span>
            </button>
            <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
              <span className="block text-base font-extrabold text-white leading-none">{formatSize(stats.size) || '–'}</span>
              <span className="text-slate-400">összesen</span>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Keresés cím vagy év alapján…"
              className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-10 pr-9 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-brand-500 focus:outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <Chips label="Felbontás" options={RES_FILTERS} value={res} onChange={setRes} />
            <Chips label="Kép" options={RANGE_FILTERS} value={range} onChange={setRange} />
            <Chips label="Kódek" options={CODEC_FILTERS} value={codec} onChange={setCodec} />
            <Chips label="Hang" options={AUDIO_FILTERS} value={audio} onChange={setAudio} />
            <Chips label="Setup" options={['Mind', 'Ideális', 'Nem ideális']} value={fit} onChange={setFit} />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-300">
              <input type="checkbox" checked={onlyReplace} onChange={(e) => setOnlyReplace(e.target.checked)} />
              Csak a cserére jelöltek
            </label>
            <button type="button" onClick={() => setShowRules((v) => !v)} className="text-slate-400 underline">
              Mi alapján?
            </button>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="ml-auto rounded-lg bg-slate-900 border border-slate-800 px-2 py-1.5 text-slate-200"
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {showRules && (
            <ul className="text-[11px] text-slate-400 list-disc pl-5 space-y-0.5">
              {REPLACE_RULES.map((r) => (
                <li key={r}>{r}</li>
              ))}
              <li>Több verziónál a legjobb (legnagyobb felbontású) fájl számít.</li>
            </ul>
          )}

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              {filtered.length} film
              {anyFilter ? ` a ${rows.length}-ből` : ''}
            </span>
            {onBulkDelete && (
              <button
                type="button"
                onClick={() => {
                  setSelecting((v) => !v);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold ${
                  selecting ? 'bg-red-600/20 border-red-500/50 text-red-300' : 'bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {selecting ? 'Kijelölés vége' : 'Kijelölés'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!showDupes) onLoadSpecs(true); // törlési javaslat csak friss adatból
                setShowDupes(!showDupes);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 px-3 py-1.5 font-semibold text-indigo-300"
            >
              <Copy className="w-3.5 h-3.5" />
              {dupes ? 'Duplikációk elrejtése' : 'Duplikációk keresése'}
            </button>
          </div>

          {dupes && (
            <div className="rounded-2xl border border-indigo-500/30 bg-slate-900/80 p-3 space-y-3">
              <p className="text-sm font-semibold text-white">
                {dupes.length ? `${dupes.length} film több fájllal` : 'Nincs duplikáció: minden filmből egy fájl van fent.'}
              </p>
              {dupes.length > 0 && (
                <p className="text-[11px] text-slate-400">
                  {specsStatus.busy ? specsStatus.text || 'Friss fájladatok betöltése…' : 'A javaslat a te rendszeredhez igazodik: Samsung Q7F, Apple TV 4K, Sony HT-S40R. Törölni mindig te törölsz.'}
                </p>
              )}
              {dupes.map((g) => (
                <div key={`${g.title}-${g.year}-${g.files.length}`} className="space-y-1">
                  <p className="text-sm text-slate-100">
                    {g.title} <span className="text-slate-500">({g.year})</span>
                    <span className="ml-2 text-[11px] text-slate-500">
                      {g.separateItems ? 'külön tételek a Jellyfinben' : 'egy tétel, több verzió'}
                    </span>
                  </p>
                  {g.files.map(({ movie, src, advice }, i) => (
                    <div
                      key={i}
                      onClick={() => onSelectMovie(movie)}
                      className={`ml-2 flex items-start gap-2 rounded-lg border ${VERDICT[advice.verdict].box} bg-slate-950/60 px-2.5 py-1.5 cursor-pointer hover:border-slate-600`}
                    >
                      <div className="min-w-0 flex-1">
                      <p className="mb-1 text-[11px] text-slate-300">
                        <b className={VERDICT[advice.verdict].className}>{VERDICT[advice.verdict].label}</b> · {advice.why}
                        {advice.warnings.map((w) => (
                          <span key={w} className="block text-amber-200/90">{w}</span>
                        ))}
                      </p>
                      {src.missing ? (
                        <span className="text-[11px] text-slate-500">Fájladat még nincs betöltve.</span>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-1">
                            {sourceTags(src).map((t) => (
                              <Tag key={t.text} tone={t.tone}>
                                {t.text}
                              </Tag>
                            ))}
                          </div>
                          {(src.fileName || src.name) && (
                            <p className="mt-1 text-[10px] text-slate-500 break-all" title={src.path || ''}>
                              {src.fileName || src.name}
                            </p>
                          )}
                        </>
                      )}
                      </div>
                      {onDeleteMovie && g.separateItems && advice.verdict !== 'keep' && <DeleteButton movie={movie} onDelete={onDeleteMovie} />}
                    </div>
                  ))}
                  {onDeleteMovie && !g.separateItems && (
                    <p className="ml-2 text-[10px] text-slate-500">
                      Egy tétel több verziója: a törlés mindet érintené, ezért itt nincs gomb. Külön verziót a Jellyfinben törölhetsz.
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            {filtered.slice(0, limit).map(({ movie, specs }) => (
              <SpecRow key={movie.id} movie={movie} specs={specs} loaded={specsMap.size > 0 && !specsStatus.busy} onSelectMovie={onSelectMovie} onDelete={onDeleteMovie} selecting={selecting} selected={selectedIds.has(movie.id)} onToggle={toggleSelected} />
            ))}
          </div>
          {hasMore && <div ref={sentinel} className="h-px" aria-hidden="true" />}
          {selecting && (
            <div className="sticky bottom-[calc(6rem+env(safe-area-inset-bottom))] z-30 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-900/95 border border-red-500/40 backdrop-blur px-3 py-2.5 shadow-xl">
              <span className="text-xs text-slate-200 mr-auto">
                {selectedMovies.length} kijelölve
                {selectedBytes ? ` · ${(selectedBytes / 1073741824).toFixed(1)} GB` : ''}
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(filtered.map((r) => r.movie.id)))}
                className="rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200"
              >
                Mind ({filtered.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200"
              >
                Törlés a kijelölésből
              </button>
              <button
                type="button"
                disabled={!selectedMovies.length}
                onClick={() => onBulkDelete(selectedMovies)}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 px-3 py-1 text-xs font-bold text-white"
              >
                <Trash2 className="w-3.5 h-3.5" /> Törlés…
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
