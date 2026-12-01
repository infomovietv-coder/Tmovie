import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { HeroCarousel } from '../components/HeroCarousel';
import { StreamingProvidersSection } from '../components/StreamingProvidersSection';
import { ContinueWatchingSection } from '../components/ContinueWatchingSection';
import { MediaCarousel } from '../components/MediaCarousel';
import { SpotlightGrid } from '../components/SpotlightGrid';
import { useApp, useDocumentSeo } from '../context/AppContext';
import type { MediaSummary } from '../utils/media';

interface HomeData {
  tmdbConfigured: boolean;
  source: 'tmdb-live' | 'catalog-preview';
  hero: MediaSummary[];
  trendingMovies: MediaSummary[];
  trendingTv: MediaSummary[];
  popularMovies: MediaSummary[];
  popularTv: MediaSummary[];
  latestReleases: MediaSummary[];
  upcomingMovies: MediaSummary[];
  topRatedMovies: MediaSummary[];
  topRatedTv: MediaSummary[];
  popularAnime: MediaSummary[];
  recentlyAdded: MediaSummary[];
}

export const HomePage: React.FC = () => {
  const { announcements, favorites, watchlist, history, tmdbConfigured } = useApp();
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [dismissedNotice, setDismissedNotice] = useState(false);

  useDocumentSeo(
    'TMOVIES – Stream & Discover Movies, TV Series & Anime',
    'Discover trending movies, TV shows, and anime with detailed cast credits, trailers, watchlists, and modular streaming playback on TMOVIES.',
    '/',
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'TMOVIES',
      url: 'https://tmovies.online',
    }
  );

  useEffect(() => {
    let active = true;
    fetch('/api/home')
      .then((r) => r.json())
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'pageview' }),
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const recommended = useMemo(() => {
    if (!data) return [];
    const interactedIds = new Set([
      ...favorites.map((f) => f.media_id),
      ...watchlist.map((w) => w.media_id),
      ...history.map((h) => h.media_id),
    ]);
    if (interactedIds.size === 0) return [];
    const pool = [...data.popularMovies, ...data.popularTv, ...data.topRatedMovies];
    const seen = new Set<string>();
    return pool.filter((item) => {
      const key = `${item.media_type}-${item.id}`;
      if (seen.has(key) || interactedIds.has(item.id)) return false;
      seen.add(key);
      return true;
    });
  }, [data, favorites, watchlist, history]);

  return (
    <main className="pb-8">
      {/* Active announcements or honest TMDB config notice */}
      {(announcements.length > 0 || (!loading && !tmdbConfigured && !dismissedNotice)) && (
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-4 space-y-2">
          {announcements.slice(0, 1).map((a) => (
            <div
              key={a.id}
              className="rounded-lg bg-[#0B0D11] border border-white/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-300"
            >
              <div>
                <span className="font-semibold text-white">{a.title}: </span>
                <span>{a.message}</span>
              </div>
            </div>
          ))}

          {!loading && !tmdbConfigured && !dismissedNotice && (
            <div className="rounded-lg bg-[#0B0D11] border border-sky-400/25 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  Preview catalog active. Set <code className="font-mono text-sky-300">TMDB_API_KEY</code> on the server to switch to live TMDB metadata.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedNotice(true)}
                aria-label="Dismiss TMDB configuration notice"
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      <HeroCarousel items={data?.hero || []} />

      <StreamingProvidersSection />

      <ContinueWatchingSection />

      <MediaCarousel
        title="Trending Movies"
        exploreTo="/movies?sort=popular"
        items={data?.trendingMovies || []}
        loading={loading}
      />

      {data && data.trendingMovies.length > 0 && (
        <SpotlightGrid items={[...data.trendingMovies.slice(0, 2), ...data.trendingTv.slice(0, 2)]} />
      )}

      <MediaCarousel
        title="Trending TV Shows"
        exploreTo="/tv?sort=popular"
        items={data?.trendingTv || []}
        loading={loading}
      />

      <MediaCarousel
        title="Popular Movies"
        exploreTo="/movies"
        items={data?.popularMovies || []}
        loading={loading}
      />

      <MediaCarousel
        title="Popular TV Shows"
        exploreTo="/series"
        items={data?.popularTv || []}
        loading={loading}
      />

      <MediaCarousel
        title="Latest Releases"
        exploreTo="/movies?sort=newest"
        items={data?.latestReleases || []}
        loading={loading}
      />

      <MediaCarousel
        title="Upcoming Movies"
        exploreTo="/movies?category=upcoming"
        items={data?.upcomingMovies || []}
        loading={loading}
      />

      <MediaCarousel
        title="Top Rated Movies"
        exploreTo="/movies?sort=rating"
        items={data?.topRatedMovies || []}
        loading={loading}
      />

      <MediaCarousel
        title="Top Rated TV Shows"
        exploreTo="/tv?sort=rating"
        items={data?.topRatedTv || []}
        loading={loading}
      />

      <MediaCarousel
        title="Popular Anime"
        exploreTo="/anime"
        items={data?.popularAnime || []}
        loading={loading}
      />

      {recommended.length > 0 && (
        <MediaCarousel
          title="Recommended For You"
          exploreTo="/movies"
          items={recommended}
          loading={loading}
        />
      )}

      <MediaCarousel
        title="Recently Added"
        exploreTo="/trending"
        items={data?.recentlyAdded || []}
        loading={loading}
      />
    </main>
  );
};
