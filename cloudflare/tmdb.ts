import {
  MOVIE_GENRES,
  PREVIEW_CATALOG,
  TV_GENRES,
  type CatalogDetail,
} from '../server/catalog';
import {
  filterAndSortMedia,
  selectBestTmdbLogo,
  type MediaSummary,
  type SortOption,
  type TmdbLogoCandidate,
} from '../src/utils/media';
import {
  dedupeAndFilterSearchResults,
  filterAndRankPeople,
  isAnimeSummary,
  matchGenresForQuery,
  normalizeSearchQuery,
  parseSearchFilter,
  parseSearchSort,
  rankPersonFilmography,
  type PersonCreditEntry,
  type SearchMediaFilter,
  type SearchPersonSummary,
  type SearchResponse,
  type SearchSortOption,
} from '../src/utils/search';
import { d1All, d1First, d1Run } from './d1';
import type { Env } from './env';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const CACHE_TTL_MS = 15 * 60 * 1000;
const KV_CACHE_TTL_SEC = 1800;

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const memoryCache = new Map<string, CacheEntry>();

export function isTmdbConfigured(env: Env): boolean {
  const key = env.TMDB_API_KEY?.trim();
  return Boolean(key && key.length > 5 && !key.startsWith('MY_'));
}

async function logServerError(env: Env, source: string, message: string, context?: string) {
  try {
    await d1Run(
      env.DB,
      'INSERT INTO app_errors (source, message, context, created_at) VALUES (?, ?, ?, ?)',
      source,
      message.slice(0, 500),
      context?.slice(0, 500) || null,
      Date.now()
    );
  } catch {
    // Avoid throwing during error logging
  }
}

