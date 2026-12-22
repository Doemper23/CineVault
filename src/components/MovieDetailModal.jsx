import React, { useEffect, useState } from 'react';
import { X, Star, Globe, Tag, Plus, Check, Eye, ExternalLink, Play, MonitorPlay, Volume2, Subtitles, Trash2, Search } from 'lucide-react';
import { directorsOf } from '../services/jellyfinApi';
import SimilarMovies from './SimilarMovies';
import FitBadge from './FitBadge';
import { combinedScore, tmdbValue, scoreTone } from '../services/ratings';


const ACTORS_SHOWN = 8;

// Kattintható névsor: a névre kattintva a Könyvtár erre a személyre szűr.
function PeopleRow({ label, role, names, onSelectPerson, limit }) {
  const [expanded, setExpanded] = useState(false);
  if (!names?.length) return null;
  const shown = limit && !expanded ? names.slice(0, limit) : names;
  const hidden = names.length - shown.length;
  return (
    <div>
      <span className="text-slate-500 block mb-1">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => onSelectPerson?.(name, role)}
            title={`${name} filmjei a könyvtárban`}
            className="rounded-md bg-slate-800 hover:bg-violet-500/25 border border-slate-700 hover:border-violet-500/50 px-2 py-0.5 text-slate-200 hover:text-white transition"
          >
            {name}
          </button>
        ))}
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="px-1.5 py-0.5 text-brand-400 hover:underline"
          >
            +{hidden} további
          </button>
        )}
      </div>
    </div>
  );
}

// Technikai adatok: felbontás, HDR, kódekek, hangsávok, feliratok – egységes formában, verziónként.
function TechSpecs({ movieId, loadTechSpecs }) {
  const [state, setState] = useState({ status: 'loading', specs: null, error: '' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', specs: null, error: '' });
    loadTechSpecs(movieId)
      .then((specs) => !cancelled && setState({ status: 'ready', specs, error: '' }))
      .catch((err) => !cancelled && setState({ status: 'error', specs: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [movieId, loadTechSpecs]);

  const Row = ({ label, children }) =>
    children ? (
      <div className="flex gap-2">
        <span className="text-slate-500 w-24 shrink-0">{label}</span>
        <span className="text-slate-200 min-w-0">{children}</span>
      </div>
    ) : null;

  if (state.status === 'loading') return <p className="text-slate-500">Technikai adatok betöltése…</p>;
  if (state.status === 'error') return <p className="text-slate-500">{state.error}</p>;
  const sources = state.specs?.sources || [];
  if (!sources.length) return <p className="text-slate-500">Ehhez a filmhez nincs fájladat a Jellyfinben.</p>;

  return (
    <div className="space-y-3">
      {sources.map((src, i) => (
        <div key={i} className="space-y-1.5">
          {sources.length > 1 && <p className="text-slate-400 font-semibold">{i + 1}. verzió{src.name ? `: ${src.name}` : ''}</p>}
          <FitBadge src={src} />
          {src.summary.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-1">
              {src.summary.map((s) => (
                <span key={s} className="rounded-md bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 font-bold text-sky-300">
                  {s}
                </span>
              ))}
            </div>
          )}
          {src.video && (
            <>
              <Row label="Felbontás">
                {[src.video.resolution, src.video.pixels].filter(Boolean).join(' · ')}
              </Row>
              <Row label="Kép">
                {[src.video.range, src.video.codec, src.video.bitDepth, src.video.frameRate, src.video.bitrate].filter(Boolean).join(' · ')}
              </Row>
            </>
          )}
          {src.audio.length > 0 && (
            <Row label="Hang">
              <span className="flex flex-col gap-0.5">
                {src.audio.map((a, j) => (
                  <span key={j}>
                    {[a.language || 'Ismeretlen nyelv', a.format, a.channels, a.bitrate].filter(Boolean).join(' · ')}
                    {a.lossless && <span className="ml-1.5 text-[10px] font-bold text-emerald-300">VESZTESÉGMENTES</span>}
                    {a.commentary && <span className="ml-1.5 text-slate-500">(kommentár)</span>}
                  </span>
                ))}
              </span>
            </Row>
          )}
          <Row label="Felirat">
            {src.subtitleLanguages.length
              ? src.subtitleLanguages.join(', ')
              : src.subtitleCount
                ? `${src.subtitleCount} felirat (nyelv nincs megadva)`
                : 'nincs'}
          </Row>
          <Row label="Fájl">{[src.container, src.size, src.totalBitrate && `össz. ${src.totalBitrate}`].filter(Boolean).join(' · ')}</Row>
        </div>
      ))}
    </div>
  );
}

const shortVotes = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}e` : String(n));

// Kompakt értékelés-sáv: forrásonként egy kis csempe (név, érték, szavazatszám).
function RatingStrip({ movie }) {
  const combined = combinedScore(movie);
  const items = [
    combined !== null && {
      label: 'Értékelés',
      value: combined.toFixed(1),
      tone: scoreTone(combined).text,
      main: true,
    },
    movie.imdbRating > 0 && {
      label: 'IMDb',
      value: movie.imdbRating.toFixed(1),
      votes: movie.imdbVotes,
      tone: 'text-yellow-300',
      href: movie.imdbKey ? `https://www.imdb.com/title/${movie.imdbKey}/` : null,
    },
    tmdbValue(movie) !== null && { label: 'TMDb', value: tmdbValue(movie).toFixed(1), votes: movie.tmdbVotes, tone: 'text-sky-300' },
    movie.letterboxdRating > 0 && {
      label: 'LB',
      value: movie.letterboxdRating.toFixed(1),
      votes: movie.letterboxdVotes,
      tone: 'text-orange-300',
      href: movie.letterboxdSlug ? `https://letterboxd.com/film/${movie.letterboxdSlug}/` : null,
    },
    movie.criticRating > 0 && { label: 'RT', value: `${movie.criticRating}%`, tone: 'text-emerald-300' },
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <div className="mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it) => {
        const Tag = it.href ? 'a' : 'div';
        return (
          <Tag
            key={it.label}
            {...(it.href ? { href: it.href, target: '_blank', rel: 'noopener noreferrer' } : {})}
            title={it.main ? 'Az IMDb, a Letterboxd, a TMDb és a Rotten Tomatoes szavazatszámmal súlyozott átlaga' : undefined}
            className={`rounded-xl border px-1 py-1.5 text-center ${
              it.main ? `bg-slate-950/70 border-2 ${scoreTone(combined).border}` : 'bg-slate-800/60 border-slate-700/60'
            }`}
          >
            <span className="block text-[9px] text-slate-500 truncate">{it.label}</span>
            <span className={`block text-base font-extrabold leading-tight ${it.tone}`}>{it.value}</span>
            {it.votes > 0 && <span className="block text-[9px] text-slate-500">{shortVotes(it.votes)}</span>}
          </Tag>
        );
      })}
    </div>
  );
}

