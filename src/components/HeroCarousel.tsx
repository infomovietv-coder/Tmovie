import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, Info, Play, Star } from 'lucide-react';
import {
  buildMediaDetailUrl,
  buildWatchUrl,
  extractYear,
  formatRuntime,
  resolveImageUrl,
  type MediaSummary,
} from '../utils/media';
import { useApp } from '../context/AppContext';

export const HeroCarousel: React.FC<{ items: MediaSummary[] }> = ({ items }) => {
  const [index, setIndex] = useState(0);
  const { isFavorite, toggleFavorite, preferences } = useApp();

  const slides = items.slice(0, 6);

  useEffect(() => {
    if (slides.length <= 1 || preferences.reduce_motion) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [slides.length, preferences.reduce_motion]);

  if (slides.length === 0) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-6">
        <div className="h-[420px] sm:h-[520px] rounded-xl bg-[#111419] border border-white/8 animate-pulse" />
      </div>
    );
  }

  const current = slides[index % slides.length];
  const favActive = isFavorite(current.id, current.media_type);
  const detailUrl = buildMediaDetailUrl(current.media_type, current.id, current.title);
  const watchUrl = buildWatchUrl(current.media_type, current.id, 1, 1);
  const backdropUrl = resolveImageUrl(current.backdrop_path, current.id, 'backdrop', 'original');

  const goPrev = () => setIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const goNext = () => setIndex((prev) => (prev + 1) % slides.length);

  return (
    <section aria-label="Featured Titles" className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-5">
      <div className="relative h-[430px] sm:h-[520px] lg:h-[560px] rounded-xl overflow-hidden bg-[#0B0D11] border border-white/10">
        <img
          key={current.id}
          src={backdropUrl}
          alt={`${current.title} backdrop`}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500"
        />

        {/* Contrast scrim for crisp readability across all backdrop frames */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#050607] via-[#050607]/60 to-[#050607]/25" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#050607]/70 via-transparent to-[#050607]/70" />

        {/* Top-left featured label */}
        <div className="absolute top-5 left-5 sm:left-7 z-10 text-[11px] font-semibold tracking-[0.18em] uppercase text-slate-300">
          Featured
        </div>

        {/* Left / Right Controls */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous featured slide"
              className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-[#050607]/70 hover:bg-[#050607] border border-white/15 items-center justify-center text-white transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next featured slide"
              className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-[#050607]/70 hover:bg-[#050607] border border-white/15 items-center justify-center text-white transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {/* Centered Bottom Title, Unboxed Metadata, Synopsis & Actions */}
        <div className="relative z-10 h-full flex flex-col justify-end items-center text-center px-5 sm:px-12 pb-11 sm:pb-12">
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white text-balance max-w-3xl">
            {current.title}
          </h1>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-slate-200 tabular-nums">
            <span className="inline-flex items-center gap-1 font-semibold text-white">
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              {current.vote_average ? current.vote_average.toFixed(1) : 'NR'}
            </span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span>{extractYear(current.release_date)}</span>
            {current.runtime ? (
              <>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span>{formatRuntime(current.runtime)}</span>
              </>
            ) : null}
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span>{current.media_type === 'tv' ? 'TV Series' : 'Feature Film'}</span>
            {current.genres?.length ? (
              <>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span>{current.genres.slice(0, 2).map((g) => g.name).join(' / ')}</span>
              </>
            ) : null}
          </div>

          <p className="mt-3 max-w-2xl text-sm text-slate-300 line-clamp-2 leading-relaxed">
            {current.overview}
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={watchUrl}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-white hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              Watch Now
            </Link>
            <Link
              to={detailUrl}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#111419]/90 hover:bg-[#1A1F28] border border-white/15 text-white font-medium text-sm transition-colors whitespace-nowrap"
            >
              <Info className="w-4 h-4" />
              Details
            </Link>
            <button
              type="button"
              onClick={() => toggleFavorite(current)}
              aria-label={favActive ? `Remove ${current.title} from favorites` : `Add ${current.title} to favorites`}
              className={`w-10 h-10 rounded-lg border flex items-center justify-center transition-colors ${
                favActive
                  ? 'bg-sky-500/20 border-sky-400 text-sky-400'
                  : 'bg-[#111419]/90 border-white/15 text-slate-200 hover:text-white hover:border-white/35'
              }`}
            >
              <Heart className={`w-4 h-4 ${favActive ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        {/* Slide Indicators */}
        {slides.length > 1 && (
          <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show slide ${i + 1}: ${s.title}`}
                className={`h-1 rounded-full transition-all ${
                  i === index % slides.length ? 'w-7 bg-sky-400' : 'w-2 bg-white/30 hover:bg-white/60'
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
