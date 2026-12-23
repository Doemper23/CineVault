import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, FileText, ListChecks, RefreshCw as RefreshIcon, Subtitles, Search, ArrowDownAZ, ArrowUpAZ, RefreshCw, Tv, Eye, Play, X, ChevronDown, Check } from 'lucide-react';
import {
  fetchSeriesList,
  fetchSeriesPeople,
  fetchSeriesEpisodes,
  withSeriesImages,
  setEpisodeGuests,
  episodeLabel,
  composeEpisodeTitle,
  scanLibrary,
  refreshItemMetadata,
  setPlayedState,
  infusePlayUrl,
  isAppleDevice,
} from '../services/jellyfinApi';
import { fetchSeriesAudio } from '../services/techSpecs';
import { loadHarmontownWiki, matchWikiEpisode } from '../services/harmontownWiki';
import RenamePlanModal from './RenamePlanModal';
import EpisodeAuditModal from './EpisodeAuditModal';
import IdentifyModal from './IdentifyModal';
import { arrange, EXTRA, UNSORTED } from '../services/episodeAudit';
import { loadStructure, readSeriesList, writeSeriesList, readEpisodes, writeEpisodes, readEnglish, writeEnglish, applyEnglish } from '../services/seriesCache';
import { supabase } from '../services/supabaseClient';

const SORTS = [
  { id: 'name', label: 'Név' },
  { id: 'year', label: 'Megjelenés éve' },
  { id: 'added', label: 'Hozzáadva' },
  { id: 'episodes', label: 'Epizódok száma' },
];
const PREF_KEY = 'dometeka.seriesSort';

function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return { sort: SORTS.some((s) => s.id === p.sort) ? p.sort : 'name', desc: Boolean(p.desc) };
  } catch {
    return { sort: 'name', desc: false };
  }
}

// Az évadszám nélküli epizód nem „Különleges” (0. évad), hanem besorolatlan.
const seasonOf = (e) => (e.noSeason ? UNSORTED : e.seasonNumber);

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('hu-HU', { year: 'numeric', month: 'short', day: 'numeric' });
};

function SeriesCard({ s, onOpen }) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => onOpen(s)}
      className="group text-left rounded-xl bg-slate-900/80 border border-slate-800/90 overflow-hidden hover:border-brand-500/50 transition-colors"
    >
      <div className="relative aspect-[2/3] bg-slate-950">
        {s.posterUrl && !failed ? (
          <img
            src={s.posterUrl}
            alt={s.name}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950">
            <Tv className="w-10 h-10 text-slate-600" />
          </div>
        )}
        {s.unplayed > 0 && (
          <span className="absolute top-1.5 right-1.5 rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white shadow">
            {s.unplayed}
          </span>
        )}
      </div>
      <div className="p-2">
        <p className="text-xs font-semibold text-slate-100 line-clamp-2 leading-snug">{s.name}</p>
        <p className="mt-0.5 text-[10px] text-slate-500">
          {[s.year || null, s.seasonCount ? `${s.seasonCount} évad` : null, s.episodeCount ? `${s.episodeCount} ep.` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </button>
  );
}

// Harmontown: videós podcast, a sorozatok között marad; a vendégek a címben és a szereplők között látszanak.
const isHarmontown = (name) => /^harmontown$/i.test(String(name || '').trim());

function GuestEditor({ ep, onSave, onCancel, suggestion }) {
  const [text, setText] = useState(ep.guests.join(', '));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const guests = [...new Set(text.split(/[,;\n]/).map((g) => g.trim()).filter(Boolean))];
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await onSave(ep, guests);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 rounded-lg bg-slate-950/70 border border-slate-800 p-2.5 space-y-2">
      <label className="block text-[11px] text-slate-400">
        Vendégek (vesszővel elválasztva)
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="pl. Rob Schrab, Jeff Davis"
          className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:border-brand-500 focus:outline-none"
        />
      </label>
      {suggestion?.conflict && (
        <p className="rounded-lg bg-amber-950/40 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-200">
          A jelek (cím, sorszám, dátum) különböző wiki-epizódokra mutatnak: {suggestion.options.map((o) => `#${o.n} ${o.t}`).join(' / ')}. Nem automatikus.
        </p>
      )}
      {suggestion && !suggestion.conflict && suggestion.guests.length > 0 && (
        <button
          type="button"
          onClick={() => setText(suggestion.guests.join(', '))}
          className="w-full text-left rounded-lg bg-emerald-950/40 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] text-emerald-200"
        >
          Javaslat a wikiből (egyezik: {suggestion.basis.join(', ')}): {suggestion.guests.join(', ')} – kattints az átvételhez
        </button>
      )}
      {err && <p className="text-[11px] text-rose-400">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className="flex-1 rounded-lg bg-slate-800 border border-slate-700 py-1.5 text-xs font-semibold text-slate-200">
          Mégse
        </button>
        <button type="button" onClick={submit} disabled={busy} className="flex-1 rounded-lg bg-gradient-to-r from-blue-500 to-violet-600 py-1.5 text-xs font-bold text-white disabled:opacity-60">
          {busy ? 'Mentés…' : 'Mentés'}
        </button>
      </div>
    </div>
  );
}

// Kattintható névlista: a névre kattintva a sorozat epizódjai erre a személyre szűrhetők.
function NameList({ label, names, onPick, active, hint }) {
  return (
    <p className="text-slate-400">
      <span className="text-slate-500">{label}: </span>
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 && ', '}
          <button
            type="button"
            onClick={() => onPick?.(n)}
            className={`hover:text-violet-200 hover:underline ${active === n ? 'text-violet-300 font-semibold' : ''}`}
            title={`Csak a(z) ${n} szereplésével készült epizódok`}
          >
            {n}
          </button>
        </span>
      ))}
      {hint && <span className="text-slate-600"> {hint}</span>}
    </p>
  );
}

