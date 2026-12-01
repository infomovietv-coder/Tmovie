import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Clock, RotateCcw, Search, Trash2, TrendingUp, Users, X } from 'lucide-react';
import { MediaCard, MediaCardSkeleton } from '../components/MediaCard';
import { useApp, useDocumentSeo } from '../context/AppContext';
import { resolveImageUrl, type MediaSummary } from '../utils/media';
import {
  parseSearchFilter,
  parseSearchSort,
  type SearchGenreMatch,
  type SearchMediaFilter,
  type SearchPersonSummary,
  type SearchSortOption,
} from '../utils/search';

const SUGGESTED_SEARCHES = [
  'Inception',
  'Breaking Bad',
  'Solo Leveling',
  'Christopher Nolan',
  'Sci-Fi',
  'Thriller',
  'Keanu Reeves',
  'Dune',
];

const YEAR_OPTIONS = [
  { value: '', label: 'All Years' },
  { value: '2026', label: '2026' },
  { value: '2025', label: '2025' },
  { value: '2024', label: '2024' },
  { value: '2023', label: '2023' },
  { value: '2022', label: '2022' },
  { value: '2021', label: '2021' },
  { value: '2020', label: '2020' },
  { value: '2019', label: '2019' },
  { value: '2015', label: '2015' },
  { value: '2010', label: '2010' },
  { value: 'classic', label: 'Classic (Pre-2010)' },
];

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const selectedType = parseSearchFilter(searchParams.get('type'));
  const selectedSort = parseSearchSort(searchParams.get('sort'));
  const selectedGenre = searchParams.get('genre') || '';
  const selectedYear = searchParams.get('year') || '';
  const selectedPersonId = searchParams.get('personId') || '';

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [results, setResults] = useState<MediaSummary[]>([]);
  const [people, setPeople] = useState<SearchPersonSummary[]>([]);
  const [matchedGenres, setMatchedGenres] = useState<SearchGenreMatch[]>([]);
  const [activePerson, setActivePerson] = useState<{ id: number; name: string; department?: string } | null>(null);
  const [trendingFallback, setTrendingFallback] = useState<MediaSummary[]>([]);
  const [genres, setGenres] = useState<{ movie: { id: number; name: string }[]; tv: { id: number; name: string }[] }>({
    movie: [],
    tv: [],
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const { recentSearches, addRecentSearch, clearRecentSearches } = useApp();

  useDocumentSeo(
    activePerson
      ? `${activePerson.name} Filmography | TMOVIES`
      : initialQuery
        ? `Search: ${initialQuery} | TMOVIES`
        : 'Search Movies, TV Shows & Anime | TMOVIES',
    'Search the TMOVIES catalog by movie title, TV show, anime, original title, actor, director, or genre.'
  );

  useEffect(() => {
    setQueryInput(initialQuery);
  }, [initialQuery]);

  // Load genre filter list and empty-state trending suggestions
  useEffect(() => {
    let active = true;
    fetch('/api/genres')
      .then((r) => r.json())
      .then((data) => {
        if (active && data) {
          setGenres({
            movie: Array.isArray(data.movie) ? data.movie : [],
            tv: Array.isArray(data.tv) ? data.tv : [],
          });
        }
      })
      .catch(() => {});

    fetch('/api/home')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const movies: MediaSummary[] = Array.isArray(data?.trendingMovies) ? data.trendingMovies : [];
        const tv: MediaSummary[] = Array.isArray(data?.trendingTv) ? data.trendingTv : [];
        const combined: MediaSummary[] = [];
        const seen = new Set<string>();
        for (const item of [...movies.slice(0, 5), ...tv.slice(0, 5)]) {
          const key = `${item.media_type}:${item.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            combined.push(item);
          }
        }
        if (combined.length > 0) setTrendingFallback(combined);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Debounced sync when typing directly in SearchPage input
  useEffect(() => {
    const trimmedInput = queryInput.trim();
    const trimmedUrl = initialQuery.trim();
    if (trimmedInput === trimmedUrl) return;

    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (!trimmedInput) next.delete('q');
      else next.set('q', trimmedInput);
      next.delete('personId');
      setSearchParams(next, { replace: true });
    }, 320);

    return () => window.clearTimeout(timer);
  }, [queryInput, initialQuery, searchParams, setSearchParams]);

  // Primary search fetch when URL params change
  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!trimmed && !selectedPersonId) {
      setResults([]);
      setPeople([]);
      setMatchedGenres([]);
      setActivePerson(null);
      setPage(1);
      setTotalPages(1);
      setTotalResults(0);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setPage(1);

    const qs = new URLSearchParams({
      q: trimmed,
      type: selectedType,
      sort: selectedSort,
      page: '1',
    });
    if (selectedGenre) qs.set('genre', selectedGenre);
    if (selectedYear) qs.set('year', selectedYear);
    if (selectedPersonId) qs.set('personId', selectedPersonId);

    fetch(`/api/search?${qs.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (controller.signal.aborted) return;
        setResults(Array.isArray(data.results) ? data.results : []);
        setPeople(Array.isArray(data.people) ? data.people : []);
        setMatchedGenres(Array.isArray(data.matchedGenres) ? data.matchedGenres : []);
        setActivePerson(data.activePerson || null);
        setTotalPages(Number(data.totalPages || 1));
        setTotalResults(Number(data.totalResults || (Array.isArray(data.results) ? data.results.length : 0)));
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          setResults([]);
          setPeople([]);
          setMatchedGenres([]);
          setActivePerson(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [initialQuery, selectedType, selectedSort, selectedGenre, selectedYear, selectedPersonId]);

  const updateParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams);
      if (!value || (key === 'type' && value === 'all') || (key === 'sort' && value === 'relevance')) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const resetFilters = () => {
    const next = new URLSearchParams();
    if (initialQuery.trim()) next.set('q', initialQuery.trim());
    setSearchParams(next);
  };

  const runQuickSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setQueryInput(clean);
    addRecentSearch(clean);
    const next = new URLSearchParams(searchParams);
    next.set('q', clean);
    next.delete('personId');
    setSearchParams(next);
  };

  const selectPerson = (person: SearchPersonSummary) => {
    setQueryInput(person.name);
    addRecentSearch(person.name);
    const next = new URLSearchParams(searchParams);
    next.set('q', person.name);
    next.set('personId', String(person.id));
    setSearchParams(next);
  };

  const clearPersonFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('personId');
    setSearchParams(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = queryInput.trim();
    if (!clean) {
      const next = new URLSearchParams(searchParams);
      next.delete('q');
      next.delete('personId');
      setSearchParams(next);
      return;
    }
    addRecentSearch(clean);
    const next = new URLSearchParams(searchParams);
    next.set('q', clean);
    next.delete('personId');
    setSearchParams(next);
  };

  const handleLoadMore = async () => {
    const trimmed = initialQuery.trim();
    if ((!trimmed && !selectedPersonId) || loadingMore || page >= totalPages) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const qs = new URLSearchParams({
        q: trimmed,
        type: selectedType,
        sort: selectedSort,
        page: String(nextPage),
      });
      if (selectedGenre) qs.set('genre', selectedGenre);
      if (selectedYear) qs.set('year', selectedYear);
      if (selectedPersonId) qs.set('personId', selectedPersonId);

      const res = await fetch(`/api/search?${qs.toString()}`);
      const data = await res.json();
      const incoming: MediaSummary[] = Array.isArray(data.results) ? data.results : [];
      setResults((prev) => {
        const seen = new Set(prev.map((m) => `${m.media_type}:${m.id}`));
        const merged = [...prev];
        for (const item of incoming) {
          const key = `${item.media_type}:${item.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(item);
          }
        }
        return merged;
      });
      setPage(nextPage);
      setTotalPages(Number(data.totalPages || totalPages));
    } finally {
      setLoadingMore(false);
    }
  };

  const combinedGenres = useMemo(() => {
    const source = selectedType === 'tv' || selectedType === 'anime' ? genres.tv : genres.movie;
    if (selectedType !== 'all') return source;
    const map = new Map<number, string>();
    for (const g of genres.movie) map.set(g.id, g.name);
    for (const g of genres.tv) {
      if (!map.has(g.id)) map.set(g.id, g.name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [genres, selectedType]);

  const hasActiveFilters =
    selectedType !== 'all' ||
    selectedSort !== 'relevance' ||
    Boolean(selectedGenre) ||
    Boolean(selectedYear) ||
    Boolean(selectedPersonId);

  const hasActiveQuery = Boolean(initialQuery.trim() || selectedPersonId);

  return (
    <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <div className="max-w-3xl">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
          Search Catalog
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Search by movie title, TV show, anime, original title, actor, director, or genre.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 flex gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="search"
              aria-label="Search query"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="e.g. Fight Club, Christopher Nolan, Solo Leveling, Sci-Fi..."
              className="w-full h-11 pl-10 pr-10 rounded-lg bg-[#0B0D11] border border-white/12 focus:border-sky-400 focus:outline-none text-sm text-white placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
            />
            {queryInput && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => {
                  setQueryInput('');
                  const next = new URLSearchParams(searchParams);
                  next.delete('q');
                  next.delete('personId');
                  setSearchParams(next);
                  inputRef.current?.focus();
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="px-5 h-11 rounded-lg bg-white hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Search
          </button>
        </form>

        {recentSearches.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Recent:
            </span>
            {recentSearches.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => runQuickSearch(item)}
                className="px-2.5 py-1 rounded-md bg-[#0B0D11] hover:bg-[#111419] border border-white/10 text-xs text-slate-300 transition-colors"
              >
                {item}
              </button>
            ))}
            <button
              type="button"
              onClick={clearRecentSearches}
              aria-label="Clear recent searches"
              className="text-xs text-slate-500 hover:text-slate-300 inline-flex items-center gap-1 ml-1"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Filter & Sort Controls - full container width so controls stay on a single row on desktop */}
      <div className="mt-6 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter search results by category"
          className="inline-flex items-center p-1 rounded-lg bg-[#0B0D11] border border-white/10 shrink-0"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'movie', label: 'Movies' },
              { id: 'tv', label: 'TV Shows' },
              { id: 'anime', label: 'Anime' },
            ] as Array<{ id: SearchMediaFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selectedType === tab.id}
              onClick={() => updateParam('type', tab.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedType === tab.id
                  ? 'bg-white text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Sort results"
            value={selectedSort}
            onChange={(e) => updateParam('sort', e.target.value as SearchSortOption)}
            className="h-9 px-3 rounded-lg bg-[#0B0D11] border border-white/10 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            <option value="relevance">Sort: Best Match</option>
            <option value="popular">Sort: Most Popular</option>
            <option value="rating">Sort: Top Rated</option>
            <option value="newest">Sort: Newest</option>
          </select>

          <select
            aria-label="Filter by genre"
            value={selectedGenre}
            onChange={(e) => updateParam('genre', e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#0B0D11] border border-white/10 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            <option value="">All Genres</option>
            {combinedGenres.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by release year"
            value={selectedYear}
            onChange={(e) => updateParam('year', e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#0B0D11] border border-white/10 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            {YEAR_OPTIONS.map((yr) => (
              <option key={yr.value || 'all'} value={yr.value}>
                {yr.label}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="h-9 px-3 rounded-lg bg-[#0B0D11] hover:bg-[#111419] border border-white/10 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Active Person Filmography Banner */}
      {!loading && activePerson && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0B0D11] border border-sky-400/30 px-4 py-3">
          <div className="flex items-center gap-2.5 text-sm text-white">
            <Users className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              Filmography for <strong className="font-semibold">{activePerson.name}</strong>
              {activePerson.department ? (
                <span className="text-slate-400"> · {activePerson.department}</span>
              ) : null}
            </span>
          </div>
          <button
            type="button"
            onClick={clearPersonFilter}
            className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            All Matches
          </button>
        </div>
      )}

      {/* Matching Genre Direct Link */}
      {!loading && hasActiveQuery && matchedGenres.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span>Matching genre catalog:</span>
          {matchedGenres.map((mg) => (
            <Link
              key={`${mg.mediaType}-${mg.id}`}
              to={`/${mg.mediaType === 'tv' ? 'tv' : 'movies'}?genre=${mg.id}`}
              className="inline-flex items-center gap-1.5 text-sky-400 hover:text-sky-300 font-medium"
            >
              Browse {mg.name} ({mg.mediaType === 'tv' ? 'TV' : 'Movies'})
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ))}
        </div>
      )}

      {/* Matching Cast & Directors Strip */}
      {!loading && hasActiveQuery && !activePerson && people.length > 0 && (
        <section className="mt-6">
          <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-3">
            <Users className="w-3.5 h-3.5 text-sky-400" />
            Cast &amp; Directors
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {people.map((person) => (
              <button
                key={`${person.id}-${person.name}`}
                type="button"
                onClick={() => selectPerson(person)}
                className="flex items-center gap-3 p-3 rounded-xl bg-[#0B0D11] hover:bg-[#111419] border border-white/10 hover:border-white/20 text-left transition-colors"
              >
                <img
                  src={resolveImageUrl(person.profile_path, person.id, 'profile', 'w185')}
                  alt={person.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover bg-[#111419] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">{person.name}</div>
                  <div className="text-xs text-slate-400 truncate mt-0.5">
                    {person.known_for_department}
                    {person.known_for.length > 0
                      ? ` · ${person.known_for.slice(0, 2).map((k) => k.title).join(', ')}`
                      : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Results Area */}
      <div className="mt-8">
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, i) => (
              <MediaCardSkeleton key={i} />
            ))}
          </div>
        ) : !hasActiveQuery ? (
          <div className="space-y-8">
            <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-6 sm:p-8">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-3">
                <TrendingUp className="w-4 h-4 text-sky-400" />
                Popular Searches
              </div>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_SEARCHES.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => runQuickSearch(term)}
                    className="px-3.5 py-2 rounded-lg bg-[#111419] hover:bg-white hover:text-slate-950 border border-white/10 text-xs font-medium text-slate-200 transition-colors"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>

            {trendingFallback.length > 0 && (
              <section>
                <h2 className="font-display text-lg font-bold text-white mb-4">
                  Trending Right Now
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {trendingFallback.map((item) => (
                    <MediaCard key={`trend-${item.media_type}-${item.id}`} item={item} />
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-10 text-center">
            <h2 className="font-display text-lg font-bold text-white">No matching titles found</h2>
            <p className="mt-1 text-sm text-slate-400">
              No results matched &ldquo;{activePerson?.name || initialQuery}&rdquo;
              {hasActiveFilters ? ' with the current filters.' : '. Try checking spelling or searching a broader term.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 px-4 py-2 rounded-lg bg-white hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
              >
                Clear Active Filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-4 tabular-nums">
              <span>
                Showing {results.length}
                {totalResults > results.length ? ` of ${totalResults}` : ''}{' '}
                {results.length === 1 ? 'result' : 'results'} for &ldquo;{activePerson?.name || initialQuery}&rdquo;
              </span>
              {totalPages > 1 && (
                <span>
                  Page {page} of {totalPages}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {results.map((item) => (
                <MediaCard key={`${item.media_type}-${item.id}`} item={item} />
              ))}
            </div>

            {page < totalPages && (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  className="px-6 py-2.5 rounded-lg bg-[#0B0D11] hover:bg-[#111419] border border-white/12 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                >
                  {loadingMore ? 'Loading more...' : 'Load More Results'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
};
