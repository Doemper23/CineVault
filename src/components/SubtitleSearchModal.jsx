import React, { useEffect, useState } from 'react';
import { X, Search, Download, Check, Subtitles, Loader2, Plus, Copy } from 'lucide-react';

// A Jellyfin háromjegyű (ISO 639-2/B) nyelvkódjai, amelyeket a felirat-szolgáltatók kérnek.
const LANGS = [
  ['hun', 'Magyar'],
  ['eng', 'Angol'],
  ['ger', 'Német'],
  ['fre', 'Francia'],
  ['spa', 'Spanyol'],
  ['ita', 'Olasz'],
  ['por', 'Portugál'],
  ['pol', 'Lengyel'],
  ['cze', 'Cseh'],
  ['slo', 'Szlovák'],
  ['rum', 'Román'],
  ['hrv', 'Horvát'],
  ['srp', 'Szerb'],
  ['rus', 'Orosz'],
  ['dut', 'Holland'],
  ['swe', 'Svéd'],
  ['dan', 'Dán'],
  ['nor', 'Norvég'],
  ['fin', 'Finn'],
  ['gre', 'Görög'],
  ['tur', 'Török'],
  ['jpn', 'Japán'],
  ['kor', 'Koreai'],
  ['chi', 'Kínai'],
];
const LANG_KEY = 'dometeka.subtitleLang';

// A subbuzz bővítmény tárolójának címe a szerver verziójához (a projekt README-je szerint).
function subbuzzRepo(version) {
  const [maj, min] = String(version || '').split('.').map(Number);
  if (maj >= 12) return 'https://raw.githubusercontent.com/josdion/subbuzz/master/repo/jellyfin_12.json';
  if (maj === 10 && min >= 8) return `https://raw.githubusercontent.com/josdion/subbuzz/master/repo/jellyfin_10.${min}.json`;
  return null;
}

// Tömör súgó: a subbuzz (9 forrás egyben) tárolócíme másolható formában.
function SourcesHelp({ setup }) {
  const [copied, setCopied] = useState(false);
  const repo = subbuzzRepo(setup?.version);
  // iOS kezdőképernyős módban a vágólap API nem mindig érhető el: akkor a teljes cím kijelölhető marad.
  const copy = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(repo).then(() => setCopied(true)).catch(() => {});
  };
  const hasSubbuzz = (setup?.providers || []).some((n) => /subbuzz/i.test(n));
  if (hasSubbuzz) {
    return (
      <div className="mt-3 rounded-xl bg-slate-950/60 border border-slate-800 p-3 text-[11px] text-slate-400 space-y-1.5">
        <div className="flex flex-wrap gap-1">
          {setup.providers.map((n) => (
            <span key={n} className="rounded-full bg-slate-800 border border-slate-700 px-2 py-0.5 text-slate-200">
              {n}
            </span>
          ))}
        </div>
        <p>A subbuzz forrásait a Jellyfinben kapcsolhatod be: Bővítmények → subbuzz.</p>
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-xl bg-slate-950/60 border border-slate-800 p-3 text-[11px] text-slate-400 space-y-2">
      <p>
        Több forrás: telepítsd a <b className="text-slate-200">subbuzz</b> bővítményt a Jellyfinben (Bővítmények → Tárolók).
      </p>
      {setup?.version && (
        <p className="text-slate-500">
          Jellyfin {setup.version} · a Katalógusban a „{Number(String(setup.version).split('.')[1]) >= 11 || Number(String(setup.version).split('.')[0]) >= 12 ? 'Feliratok' : 'Metaadatok'}” csoportban lesz
        </p>
      )}
      {repo ? (
      <button
        type="button"
        onClick={copy}
        className="w-full flex items-center gap-2 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-left text-slate-200"
      >
        <span className="min-w-0 flex-1 break-all select-all">{repo}</span>
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
      </button>
      ) : (
        <p className="text-amber-300">{setup?.version ? `A subbuzz ezt a Jellyfin-verziót (${setup.version}) nem támogatja; legalább 10.8 kell.` : 'A Jellyfin verziója nem kérdezhető le.'}</p>
      )}
    </div>
  );
}

