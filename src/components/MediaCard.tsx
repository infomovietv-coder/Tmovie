import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Clapperboard, Info, Play, Plus, Star, X } from 'lucide-react';
import {
  buildMediaDetailUrl,
  buildWatchUrl,
  computeHoverCardPosition,
  extractYear,
  formatRuntime,
  resolveGenreNames,
  resolveImageUrl,
  type MediaSummary,
} from '../utils/media';
import { useApp } from '../context/AppContext';

interface HoverDetailExtra {
  runtime?: number;
  number_of_seasons?: number;
  genres?: { id: number; name: string }[];
  trailerKey?: string | null;
}

const hoverDetailCache = new Map<string, HoverDetailExtra>();
const hoverDetailInFlight = new Map<string, Promise<HoverDetailExtra | null>>();

async function fetchHoverExtra(mediaType: 'movie' | 'tv', id: number): Promise<HoverDetailExtra | null> {
  const key = `${mediaType}:${id}`;
  const cached = hoverDetailCache.get(key);
  if (cached) return cached;

  const existing = hoverDetailInFlight.get(key);
  if (existing) return existing;

  const req = fetch(`/api/media/${mediaType}/${id}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const detail = data?.detail;
      if (!detail) return null;
      const videos: { key: string; site?: string; type?: string }[] = Array.isArray(detail.videos)
        ? detail.videos
        : [];
      const trailer =
        videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer') ||
        videos.find((v) => v.site === 'YouTube') ||
        null;
      const extra: HoverDetailExtra = {
        runtime: typeof detail.runtime === 'number' ? detail.runtime : undefined,
        number_of_seasons: typeof detail.number_of_seasons === 'number' ? detail.number_of_seasons : undefined,
        genres: Array.isArray(detail.genres) ? detail.genres : undefined,
        trailerKey: trailer?.key || null,
      };
      hoverDetailCache.set(key, extra);
      return extra;
    })
    .catch(() => null)
    .finally(() => {
      hoverDetailInFlight.delete(key);
    });

  hoverDetailInFlight.set(key, req);
  return req;
}

const POPOVER_WIDTH = 322;
const POPOVER_HEIGHT = 382;

export const MediaCardSkeleton: React.FC = () => (
  <div className="animate-pulse">
    <div className="aspect-[2/3] rounded-xl bg-white/5 border border-white/8" />
    <div className="mt-2.5 space-y-1.5 px-0.5">
      <div className="h-4 w-4/5 bg-white/10 rounded" />
      <div className="h-3 w-3/5 bg-white/5 rounded" />
    </div>
  </div>
);

export const MediaCard: React.FC<{ item: MediaSummary }> = ({ item }) => {
  const { isInWatchlist, toggleWatchlist } = useApp();
  const navigate = useNavigate();

  const cardRef = useRef<HTMLElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const [imgFailed, setImgFailed] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const [extra, setExtra] = useState<HoverDetailExtra | null>(
    () => hoverDetailCache.get(`${item.media_type}:${item.id}`) || null
  );
  const [trailerOpenKey, setTrailerOpenKey] = useState<string | null>(null);

  const detailUrl = buildMediaDetailUrl(item.media_type, item.id, item.title);
  const watchUrl = buildWatchUrl(item.media_type, item.id, 1, 1);
  const watchActive = isInWatchlist(item.id, item.media_type);

  const posterSrc = imgFailed
    ? `/api/artwork/poster/${item.id}.svg`
    : resolveImageUrl(item.poster_path, item.id, 'poster', 'w500');

  const backdropPath = item.backdrop_path || item.poster_path;
  const backdropSrc = backdropFailed
    ? `/api/artwork/backdrop/${item.id}.svg`
    : resolveImageUrl(backdropPath, item.id, item.backdrop_path ? 'backdrop' : 'poster', 'w780');

  const year = extractYear(item.release_date);
  const ratingText = item.vote_average && item.vote_average > 0 ? item.vote_average.toFixed(1) : 'NR';
  const genresList = useMemo(
    () => resolveGenreNames(item.genre_ids, extra?.genres || item.genres, 3),
    [item.genre_ids, item.genres, extra?.genres]
  );

  const resolvedRuntime = extra?.runtime ?? item.runtime;
  const resolvedSeasons = extra?.number_of_seasons ?? item.number_of_seasons;
  const durationBadge =
    resolvedRuntime && resolvedRuntime > 0
      ? formatRuntime(resolvedRuntime)
      : item.media_type === 'tv' && resolvedSeasons && resolvedSeasons > 0
      ? `${resolvedSeasons} ${resolvedSeasons === 1 ? 'Season' : 'Seasons'}`
      : null;

  const isNewRelease = useMemo(() => {
    if (!item.release_date || item.release_date.length < 4) return false;
    const relYear = Number(item.release_date.slice(0, 4));
    const currentYear = new Date().getFullYear();
    return Number.isFinite(relYear) && relYear >= currentYear;
  }, [item.release_date]);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const updatePopoverPosition = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setCoords(
      computeHoverCardPosition(
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight },
        { width: Math.min(POPOVER_WIDTH, window.innerWidth - 32), height: POPOVER_HEIGHT }
      )
    );
  }, []);

  const handleCardEnter = useCallback(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) {
      return;
    }
    clearTimers();
    openTimerRef.current = window.setTimeout(() => {
      updatePopoverPosition();
      setIsHovered(true);
      void fetchHoverExtra(item.media_type, item.id).then((res) => {
        if (res) setExtra(res);
      });
    }, 150);
  }, [clearTimers, item.id, item.media_type, updatePopoverPosition]);

  const handleCardLeave = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    closeTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
    }, 110);
  }, []);

  const handlePopoverEnter = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isHovered) return;
    const handleScrollOrResize = () => setIsHovered(false);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsHovered(false);
    };
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isHovered]);

  useEffect(() => clearTimers, [clearTimers]);

  const handleTrailerClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = extra || (await fetchHoverExtra(item.media_type, item.id));
    if (res?.trailerKey) {
      setIsHovered(false);
      setTrailerOpenKey(res.trailerKey);
    } else {
      setIsHovered(false);
      navigate(detailUrl);
    }
  };

  return (
    <>
      <article
        ref={cardRef}
        onMouseEnter={handleCardEnter}
        onMouseLeave={handleCardLeave}
        className="group relative flex flex-col"
      >
        <Link
          to={detailUrl}
          aria-label={`View details for ${item.title}`}
          className="relative block aspect-[2/3] rounded-xl overflow-hidden bg-[#0E121B] border border-white/8 transition-transform duration-200 group-hover:border-white/20"
        >
          <img
            src={posterSrc}
            alt={`${item.title} poster`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        </Link>

        <div className="mt-2.5 px-0.5">
          <Link to={detailUrl} className="block">
            <h3 className="text-[13px] sm:text-sm font-semibold text-white truncate group-hover:text-sky-400 transition-colors">
              {item.title}
            </h3>
          </Link>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400 tabular-nums">
            <span>{year}</span>
            <span aria-hidden="true">·</span>
            <span>{item.media_type === 'tv' ? 'TV' : 'Movie'}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-slate-200 font-medium">
              <Star className="w-3 h-3 text-[#F5C400] fill-[#F5C400]" />
              {ratingText}
            </span>
          </div>
        </div>
      </article>

      {isHovered &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-label={`${item.title} quick preview`}
            onMouseEnter={handlePopoverEnter}
            onMouseLeave={handleCardLeave}
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              width: `${Math.min(POPOVER_WIDTH, window.innerWidth - 32)}px`,
              zIndex: 70,
            }}
            className="rounded-2xl bg-[#111622] border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.9)] overflow-hidden animate-hover-card"
          >
            {/* Top Backdrop Image */}
            <Link to={detailUrl} onClick={() => setIsHovered(false)} className="relative block h-[170px] bg-[#0B0F18] overflow-hidden">
              <img
                src={backdropSrc}
                alt={`${item.title} backdrop`}
                referrerPolicy="no-referrer"
                onError={() => setBackdropFailed(true)}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#111622] via-[#111622]/35 to-transparent" />
              {isNewRelease && (
                <div className="absolute top-3 left-3 flex items-center gap-1.5">
                  <span className="px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-sm border border-white/10 text-[11px] font-semibold text-white">
                    New release
                  </span>
                </div>
              )}
            </Link>

            {/* Details & Controls */}
            <div className="relative z-10 px-4 pb-4 -mt-5">
              <Link to={detailUrl} onClick={() => setIsHovered(false)} className="block">
                <h4 className="text-[17px] font-bold text-white leading-snug truncate hover:text-sky-400 transition-colors">
                  {item.title}
                </h4>
              </Link>

              <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-300 tabular-nums">
                <span>{year}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-white font-semibold">
                  <Star className="w-3.5 h-3.5 text-[#F5C400] fill-[#F5C400]" />
                  {ratingText}
                </span>
                {durationBadge && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{durationBadge}</span>
                  </>
                )}
              </div>

              {genresList.length > 0 && (
                <div className="mt-1 text-xs text-slate-400 truncate">
                  {genresList.join(', ')}
                </div>
              )}

              <p className="mt-2 text-xs text-slate-300/90 leading-relaxed line-clamp-3 min-h-[3.6em]">
                {item.overview || 'Discover full cast details, ratings, and streaming availability on TMOVIES.'}
              </p>

              <div className="mt-3.5 flex items-center gap-2">
                <Link
                  to={watchUrl}
                  onClick={() => setIsHovered(false)}
                  className="flex-1 h-9 rounded-full bg-[#2486c2] hover:bg-[#2c99db] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play</span>
                </Link>

                <button
                  type="button"
                  onClick={handleTrailerClick}
                  aria-label={`Watch trailer for ${item.title}`}
                  title="Watch Trailer"
                  className="w-9 h-9 rounded-full bg-white/8 hover:bg-white/16 border border-white/15 text-slate-200 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <Clapperboard className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleWatchlist(item);
                  }}
                  aria-label={watchActive ? `Remove ${item.title} from watchlist` : `Add ${item.title} to watchlist`}
                  title={watchActive ? 'In Watchlist' : 'Add to Watchlist'}
                  className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    watchActive
                      ? 'bg-[#2486c2]/25 border-[#2486c2] text-sky-300'
                      : 'bg-white/8 hover:bg-white/16 border-white/15 text-slate-200 hover:text-white'
                  }`}
                >
                  {watchActive ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </button>

                <Link
                  to={detailUrl}
                  onClick={() => setIsHovered(false)}
                  aria-label={`More info about ${item.title}`}
                  title="Details"
                  className="w-9 h-9 rounded-full bg-white/8 hover:bg-white/16 border border-white/15 text-slate-200 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                >
                  <Info className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>,
          document.body
        )}

      {trailerOpenKey &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setTrailerOpenKey(null)}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl rounded-2xl bg-[#0B0D11] border border-white/15 overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                <span className="text-sm font-bold text-white truncate">{item.title} — Trailer</span>
                <button
                  type="button"
                  onClick={() => setTrailerOpenKey(null)}
                  aria-label="Close trailer modal"
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="aspect-video bg-black">
                <iframe
                  title={`${item.title} Trailer`}
                  src={`https://www.youtube-nocookie.com/embed/${trailerOpenKey}?autoplay=1`}
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