function EpisodeRow({ ep, audio, onToggle, playUrl, onSubtitles, onSaveGuests, suggestion, flat, onPerson, activePerson }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  // Egyetlen folyamatos listánál (Harmontown) a „különleges” epizódok sorszáma félrevezető lenne.
  const hit0 = suggestion && !suggestion.conflict ? suggestion : null;
  const wikiNum = hit0?.entry && /^\d+$/.test(String(hit0.entry.hn ?? hit0.entry.n)) ? Number(hit0.entry.hn ?? hit0.entry.n) : null;
  // Egyetlen folyamatos listánál (Harmontown) a podcast saját sorszáma számít (wiki/RSS), nem a Jellyfin évad-sorszáma.
  const shownNumber = flat ? (wikiNum ?? (ep.seasonNumber === 0 ? null : ep.number)) : ep.number;
  const numLabel = shownNumber != null ? `${shownNumber}${!flat && ep.numberEnd && ep.numberEnd !== ep.number ? `–${ep.numberEnd}` : ''}.` : '';
  // Ha a Jellyfinben még nincs elmentve, a forrásból egyező vendégek és leírás javaslatként látszanak.
  const hit = suggestion && !suggestion.conflict ? suggestion : null;
  const shownGuests0 = ep.guests.length ? ep.guests : hit?.guests || [];
  const guestsSuggested = !ep.guests.length && shownGuests0.length > 0;
  const overview = ep.overview || hit?.entry?.desc || '';
  const overviewSuggested = !ep.overview && Boolean(overview);
  const savedComps = ep.comptrollers || [];
  const comptrollers = savedComps.length ? savedComps : hit?.entry?.c || [];
  const shownGuests = shownGuests0.filter((g) => !comptrollers.includes(g));
  const cast = [...shownGuests, ...ep.actors];
  const meta = [fmtDate(ep.premiereDate), ep.runtimeMinutes ? `${ep.runtimeMinutes} perc` : null].filter(Boolean).join(' · ');
  return (
    <li className="rounded-xl bg-slate-900/70 border border-slate-800 p-2.5">
      <div className="flex gap-3">
        <div className="relative shrink-0 w-28 sm:w-40 aspect-video rounded-lg overflow-hidden bg-slate-950">
          {ep.thumbUrl && !imgFailed ? (
            <img
              src={ep.thumbUrl}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className={`h-full w-full object-cover ${ep.played ? 'opacity-50' : ''}`}
            />
          ) : (
            <div className="h-full w-full flex items-center justify-center">
              <Tv className="w-6 h-6 text-slate-700" />
            </div>
          )}
          {playUrl && (
            <a
              href={playUrl}
              aria-label="Lejátszás Infusében"
              className="absolute inset-0 flex items-center justify-center bg-black/0 hover:bg-black/40 transition"
            >
              <Play className="w-7 h-7 text-white/90 fill-white/90 drop-shadow" />
            </a>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-white leading-snug">
              {numLabel && <span className="text-slate-500 font-normal mr-1.5">{numLabel}</span>}
              {ep.baseTitle || hit?.entry?.t || ep.name}
            </p>
            <div className="shrink-0 flex items-center gap-1.5">
            {onSaveGuests && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                aria-label="Vendégek szerkesztése"
                title="Vendégek szerkesztése"
                className="inline-flex items-center justify-center w-7 h-7 rounded-full border bg-slate-800 border-slate-700 text-slate-400 hover:text-brand-300 hover:border-brand-500/50 transition"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {onSubtitles && (
              <button
                type="button"
                onClick={() => onSubtitles(ep)}
                aria-label="Felirat keresése"
                title="Felirat keresése"
                className="inline-flex items-center justify-center w-7 h-7 rounded-full border bg-slate-800 border-slate-700 text-slate-400 hover:text-brand-300 hover:border-brand-500/50 transition"
              >
                <Subtitles className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggle(ep)}
              aria-pressed={ep.played}
              aria-label={ep.played ? 'Megjelölés nem láttaként' : 'Megjelölés láttaként'}
              title={ep.played ? 'Látott' : 'Nem látott'}
              className={`inline-flex items-center justify-center w-7 h-7 rounded-full border transition ${
                ep.played
                  ? 'bg-violet-600/90 border-violet-400/60 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-500 hover:text-slate-300'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            </div>
          </div>
          {meta && <p className="text-[11px] text-slate-500 mt-0.5">{meta}</p>}
          {audio?.length > 0 && (
            <p className="text-[11px] text-slate-400 mt-0.5">
              <span className="text-slate-500">Hang: </span>
              {audio.map((a) => `${[a.language || 'ismeretlen nyelv', a.format, a.channels].filter(Boolean).join(' ')}${a.commentary ? ' (kommentár)' : ''}`).join(' · ')}
            </p>
          )}
          {overview && (
            <p
              onClick={() => setOpen((v) => !v)}
              className={`mt-1.5 text-xs text-slate-300 leading-relaxed cursor-pointer ${open ? '' : 'line-clamp-3'}`}
            >
              {overview}
              {overviewSuggested && <span className="text-slate-600"> (harmonsearch, még nincs elmentve)</span>}
            </p>
          )}
        </div>
      </div>
      {editing && onSaveGuests && (
        <GuestEditor
          ep={ep}
          suggestion={suggestion}
          onCancel={() => setEditing(false)}
          onSave={async (e, g) => {
            await onSaveGuests(e, g);
            setEditing(false);
          }}
        />
      )}
      {(cast.length > 0 || comptrollers.length > 0 || ep.directors.length > 0 || ep.writers.length > 0) && (
        <div className="mt-2 space-y-1 text-[11px] leading-relaxed">
          {ep.directors.length > 0 && (
            <p className="text-slate-400"><span className="text-slate-500">Rendező: </span>{ep.directors.join(', ')}</p>
          )}
          {ep.writers.length > 0 && (
            <p className="text-slate-400"><span className="text-slate-500">Író: </span>{ep.writers.join(', ')}</p>
          )}
          {shownGuests.length > 0 && (
            <NameList label="Vendégek" names={shownGuests} onPick={onPerson} active={activePerson} hint={guestsSuggested ? '(javaslat, még nincs elmentve)' : ''} />
          )}
          {comptrollers.length > 0 && <NameList label="Comptroller" names={comptrollers} onPick={onPerson} active={activePerson} hint={savedComps.length ? '' : hit?.entry?.cs === 'wj' ? '(csak a wiki szerint, még nincs elmentve)' : '(még nincs elmentve)'} />}
          {ep.actors.length > 0 && <NameList label="Szereplők" names={ep.actors.slice(0, 12)} onPick={onPerson} active={activePerson} />}
        </div>
      )}
    </li>
  );
}

function SeriesDetail({ series, conn, onClose, onUnplayedChange, showToast, onOpenSubtitles, onIdentified }) {
  const [identifyOpen, setIdentifyOpen] = useState(false);
  const [rawEpisodes, setEpisodes] = useState(() => readEpisodes(series.id));
  const [structure, setStructure] = useState(null);
  const [audio, setAudio] = useState(null);
  const [about, setAbout] = useState(false);
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [season, setSeason] = useState(null); // amíg nem választ: az első nem látott rész évada
  const args = { baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId, seriesId: series.id };

  useEffect(() => {
    let alive = true;
    fetchSeriesEpisodes(args)
      .then((eps) => {
        if (!alive) return;
        writeEpisodes(series.id, eps);
        setEpisodes(eps);
      })
      .catch((e) => alive && setError(e.message));
    fetchSeriesPeople(args).then((p) => alive && setPeople(p)).catch(() => {});
    fetchSeriesAudio(args).then((m) => alive && setAudio(m)).catch(() => {});
    // TMDb nélkül a fájlnevek szerint rendez, ezért a hiba nem akadály.
    if (!isHarmontown(series.name)) loadStructure({ tmdbId: series.tmdbId, name: series.name, year: series.year }).then((s) => alive && setStructure(s)).catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series.id]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  // A Jellyfin adatai fölé kerül a fájlnévből, hosszból és a TMDb-ből megállapított hely és cím; csak a megjelenítést érinti.
  const episodes = useMemo(() => {
    if (!rawEpisodes || isHarmontown(series.name)) return rawEpisodes;
    const placed = arrange(
      rawEpisodes.map((e) => ({ id: e.id, name: e.name, season: e.noSeason ? null : e.seasonNumber, episode: e.episodeIndex, path: e.path, minutes: e.runtimeMinutes, identified: e.identified })),
      structure,
      series.name
    );
    return rawEpisodes.map((e) => {
      const a = placed.get(e.id);
      const moved = Boolean(a.reason);
      return {
        ...e,
        noSeason: a.season === UNSORTED,
        seasonNumber: a.season,
        number: a.episode,
        numberEnd: a.end ?? (moved ? null : e.numberEnd),
        name: a.name,
        baseTitle: a.name === e.name ? e.baseTitle : '',
        // Rossz helyre sorolt fájlnál a Jellyfin leírása és dátuma egy másik részé.
        overview: moved ? a.info?.overview || '' : e.overview || a.info?.overview || '',
        premiereDate: a.info?.date && (moved || !e.identified) ? a.info.date : moved ? '' : e.premiereDate,
        ...(moved ? { directors: [], writers: [], guests: [], actors: [] } : {}),
      };
    });
  }, [rawEpisodes, structure, series.name]);

  const seasons = useMemo(() => {
    // Harmontown egyetlen folyamatos lista: nincsenek évadok vagy különlegesek, minden epizód együtt, időrendben.
    if (isHarmontown(series.name)) {
      const t = (e) => (e.premiereDate ? Date.parse(e.premiereDate) : NaN);
      const eps = [...(episodes || [])].sort((a, b) => {
        const ta = t(a);
        const tb = t(b);
        if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
        const sa = a.seasonNumber === 0 ? 1e6 : a.seasonNumber;
        const sb = b.seasonNumber === 0 ? 1e6 : b.seasonNumber;
        return sa - sb || (a.number ?? 1e6) - (b.number ?? 1e6);
      });
      return eps.length ? [{ number: -1, name: 'Epizódok', eps }] : [];
    }
    const map = new Map();
    (episodes || []).forEach((e) => {
      const g = map.get(seasonOf(e)) || { number: seasonOf(e), name: e.seasonName, eps: [] };
      g.eps.push(e);
      map.set(seasonOf(e), g);
    });
    map.forEach((g) => g.eps.sort((a, b) => (a.number ?? 1e6) - (b.number ?? 1e6) || a.name.localeCompare(b.name, 'hu', { numeric: true })));
    // Előbb a rendes évadok, utána a különkiadások és az extrák.
    return [...map.values()].sort((a, b) => (a.number || 997) - (b.number || 997));
  }, [episodes, series.name]);

  const current = seasons.find((s) => s.number === season) || seasons.find((s) => s.number < EXTRA && s.eps.some((e) => !e.played)) || seasons[0];
  const seasonLabel = (s) => (s.number === UNSORTED ? 'Besorolatlan' : s.number === EXTRA ? 'Extrák' : s.number === 0 ? 'Különleges' : `${s.number}. évad`);

  // Hány részben van meg az egyes nyelvű hang (a ráadások és a kommentárok nélkül).
  const audioLanguages = useMemo(() => {
    const eps = (episodes || []).filter((e) => e.seasonNumber !== EXTRA && audio?.get(e.id)?.length);
    const count = new Map();
    eps.forEach((e) => new Set(audio.get(e.id).filter((a) => !a.commentary).map((a) => a.language || 'ismeretlen nyelv')).forEach((l) => count.set(l, (count.get(l) || 0) + 1)));
    return [...count].sort((a, b) => b[1] - a[1]).map(([l, n]) => (n === eps.length ? l : `${l} (${n}/${eps.length} rész)`)).join(', ');
  }, [episodes, audio]);

  const unplayedTotal = (episodes || []).filter((e) => !e.played).length;
  useEffect(() => {
    if (episodes) onUnplayedChange(series.id, unplayedTotal);
  }, [unplayedTotal, episodes, series.id, onUnplayedChange]);

  const applyPlayed = (ids, played) => {
    setSeason((cur) => cur ?? current?.number ?? null); // a megjelölés ne ugorjon másik évadra
    setEpisodes((prev) => {
      const next = prev.map((e) => (ids.has(e.id) ? { ...e, played } : e));
      writeEpisodes(series.id, next);
      return next;
    });
  };

  const toggleEpisode = async (ep) => {
    const next = !ep.played;
    applyPlayed(new Set([ep.id]), next);
    try {
      await setPlayedState({ baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId, itemId: ep.id, played: next });
    } catch (err) {
      applyPlayed(new Set([ep.id]), !next);
      showToast(err.message);
    }
  };

  // Egész évad: az epizódokat egyenként állítjuk (biztos, szerverfüggetlen megoldás).
  const markSeason = async (g, played) => {
    const targets = g.eps.filter((e) => e.played !== played);
    if (!targets.length) return;
    const ids = new Set(targets.map((e) => e.id));
    applyPlayed(ids, played);
    const failed = [];
    for (const e of targets) {
      try {
        await setPlayedState({ baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId, itemId: e.id, played });
      } catch {
        failed.push(e.id);
      }
    }
    if (failed.length) {
      applyPlayed(new Set(failed), !played);
      showToast(`${failed.length} epizód állapotát nem sikerült menteni.`);
    }
  };

  // Párosított epizódnál a gyűjtött comptroller-lista, egyébként a Jellyfinben lévő marad (undefined).
  const compsFor = (ep) => {
    const c = wikiMatches.get(ep.id)?.entry?.c;
    return c && c.length ? c : undefined;
  };
  const labelFor = (ep) => {
    const entry = wikiMatches.get(ep.id)?.entry;
    return episodeLabel(entry?.hn ?? entry?.n, entry?.d || entry?.r || String(ep.premiereDate || '').slice(0, 10));
  };
  const saveGuests = async (ep, guests, quiet = false, overview = '') => {
    // Aki comptrollerként szerepel, azt nem mentjük vendégként is (külön sorban látszik).
    const comps = compsFor(ep);
    const onlyGuests = comps ? guests.filter((g) => !comps.includes(g)) : guests;
    const r = await setEpisodeGuests({ baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId, itemId: ep.id, guests: onlyGuests, overview, comptrollers: comps, label: labelFor(ep), title: ep.baseTitle ? '' : wikiMatches.get(ep.id)?.entry?.t || '' });
    setEpisodes((prev) => {
      const next = prev.map((e) => (e.id === ep.id ? { ...e, name: r.name, baseTitle: r.baseTitle, guests: r.guests, comptrollers: r.comptrollers || e.comptrollers, overview: r.overview || e.overview } : e));
      writeEpisodes(series.id, next);
      return next;
    });
    if (!quiet) showToast('Vendégek mentve. A Jellyfin az NFO-fájlt a háttérben írja.');
  };
  // Harmontown: vendégjavaslatok a wikiből (csak pontos címegyezésnél), tömeges alkalmazással.
  const harm = isHarmontown(series.name);
  const [wiki, setWiki] = useState(null);
  const [bulk, setBulk] = useState(null);
  useEffect(() => {
    if (harm) loadHarmontownWiki().then(setWiki).catch(() => {});
  }, [harm]);
  const wikiMatches = useMemo(() => {
    const m = new Map();
    if (!harm || !wiki || !episodes) return m;
    // Abszolút a számozás, ha nincs ismétlődő epizódszám (különben az évadok újraindulnak, a sorszám nem használható).
    const nums = episodes.filter((e) => e.number != null).map((e) => e.number);
    const absoluteNumbers = nums.length > 0 && new Set(nums).size === nums.length;
    for (const e of episodes) {
      const hit = matchWikiEpisode(e, wiki, { absoluteNumbers });
      if (hit) m.set(e.id, hit);
    }
    return m;
  }, [harm, wiki, episodes]);
  const pending = [...wikiMatches.entries()]
    .map(([id, hit]) => ({ ep: (episodes || []).find((e) => e.id === id), hit }))
    .filter(({ ep, hit }) => {
      if (!ep || hit.conflict) return false;
      const wantGuests = hit.guests.filter((g) => !(hit.entry?.c || []).includes(g));
      const guestsDiffer = wantGuests.length > 0 && wantGuests.join('|') !== ep.guests.join('|');
      const missingOverview = !ep.overview && Boolean(hit.entry?.desc);
      const c = hit.entry?.c || [];
      const compsDiffer = c.length > 0 && c.join('|') !== (ep.comptrollers || []).join('|');
      return guestsDiffer || missingOverview || compsDiffer || ep.name !== composeEpisodeTitle(ep.baseTitle || hit.entry?.t, episodeLabel(hit.entry?.hn ?? hit.entry?.n, hit.entry?.d || hit.entry?.r || String(ep.premiereDate || '').slice(0, 10)));
    });
  const conflicts = [...wikiMatches.values()].filter((h) => h.conflict).length;
  // Személyre szűrés (vendég vagy szereplő): az összes évad epizódjai közül azok, amelyekben szerepel.
  const [person, setPerson] = useState(null);
  const pickPerson = (name) => setPerson((p) => (p === name ? null : name));
  const guestsOf = (e) => {
    const hit = wikiMatches.get(e.id);
    return e.guests.length ? e.guests : hit && !hit.conflict ? hit.guests : [];
  };
  // Harmontown: epizódszám szerinti sorrend (a podcast saját száma: RSS/wiki, ennek hiányában a címből vagy a Jellyfinből).
  // A számozatlan részek (pl. „lost”) a dátumuk szerint a megelőző számozott epizód után állnak.
  const numberOrder = useMemo(() => {
    const map = new Map();
    if (!harm || !episodes) return map;
    const t = (e) => (e.premiereDate ? Date.parse(e.premiereDate) : 0) || 0;
    const num = (e) => {
      const entry = wikiMatches.get(e.id)?.entry;
      const w = entry ? entry.hn ?? entry.n : null;
      if (w != null && /^\d+$/.test(String(w))) return Number(w);
      if (e.titleNumber != null) return e.titleNumber;
      return e.seasonNumber === 0 ? null : e.number;
    };
    let last = 0;
    [...episodes].sort((a, b) => t(a) - t(b)).forEach((e) => {
      const n = num(e);
      if (n != null) {
        last = n;
        map.set(e.id, n);
      } else map.set(e.id, last + 0.5);
    });
    return map;
  }, [harm, episodes, wikiMatches]);
  const ordered = (list) =>
    harm && numberOrder.size
      ? [...list].sort((a, b) => (numberOrder.get(a.id) ?? 1e6) - (numberOrder.get(b.id) ?? 1e6) || (Date.parse(a.premiereDate) || 0) - (Date.parse(b.premiereDate) || 0))
      : list;
  const shownEps = ordered(
    person
      ? seasons.flatMap((s) => s.eps).filter((e) => guestsOf(e).includes(person) || e.actors.includes(person) || (e.comptrollers?.length ? e.comptrollers : wikiMatches.get(e.id)?.entry?.c || []).includes(person))
      : current?.eps || []
  );
  const applyAll = async () => {
    setBulk({ done: 0, total: pending.length, failed: 0 });
    let done = 0;
    let failed = 0;
    for (const { ep, hit } of pending) {
      try {
        await saveGuests(ep, hit.guests.length ? hit.guests : ep.guests, true, ep.overview ? '' : hit.entry?.desc || '');
      } catch {
        failed += 1;
      }
      done += 1;
      setBulk({ done, total: pending.length, failed });
    }
    showToast(failed ? `${done - failed} epizód mentve, ${failed} nem sikerült.` : `${done} epizód vendégei mentve.`);
    setBulk(null);
  };
  const apple = isAppleDevice();
  const playUrlOf = (ep) =>
    apple ? infusePlayUrl({ serverUrl: conn.serverUrl, accessToken: conn.accessToken, itemId: ep.id, name: ep.name }) : null;
  const seasonAllPlayed = current ? current.eps.every((e) => e.played) : false;

  return (
    <div
      className="!mt-0 fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] bottom-0 z-[39] bg-slate-950 sm:bg-black/70 sm:p-5 sm:flex sm:items-start sm:justify-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="relative h-full sm:h-auto sm:max-h-full w-full sm:max-w-3xl flex flex-col overflow-hidden bg-slate-950 sm:rounded-2xl sm:border sm:border-slate-800" role="dialog" aria-modal="true" aria-label={series.name}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Bezárás"
          className="absolute top-3 right-3 z-10 inline-flex items-center justify-center w-9 h-9 rounded-full bg-slate-900/90 border border-slate-700 text-slate-200 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      <div className="overflow-y-auto px-4 sm:px-5 pt-4 sm:pt-5 pb-8">
        <div className="flex gap-4">
          {series.posterUrl && <img src={series.posterUrl} alt="" className="shrink-0 self-start w-20 sm:w-28 aspect-[2/3] object-cover rounded-lg bg-slate-900" />}
          <div className="min-w-0 flex-1">
        <h2 className="pr-11 text-xl sm:text-2xl font-extrabold text-white leading-tight">{series.name}</h2>
        <p className="mt-1 text-xs text-slate-400">
          {[
            series.year ? (series.endYear && series.endYear !== series.year ? `${series.year}–${series.endYear}` : series.year) : null,
            series.status === 'Continuing' ? 'Fut' : series.status === 'Ended' ? 'Befejezett' : null,
            series.genres.slice(0, 3).join(', ') || null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {audioLanguages && <p className="mt-1 text-xs text-slate-300"><span className="text-slate-500">Hangsávok: </span>{audioLanguages}</p>}
        {series.overview && (
          <button type="button" onClick={() => setAbout((v) => !v)} aria-expanded={about} className={`mt-2 text-left text-xs sm:text-sm text-slate-300 leading-relaxed ${about ? '' : 'line-clamp-3'}`}>
            {series.overview}
          </button>
        )}
        <button
          type="button"
          onClick={() => setIdentifyOpen(true)}
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 hover:border-brand-500/60 px-2.5 py-1 text-xs text-slate-300"
        >
          <Search className="w-3.5 h-3.5" /> Azonosítás
        </button>
          </div>
        </div>
        {identifyOpen && (
          <IdentifyModal
            item={series}
            kind="Series"
            connection={conn}
            onClose={() => setIdentifyOpen(false)}
            onDone={onIdentified}
          />
        )}
        {people && (people.creators.length > 0 || people.actors.length > 0) && (
          <div className="mt-3 space-y-1 text-xs leading-relaxed">
            {people.creators.length > 0 && (
              <p className="text-slate-400"><span className="text-slate-500">Alkotók: </span>{people.creators.join(', ')}</p>
            )}
            {people.actors.length > 0 && (
              <p className={`text-slate-400 ${about ? '' : 'line-clamp-1'}`}><span className="text-slate-500">Szereplők: </span>{people.actors.join(', ')}</p>
            )}
          </div>
        )}

        {error && <p className="mt-6 text-sm text-rose-400">{error}</p>}
        {!episodes && !error && (
          <p className="mt-6 flex items-center gap-2 text-sm text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin" /> Epizódok betöltése…
          </p>
        )}

        {episodes && seasons.length > 0 && (
          <>
            {harm && wiki && (
              <div className="mt-5 rounded-xl bg-slate-900/70 border border-slate-800 p-3 text-xs text-slate-300 space-y-2">
                <p>
                  Vendégek és leírások (<span className="text-slate-400">wiki + harmonsearch, cím, sorszám és dátum alapján</span>):{' '}
                  <b className="text-white">{wikiMatches.size - conflicts}</b> epizódhoz van egyezés, ebből <b className="text-white">{pending.length}</b>-nál van még menteni való (vendég vagy hiányzó leírás).
                  {conflicts > 0 && <span className="text-amber-300"> {conflicts} epizódnál ellentmondanak a jelek (cím / sorszám / dátum), ezek kimaradnak.</span>}
                </p>
                <p className="text-[11px] text-slate-500">
                  A vendégek a wikiből, az epizódleírásokból (vendég-comptrollerek is) és a „Featuring” felsorolásokból lettek összegyűjtve. Ahol a leírás nem nevez meg vendéget, ott a ceruza gombbal kézzel adhatók meg. A vendégek nem kerülnek a címbe. App-verzió: {typeof __BUILD__ === 'string' ? __BUILD__ : 'fejlesztői'}. A meglévő Jellyfin-leírást a mentés nem írja felül.
                </p>
                {pending.length > 0 && (
                  <button
                    type="button"
                    onClick={applyAll}
                    disabled={Boolean(bulk)}
                    className="rounded-lg bg-gradient-to-r from-blue-500 to-violet-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                  >
                    {bulk ? `Mentés… ${bulk.done}/${bulk.total}` : `Mind alkalmazása (${pending.length})`}
                  </button>
                )}
              </div>
            )}
            <div className={`mt-4 flex gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 ${isHarmontown(series.name) ? 'hidden' : ''}`}>
              {seasons.map((s) => {
                const done = s.eps.every((e) => e.played);
                return (
                  <button
                    key={s.number}
                    type="button"
                    onClick={() => { setSeason(s.number); setPerson(null); }}
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                      current?.number === s.number
                        ? 'bg-gradient-to-r from-blue-500 to-violet-600 border-transparent text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-brand-500/50'
                    }`}
                  >
                    {seasonLabel(s)}
                    {done && <Check className="w-3 h-3" />}
                  </button>
                );
              })}
            </div>
            {current && !person && (
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  {current.eps.length} epizód · {current.eps.filter((e) => !e.played).length} nem látott
                </p>
                <button
                  type="button"
                  onClick={() => markSeason(current, !seasonAllPlayed)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold border bg-slate-900 border-slate-700 text-slate-300 hover:border-violet-500/60 hover:text-violet-200 transition"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {isHarmontown(series.name) ? (seasonAllPlayed ? 'Mind: nem látott' : 'Mind: látott') : seasonAllPlayed ? 'Évad: nem látott' : 'Évad: látott'}
                </button>
              </div>
            )}
            {person && (
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                <span>
                  Szűrő: <b className="text-violet-200">{person}</b> · {shownEps.length} epizód
                </span>
                <button
                  type="button"
                  onClick={() => setPerson(null)}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-violet-500/60"
                >
                  <X className="w-3 h-3" /> Szűrő törlése
                </button>
              </div>
            )}
            <ul className="mt-3 space-y-2.5">
              {shownEps.map((ep) => (
                <EpisodeRow
                  key={ep.id}
                  ep={ep}
                  audio={audio?.get(ep.id)}
                  onToggle={toggleEpisode}
                  onSaveGuests={isHarmontown(series.name) ? saveGuests : null}
                  suggestion={wikiMatches.get(ep.id) || null}
                  flat={harm}
                  onPerson={pickPerson}
                  activePerson={person}
                  playUrl={playUrlOf(ep)}
                  onSubtitles={
                    onOpenSubtitles
                      ? (e) =>
                          onOpenSubtitles({
                            id: e.id,
                            name: `${series.name} · ${e.noSeason ? 'Besorolatlan' : e.seasonNumber === EXTRA ? 'Extra' : e.seasonNumber === 0 ? 'Különleges' : `S${String(e.seasonNumber).padStart(2, '0')}`}${
                              e.number != null ? `E${String(e.number).padStart(2, '0')}` : ''
                            } – ${e.name}`,
                          })
                      : null
                  }
                />
              ))}
            </ul>
          </>
        )}
        {episodes && seasons.length === 0 && <p className="mt-6 text-sm text-slate-400">Ehhez a sorozathoz nincs epizód a Jellyfinben.</p>}
      </div>
      </div>
    </div>
  );
}

