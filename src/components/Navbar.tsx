import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  ChevronDown,
  Clock,
  Menu,
  Play,
  Search,
  Settings,
  Star,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import {
  buildMediaDetailUrl,
  buildWatchUrl,
  extractYear,
  resolveImageUrl,
  type MediaSummary,
} from '../utils/media';
import type { SearchMediaFilter, SearchPersonSummary } from '../utils/search';
import { useApp } from '../context/AppContext';

const QUICK_POPULAR_QUERIES = ['Inception', 'Breaking Bad', 'Solo Leveling', 'Christopher Nolan', 'Sci-Fi'];

export const TmoviesLogo: React.FC<{ className?: string }> = ({ className = '' }) => (
  <Link to="/" className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${className}`}>
    <svg className="w-7 h-7 shrink-0" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#111419" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
      <path d="M16 19H48V26H35.5V47H28.5V26H16V19Z" fill="#F8FAFC" />
      <path d="M40 30L50 36L40 42V30Z" fill="#38BDF8" />
    </svg>
    <span className="font-display text-lg font-extrabold tracking-tight text-white">
      TMOVIES
    </span>
  </Link>
);

export const Navbar: React.FC = () => {
  const { user, watchlist, recentSearches, addRecentSearch } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchType, setSearchType] = useState<SearchMediaFilter>('all');
  const [searchFocused, setSearchFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<MediaSummary[]>([]);
  const [peopleSuggestions, setPeopleSuggestions] = useState<SearchPersonSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const navRef = useRef<HTMLDivElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
    setSearchFocused(false);
    setActiveIndex(-1);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  useEffect(() => {
    const handleKeyShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingTarget =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          searchInputRef.current.focus();
          setSearchFocused(true);
        } else {
          navigate('/search');
        }
      } else if (!isTypingTarget && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          searchInputRef.current.focus();
          setSearchFocused(true);
        } else {
          navigate('/search');
        }
      }
    };
    window.addEventListener('keydown', handleKeyShortcut);
    return () => window.removeEventListener('keydown', handleKeyShortcut);
  }, [navigate]);

  useEffect(() => {
    const q = searchText.trim();
    if (!q) {
      setSuggestions([]);
      setPeopleSuggestions([]);
      setSearching(false);
      setActiveIndex(-1);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(searchType)}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        setSuggestions(Array.isArray(data.results) ? data.results.slice(0, 6) : []);
        setPeopleSuggestions(Array.isArray(data.people) ? data.people.slice(0, 2) : []);
        setActiveIndex(-1);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setSuggestions([]);
          setPeopleSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchText, searchType]);

  const navigateToSearch = (rawQuery: string, typeOverride?: SearchMediaFilter) => {
    const q = rawQuery.trim();
    const t = typeOverride ?? searchType;
    if (!q) {
      navigate('/search');
      return;
    }
    addRecentSearch(q);
    setSearchFocused(false);
    const params = new URLSearchParams({ q });
    if (t !== 'all') params.set('type', t);
    navigate(`/search?${params.toString()}`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchFocused && activeIndex >= 0 && suggestions[activeIndex]) {
      const picked = suggestions[activeIndex];
      addRecentSearch(picked.title);
      setSearchFocused(false);
      navigate(buildMediaDetailUrl(picked.media_type, picked.id, picked.title));
      return;
    }
    navigateToSearch(searchText);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSearchFocused(false);
      setActiveIndex(-1);
      searchInputRef.current?.blur();
      return;
    }
    if (!searchFocused || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    }
  };

  const toggleMenu = (key: string) => setOpenMenu((prev) => (prev === key ? null : key));

  return (
    <header className="sticky top-0 z-40 bg-[#050607]/95 backdrop-blur-md border-b border-white/8">
      <div ref={navRef} className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <TmoviesLogo />

          {/* Desktop Navigation */}
          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-300">
            <Link to="/" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Home
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu('movies')}
                aria-expanded={openMenu === 'movies'}
                className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Movies
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {openMenu === 'movies' && (
                <div className="absolute left-0 top-full mt-2 w-52 rounded-lg bg-[#0B0D11] border border-white/12 shadow-2xl p-1.5 z-50">
                  <Link to="/movies" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Discover All Movies
                  </Link>
                  <Link to="/movies?sort=popular" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Popular Movies
                  </Link>
                  <Link to="/movies?sort=rating" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Top Rated Movies
                  </Link>
                  <Link to="/movies?sort=newest" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Latest Releases
                  </Link>
                  <Link to="/movies?category=upcoming" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Upcoming Movies
                  </Link>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu('tv')}
                aria-expanded={openMenu === 'tv'}
                className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                TV Shows
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {openMenu === 'tv' && (
                <div className="absolute left-0 top-full mt-2 w-52 rounded-lg bg-[#0B0D11] border border-white/12 shadow-2xl p-1.5 z-50">
                  <Link to="/tv" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Discover TV Shows
                  </Link>
                  <Link to="/series" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Popular Series
                  </Link>
                  <Link to="/tv?sort=rating" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Top Rated TV Shows
                  </Link>
                  <Link to="/tv?sort=newest" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Recently Aired
                  </Link>
                </div>
              )}
            </div>

            <Link to="/anime" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Anime
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu('trending')}
                aria-expanded={openMenu === 'trending'}
                className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Trending
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {openMenu === 'trending' && (
                <div className="absolute left-0 top-full mt-2 w-48 rounded-lg bg-[#0B0D11] border border-white/12 shadow-2xl p-1.5 z-50">
                  <Link to="/trending?window=day" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Trending Today
                  </Link>
                  <Link to="/trending?window=week" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Trending This Week
                  </Link>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu('genres')}
                aria-expanded={openMenu === 'genres'}
                className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Genres
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {openMenu === 'genres' && (
                <div className="absolute left-0 top-full mt-2 w-60 rounded-lg bg-[#0B0D11] border border-white/12 shadow-2xl p-2 z-50 grid grid-cols-2 gap-1">
                  {[
                    { id: 28, name: 'Action' },
                    { id: 878, name: 'Sci-Fi' },
                    { id: 18, name: 'Drama' },
                    { id: 35, name: 'Comedy' },
                    { id: 53, name: 'Thriller' },
                    { id: 80, name: 'Crime' },
                    { id: 16, name: 'Animation' },
                    { id: 27, name: 'Horror' },
                  ].map((g) => (
                    <Link
                      key={g.id}
                      to={`/movies?genre=${g.id}`}
                      className="px-2.5 py-1.5 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white"
                    >
                      {g.name}
                    </Link>
                  ))}
                  <Link
                    to="/genres"
                    className="col-span-2 mt-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-sky-400 hover:bg-white/8"
                  >
                    Browse All Genres ›
                  </Link>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu('more')}
                aria-expanded={openMenu === 'more'}
                className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                More
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              {openMenu === 'more' && (
                <div className="absolute left-0 top-full mt-2 w-48 rounded-lg bg-[#0B0D11] border border-white/12 shadow-2xl p-1.5 z-50">
                  <Link to="/about" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    About TMOVIES
                  </Link>
                  <Link to="/install" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Install App (PWA)
                  </Link>
                  <Link to="/faq" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    FAQ
                  </Link>
                  <Link to="/dmca" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    DMCA Policy
                  </Link>
                  <Link to="/contact" className="block px-3 py-2 rounded-md text-xs text-slate-200 hover:bg-white/8 hover:text-white">
                    Contact
                  </Link>
                  <Link to="/admin" className="block px-3 py-2 rounded-md text-xs text-sky-400 hover:bg-white/8">
                    Admin Console
                  </Link>
                </div>
              )}
            </div>
          </nav>
        </div>

        {/* Search + Right Utility Actions */}
        <div className="flex items-center gap-2.5 flex-1 justify-end max-w-md">
          <div ref={searchBoxRef} className="relative flex-1 max-w-[290px] hidden sm:block">
            <form onSubmit={handleSearchSubmit} className="relative">
              <label htmlFor="global-search-input" className="sr-only">
                Search movies, TV shows, anime, cast, or genres
              </label>
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                id="global-search-input"
                type="search"
                autoComplete="off"
                value={searchText}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={handleSearchKeyDown}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search titles, cast, genre..."
                className="w-full h-9 pl-9 pr-9 rounded-lg bg-[#0B0D11] border border-white/10 focus:border-sky-400 focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
              />
              {searchText ? (
                <button
                  type="button"
                  aria-label="Clear search text"
                  onClick={() => {
                    setSearchText('');
                    setSuggestions([]);
                    setPeopleSuggestions([]);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                !searchFocused && (
                  <kbd
                    aria-hidden="true"
                    className="hidden md:inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-white/6 border border-white/10 text-[10px] font-mono text-slate-400 pointer-events-none"
                  >
                    /
                  </kbd>
                )
              )}
            </form>

            {searchFocused && (
              <div className="absolute right-0 top-full mt-2 w-[360px] sm:w-[420px] rounded-xl bg-[#0B0D11] border border-white/12 shadow-2xl overflow-hidden z-50">
                {searchText.trim().length > 0 ? (
                  <>
                    <div className="px-3 py-2 border-b border-white/8 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-white/5">
                        {(['all', 'movie', 'tv', 'anime'] as SearchMediaFilter[]).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setSearchType(tab)}
                            className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                              searchType === tab
                                ? 'bg-white text-slate-950'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {tab === 'all' ? 'All' : tab === 'movie' ? 'Movies' : tab === 'tv' ? 'TV' : 'Anime'}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateToSearch(searchText)}
                        className="text-xs text-sky-400 hover:underline font-medium shrink-0"
                      >
                        See all
                      </button>
                    </div>

                    {searching ? (
                      <div className="p-4 text-xs text-slate-400 text-center">Searching catalog...</div>
                    ) : suggestions.length === 0 && peopleSuggestions.length === 0 ? (
                      <div className="p-5 text-xs text-slate-400 text-center">
                        No matches found for &ldquo;{searchText}&rdquo;.
                      </div>
                    ) : (
                      <div className="max-h-96 overflow-y-auto divide-y divide-white/5">
                        {peopleSuggestions.length > 0 && (
                          <div className="p-2 bg-white/[0.02]">
                            <div className="px-1.5 pb-1 text-[11px] font-medium text-slate-400">
                              Cast &amp; Directors
                            </div>
                            <div className="space-y-1">
                              {peopleSuggestions.map((person) => (
                                <button
                                  key={`p-${person.id}-${person.name}`}
                                  type="button"
                                  onClick={() => {
                                    setSearchText(person.name);
                                    navigateToSearch(person.name, 'all');
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/6 text-left transition-colors"
                                >
                                  <img
                                    src={resolveImageUrl(person.profile_path, person.id, 'profile', 'w185')}
                                    alt={person.name}
                                    referrerPolicy="no-referrer"
                                    className="w-8 h-8 rounded-full object-cover bg-[#111419] shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-white truncate">{person.name}</div>
                                    <div className="text-[11px] text-slate-400 truncate">
                                      {person.known_for_department}
                                      {person.known_for[0] ? ` · ${person.known_for[0].title}` : ''}
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {suggestions.map((item, idx) => {
                          const highlighted = idx === activeIndex;
                          const mediaLabel = item.is_anime
                            ? 'Anime'
                            : item.media_type === 'tv'
                            ? 'TV Series'
                            : 'Movie';
                          return (
                            <div
                              key={`${item.media_type}-${item.id}`}
                              className={`flex items-center gap-3 p-2.5 transition-colors ${
                                highlighted ? 'bg-white/10' : 'hover:bg-white/5'
                              }`}
                            >
                              <Link
                                to={buildMediaDetailUrl(item.media_type, item.id, item.title)}
                                onClick={() => {
                                  addRecentSearch(item.title);
                                  setSearchFocused(false);
                                }}
                                className="flex items-center gap-3 min-w-0 flex-1"
                              >
                                <img
                                  src={resolveImageUrl(item.poster_path, item.id, 'poster', 'w185')}
                                  alt={item.title}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-14 object-cover rounded bg-[#111419] shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm font-medium text-white truncate">{item.title}</div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400 tabular-nums">
                                    <span>{extractYear(item.release_date)}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{mediaLabel}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-0.5 text-amber-400">
                                      <Star className="w-3 h-3 fill-amber-400" />
                                      {item.vote_average ? item.vote_average.toFixed(1) : 'NR'}
                                    </span>
                                  </div>
                                </div>
                              </Link>
                              <Link
                                to={buildWatchUrl(item.media_type, item.id, 1, 1)}
                                aria-label={`Watch ${item.title}`}
                                onClick={() => {
                                  addRecentSearch(item.title);
                                  setSearchFocused(false);
                                }}
                                className="w-8 h-8 rounded-lg bg-white/8 hover:bg-sky-400 text-slate-200 hover:text-slate-950 flex items-center justify-center shrink-0 transition-colors"
                              >
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              </Link>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="p-3 space-y-3">
                    {recentSearches.length > 0 && (
                      <div>
                        <div className="px-1.5 pb-1 text-xs font-medium text-slate-400">Recent Searches</div>
                        <div className="space-y-0.5">
                          {recentSearches.slice(0, 5).map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => {
                                setSearchText(q);
                                navigateToSearch(q);
                              }}
                              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-xs text-slate-200 hover:bg-white/6"
                            >
                              <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span className="truncate">{q}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="px-1.5 pb-1.5 text-xs font-medium text-slate-400 flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
                        Quick Searches
                      </div>
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {QUICK_POPULAR_QUERIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => {
                              setSearchText(q);
                              navigateToSearch(q);
                            }}
                            className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/12 border border-white/10 text-xs text-slate-200 transition-colors"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <Link
            to="/search"
            aria-label="Search catalog"
            className="sm:hidden w-9 h-9 rounded-lg bg-[#0B0D11] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white"
          >
            <Search className="w-4 h-4" />
          </Link>

          <Link
            to="/watchlist"
            aria-label={`Watchlist (${watchlist.length} items)`}
            className="relative w-9 h-9 rounded-lg bg-[#0B0D11] hover:bg-[#111419] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors shrink-0"
          >
            <Bookmark className="w-4 h-4" />
            {watchlist.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-sky-400 text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
                {watchlist.length}
              </span>
            )}
          </Link>

          <Link
            to="/settings"
            aria-label="Settings"
            className="hidden sm:flex w-9 h-9 rounded-lg bg-[#0B0D11] hover:bg-[#111419] border border-white/10 items-center justify-center text-slate-300 hover:text-white transition-colors shrink-0"
          >
            <Settings className="w-4 h-4" />
          </Link>

          <Link
            to="/profile"
            aria-label={user ? `Profile for ${user.username}` : 'Sign in or profile'}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-[#111419] hover:bg-[#1A1F28] border border-white/12 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <User className="w-4 h-4 text-sky-400" />
            <span className="hidden md:inline">{user ? user.username : 'Account'}</span>
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="lg:hidden w-9 h-9 rounded-lg bg-[#0B0D11] border border-white/10 flex items-center justify-center text-slate-200"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-white/8 bg-[#050607] px-4 py-4 space-y-3">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search movies, series, anime..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0B0D11] border border-white/10 text-sm text-white placeholder:text-slate-500"
            />
          </form>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <Link to="/" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Home</Link>
            <Link to="/movies" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Movies</Link>
            <Link to="/tv" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">TV Shows</Link>
            <Link to="/anime" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Anime</Link>
            <Link to="/trending" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Trending</Link>
            <Link to="/genres" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Genres</Link>
            <Link to="/watchlist" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Watchlist</Link>
            <Link to="/settings" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Settings</Link>
            <Link to="/install" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-white">Install App</Link>
            <Link to="/admin" className="px-3 py-2.5 rounded-lg bg-[#0B0D11] border border-white/8 text-sky-400">Admin</Link>
          </div>
        </div>
      )}
    </header>
  );
};
