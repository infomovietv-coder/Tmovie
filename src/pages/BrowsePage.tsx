import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { MediaCard, MediaCardSkeleton } from '../components/MediaCard';
import { useApp, useDocumentSeo } from '../context/AppContext';
import type { MediaSummary, SortOption } from '../utils/media';

interface BrowsePageProps {
  mode: 'movie' | 'tv' | 'anime' | 'trending' | 'genres';
}

interface GenreOption {
  id: number;
  name: string;
}

export const BrowsePage: React.FC<BrowsePageProps> = ({ mode }) => {
  const { providers } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [genres, setGenres] = useState<{ movie: GenreOption[]; tv: GenreOption[] }>({ movie: [], tv: [] });
  const [results, setResults] = useState<MediaSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalPages, setTotalPages] = useState(1);
  const [totalResults, setTotalResults] = useState(0);

  const selectedGenre = searchParams.get('genre') || '';
  const selectedYear = searchParams.get('year') || '';
  const selectedRating = searchParams.get('rating') || '';
  const selectedLang = searchParams.get('lang') || 'all';
  const selectedProvider = searchParams.get('provider') || 'all';
  const selectedCategory = searchParams.get('category') || 'all';
  const selectedSort = (searchParams.get('sort') as SortOption) || 'popular';
  const trendingWindow = searchParams.get('window') || 'week';
  const page = Math.max(1, Number(searchParams.get('page') || 1));

  const pageMeta: Record<BrowsePageProps['mode'], { title: string; subtitle: string; seoTitle: string }> = {
    movie: {
      title: 'Discover Movies',
      subtitle: 'Filter and sort feature films by genre, release year, rating, language, and streaming provider.',
      seoTitle: 'Movies – Discover Popular & Top Rated Films | TMOVIES',
    },
    tv: {
      title: 'Discover TV Shows',
      subtitle: 'Explore trending series, returning dramas, and top-rated television.',
      seoTitle: 'TV Shows – Discover Series & Episodes | TMOVIES',
    },
    anime: {
      title: 'Anime Discovery',
      subtitle: 'Curated Japanese animation series and acclaimed animated films.',
      seoTitle: 'Anime – Popular & Top Rated Anime | TMOVIES',
    },
    trending: {
      title: 'Trending Now',
      subtitle: 'Most popular movies and series rising across TMOVIES today and this week.',
      seoTitle: 'Trending Movies & TV Shows | TMOVIES',
    },
    genres: {
      title: 'Browse by Genre',
      subtitle: 'Select a genre to filter movies and series across the TMOVIES catalog.',
      seoTitle: 'Genres – Browse Movies & TV by Genre | TMOVIES',
    },
  };

  useDocumentSeo(pageMeta[mode].seoTitle, pageMeta[mode].subtitle);

  useEffect(() => {
    fetch('/api/genres')
      .then((r) => r.json())
      .then((data) => setGenres(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const apiType = mode === 'genres' ? 'movie' : mode;
    const qs = new URLSearchParams({
      type: apiType,
      sort: selectedSort,
      page: String(page),
    });
    if (selectedGenre) qs.set('genre', selectedGenre);
    if (selectedYear) qs.set('year', selectedYear);
    if (selectedRating) qs.set('rating', selectedRating);
    if (selectedLang !== 'all') qs.set('lang', selectedLang);
    if (selectedProvider !== 'all') qs.set('provider', selectedProvider);
    if (mode === 'trending') qs.set('category', trendingWindow);
    else if (selectedCategory !== 'all') qs.set('category', selectedCategory);

    fetch(`/api/discover?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setResults(Array.isArray(data.results) ? data.results : []);
        setTotalPages(data.totalPages || 1);
        setTotalResults(data.totalResults || 0);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, selectedGenre, selectedYear, selectedRating, selectedLang, selectedProvider, selectedCategory, selectedSort, trendingWindow, page]);

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') next.delete(key);
    else next.set(key, value);
    next.set('page', '1');
    setSearchParams(next);
  };

  const resetFilters = () => {
    setSearchParams({});
  };

  const activeGenreList = mode === 'tv' || mode === 'anime' ? genres.tv : genres.movie;
  const years = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2017', '2014', '2010', '2008', '2001', '1999'];

  return (
    <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {pageMeta[mode].title}
          </h1>
          <p className="mt-1 text-sm text-slate-400">{pageMeta[mode].subtitle}</p>
        </div>
        <div className="text-xs text-slate-400 tabular-nums">
          {totalResults} {totalResults === 1 ? 'title' : 'titles'}
        </div>
      </div>

      {/* Trending Today / This Week Switch */}
      {mode === 'trending' && (
        <div className="mb-6 inline-flex items-center p-1 rounded-lg bg-[#0B0D11] border border-white/10">
          <button
            type="button"
            onClick={() => updateParam('window', 'day')}
            className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              trendingWindow === 'day' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => updateParam('window', 'week')}
            className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              trendingWindow === 'week' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            This Week
          </button>
        </div>
      )}

      {/* Genre Selector Pills for /genres */}
      {mode === 'genres' && activeGenreList.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => updateParam('genre', '')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              !selectedGenre
                ? 'bg-white text-slate-950 border-white'
                : 'bg-[#0B0D11] text-slate-300 border-white/10 hover:border-white/25'
            }`}
          >
            All Genres
          </button>
          {activeGenreList.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => updateParam('genre', String(g.id))}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                selectedGenre === String(g.id)
                  ? 'bg-sky-400 text-slate-950 border-sky-400'
                  : 'bg-[#0B0D11] text-slate-300 border-white/10 hover:border-white/25'
              }`}
            >
              {g.name}
            </button>
          ))}
        </div>
      )}

      {/* Advanced Filters Bar */}
      <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-4 mb-6">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300">
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
            Filter & Sort
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs text-slate-400 hover:text-sky-400 transition-colors"
          >
            Reset filters
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="filter-genre" className="block text-[11px] text-slate-400 mb-1">Genre</label>
            <select
              id="filter-genre"
              value={selectedGenre}
              onChange={(e) => updateParam('genre', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="">All Genres</option>
              {activeGenreList.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-year" className="block text-[11px] text-slate-400 mb-1">Release Year</label>
            <select
              id="filter-year"
              value={selectedYear}
              onChange={(e) => updateParam('year', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="">Any Year</option>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-rating" className="block text-[11px] text-slate-400 mb-1">Min Rating</label>
            <select
              id="filter-rating"
              value={selectedRating}
              onChange={(e) => updateParam('rating', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="">Any Rating</option>
              <option value="8.5">8.5+ Masterpiece</option>
              <option value="8">8.0+ Acclaimed</option>
              <option value="7">7.0+ Solid</option>
              <option value="6">6.0+ Watchable</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-lang" className="block text-[11px] text-slate-400 mb-1">Language</label>
            <select
              id="filter-lang"
              value={selectedLang}
              onChange={(e) => updateParam('lang', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="all">All Languages</option>
              <option value="en">English</option>
              <option value="ja">Japanese</option>
              <option value="ko">Korean</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-provider" className="block text-[11px] text-slate-400 mb-1">Provider</label>
            <select
              id="filter-provider"
              value={selectedProvider}
              onChange={(e) => updateParam('provider', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="all">All Providers</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-sort" className="block text-[11px] text-slate-400 mb-1">Sort By</label>
            <select
              id="filter-sort"
              value={selectedSort}
              onChange={(e) => updateParam('sort', e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="popular">Most Popular</option>
              <option value="rating">Highest Rated</option>
              <option value="newest">Recently Released</option>
              <option value="oldest">Oldest First</option>
              <option value="title">Alphabetical (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Grid (5 per row desktop, 3-4 tablet, 2 mobile) */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <MediaCardSkeleton key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-12 text-center">
          <h2 className="font-display text-lg font-bold text-white">No titles match those filters</h2>
          <p className="mt-1 text-sm text-slate-400">Try clearing one or more filters to broaden your discovery.</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 px-5 py-2 rounded-lg bg-white text-slate-950 text-xs font-semibold hover:bg-sky-400 transition-colors"
          >
            Reset All Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {results.map((item) => (
            <MediaCard key={`${item.media_type}-${item.id}`} item={item} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.set('page', String(page - 1));
              setSearchParams(next);
            }}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#111419] border border-white/10 text-xs font-medium text-white disabled:opacity-40 hover:border-white/25"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <span className="text-xs text-slate-400 tabular-nums">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.set('page', String(page + 1));
              setSearchParams(next);
            }}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#111419] border border-white/10 text-xs font-medium text-white disabled:opacity-40 hover:border-white/25"
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </main>
  );
};
