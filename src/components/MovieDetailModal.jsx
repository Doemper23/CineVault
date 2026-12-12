import React, { useEffect, useState } from 'react';
import { X, Star, Globe, Tag, Plus, Check, Eye, ExternalLink, Play, MonitorPlay, Volume2, Subtitles, Trash2 } from 'lucide-react';
import { directorsOf } from '../services/jellyfinApi';
import SimilarMovies from './SimilarMovies';
import { combinedScore, tmdbValue, scoreTone } from '../services/ratings';

const formatVotes = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}e szavazat` : `${n} szavazat`);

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
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
              <span>{movie.year}</span>
              <span>•</span>
              <span>{movie.runtimeMinutes} perc</span>
              {movie.officialRating && (
                <>
                  <span>•</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 font-medium">
                    {movie.officialRating}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-xl font-bold text-white">{movie.name}</h2>
            {movie.originalTitle && movie.originalTitle !== movie.name && (
              <p className="text-sm text-slate-400 italic">{movie.originalTitle}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 my-4">
          {movie.imdbRating > 0 && (
            <a
              href={movie.imdbKey ? `https://www.imdb.com/title/${movie.imdbKey}/` : undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-yellow-500/15 border border-yellow-500/30 px-3 py-1.5 text-xs font-bold text-yellow-300 hover:bg-yellow-500/25"
            >
              IMDb: {movie.imdbRating.toFixed(1)}
              {movie.imdbVotes > 0 && <span className="font-normal text-yellow-300/70">({formatVotes(movie.imdbVotes)})</span>}
            </a>
          )}
          {tmdbValue(movie) !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500/15 border border-brand-500/30 px-3 py-1.5 text-xs font-bold text-brand-300">
              <Star className="w-3.5 h-3.5 fill-brand-400 text-brand-400" />
              TMDb: {tmdbValue(movie).toFixed(1)}
              {movie.tmdbVotes > 0 && <span className="font-normal text-brand-300/70">({formatVotes(movie.tmdbVotes)})</span>}
            </span>
          )}
          {movie.letterboxdRating > 0 && (
            <a
              href={movie.letterboxdSlug ? `https://letterboxd.com/film/${movie.letterboxdSlug}/` : undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500/15 border border-orange-500/30 px-3 py-1.5 text-xs font-bold text-orange-300 hover:bg-orange-500/25"
            >
              Letterboxd: {movie.letterboxdRating.toFixed(2)}
              {movie.letterboxdVotes > 0 && (
                <span className="font-normal text-orange-300/70">({formatVotes(movie.letterboxdVotes)})</span>
              )}
            </a>
          )}
          {movie.criticRating > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-bold text-emerald-300">
              Rotten Tomatoes: {movie.criticRating}%
            </span>
          )}
          {combinedScore(movie) !== null && (
            <span
              title="Értékelés: az IMDb, a Letterboxd, a TMDb és a Rotten Tomatoes szavazatszámmal súlyozott átlaga, kevés szavazatnál a semleges 6.5 felé húzva (0–10)"
              className={`inline-flex items-center gap-1.5 rounded-lg bg-slate-800 border px-3 py-1.5 text-xs font-bold ${scoreTone(combinedScore(movie)).text} ${scoreTone(combinedScore(movie)).border}`}
            >
              Értékelés: {combinedScore(movie).toFixed(1)}
            </span>
          )}

          {infuseUrl && (
            <a
              href={infuseUrl}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-orange-500 hover:bg-orange-400 text-white transition"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Lejátszás Infuse-ban
            </a>
          )}

          {jellyfinUrl && (
            <a
              href={jellyfinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-violet-500 hover:bg-violet-400 text-white transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Megnézem Jellyfinben
            </a>
          )}

          <button
            type="button"
            onClick={() => onTogglePlayed(movie.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
              movie.played
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {movie.played ? 'Látva' : 'Megjelölés látottként'}
          </button>

          {onOpenSubtitles && !String(movie.id).startsWith('demo-') && (
            <button
              type="button"
              onClick={() => onOpenSubtitles(movie)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border bg-slate-800 border-slate-700 text-slate-300 hover:text-white transition"
            >
              <Subtitles className="w-3.5 h-3.5" />
              Feliratok
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenAddList(movie)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isInAnyList
                ? 'bg-gradient-to-r from-blue-500 to-violet-600 text-white'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
            }`}
          >
            {isInAnyList ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            + Lista
          </button>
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