// Műfaj-kategóriák: a Jellyfin műfajai, plusz mindig jelen lévő "Anime" és "Food" (gasztro). A TMDb nem ad Food műfajt,
// ezért a címkékből, a műfajokból és a leírásból következtetjük (shortcut: kulcsszavas találgatás, a Jellyfinben javítható a műfaj).
const FOOD_RE = /\b(food|cooking|cook|culinary|cuisine|gastro\w*|chef|baking|bake|restaurant|kitchen)\b|főz|konyha|étterem|gasztro/i;
const ANIME_RE = /\banime\b/i;
function categoriesOf(s) {
  const cats = new Set((s.genres || []).map((g) => (ANIME_RE.test(g) ? 'Anime' : FOOD_RE.test(g) ? 'Food' : g)));
  const tags = (s.tags || []).join(' ');
  const japanese = (s.countries || []).some((c) => /^(JP|Japan)$/i.test(c));
  if (ANIME_RE.test(tags) || (japanese && cats.has('Animation'))) cats.add('Anime');
  if (FOOD_RE.test(tags) || (['Reality', 'Documentary', 'Talk'].some((g) => cats.has(g)) && FOOD_RE.test(s.overview || ''))) cats.add('Food');
  return cats;
}

export default function SeriesPage({ conn, showToast, onOpenSubtitles, refreshNonce = 0 }) {
  const imgArgs = { baseUrl: conn.baseUrl, accessToken: conn.accessToken };
  const [list, setList] = useState(() => {
    const c = readSeriesList(conn.userId);
    return c ? applyEnglish(withSeriesImages(c, imgArgs)) : null;
  });
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [prefs, setPrefs] = useState(readPrefs);
  const [openSeries, setOpenSeries] = useState(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    let alive = true;
    setError('');
    fetchSeriesList({ baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId })
      .then((l) => {
        if (!alive) return;
        writeSeriesList(conn.userId, l);
        setList(applyEnglish(withSeriesImages(l, imgArgs)));
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn.baseUrl, conn.accessToken, conn.userId]);

  // Angol címek: a még nem ismert TMDb-azonosítókhoz a dometeka-tv-titles függvény adja a címet (egyszer, utána gyorsítótárból).
  useEffect(() => {
    const en = readEnglish();
    const ids = [...new Set((list || []).filter((s) => s.tmdbId && !(s.tmdbId in en)).map((s) => s.tmdbId))];
    if (!ids.length) return undefined;
    let alive = true;
    (async () => {
      for (let i = 0; i < ids.length; i += 40) {
        const part = ids.slice(i, i + 40);
        const { data, error } = await supabase.functions.invoke('dometeka-tv-titles', { body: { tmdb_ids: part } });
        if (error || !data?.titles) return; // shortcut: hiba esetén a következő betöltésnél újrapróbálja, addig az eredeti cím látszik
        const cur = readEnglish();
        part.forEach((id) => {
          if (!data.failed?.includes(id)) cur[id] = data.titles[id] || '';
        });
        writeEnglish(cur);
        if (alive) setList((prev) => (prev ? applyEnglish(prev) : prev));
      }
    })();
    return () => {
      alive = false;
    };
  }, [list]);

  // Frissítés: új fájlok keresése a szerveren, lista újratöltése, és a hiányos (leírás/borító nélküli)
  // sorozatok metaadatának pótlása a Jellyfinen át (TMDb). A szerver ezt a háttérben végzi, ezért
  // a listát később még kétszer újratöltjük.
  const [refreshing, setRefreshing] = useState(false);
  const listRef = React.useRef(list);
  listRef.current = list;
  const busyRef = React.useRef(false);
  const runRefresh = React.useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRefreshing(true);
    const args = { baseUrl: conn.baseUrl, accessToken: conn.accessToken, userId: conn.userId };
    const before = new Set((listRef.current || []).map((x) => x.id));
    const load = async () => {
      const l = await fetchSeriesList(args);
      writeSeriesList(conn.userId, l);
      setList(applyEnglish(withSeriesImages(l, args)));
      return l;
    };
    try {
      await scanLibrary(args).catch(() => false);
      const first = await load();
      const incomplete = first.filter((x) => !x.overview || !x.posterTag).slice(0, 20);
      await Promise.all(incomplete.map((x) => refreshItemMetadata({ ...args, itemId: x.id }).catch(() => false)));
      await new Promise((r) => setTimeout(r, 8000));
      await load();
      await new Promise((r) => setTimeout(r, 12000));
      const last = await load();
      const added = last.filter((x) => !before.has(x.id)).length;
      showToast(
        added > 0
          ? `${added} új sorozat került be.${incomplete.length ? ` ${incomplete.length} sorozat adatait frissítettem.` : ''}`
          : incomplete.length
            ? `Nincs új sorozat; ${incomplete.length} hiányos sorozat adatait frissítettem.`
            : 'Nincs új sorozat, az adatok naprakészek.'
      );
    } catch (e) {
      showToast(`A frissítés nem sikerült: ${e.message}`);
    } finally {
      busyRef.current = false;
      setRefreshing(false);
    }
  }, [conn.baseUrl, conn.accessToken, conn.userId, showToast]);
  const lastNonce = React.useRef(null);
  useEffect(() => {
    // Első betöltéskor csak akkor frissítünk, ha a Sorozatok gomb megnyomása hozta ide (nonce > 0).
    if (lastNonce.current === null) {
      lastNonce.current = refreshNonce;
      if (refreshNonce > 0) runRefresh();
      return;
    }
    if (refreshNonce !== lastNonce.current) {
      lastNonce.current = refreshNonce;
      runRefresh();
    }
  }, [refreshNonce, runRefresh]);

  const visible = useMemo(() => {
    if (!list) return [];
    const q = query.trim().toLowerCase();
    let arr = q ? list.filter((s) => (s.name + ' ' + (s.localName || '')).toLowerCase().includes(q)) : [...list];
    if (genre) arr = arr.filter((s) => categoriesOf(s).has(genre));
    const dir = prefs.desc ? -1 : 1;
    const cmp = {
      name: (a, b) => a.sortName.localeCompare(b.sortName, 'hu', { sensitivity: 'base', numeric: true }),
      year: (a, b) => (a.year || 0) - (b.year || 0),
      added: (a, b) => String(a.dateCreated).localeCompare(String(b.dateCreated)),
      episodes: (a, b) => a.episodeCount - b.episodeCount,
    }[prefs.sort];
    return arr.sort((a, b) => dir * cmp(a, b) || a.sortName.localeCompare(b.sortName, 'hu'));
  }, [list, query, prefs, genre]);

  const genreCounts = useMemo(() => {
    const m = new Map([['Anime', 0], ['Food', 0]]);
    for (const s of list || []) for (const g of categoriesOf(s)) m.set(g, (m.get(g) || 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [list]);

  const onUnplayedChange = React.useCallback((id, n) => {
    setList((prev) => (prev ? prev.map((s) => (s.id === id && s.unplayed !== n ? { ...s, unplayed: n } : s)) : prev));
  }, []);
  const closeDetail = React.useCallback(() => setOpenSeries(null), []);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Keresés a sorozatok között…"
            aria-label="Sorozat keresése"
            className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-9 pr-3 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
          />
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1 sm:flex-none">
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              aria-label="Műfaj"
              className="appearance-none w-full rounded-xl bg-slate-900 border border-slate-800 pl-3 pr-8 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            >
              <option value="">Minden műfaj</option>
              {genreCounts.map(([g, n]) => (
                <option key={g} value={g}>{g === 'Food' ? 'Food / Gasztro' : g} ({n})</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          </div>
          <div className="relative flex-1 sm:flex-none">
            <select
              value={prefs.sort}
              onChange={(e) => setPrefs((p) => ({ ...p, sort: e.target.value }))}
              aria-label="Rendezés"
              className="appearance-none w-full rounded-xl bg-slate-900 border border-slate-800 pl-3 pr-8 py-2 text-sm text-slate-100 focus:border-brand-500 focus:outline-none"
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          </div>
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, desc: !p.desc }))}
            aria-label={prefs.desc ? 'Csökkenő sorrend' : 'Növekvő sorrend'}
            title={prefs.desc ? 'Csökkenő' : 'Növekvő'}
            className="inline-flex items-center justify-center w-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:border-brand-500/50"
          >
            {prefs.desc ? <ArrowUpAZ className="w-4 h-4" /> : <ArrowDownAZ className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={runRefresh}
            disabled={refreshing}
            aria-label="Sorozatok frissítése"
            title="Új sorozatok és hiányzó adatok keresése"
            className="inline-flex items-center justify-center w-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:border-brand-500/50 disabled:opacity-60"
          >
            <RefreshIcon className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setPlanOpen(true)}
            aria-label="Átnevezési terv"
            title="Átnevezési terv a fájlokhoz (csak olvas)"
            className="inline-flex items-center justify-center w-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:border-brand-500/50"
          >
            <FileText className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setAuditOpen(true)}
            aria-label="Epizódok ellenőrzése"
            title="Epizódok azonosításának ellenőrzése az összes sorozatnál"
            className="inline-flex items-center justify-center w-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:border-brand-500/50"
          >
            <ListChecks className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!list && !error && (
        <p className="flex items-center gap-2 text-sm text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin" /> Sorozatok betöltése…
        </p>
      )}
      {list && (
        <>
          <p className="text-xs text-slate-500">{visible.length} sorozat</p>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
            {visible.map((s) => (
              <SeriesCard key={s.id} s={s} onOpen={setOpenSeries} />
            ))}
          </div>
          {visible.length === 0 && <p className="text-sm text-slate-500">Nincs találat.</p>}
        </>
      )}

      {auditOpen && <EpisodeAuditModal conn={conn} onClose={() => setAuditOpen(false)} />}
      {planOpen && <RenamePlanModal conn={conn} onClose={() => setPlanOpen(false)} />}
      {openSeries && (
        <SeriesDetail
          series={openSeries}
          conn={conn}
          onClose={closeDetail}
          onUnplayedChange={onUnplayedChange}
          showToast={showToast}
          onOpenSubtitles={onOpenSubtitles}
          onIdentified={runRefresh}
        />
      )}
    </div>
  );
}
