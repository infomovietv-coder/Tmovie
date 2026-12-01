import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { MediaSummary } from '../utils/media';
import { MediaCard, MediaCardSkeleton } from './MediaCard';

const PROVIDER_MARKS: Record<string, { label: string; accent: string }> = {
  netflix: { label: 'NETFLIX', accent: 'text-red-500' },
  disney: { label: 'Disney+', accent: 'text-sky-400' },
  apple: { label: 'Apple TV+', accent: 'text-white' },
  prime: { label: 'prime video', accent: 'text-cyan-400' },
  max: { label: 'max', accent: 'text-indigo-400' },
  hulu: { label: 'hulu', accent: 'text-emerald-400' },
};

export const StreamingProvidersSection: React.FC = () => {
  const { providers } = useApp();
  const [selectedId, setSelectedId] = useState<string>('netflix');
  const [mediaType, setMediaType] = useState<'movie' | 'tv'>('movie');
  const [items, setItems] = useState<MediaSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (providers.length > 0 && !providers.some((p) => p.id === selectedId)) {
      setSelectedId(providers[0].id);
    }
  }, [providers, selectedId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/discover?type=${mediaType}&provider=${encodeURIComponent(selectedId)}&sort=popular`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setItems(Array.isArray(data.results) ? data.results : []);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, mediaType]);

  if (providers.length === 0) return null;

  const activeProvider = providers.find((p) => p.id === selectedId) || providers[0];

  const scrollByAmount = (dir: 'left' | 'right') => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -el.clientWidth * 0.85 : el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <section className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
            Streaming Providers
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Catalog availability by provider metadata — independent of configured playback sources
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-[#0B0D11] border border-white/10 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMediaType('movie')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mediaType === 'movie'
                ? 'bg-white text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Movies
          </button>
          <button
            type="button"
            onClick={() => setMediaType('tv')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mediaType === 'tv'
                ? 'bg-white text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            TV Shows
          </button>
        </div>
      </div>

      {/* 6 Provider Selector Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {providers.map((p) => {
          const active = p.id === activeProvider.id;
          const mark = PROVIDER_MARKS[p.id] || { label: p.name, accent: 'text-white' };
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedId(p.id)}
              className={`h-16 rounded-lg border flex items-center justify-center px-3 transition-colors ${
                active
                  ? 'bg-[#111419] border-sky-400 text-white'
                  : 'bg-[#0B0D11] border-white/10 hover:border-white/25 text-slate-300'
              }`}
            >
              <span className={`font-display text-base sm:text-lg font-extrabold tracking-tight ${active ? mark.accent : 'text-slate-200'}`}>
                {mark.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between gap-4">
        <p className="text-xs text-slate-400 line-clamp-1">{activeProvider.description}</p>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scrollByAmount('left')}
            aria-label="Scroll provider titles left"
            className="w-8 h-8 rounded-md bg-[#111419] hover:bg-[#1A1F28] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount('right')}
            aria-label="Scroll provider titles right"
            className="w-8 h-8 rounded-md bg-[#111419] hover:bg-[#1A1F28] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="mt-3 grid grid-flow-col auto-cols-[46%] sm:auto-cols-[31%] md:auto-cols-[23.5%] lg:auto-cols-[18.8%] gap-3.5 overflow-x-auto no-scrollbar scroll-smooth pb-1"
      >
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => <MediaCardSkeleton key={i} />)
        ) : items.length === 0 ? (
          <div className="col-span-full py-8 text-center text-sm text-slate-400 bg-[#0B0D11] border border-white/8 rounded-lg">
            No {mediaType === 'movie' ? 'movies' : 'TV shows'} found for {activeProvider.name}.
          </div>
        ) : (
          items.map((item) => <MediaCard key={`${item.media_type}-${item.id}`} item={item} />)
        )}
      </div>
    </section>
  );
};