export async function fetchTmdbEndpoint<T>(
  env: Env,
  endpointPath: string
): Promise<{ tmdbConfigured: boolean; data: T | null }> {
  const apiKey = env.TMDB_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith('MY_')) {
    return { tmdbConfigured: false, data: null };
  }

  const cached = memoryCache.get(endpointPath);
  if (cached && cached.expiresAt > Date.now()) {
    return { tmdbConfigured: true, data: cached.data as T };
  }

  if (env.TMDB_CACHE) {
    try {
      const kvHit = await env.TMDB_CACHE.get(`tmdb:${endpointPath}`, 'json');
      if (kvHit) {
        memoryCache.set(endpointPath, { expiresAt: Date.now() + CACHE_TTL_MS, data: kvHit });
        return { tmdbConfigured: true, data: kvHit as T };
      }
    } catch {
      // ignore KV read failure
    }
  }

  const isBearer = apiKey.length > 40 || apiKey.startsWith('eyJ');
  const sep = endpointPath.includes('?') ? '&' : '?';
  const url = isBearer
    ? `${TMDB_BASE_URL}${endpointPath}`
    : `${TMDB_BASE_URL}${endpointPath}${sep}api_key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...(isBearer ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
    });

    if (res.status === 429) {
      const retryAfter = res.headers.get('Retry-After') || '2';
      await logServerError(env, 'tmdb', `Rate limited (429). Retry after ${retryAfter}s`, endpointPath);
      return { tmdbConfigured: true, data: null };
    }

    if (!res.ok) {
      await logServerError(env, 'tmdb', `TMDB HTTP ${res.status}`, endpointPath);
      return { tmdbConfigured: true, data: null };
    }

    const json = (await res.json()) as T;
    if (memoryCache.size > 400) {
      const oldest = memoryCache.keys().next().value;
      if (oldest) memoryCache.delete(oldest);
    }
    memoryCache.set(endpointPath, { expiresAt: Date.now() + CACHE_TTL_MS, data: json });
    if (env.TMDB_CACHE) {
      env.TMDB_CACHE.put(`tmdb:${endpointPath}`, JSON.stringify(json), { expirationTtl: KV_CACHE_TTL_SEC }).catch(() => {});
    }
    return { tmdbConfigured: true, data: json };
  } catch (err) {
    await logServerError(env, 'tmdb', err instanceof Error ? err.message : 'Network error', endpointPath);
    return { tmdbConfigured: true, data: null };
  }
}

function mapTmdbItem(raw: Record<string, unknown>, fallbackType?: 'movie' | 'tv'): MediaSummary {
  const mediaType =
    raw.media_type === 'tv' || (!raw.title && raw.name)
      ? 'tv'
      : raw.media_type === 'movie'
      ? 'movie'
      : fallbackType || 'movie';
  const mapped: MediaSummary = {
    id: Number(raw.id),
    media_type: mediaType,
    title: String(raw.title || raw.name || 'Untitled'),
    original_title: String(raw.original_title || raw.original_name || ''),
    overview: String(raw.overview || ''),
    poster_path: (raw.poster_path as string | null) || null,
    backdrop_path: (raw.backdrop_path as string | null) || null,
    release_date: String(raw.release_date || raw.first_air_date || ''),
    vote_average: Number(raw.vote_average || 0),
    vote_count: Number(raw.vote_count || 0),
    genre_ids: Array.isArray(raw.genre_ids)
      ? (raw.genre_ids as number[])
      : Array.isArray(raw.genres)
      ? (raw.genres as { id: number }[]).map((g) => g.id)
      : [],
    genres: Array.isArray(raw.genres) ? (raw.genres as { id: number; name: string }[]) : undefined,
    original_language: String(raw.original_language || 'en'),
    popularity: Number(raw.popularity || 0),
    runtime: typeof raw.runtime === 'number' ? raw.runtime : undefined,
    number_of_seasons: typeof raw.number_of_seasons === 'number' ? raw.number_of_seasons : undefined,
    number_of_episodes: typeof raw.number_of_episodes === 'number' ? raw.number_of_episodes : undefined,
  };
  if (isAnimeSummary(mapped)) {
    mapped.is_anime = true;
  }
  return mapped;
}

function toSummary(item: CatalogDetail): MediaSummary {
  return {
    id: item.id,
    media_type: item.media_type,
    title: item.title,
    original_title: item.original_title,
    overview: item.overview,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    release_date: item.release_date,
    vote_average: item.vote_average,
    vote_count: item.vote_count,
    genre_ids: item.genre_ids,
    genres: item.genres,
    original_language: item.original_language,
    popularity: item.popularity,
    runtime: item.runtime,
    number_of_seasons: item.number_of_seasons,
    number_of_episodes: item.number_of_episodes,
    is_anime: item.is_anime,
    providers: item.providers,
  };
}

export async function getHomeCatalog(env: Env) {
  const configured = isTmdbConfigured(env);

  const adminSlides = await d1All<Record<string, unknown>>(
    env.DB,
    'SELECT * FROM featured_content WHERE is_active = 1 ORDER BY sort_order ASC, id DESC LIMIT 8'
  );

  if (configured) {
    const [trendMovies, trendTv, popMovies, popTv, nowPlaying, upcoming, topMovies, topTv, animeRes] =
      await Promise.all([
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/trending/movie/week'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/trending/tv/week'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/movie/popular'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/tv/popular'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/movie/now_playing'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/movie/upcoming'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/movie/top_rated'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(env, '/tv/top_rated'),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(
          env,
          '/discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc'
        ),
      ]);

    if (trendMovies.data?.results?.length) {
      const trendingMovies = trendMovies.data.results.map((r) => mapTmdbItem(r, 'movie'));
      const trendingTv = (trendTv.data?.results || []).map((r) => mapTmdbItem(r, 'tv'));
      const popularMovies = (popMovies.data?.results || []).map((r) => mapTmdbItem(r, 'movie'));
      const popularTv = (popTv.data?.results || []).map((r) => mapTmdbItem(r, 'tv'));
      const latestReleases = (nowPlaying.data?.results || []).map((r) => mapTmdbItem(r, 'movie'));
      const upcomingMovies = (upcoming.data?.results || []).map((r) => mapTmdbItem(r, 'movie'));
      const topRatedMovies = (topMovies.data?.results || []).map((r) => mapTmdbItem(r, 'movie'));
      const topRatedTv = (topTv.data?.results || []).map((r) => mapTmdbItem(r, 'tv'));
      const popularAnime = (animeRes.data?.results || []).map((r) => mapTmdbItem(r, 'tv'));

      const hero = adminSlides.length
        ? adminSlides.map((s) => ({
            id: Number(s.media_id),
            media_type: s.media_type === 'tv' ? ('tv' as const) : ('movie' as const),
            title: String(s.title),
            overview: String(s.overview || ''),
            backdrop_path: (s.backdrop_path as string | null) || null,
            poster_path: (s.poster_path as string | null) || null,
            release_date: String(s.release_year || ''),
            vote_average: Number(s.rating || 0),
            genre_ids: [],
            original_language: 'en',
            popularity: 100,
          }))
        : [...trendingMovies.slice(0, 3), ...trendingTv.slice(0, 2)];

      return {
        tmdbConfigured: true,
        source: 'tmdb-live' as const,
        hero,
        trendingMovies,
        trendingTv,
        popularMovies,
        popularTv,
        latestReleases,
        upcomingMovies,
        topRatedMovies,
        topRatedTv,
        popularAnime,
        recentlyAdded: [...latestReleases.slice(0, 5), ...trendingTv.slice(0, 5)],
      };
    }
  }

  const movies = PREVIEW_CATALOG.filter((m) => m.media_type === 'movie').map(toSummary);
  const tvShows = PREVIEW_CATALOG.filter((m) => m.media_type === 'tv').map(toSummary);
  const anime = PREVIEW_CATALOG.filter((m) => m.is_anime || m.genre_ids.includes(16)).map(toSummary);

  const hero = adminSlides.length
    ? adminSlides.map((s) => ({
        id: Number(s.media_id),
        media_type: s.media_type === 'tv' ? ('tv' as const) : ('movie' as const),
        title: String(s.title),
        overview: String(s.overview || ''),
        backdrop_path: (s.backdrop_path as string | null) || `/api/artwork/backdrop/${Number(s.media_id)}.svg`,
        poster_path: (s.poster_path as string | null) || `/api/artwork/poster/${Number(s.media_id)}.svg`,
        release_date: String(s.release_year || ''),
        vote_average: Number(s.rating || 0),
        genre_ids: [],
        original_language: 'en',
        popularity: 100,
      }))
    : [movies[2], movies[1], tvShows[0], tvShows[1], movies[6]].filter(Boolean);

  return {
    tmdbConfigured: configured,
    source: 'catalog-preview' as const,
    hero,
    trendingMovies: [...movies].sort((a, b) => b.popularity - a.popularity),
    trendingTv: [...tvShows].sort((a, b) => b.popularity - a.popularity),
    popularMovies: movies,
    popularTv: tvShows,
    latestReleases: [...movies].sort((a, b) => b.release_date.localeCompare(a.release_date)),
    upcomingMovies: movies.filter((m) => m.release_date >= '2024-01-01'),
    topRatedMovies: [...movies].sort((a, b) => b.vote_average - a.vote_average),
    topRatedTv: [...tvShows].sort((a, b) => b.vote_average - a.vote_average),
    popularAnime: anime,
    recentlyAdded: [...movies.slice(0, 4), ...tvShows.slice(0, 4)],
  };
}

export async function discoverMedia(
  env: Env,
  params: {
    mediaType: 'movie' | 'tv' | 'anime' | 'trending';
    category?: string;
    genreId?: number;
    year?: string;
    minRating?: number;
    language?: string;
    provider?: string;
    sortBy?: SortOption;
    page?: number;
  }
) {
  const configured = isTmdbConfigured(env);
  const page = Math.max(1, params.page || 1);

  if (configured) {
    let endpoint = '';
    if (params.mediaType === 'trending') {
      const window = params.category === 'day' ? 'day' : 'week';
      endpoint = `/trending/all/${window}?page=${page}`;
    } else if (params.mediaType === 'anime') {
      const qs = new URLSearchParams({
        with_genres: params.genreId ? `16,${params.genreId}` : '16',
        with_original_language: 'ja',
        page: String(page),
      });
      if (params.year) qs.set('first_air_date_year', params.year);
      if (params.minRating) qs.set('vote_average.gte', String(params.minRating));
      endpoint = `/discover/tv?${qs.toString()}`;
    } else {
      const tmdbType = params.mediaType === 'tv' ? 'tv' : 'movie';
      const qs = new URLSearchParams({ page: String(page) });
      if (params.genreId) qs.set('with_genres', String(params.genreId));
      if (params.year) qs.set(tmdbType === 'movie' ? 'primary_release_year' : 'first_air_date_year', params.year);
      if (params.minRating) qs.set('vote_average.gte', String(params.minRating));
      if (params.language && params.language !== 'all') qs.set('with_original_language', params.language);
      if (params.provider && params.provider !== 'all') {
        const provRow = await d1First<{ tmdb_provider_id: number }>(
          env.DB,
          'SELECT tmdb_provider_id FROM streaming_providers WHERE id = ?',
          params.provider
        );
        if (provRow) {
          qs.set('with_watch_providers', String(provRow.tmdb_provider_id));
          qs.set('watch_region', 'US');
        }
      }
      const sortMap: Record<SortOption, string> = {
        popular: 'popularity.desc',
        rating: 'vote_average.desc',
        newest: tmdbType === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc',
        oldest: tmdbType === 'movie' ? 'primary_release_date.asc' : 'first_air_date.asc',
        title: tmdbType === 'movie' ? 'original_title.asc' : 'name.asc',
      };
      qs.set('sort_by', sortMap[params.sortBy || 'popular']);
      endpoint = `/discover/${tmdbType}?${qs.toString()}`;
    }

    const res = await fetchTmdbEndpoint<{ results: Record<string, unknown>[]; total_pages: number; total_results: number }>(
      env,
      endpoint
    );
    if (res.data?.results) {
      const fallbackType = params.mediaType === 'movie' ? 'movie' : 'tv';
      return {
        tmdbConfigured: true,
        source: 'tmdb-live' as const,
        results: res.data.results.map((r) => mapTmdbItem(r, fallbackType)),
        page,
        totalPages: Math.min(500, res.data.total_pages || 1),
        totalResults: res.data.total_results || res.data.results.length,
      };
    }
  }

  let baseItems = PREVIEW_CATALOG.map(toSummary);
  if (params.mediaType === 'movie') {
    baseItems = baseItems.filter((m) => m.media_type === 'movie');
  } else if (params.mediaType === 'tv') {
    baseItems = baseItems.filter((m) => m.media_type === 'tv');
  } else if (params.mediaType === 'anime') {
    baseItems = baseItems.filter((m) => m.is_anime || m.genre_ids.includes(16));
  }

  if (params.category === 'upcoming') {
    baseItems = baseItems.filter((m) => m.release_date >= '2024-01-01');
  }

  const filtered = filterAndSortMedia(baseItems, {
    genreId: params.genreId || null,
    year: params.year || null,
    minRating: params.minRating || 0,
    language: params.language || null,
    provider: params.provider || null,
    sortBy: params.sortBy || 'popular',
  });

  return {
    tmdbConfigured: configured,
    source: 'catalog-preview' as const,
    results: filtered,
    page: 1,
    totalPages: 1,
    totalResults: filtered.length,
  };
}

export async function searchCatalog(
  env: Env,
  queryOrOpts:
    | string
    | {
        query: string;
        type?: SearchMediaFilter;
        sort?: SearchSortOption;
        page?: number;
        genreId?: number;
        year?: string;
        personId?: number;
      }
): Promise<SearchResponse> {
  const opts = typeof queryOrOpts === 'string' ? { query: queryOrOpts } : queryOrOpts;
  const trimmed = String(opts.query || '').trim();
  const type = parseSearchFilter(opts.type);
  const sort = parseSearchSort(opts.sort);
  const page = Math.max(1, Math.min(20, Number(opts.page || 1) || 1));
  const genreId = opts.genreId && Number.isFinite(opts.genreId) ? Number(opts.genreId) : undefined;
  const year = opts.year ? String(opts.year).trim() : undefined;
  const personId = opts.personId && Number.isFinite(opts.personId) && opts.personId > 0 ? Number(opts.personId) : undefined;
  const configured = isTmdbConfigured(env);

  if (!trimmed && !personId) {
    return {
      tmdbConfigured: configured,
      query: '',
      type,
      sort,
      page: 1,
      totalPages: 1,
      totalResults: 0,
      results: [],
      people: [],
      matchedGenres: [],
      activePerson: null,
    };
  }

  const normQuery = normalizeSearchQuery(trimmed);
  const matchedGenres = matchGenresForQuery(trimmed);

  if (configured) {
    if (personId) {
      const [personRes, creditsRes] = await Promise.all([
        fetchTmdbEndpoint<{ id: number; name: string; known_for_department?: string; profile_path?: string | null }>(
          env,
          `/person/${personId}`
        ),
        fetchTmdbEndpoint<{ cast?: Record<string, unknown>[]; crew?: Record<string, unknown>[] }>(
          env,
          `/person/${personId}/combined_credits`
        ),
      ]);
      const creditEntries: PersonCreditEntry[] = [
        ...(creditsRes.data?.cast || [])
          .filter((c) => c.media_type === 'movie' || c.media_type === 'tv')
          .map((c) => ({
            item: mapTmdbItem(c),
            role: 'cast' as const,
            character: String(c.character || ''),
          })),
        ...(creditsRes.data?.crew || [])
          .filter((c) => c.media_type === 'movie' || c.media_type === 'tv')
          .map((c) => ({
            item: mapTmdbItem(c),
            role: 'crew' as const,
            department: String(c.department || ''),
            job: String(c.job || ''),
          })),
      ];
      const rankedFilmography = rankPersonFilmography(creditEntries, personRes.data?.known_for_department);
      const creditIds = new Set(rankedFilmography.map((m) => `${m.media_type}:${m.id}`));
      const results = dedupeAndFilterSearchResults(rankedFilmography, {
        query: '',
        type,
        sort,
        genreId,
        year,
        personCreditIds: creditIds,
        preserveOrder: sort === 'relevance',
      });
      return {
        tmdbConfigured: true,
        query: trimmed || personRes.data?.name || '',
        type,
        sort,
        page: 1,
        totalPages: 1,
        totalResults: results.length,
        results,
        people: [],
        matchedGenres: [],
        activePerson: personRes.data?.id
          ? {
              id: personRes.data.id,
              name: personRes.data.name,
              department: personRes.data.known_for_department,
            }
          : null,
      };
    }

    const candidateMedia: MediaSummary[] = [];
    const rawPeople: Array<SearchPersonSummary & { popularity?: number }> = [];
    const personCreditIds = new Set<string>();
    let totalPages = 1;
    let totalResults = 0;

    if (type === 'movie') {
      const yearParam = year && /^\d{4}$/.test(year) ? `&year=${year}` : '';
      const res = await fetchTmdbEndpoint<{ results: Record<string, unknown>[]; total_pages?: number; total_results?: number }>(
        env,
        `/search/movie?query=${encodeURIComponent(trimmed)}&page=${page}&include_adult=false${yearParam}`
      );
      if (res.data?.results) {
        candidateMedia.push(...res.data.results.map((r) => mapTmdbItem(r, 'movie')));
        totalPages = Math.max(1, Math.min(20, Number(res.data.total_pages || 1)));
        totalResults = Number(res.data.total_results || candidateMedia.length);
      }
    } else if (type === 'tv') {
      const yearParam = year && /^\d{4}$/.test(year) ? `&first_air_date_year=${year}` : '';
      const res = await fetchTmdbEndpoint<{ results: Record<string, unknown>[]; total_pages?: number; total_results?: number }>(
        env,
        `/search/tv?query=${encodeURIComponent(trimmed)}&page=${page}&include_adult=false${yearParam}`
      );
      if (res.data?.results) {
        candidateMedia.push(...res.data.results.map((r) => mapTmdbItem(r, 'tv')));
        totalPages = Math.max(1, Math.min(20, Number(res.data.total_pages || 1)));
        totalResults = Number(res.data.total_results || candidateMedia.length);
      }
    } else if (type === 'anime') {
      const [tvRes, movieRes] = await Promise.all([
        fetchTmdbEndpoint<{ results: Record<string, unknown>[]; total_pages?: number }>(
          env,
          `/search/tv?query=${encodeURIComponent(trimmed)}&page=${page}&include_adult=false`
        ),
        fetchTmdbEndpoint<{ results: Record<string, unknown>[]; total_pages?: number }>(
          env,
          `/search/movie?query=${encodeURIComponent(trimmed)}&page=${page}&include_adult=false`
        ),
      ]);
      if (tvRes.data?.results) {
        candidateMedia.push(...tvRes.data.results.map((r) => mapTmdbItem(r, 'tv')));
      }
      if (movieRes.data?.results) {
        candidateMedia.push(...movieRes.data.results.map((r) => mapTmdbItem(r, 'movie')));
      }
      if (normQuery === 'anime' && page === 1) {
        const animePop = await fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(
          env,
          `/discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc&page=1`
        );
        if (animePop.data?.results) {
          candidateMedia.push(...animePop.data.results.map((r) => mapTmdbItem(r, 'tv')));
        }
      }
      totalPages = Math.max(
        1,
        Math.min(10, Number(tvRes.data?.total_pages || 1), Number(movieRes.data?.total_pages || 1))
      );
    } else {
      const multiPromise = fetchTmdbEndpoint<{
        results: Record<string, unknown>[];
        total_pages?: number;
        total_results?: number;
      }>(env, `/search/multi?query=${encodeURIComponent(trimmed)}&page=${page}&include_adult=false`);

      const genrePromises =
        page === 1 && matchedGenres.length > 0
          ? matchedGenres.slice(0, 2).map((g) =>
              fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(
                env,
                `/discover/${g.mediaType}?with_genres=${g.id}&sort_by=popularity.desc&page=1`
              ).then((r) => ({ mediaType: g.mediaType, results: r.data?.results || [] }))
            )
          : [];

      const animeDiscoverPromise =
        page === 1 && normQuery === 'anime'
          ? fetchTmdbEndpoint<{ results: Record<string, unknown>[] }>(
              env,
              `/discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc&page=1`
            )
          : Promise.resolve(null);

      const [multiRes, genreDiscoverList, animeDiscover] = await Promise.all([
        multiPromise,
        Promise.all(genrePromises),
        animeDiscoverPromise,
      ]);

      if (multiRes.data?.results) {
        totalPages = Math.max(1, Math.min(20, Number(multiRes.data.total_pages || 1)));
        totalResults = Number(multiRes.data.total_results || 0);

        for (const r of multiRes.data.results) {
          if (r.media_type === 'movie' || r.media_type === 'tv') {
            candidateMedia.push(mapTmdbItem(r));
          } else if (r.media_type === 'person') {
            const knownRaw = Array.isArray(r.known_for) ? (r.known_for as Record<string, unknown>[]) : [];
            const knownFor = knownRaw
              .filter((k) => k.media_type === 'movie' || k.media_type === 'tv')
              .map((k) => mapTmdbItem(k));
            rawPeople.push({
              id: Number(r.id),
              name: String(r.name || ''),
              known_for_department: String(r.known_for_department || 'Acting'),
              profile_path: (r.profile_path as string | null) || null,
              known_for: knownFor,
              popularity: Number(r.popularity || 0),
            });
          }
        }
      }

      const rankedPeople = filterAndRankPeople(rawPeople, normQuery);
      for (const person of rankedPeople.slice(0, 2)) {
        for (const kf of person.known_for) {
          personCreditIds.add(`${kf.media_type}:${kf.id}`);
          candidateMedia.push(kf);
        }
      }

      if (page === 1 && rankedPeople.length > 0) {
        const topPerson = rankedPeople[0];
        const exactPersonQuery = normalizeSearchQuery(topPerson.name) === normQuery;
        if (exactPersonQuery || candidateMedia.length < 18) {
          const creditsRes = await fetchTmdbEndpoint<{ cast?: Record<string, unknown>[]; crew?: Record<string, unknown>[] }>(
            env,
            `/person/${topPerson.id}/combined_credits`
          );
          if (creditsRes.data) {
            const topEntries: PersonCreditEntry[] = [
              ...(creditsRes.data.cast || [])
                .filter((c) => c.media_type === 'movie' || c.media_type === 'tv')
                .map((c) => ({
                  item: mapTmdbItem(c),
                  role: 'cast' as const,
                  character: String(c.character || ''),
                })),
              ...(creditsRes.data.crew || [])
                .filter((c) => c.media_type === 'movie' || c.media_type === 'tv')
                .map((c) => ({
                  item: mapTmdbItem(c),
                  role: 'crew' as const,
                  department: String(c.department || ''),
                  job: String(c.job || ''),
                })),
            ];
            const topCredits = rankPersonFilmography(topEntries, topPerson.known_for_department).slice(0, 20);
            for (const cr of topCredits) {
              personCreditIds.add(`${cr.media_type}:${cr.id}`);
              candidateMedia.push(cr);
            }
          }
        }
      }

      for (const gBlock of genreDiscoverList) {
        candidateMedia.push(...gBlock.results.map((r) => mapTmdbItem(r, gBlock.mediaType)));
      }
      if (animeDiscover?.data?.results) {
        candidateMedia.push(...animeDiscover.data.results.map((r) => mapTmdbItem(r, 'tv')));
      }

      const results = dedupeAndFilterSearchResults(candidateMedia, {
        query: trimmed,
        type,
        sort,
        genreId,
        year,
        personCreditIds,
      });

      return {
        tmdbConfigured: true,
        query: trimmed,
        type,
        sort,
        page,
        totalPages,
        totalResults: Math.max(results.length, totalResults),
        results,
        people: rankedPeople,
        matchedGenres,
        activePerson: null,
      };
    }

    const results = dedupeAndFilterSearchResults(candidateMedia, {
      query: trimmed,
      type,
      sort,
      genreId,
      year,
    });

    return {
      tmdbConfigured: true,
      query: trimmed,
      type,
      sort,
      page,
      totalPages,
      totalResults: Math.max(results.length, totalResults),
      results,
      people: filterAndRankPeople(rawPeople, normQuery),
      matchedGenres,
      activePerson: null,
    };
  }

  const personBuckets = new Map<string, SearchPersonSummary>();
  const matchedRaw = PREVIEW_CATALOG.filter((item) => {
    const titleMatch =
      normalizeSearchQuery(item.title).includes(normQuery) ||
      normalizeSearchQuery(item.original_title || '').includes(normQuery);
    const overviewMatch = normalizeSearchQuery(item.overview).includes(normQuery);
    const castMatches = item.credits.cast.filter((c) => normalizeSearchQuery(c.name).includes(normQuery));
    const crewMatches = item.credits.crew.filter((c) => normalizeSearchQuery(c.name).includes(normQuery));
    const genreMatch = (item.genres || []).some((g) => normalizeSearchQuery(g.name).includes(normQuery));
    const animeMatch = normQuery === 'anime' && Boolean(item.is_anime);

    for (const c of castMatches) {
      const existing = personBuckets.get(c.name) || {
        id: c.id,
        name: c.name,
        known_for_department: 'Acting',
        profile_path: c.profile_path,
        known_for: [],
      };
      existing.known_for.push(toSummary(item));
      personBuckets.set(c.name, existing);
    }
    for (const cr of crewMatches) {
      const existing = personBuckets.get(cr.name) || {
        id: Math.abs(cr.name.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)) % 900000,
        name: cr.name,
        known_for_department: cr.department || cr.job || 'Directing',
        profile_path: null,
        known_for: [],
      };
      existing.known_for.push(toSummary(item));
      personBuckets.set(cr.name, existing);
    }

    return titleMatch || overviewMatch || castMatches.length > 0 || crewMatches.length > 0 || genreMatch || animeMatch;
  }).map(toSummary);

  const results = dedupeAndFilterSearchResults(matchedRaw, {
    query: trimmed,
    type,
    sort,
    genreId,
    year,
  });

  return {
    tmdbConfigured: false,
    query: trimmed,
    type,
    sort,
    page: 1,
    totalPages: 1,
    totalResults: results.length,
    results,
    people: filterAndRankPeople(Array.from(personBuckets.values()), normQuery),
    matchedGenres,
    activePerson: null,
  };
}

export async function getMediaDetails(env: Env, mediaType: 'movie' | 'tv', id: number) {
  const configured = isTmdbConfigured(env);

  if (configured) {
    const append = 'credits,videos,reviews,recommendations,similar,watch/providers,external_ids,images';
    const res = await fetchTmdbEndpoint<Record<string, unknown>>(env, `/${mediaType}/${id}?append_to_response=${append}`);
    if (res.data && res.data.id) {
      const raw = res.data;
      const creditsRaw = (raw.credits as { cast?: Record<string, unknown>[]; crew?: Record<string, unknown>[] }) || {};
      const videosRaw = (raw.videos as { results?: Record<string, unknown>[] }) || {};
      const reviewsRaw = (raw.reviews as { results?: Record<string, unknown>[] }) || {};
      const recsRaw = (raw.recommendations as { results?: Record<string, unknown>[] }) || {};
      const simRaw = (raw.similar as { results?: Record<string, unknown>[] }) || {};
      const imagesRaw = (raw.images as { logos?: TmdbLogoCandidate[] }) || {};
      const wpRaw = ((raw['watch/providers'] as { results?: Record<string, unknown> })?.results?.US as Record<string, unknown>) || {};
      const externalIdsRaw = (raw.external_ids as { imdb_id?: string }) || {};

      const directorObj = (creditsRaw.crew || []).find((c) => c.job === 'Director');
      const seasonsList = Array.isArray(raw.seasons)
        ? (raw.seasons as Record<string, unknown>[]).filter((s) => Number(s.season_number) > 0)
        : [];

      const detail: CatalogDetail = {
        ...mapTmdbItem(raw, mediaType),
        logo_path: selectBestTmdbLogo(imagesRaw.logos),
        imdb_id: typeof externalIdsRaw.imdb_id === 'string' ? externalIdsRaw.imdb_id : undefined,
        tagline: String(raw.tagline || ''),
        status: String(raw.status || 'Released'),
        budget: typeof raw.budget === 'number' ? raw.budget : undefined,
        revenue: typeof raw.revenue === 'number' ? raw.revenue : undefined,
        runtime:
          typeof raw.runtime === 'number' && raw.runtime > 0
            ? raw.runtime
            : Array.isArray(raw.episode_run_time) && raw.episode_run_time.length
            ? Number(raw.episode_run_time[0])
            : typeof (raw.last_episode_to_air as { runtime?: number } | undefined)?.runtime === 'number'
            ? Number((raw.last_episode_to_air as { runtime?: number }).runtime)
            : undefined,
        production_companies: Array.isArray(raw.production_companies)
          ? (raw.production_companies as { id: number; name: string; origin_country?: string }[])
          : [],
        director: directorObj ? String(directorObj.name) : undefined,
        creators: Array.isArray(raw.created_by) ? (raw.created_by as { name: string }[]).map((c) => c.name) : undefined,
        networks: Array.isArray(raw.networks) ? (raw.networks as { id: number; name: string }[]) : undefined,
        last_air_date: typeof raw.last_air_date === 'string' ? raw.last_air_date : undefined,
        credits: {
          cast: (creditsRaw.cast || []).slice(0, 18).map((c) => ({
            id: Number(c.id),
            name: String(c.name),
            character: String(c.character || ''),
            profile_path: (c.profile_path as string | null) || null,
          })),
          crew: (creditsRaw.crew || []).slice(0, 12).map((c) => ({
            id: Number(c.id),
            name: String(c.name),
            job: String(c.job || ''),
            department: String(c.department || ''),
          })),
        },
        videos: (videosRaw.results || []).slice(0, 10).map((v) => ({
          id: String(v.id),
          key: String(v.key),
          name: String(v.name),
          site: String(v.site || 'YouTube'),
          type: String(v.type || 'Trailer'),
        })),
        reviews: (reviewsRaw.results || []).slice(0, 10).map((r) => ({
          id: String(r.id),
          author: String(r.author || 'Reviewer'),
          content: String(r.content || ''),
          rating: Number(((r.author_details as { rating?: number })?.rating) || 0),
          created_at: String(r.created_at || '').slice(0, 10),
        })),
        seasons: seasonsList.map((s) => ({
          id: Number(s.id),
          season_number: Number(s.season_number),
          name: String(s.name || `Season ${s.season_number}`),
          overview: String(s.overview || ''),
          episode_count: Number(s.episode_count || 0),
          air_date: String(s.air_date || ''),
          episodes: [],
        })),
        watch_providers: {
          flatrate: Array.isArray(wpRaw.flatrate) ? (wpRaw.flatrate as { provider_id: number; provider_name: string }[]) : [],
          rent: Array.isArray(wpRaw.rent) ? (wpRaw.rent as { provider_id: number; provider_name: string }[]) : [],
        },
      };

      return {
        tmdbConfigured: true,
        source: 'tmdb-live' as const,
        detail,
        recommendations: (recsRaw.results || []).map((r) => mapTmdbItem(r, mediaType)),
        similar: (simRaw.results || []).map((r) => mapTmdbItem(r, mediaType)),
      };
    }
  }

  const found =
    PREVIEW_CATALOG.find((m) => m.id === id && m.media_type === mediaType) ||
    PREVIEW_CATALOG.find((m) => m.id === id) ||
    null;

  if (!found) {
    return { tmdbConfigured: configured, source: 'catalog-preview' as const, detail: null, recommendations: [], similar: [] };
  }

  const sameType = PREVIEW_CATALOG.filter((m) => m.media_type === found.media_type && m.id !== found.id).map(toSummary);
  return {
    tmdbConfigured: configured,
    source: 'catalog-preview' as const,
    detail: found,
    recommendations: sameType.slice(0, 8),
    similar: [...sameType].reverse().slice(0, 8),
  };
}

export async function getTvSeasonDetails(env: Env, tvId: number, seasonNumber: number) {
  if (isTmdbConfigured(env)) {
    const res = await fetchTmdbEndpoint<{ episodes?: Record<string, unknown>[]; name?: string; overview?: string }>(
      env,
      `/tv/${tvId}/season/${seasonNumber}`
    );
    if (res.data?.episodes) {
      return {
        tmdbConfigured: true,
        episodes: res.data.episodes.map((ep) => ({
          id: Number(ep.id),
          episode_number: Number(ep.episode_number),
          season_number: Number(ep.season_number || seasonNumber),
          name: String(ep.name || `Episode ${ep.episode_number}`),
          overview: String(ep.overview || ''),
          air_date: String(ep.air_date || ''),
          runtime: Number(ep.runtime || 45),
          vote_average: Number(ep.vote_average || 0),
          still_path: (ep.still_path as string | null) || null,
        })),
      };
    }
  }

  const show = PREVIEW_CATALOG.find((m) => m.id === tvId && m.media_type === 'tv');
  const season = show?.seasons?.find((s) => s.season_number === seasonNumber);
  return {
    tmdbConfigured: isTmdbConfigured(env),
    episodes: season?.episodes || [],
  };
}

export function getGenreLists() {
  return { movie: MOVIE_GENRES, tv: TV_GENRES };
}
