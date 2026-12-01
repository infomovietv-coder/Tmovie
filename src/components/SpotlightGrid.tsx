import React from 'react';
import { Link } from 'react-router-dom';
import { Heart, Info, Play } from 'lucide-react';
import {
  buildMediaDetailUrl,
  buildWatchUrl,
  resolveImageUrl,
  type MediaSummary,
} from '../utils/media';
import { useApp } from '../context/AppContext';

export const SpotlightGrid: React.FC<{ items: MediaSummary[] }> = ({ items }) => {
  const { isFavorite, toggleFavorite } = useApp();
  const cards = items.slice(0, 4);
  if (cards.length === 0) return null;

  return (
    <section aria-label="Spotlight Highlights" className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-10">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cards.map((item) => {
          const favActive = isFavorite(item.id, item.media_type);
          const detailUrl = buildMediaDetailUrl(item.media_type, item.id, item.title);
          const watchUrl = buildWatchUrl(item.media_type, item.id, 1, 1);
          const backdropSrc = resolveImageUrl(item.backdrop_path, item.id, 'backdrop', 'w780');

          return (
            <div
              key={`${item.media_type}-${item.id}`}
              className="group relative h-[240px] sm:h-[280px] rounded-xl overflow-hidden bg-[#111419] border border-white/10"
            >
              <img
                src={backdropSrc}
                alt={`${item.title} spotlight`}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#050607] via-[#050607]/65 to-[#050607]/20" />

              <button
                type="button"
                onClick={() => toggleFavorite(item)}
                aria-label={favActive ? `Remove ${item.title} from favorites` : `Add ${item.title} to favorites`}
                className={`absolute top-3.5 right-3.5 z-10 w-9 h-9 rounded-lg border flex items-center justify-center backdrop-blur-md transition-colors ${
                  favActive
                    ? 'bg-sky-500/20 border-sky-400 text-sky-400'
                    : 'bg-[#050607]/70 border-white/15 text-slate-200 hover:text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${favActive ? 'fill-current' : ''}`} />
              </button>

              <div className="relative z-10 h-full flex flex-col justify-end p-5 sm:p-6">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-sky-400">
                  Featured {item.media_type === 'tv' ? 'Series' : 'Film'}
                </span>
                <h3 className="mt-1 font-display text-xl sm:text-2xl font-bold text-white truncate">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs sm:text-sm text-slate-300 line-clamp-2 max-w-xl">
                  {item.overview}
                </p>
                <div className="mt-4 flex items-center gap-2.5">
                  <Link
                    to={detailUrl}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#111419]/90 hover:bg-[#1E242E] border border-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap"
                  >
                    <Info className="w-3.5 h-3.5" />
                    Details
                  </Link>
                  <Link
                    to={watchUrl}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-white hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Watch
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
