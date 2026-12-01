import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MediaSummary } from '../utils/media';
import { MediaCard, MediaCardSkeleton } from './MediaCard';

interface MediaCarouselProps {
  title: string;
  eyebrow?: string;
  exploreTo?: string;
  items: MediaSummary[];
  loading?: boolean;
  sectionId?: string;
}

export const MediaCarousel: React.FC<MediaCarouselProps> = ({
  title,
  eyebrow,
  exploreTo,
  items,
  loading,
  sectionId,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const scrollByAmount = (dir: 'left' | 'right') => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(260, el.clientWidth * 0.82);
    el.scrollBy({ left: dir === 'left' ? -step : step, behavior: 'smooth' });
  };

  if (!loading && items.length === 0) return null;

  return (
    <section
      id={sectionId}
      data-testid={sectionId ? `carousel-${sectionId}` : undefined}
      className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-10"
    >
      <div className="flex items-end justify-between gap-4 mb-4">
        <div className="min-w-0">
          {eyebrow && (
            <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-slate-500 mb-1">
              {eyebrow}
            </div>
          )}
          <div className="flex items-baseline gap-3 min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight truncate">
              {title}
            </h2>
            {exploreTo && (
              <Link
                to={exploreTo}
                className="text-xs sm:text-sm font-medium text-slate-400 hover:text-sky-400 transition-colors whitespace-nowrap shrink-0"
              >
                Explore more ›
              </Link>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scrollByAmount('left')}
            aria-label={`Scroll ${title} left`}
            className="w-8 h-8 rounded-md bg-[#0B0D11] hover:bg-[#171B22] border border-white/12 hover:border-white/25 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount('right')}
            aria-label={`Scroll ${title} right`}
            className="w-8 h-8 rounded-md bg-[#0B0D11] hover:bg-[#171B22] border border-white/12 hover:border-white/25 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        data-carousel-track={sectionId || title}
        className="grid grid-flow-col auto-cols-[46%] sm:auto-cols-[31%] md:auto-cols-[23.5%] lg:auto-cols-[18.8%] gap-3.5 overflow-x-auto no-scrollbar scroll-smooth pb-1"
      >
        {loading
          ? Array.from({ length: 5 }).map((_, idx) => <MediaCardSkeleton key={idx} />)
          : items.map((item) => <MediaCard key={`${item.media_type}-${item.id}`} item={item} />)}
      </div>
    </section>
  );
};