export default function SubtitleSearchModal({ movie, api, onClose, onDownloaded }) {
  const [lang, setLang] = useState(() => localStorage.getItem(LANG_KEY) || 'hun');
  const [perfectOnly, setPerfectOnly] = useState(false);
  const [state, setState] = useState({ status: 'idle', results: [], error: '' });
  const [downloading, setDownloading] = useState(null);
  const [done, setDone] = useState(new Set());
  const [existing, setExisting] = useState(null);
  const [setup, setSetup] = useState(null);
  const [provider, setProvider] = useState('Mind');
  const [showHelp, setShowHelp] = useState(false);
  const timers = React.useRef([]);

  const refreshExisting = () =>
    api
      .loadSpecs(movie.id)
      .then((sp) => setExisting([...new Set((sp?.sources || []).flatMap((src) => src.subtitleLanguages || []))]))
      .catch(() => setExisting(null));

  useEffect(() => {
    refreshExisting();
    api.setup?.().then(setSetup).catch(() => setSetup(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movie.id, api]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const noProviders = setup?.providers && setup.providers.length === 0;

  const search = async () => {
    localStorage.setItem(LANG_KEY, lang);
    setState({ status: 'loading', results: [], error: '' });
    try {
      const results = await api.search(movie.id, lang, perfectOnly);
      setProvider('Mind');
      setState({ status: 'ready', results, error: '' });
    } catch (err) {
      setState({ status: 'error', results: [], error: err.message });
    }
  };

  const download = async (sub) => {
    setDownloading(sub.Id);
    try {
      await api.download(movie.id, sub.Id);
      setDone((prev) => new Set(prev).add(sub.Id));
      onDownloaded(movie.id);
      // Az App 4 és 15 mp-nél üríti a gyorsítótárat; utána olvassuk újra, mi van fent.
      timers.current.push(setTimeout(refreshExisting, 6000), setTimeout(refreshExisting, 17000));
    } catch (err) {
      setState((st) => ({ ...st, error: err.message }));
    } finally {
      setDownloading(null);
    }
  };

  const providerOf = (r) => r.ProviderName || 'Egyéb';
  const providers = ['Mind', ...new Set(state.results.map(providerOf))];
  const shown = state.results.filter((r) => provider === 'Mind' || providerOf(r) === provider);

  return (
    <div onClick={onClose} className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl max-h-[85vh] flex flex-col"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Subtitles className="w-5 h-5 text-brand-400" /> Feliratok
            </h3>
            <p className="text-xs text-slate-400 truncate">{movie.name}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              aria-label="Feliratforrások"
              title={setup?.providers?.length ? `Források: ${setup.providers.join(', ')}` : 'Feliratforrások'}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                noProviders ? 'text-amber-300 bg-amber-500/10' : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              {setup?.providers ? `${setup.providers.length} forrás` : 'forrás'}
            </button>
            <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {existing?.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {existing.map((l) => (
              <span key={l} className="rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                <Check className="inline w-3 h-3 -mt-px" /> {l}
              </span>
            ))}
          </div>
        )}

        {(showHelp || noProviders) && <SourcesHelp setup={setup} />}

        <div className="mt-3 flex items-center gap-2">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Nyelv"
            className="min-w-0 flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-sm text-slate-100"
          >
            {LANGS.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setPerfectOnly((v) => !v)}
            aria-pressed={perfectOnly}
            title="Csak az erre a fájlra készült feliratok"
            className={`rounded-lg border px-2.5 py-2 text-xs font-semibold ${
              perfectOnly ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300' : 'bg-slate-950 border-slate-700 text-slate-400'
            }`}
          >
            Pontos
          </button>
          <button
            type="button"
            onClick={search}
            disabled={state.status === 'loading'}
            aria-label="Keresés"
            className="inline-flex items-center justify-center rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-60 w-10 h-[38px] text-white"
          >
            {state.status === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          </button>
        </div>

        {state.error && <p className="mt-3 text-xs text-red-300">{state.error}</p>}

        {providers.length > 2 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {providers.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setProvider(name)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  provider === name ? 'bg-violet-600 border-violet-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {name}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 overflow-y-auto -mx-1 px-1 space-y-1.5">
          {state.status === 'ready' && state.results.length === 0 && <p className="text-xs text-slate-500 text-center py-3">Nincs találat.</p>}
          {shown.map((sub) => {
            const isDone = done.has(sub.Id);
            const meta = [
              providerOf(sub),
              sub.Format ? String(sub.Format).toUpperCase() : null,
              sub.DownloadCount > 0 ? `${sub.DownloadCount.toLocaleString('hu-HU')} letöltés` : null,
              sub.HearingImpaired ? 'HI' : null,
            ].filter(Boolean);
            return (
              <div key={sub.Id} className="rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-100 line-clamp-2 break-all">
                    {sub.IsHashMatch && <Check className="inline w-3.5 h-3.5 mr-1 -mt-0.5 text-emerald-400" aria-label="Pontos egyezés" />}
                    {sub.Name || sub.Id}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500 truncate">
                    {meta.join(' · ')}
                    {(sub.AiTranslated || sub.MachineTranslated) && <span className="text-amber-400"> · gépi</span>}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => download(sub)}
                  disabled={isDone || downloading !== null}
                  aria-label={isDone ? 'Letöltve' : 'Letöltés'}
                  className={`shrink-0 inline-flex items-center justify-center rounded-lg w-9 h-9 transition ${
                    isDone ? 'bg-emerald-600 text-white' : 'bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white'
                  }`}
                >
                  {downloading === sub.Id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isDone ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
        {done.size > 0 && <p className="mt-3 text-[11px] text-slate-500">Mentve a szerverre – pár másodperc múlva megjelenik fent zölddel.</p>}
      </div>
    </div>
  );
}