// Ikonos műveletgomb apró felirattal (iOS-stílusú műveletsor).
function ActionButton({ label, icon, onClick, href, active }) {
  const cls = `flex flex-col items-center gap-1 rounded-xl py-2 transition ${
    active ? 'bg-violet-600 text-white' : 'bg-slate-800/70 text-slate-300 hover:text-white'
  }`;
  const inner = (
    <>
      {icon}
      <span className="text-[10px] font-semibold">{label}</span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} aria-pressed={active === undefined ? undefined : !!active} className={cls}>
      {inner}
    </button>
  );
}

export default function MovieDetailModal({
  movie,
  onClose,
  isInAnyList,
  onOpenAddList,
  onTogglePlayed,
  onSelectPerson,
  jellyfinUrl,
  infuseUrl,
  loadTechSpecs,
  onDelete,
  onOpenSubtitles,
  onIdentify,
  specsNonce = 0,
  allMovies,
  onSelectMovie,
}) {
  const scroller = React.useRef(null);
  const [bgFailed, setBgFailed] = React.useState(false);
  React.useEffect(() => {
    setBgFailed(false);
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [movie?.id]);
  if (!movie) return null;
  const directors = directorsOf(movie);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        ref={scroller}
        className="w-full max-w-xl rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-2xl max-h-[88vh] overflow-y-auto"
      >
        {(movie.backdropUrl || movie.posterUrl) && (
          <div className="relative -mx-6 -mt-6 mb-3 h-40 overflow-hidden rounded-t-2xl bg-slate-950">
            <img
              src={movie.backdropUrl && !bgFailed ? movie.backdropUrl : movie.posterUrl}
              alt=""
              decoding="async"
              onError={() => setBgFailed(true)}
              className={`absolute inset-0 w-full h-full object-cover ${movie.backdropUrl && !bgFailed ? 'opacity-70' : 'opacity-40 blur-xl scale-125'}`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/40 to-transparent" />
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Bezárás"
          className="sticky top-0 float-right -mt-2 -mr-2 z-10 rounded-full p-2 bg-slate-950/60 backdrop-blur text-slate-300 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-400 mb-1">
              {[movie.year, movie.runtimeMinutes ? `${movie.runtimeMinutes} perc` : null].filter(Boolean).join(' · ')}
              {movie.officialRating && movie.officialRating !== 'NR' && (
                <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 font-medium">{movie.officialRating}</span>
              )}
            </p>
            <h2 className="text-2xl font-extrabold text-white leading-tight">{movie.name}</h2>
            {movie.originalTitle && movie.originalTitle !== movie.name && (
              <p className="text-sm text-slate-400 italic">{movie.originalTitle}</p>
            )}
          </div>
        </div>

        <RatingStrip movie={movie} />

        <div className="mt-4 mb-5 space-y-3">
          {infuseUrl && (
            <a
              href={infuseUrl}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold bg-orange-500 hover:bg-orange-400 text-white transition"
            >
              <Play className="w-4 h-4 fill-white" />
              Lejátszás
            </a>
          )}
          <div className={`grid ${onIdentify ? 'grid-cols-5' : 'grid-cols-4'} gap-2`}>
            <ActionButton
              label={movie.played ? 'Látva' : 'Nem látott'}
              active={movie.played}
              onClick={() => onTogglePlayed(movie.id)}
              icon={<Eye className="w-5 h-5" />}
            />
            <ActionButton
              label="Lista"
              active={isInAnyList}
              onClick={() => onOpenAddList(movie)}
              icon={isInAnyList ? <Check className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            />
            {onOpenSubtitles && !String(movie.id).startsWith('demo-') ? (
              <ActionButton label="Felirat" onClick={() => onOpenSubtitles(movie)} icon={<Subtitles className="w-5 h-5" />} />
            ) : (
              <span />
            )}
            {onIdentify && !String(movie.id).startsWith('demo-') ? (
              <ActionButton label="Azonosítás" onClick={() => onIdentify(movie)} icon={<Search className="w-5 h-5" />} />
            ) : onIdentify ? (
              <span />
            ) : null}
            {jellyfinUrl ? (
              <ActionButton label="Jellyfin" href={jellyfinUrl} icon={<ExternalLink className="w-5 h-5" />} />
            ) : (
              <span />
            )}
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed mb-5">{movie.overview}</p>

        <div className="space-y-3 text-xs border-t border-slate-800 pt-4">
          {directors.length > 0 ? (
            <PeopleRow label="Rendező" role="Rendező" names={directors} onSelectPerson={onSelectPerson} />
          ) : (
            <div>
              <span className="text-slate-500 block mb-0.5">Rendező</span>
              <span className="text-slate-400">{movie.detailsLoaded === false ? 'Betöltés…' : 'Ismeretlen rendező'}</span>
            </div>
          )}
          <PeopleRow label="Írók" role="Író" names={movie.writers} onSelectPerson={onSelectPerson} />
          <PeopleRow label="Operatőr" role="Operatőr" names={movie.cinematographers} onSelectPerson={onSelectPerson} />
          <PeopleRow
            key={movie.id}
            label="Szereplők"
            role="Színész"
            names={movie.actors}
            onSelectPerson={onSelectPerson}
            limit={ACTORS_SHOWN}
          />

          {allMovies && onSelectMovie && <SimilarMovies movie={movie} movies={allMovies} onSelect={onSelectMovie} />}

          {loadTechSpecs && (
            <div className="border-t border-slate-800 pt-3">
              <span className="text-slate-500 flex items-center gap-1.5 mb-2">
                <MonitorPlay className="w-3.5 h-3.5" />
                <Volume2 className="w-3.5 h-3.5" />
                <Subtitles className="w-3.5 h-3.5" />
                Technikai adatok
              </span>
              <TechSpecs key={`${movie.id}-${specsNonce}`} movieId={movie.id} loadTechSpecs={loadTechSpecs} />
            </div>
          )}

          {movie.countries?.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              {movie.countries.map((c) => (
                <span key={c} className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                  {c}
                </span>
              ))}
            </div>
          )}

          {movie.tags?.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <Tag className="w-3.5 h-3.5 text-brand-400" />
              {movie.tags.map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-brand-500/10 border border-brand-500/25 px-2.5 py-0.5 text-brand-300"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}
        </div>

        {onDelete && (
          <div className="mt-5 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => onDelete(movie)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 py-2.5 text-sm font-bold text-white transition"
            >
              <Trash2 className="w-4 h-4" />
              Film törlése (fájllal együtt)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
