import React, { useEffect, useState } from 'react';
import { X, Search, Download, Check, Subtitles, Loader2, ChevronDown, Plus } from 'lucide-react';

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
  if (maj === 10 && (min === 10 || min === 11)) return `https://raw.githubusercontent.com/josdion/subbuzz/master/repo/jellyfin_10.${min}.json`;
  return null;
}

function SourcesHelp({ setup }) {
  const [open, setOpen] = useState(false);
  const repo = subbuzzRepo(setup?.version);
  return (
    <div className="mt-2 rounded-xl border border-slate-800 bg-slate-950/50">
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-300">
        <Plus className="w-3.5 h-3.5" /> Több feliratforrás hozzáadása
        <ChevronDown className={`w-3.5 h-3.5 ml-auto transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 text-[11px] text-slate-400 space-y-2 leading-relaxed">
          <p>
            A Dömetéka a Jellyfinre telepített összes felirat-szolgáltatóban egyszerre keres. Új forrást a Jellyfinben kell hozzáadni
            (Vezérlőpult → Bővítmények), utána itt magától megjelenik.
          </p>
          <p>
            <b className="text-slate-200">subbuzz</b> (9 forrás egyben: Addic7ed, OpenSubtitles.com, SubDL, SubSource, Subf2m, Titlovi, YIFY,
            Subs.sab.bz, Subsunacs): Bővítmények → Tárolók → új tároló, ezzel a címmel:
            <span className="block mt-1 break-all rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-200 select-all">
              {repo || 'https://github.com/josdion/subbuzz (a README-ben a Jellyfin-verziódhoz tartozó cím)'}
            </span>
            Utána Katalógus → subbuzz → Telepítés, majd a szerver újraindítása.
          </p>
          <p>
            <b className="text-slate-200">feliratok.eu</b> (magyar feliratok): létezik hozzá közösségi bővítmény (decko1976/jellyfin-plugin-feliratok-eu),
            de tárolója nincs, kézzel kell lefordítani és bemásolni; kevéssé kipróbált.
          </p>
          <p>
            <b className="text-slate-200">Bazarr</b>: ha futtatsz Bazarrt, a „bazarr-jellyfin” bővítménnyel annak összes forrása
            elérhető innen is.
          </p>
          {setup?.version && <p className="text-slate-500">Jellyfin-verziód: {setup.version}</p>}
        </div>
      )}
    </div>
  );
}

function Badge({ children, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-800 border-slate-700 text-slate-300',
    green: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
    amber: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
    violet: 'bg-violet-500/15 border-violet-500/40 text-violet-300',
  };
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tones[tone]}`}>{children}</span>;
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
  useEffect(() => {
    api.setup?.().then(setSetup).catch(() => setSetup(null));
  }, [api]);

  const refreshExisting = () =>
    api
      .loadSpecs(movie.id)
      .then((s) => setExisting([...new Set((s?.sources || []).flatMap((src) => src.subtitleLanguages || []))]))
      .catch(() => setExisting(null));
  useEffect(() => {
    refreshExisting();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movie.id, api]);
  // A letöltés után a Jellyfin frissíti a filmet; az App 4 és 15 mp-nél üríti a gyorsítótárat, mi utána olvasunk.
  const timers = React.useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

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
      timers.current.push(setTimeout(refreshExisting, 6000), setTimeout(refreshExisting, 17000));
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div onClick={onClose} className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-2xl max-h-[85vh] flex flex-col"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Subtitles className="w-5 h-5 text-brand-400" /> Feliratkeresés
            </h3>
            <p className="text-xs text-slate-400 truncate">
              {movie.name} {movie.year ? `(${movie.year})` : ''}
            </p>
            {existing && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Már fent: {existing.length ? existing.join(', ') : 'nincs felirat'}
              </p>
            )}
            {setup?.providers && (
              <p className={`text-[11px] mt-0.5 ${setup.providers.length ? 'text-slate-500' : 'text-amber-300'}`}>
                {setup.providers.length
                  ? `Források (${setup.providers.length}): ${setup.providers.join(', ')}`
                  : 'Nincs felirat-szolgáltató telepítve a Jellyfinben.'}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Nyelv"
            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-sm text-slate-100"
          >
            {LANGS.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={search}
            disabled={state.status === 'loading'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-3.5 py-2 text-sm font-bold text-white"
          >
            {state.status === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {state.status === 'loading' && setup?.providers?.length > 1 ? `Keresés ${setup.providers.length} forrásban…` : 'Keresés'}
          </button>
          <label className="flex items-center gap-1.5 text-xs text-slate-300 select-none">
            <input type="checkbox" checked={perfectOnly} onChange={(e) => setPerfectOnly(e.target.checked)} className="accent-violet-500" />
            Csak pontos fájlegyezés
          </label>
        </div>

        <SourcesHelp setup={setup} />

        {state.error && <p className="mt-3 text-xs text-red-300">{state.error}</p>}

        {state.status === 'ready' && state.results.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {['Mind', ...new Set(state.results.map((r) => r.ProviderName || 'Ismeretlen'))].map((name) => {
              const count = name === 'Mind' ? state.results.length : state.results.filter((r) => (r.ProviderName || 'Ismeretlen') === name).length;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => setProvider(name)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    provider === name ? 'bg-violet-600 border-violet-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {name} ({count})
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 overflow-y-auto -mx-1 px-1 space-y-1.5">
          {state.status === 'ready' && state.results.length === 0 && (
            <p className="text-xs text-slate-400">
              Nincs találat ezen a nyelven. Ha egyik nyelven sincs soha találat, valószínűleg nincs bekapcsolva felirat-szolgáltató a
              Jellyfinben (Vezérlőpult → Bővítmények → Open Subtitles, a könyvtár beállításaiban pedig a feliratletöltő).
            </p>
          )}
          {state.results.filter((r) => provider === 'Mind' || (r.ProviderName || 'Ismeretlen') === provider).map((sub) => {
            const isDone = done.has(sub.Id);
            return (
              <div key={sub.Id} className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-100 break-all">{sub.Name || sub.Id}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {sub.IsHashMatch && <Badge tone="green">pontos egyezés</Badge>}
                    {sub.ProviderName && <Badge>{sub.ProviderName}</Badge>}
                    {sub.Format && <Badge>{String(sub.Format).toUpperCase()}</Badge>}
                    {sub.DownloadCount > 0 && <Badge>{sub.DownloadCount.toLocaleString('hu-HU')} letöltés</Badge>}
                    {sub.CommunityRating > 0 && <Badge>★ {Number(sub.CommunityRating).toFixed(1)}</Badge>}
                    {sub.HearingImpaired && <Badge tone="violet">hallássérült</Badge>}
                    {sub.Forced && <Badge tone="violet">kényszerített</Badge>}
                    {(sub.AiTranslated || sub.MachineTranslated) && <Badge tone="amber">gépi fordítás</Badge>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => download(sub)}
                  disabled={isDone || downloading !== null}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    isDone ? 'bg-emerald-600 text-white' : 'bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white'
                  }`}
                >
                  {downloading === sub.Id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isDone ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {isDone ? 'Letöltve' : 'Letöltés'}
                </button>
              </div>
            );
          })}
        </div>
        {done.size > 0 && (
          <p className="mt-3 text-[11px] text-slate-400">
            A Jellyfin a feliratot a szerveren a film mellé menti, és pár másodperc alatt frissíti a filmet; ekkor a nyelv megjelenik a
            „Már fent” sorban. Ha nem jelenik meg, a letöltés a szolgáltatónál hiúsult meg (pl. napi letöltési korlát).
          </p>
        )}
      </div>
    </div>
  );
}
