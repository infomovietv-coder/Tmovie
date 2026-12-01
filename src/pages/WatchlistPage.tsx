import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { MediaCard } from '../components/MediaCard';
import { ContinueWatchingSection } from '../components/ContinueWatchingSection';
import { useApp, useDocumentSeo } from '../context/AppContext';
import type { MediaSummary } from '../utils/media';

export const WatchlistPage: React.FC = () => {
  const { watchlist, favorites, continueWatching } = useApp();
  const [tab, setTab] = useState<'watchlist' | 'favorites' | 'continue'>('watchlist');

  useDocumentSeo(
    'My Watchlist & Favorites | TMOVIES',
    'Manage your saved movies, TV series, favorites, and continue watching progress on TMOVIES.',
    '/watchlist',
    null,
    true
  );

  const toMediaSummary = (item: {
    media_id: number;
    media_type: 'movie' | 'tv';
    title: string;
    poster_path: string | null;
    vote_average: number;
    release_date: string;
  }): MediaSummary => ({
    id: item.media_id,
    media_type: item.media_type,
    title: item.title,
    overview: '',
    poster_path: item.poster_path,
    backdrop_path: null,
    release_date: item.release_date,
    vote_average: item.vote_average,
    genre_ids: [],
    original_language: 'en',
    popularity: 0,
  });

  return (
    <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Your Library
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Saved titles, favorites, and playback progress synced to your account or local browser storage.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-[#0B0D11] border border-white/10 self-start">
          <button
            type="button"
            onClick={() => setTab('watchlist')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'watchlist' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Watchlist ({watchlist.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'favorites' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Favorites ({favorites.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('continue')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'continue' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Continue ({continueWatching.length})
          </button>
        </div>
      </div>

      {tab === 'watchlist' && (
        watchlist.length === 0 ? (
          <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-12 text-center">
            <h2 className="font-display text-lg font-bold text-white">Your Watchlist is empty</h2>
            <p className="mt-1 text-sm text-slate-400">Save movies and series from anywhere on TMOVIES to find them quickly here.</p>
            <Link to="/movies" className="mt-5 inline-flex px-5 py-2.5 rounded-lg bg-white text-slate-950 text-xs font-semibold">
              Browse Movies
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {watchlist.map((item) => (
              <MediaCard key={`${item.media_type}-${item.media_id}`} item={toMediaSummary(item)} />
            ))}
          </div>
        )
      )}

      {tab === 'favorites' && (
        favorites.length === 0 ? (
          <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-12 text-center">
            <h2 className="font-display text-lg font-bold text-white">No Favorites yet</h2>
            <p className="mt-1 text-sm text-slate-400">Tap the heart icon on any movie, series, or hero banner to add it here.</p>
            <Link to="/tv" className="mt-5 inline-flex px-5 py-2.5 rounded-lg bg-white text-slate-950 text-xs font-semibold">
              Explore TV Shows
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {favorites.map((item) => (
              <MediaCard key={`${item.media_type}-${item.media_id}`} item={toMediaSummary(item)} />
            ))}
          </div>
        )
      )}

      {tab === 'continue' && (
        continueWatching.length === 0 ? (
          <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-12 text-center">
            <h2 className="font-display text-lg font-bold text-white">Nothing in progress</h2>
            <p className="mt-1 text-sm text-slate-400">Your playback positions appear here automatically while watching.</p>
          </div>
        ) : (
          <div className="-mt-6">
            <ContinueWatchingSection />
          </div>
        )
      )}
    </main>
  );
};
