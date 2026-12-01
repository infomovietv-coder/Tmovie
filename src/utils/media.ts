export interface VideoSubtitleTrack {
  lang: string;
  label: string;
  url: string;
  format: 'vtt' | 'srt';
}

export interface VideoAudioTrack {
  lang: string;
  label: string;
}

export interface VideoSourceRecord {
  id: string;
  provider_name: string;
  media_type: 'all' | 'movie' | 'tv';
  media_id: number;
  season_number: number;
  episode_number: number;
  stream_url: string;
  stream_type: 'hls' | 'mp4' | 'dash';
  available_quality: string;
  language: string;
  subtitles: VideoSubtitleTrack[];
  audio_tracks: VideoAudioTrack[];
  status: 'active' | 'degraded' | 'offline';
  is_test_media: boolean;
  priority: number;
}

export interface MediaSummary {
  id: number;
  media_type: 'movie' | 'tv';
  title: string;
  original_title?: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  logo_path?: string | null;
  logo_text?: string;
  release_date: string;
  vote_average: number;
  vote_count?: number;
  genre_ids: number[];
  genres?: { id: number; name: string }[];
  original_language: string;
  popularity: number;
  runtime?: number;
  number_of_seasons?: number;
  number_of_episodes?: number;
  is_anime?: boolean;
  providers?: string[];
  imdb_id?: string;
}

export function slugifyTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'title';
}

export function buildMediaDetailUrl(mediaType: 'movie' | 'tv', id: number, title: string): string {
  return `/${mediaType}/${id}/${slugifyTitle(title)}`;
}

export function buildWatchUrl(
  mediaType: 'movie' | 'tv',
  id: number,
  seasonNumber?: number,
  episodeNumber?: number
): string {
  if (mediaType === 'tv') {
    return `/watch/tv/${id}/${seasonNumber || 1}/${episodeNumber || 1}`;
  }
  return `/watch/movie/${id}`;
}

export function formatRuntime(minutes?: number | null): string {
  if (!minutes || minutes <= 0) return 'N/A';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function formatCurrency(amount?: number | null): string {
  if (!amount || amount <= 0) return 'N/A';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCompactCurrency(amount?: number | null): string {
  if (!amount || amount <= 0) return 'N/A';
  if (amount >= 1_000_000_000) {
    const val = amount / 1_000_000_000;
    return `$${Number.isInteger(val) ? val : val.toFixed(1)}B`;
  }
  if (amount >= 1_000_000) {
    const val = Math.round(amount / 1_000_000);
    return `$${val}M`;
  }
  if (amount >= 1_000) {
    const val = Math.round(amount / 1_000);
    return `$${val}K`;
  }
  return `$${amount}`;
}

export function formatLongDate(dateStr?: string | null): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return dateStr || 'TBA';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return dateStr;
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatLanguageName(code?: string | null): string {
  if (!code) return 'Unknown';
  const trimmed = code.trim();
  if (!trimmed) return 'Unknown';
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'language' });
    return dn.of(trimmed) || trimmed.toUpperCase();
  } catch {
    return trimmed.toUpperCase();
  }
}

export interface TmdbLogoCandidate {
  file_path?: string | null;
  iso_639_1?: string | null;
  width?: number;
  vote_average?: number;
}

export function selectBestTmdbLogo(logos?: TmdbLogoCandidate[] | null): string | null {
  if (!Array.isArray(logos) || logos.length === 0) return null;
  const valid = logos.filter((l) => typeof l?.file_path === 'string' && l.file_path.trim().length > 0);
  if (valid.length === 0) return null;

  const score = (logo: TmdbLogoCandidate): number => {
    const langScore = logo.iso_639_1 === 'en' ? 1000 : logo.iso_639_1 === null ? 500 : 100;
    const extScore = logo.file_path?.toLowerCase().endsWith('.png') ? 50 : 0;
    const voteScore = Number(logo.vote_average || 0) * 10;
    const widthScore = Math.min(Number(logo.width || 0), 1200) / 100;
    return langScore + extScore + voteScore + widthScore;
  };

  const sorted = [...valid].sort((a, b) => score(b) - score(a));
  return sorted[0]?.file_path || null;
}

export function extractYear(dateStr?: string | null): string {
  if (!dateStr || dateStr.length < 4) return 'TBA';
  return dateStr.slice(0, 4);
}

export function formatTimeSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const rounded = Math.floor(totalSeconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

export function convertSrtToVtt(srtContent: string): string {
  const normalized = srtContent.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return 'WEBVTT\n\n';
  const lines = normalized.split('\n');
  const out: string[] = ['WEBVTT', ''];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    // Skip pure sequence numbers before timestamps
    if (/^\d+$/.test(line) && i + 1 < lines.length && lines[i + 1].includes('-->')) {
      continue;
    }
    // Convert SRT timestamp commas to WebVTT dots
    if (line.includes('-->')) {
      out.push(line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'));
    } else {
      out.push(lines[i]);
    }
  }
  return `${out.join('\n')}\n`;
}

export function isSafeMediaUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function selectNextAvailableSource(
  sources: VideoSourceRecord[],
  failedSourceIds: ReadonlySet<string>
): VideoSourceRecord | null {
  for (const src of sources) {
    if (src.status === 'offline') continue;
    if (failedSourceIds.has(src.id)) continue;
    if (!isSafeMediaUrl(src.stream_url)) continue;
    return src;
  }
  return null;
}

export function resolveImageUrl(
  path: string | null | undefined,
  mediaId: number,
  kind: 'poster' | 'backdrop' | 'profile',
  size = 'w500'
): string {
  if (!path) {
    if (kind === 'backdrop') return `/api/artwork/backdrop/${mediaId}.svg`;
    if (kind === 'profile') return `/api/artwork/profile/${mediaId}.svg`;
    return `/api/artwork/poster/${mediaId}.svg`;
  }
  if (path.startsWith('/') && path.startsWith('/api/')) {
    return path;
  }
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

export function buildMovieSeoMeta(movie: {
  id: number;
  title: string;
  release_date?: string;
  overview?: string;
  vote_average?: number;
  poster_path?: string | null;
}) {
  const year = extractYear(movie.release_date);
  const yearSuffix = year !== 'TBA' ? ` (${year})` : '';
  const title = `${movie.title}${yearSuffix} - Movie Details | TMOVIES`;
  const description = `Discover ${movie.title}${yearSuffix}, including cast, synopsis, ratings, trailers and viewing information on TMOVIES.`;
  const canonical = `https://tmovies.online${buildMediaDetailUrl('movie', movie.id, movie.title)}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Movie',
    name: movie.title,
    datePublished: movie.release_date || undefined,
    description: movie.overview || description,
    url: canonical,
    aggregateRating:
      movie.vote_average && movie.vote_average > 0
        ? {
            '@type': 'AggregateRating',
            ratingValue: Number(movie.vote_average.toFixed(1)),
            bestRating: 10,
            worstRating: 1,
          }
        : undefined,
  };
  return { title, description, canonical, jsonLd };
}

export function buildTvSeoMeta(show: {
  id: number;
  name: string;
  first_air_date?: string;
  overview?: string;
  vote_average?: number;
  number_of_seasons?: number;
  number_of_episodes?: number;
}) {
  const year = extractYear(show.first_air_date);
  const yearSuffix = year !== 'TBA' ? ` (${year})` : '';
  const title = `${show.name}${yearSuffix} - TV Series | TMOVIES`;
  const description = `Explore ${show.name}${yearSuffix}, seasons, episodes, cast, ratings, trailers and viewing details on TMOVIES.`;
  const canonical = `https://tmovies.online${buildMediaDetailUrl('tv', show.id, show.name)}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'TVSeries',
    name: show.name,
    startDate: show.first_air_date || undefined,
    numberOfSeasons: show.number_of_seasons || undefined,
    numberOfEpisodes: show.number_of_episodes || undefined,
    description: show.overview || description,
    url: canonical,
    aggregateRating:
      show.vote_average && show.vote_average > 0
        ? {
            '@type': 'AggregateRating',
            ratingValue: Number(show.vote_average.toFixed(1)),
            bestRating: 10,
            worstRating: 1,
          }
        : undefined,
  };
  return { title, description, canonical, jsonLd };
}

export type SortOption = 'popular' | 'rating' | 'newest' | 'oldest' | 'title';

export function filterAndSortMedia(
  items: MediaSummary[],
  opts: {
    genreId?: number | null;
    year?: string | null;
    minRating?: number;
    language?: string | null;
    provider?: string | null;
    sortBy?: SortOption;
    searchQuery?: string;
  }
): MediaSummary[] {
  let result = items.slice();

  if (opts.genreId) {
    result = result.filter((m) => m.genre_ids?.includes(opts.genreId!));
  }
  if (opts.year) {
    result = result.filter((m) => extractYear(m.release_date) === opts.year);
  }
  if (opts.minRating && opts.minRating > 0) {
    result = result.filter((m) => (m.vote_average || 0) >= opts.minRating!);
  }
  if (opts.language && opts.language !== 'all') {
    result = result.filter((m) => m.original_language === opts.language);
  }
  if (opts.provider && opts.provider !== 'all') {
    result = result.filter((m) => m.providers?.includes(opts.provider!));
  }
  if (opts.searchQuery && opts.searchQuery.trim()) {
    const q = opts.searchQuery.trim().toLowerCase();
    result = result.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.original_title && m.original_title.toLowerCase().includes(q)) ||
        m.overview.toLowerCase().includes(q)
    );
  }

  switch (opts.sortBy) {
    case 'rating':
      result.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
      break;
    case 'newest':
      result.sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));
      break;
    case 'oldest':
      result.sort((a, b) => (a.release_date || '').localeCompare(b.release_date || ''));
      break;
    case 'title':
      result.sort((a, b) => a.title.localeCompare(b.title));
      break;
    case 'popular':
    default:
      result.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
      break;
  }

  return result;
}

const TMDB_GENRE_NAMES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Science Fiction',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};

export function resolveGenreNames(
  genreIds?: number[],
  genres?: { id: number; name: string }[],
  limit = 3
): string[] {
  if (Array.isArray(genres) && genres.length > 0) {
    return genres
      .map((g) => g.name)
      .filter(Boolean)
      .slice(0, limit);
  }
  if (!Array.isArray(genreIds) || genreIds.length === 0) return [];
  const names: string[] = [];
  for (const id of genreIds) {
    const label = TMDB_GENRE_NAMES[id];
    if (label && !names.includes(label)) {
      names.push(label);
      if (names.length >= limit) break;
    }
  }
  return names;
}

export function computeHoverCardPosition(
  cardRect: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
  popoverSize: { width: number; height: number }
): { left: number; top: number } {
  const margin = 16;
  const maxLeft = Math.max(margin, viewport.width - popoverSize.width - margin);
  const edgeThreshold = Math.min(140, viewport.width * 0.12);
  let rawLeft: number;
  if (cardRect.left <= edgeThreshold) {
    rawLeft = cardRect.left;
  } else if (cardRect.left + cardRect.width >= viewport.width - edgeThreshold) {
    rawLeft = cardRect.left + cardRect.width - popoverSize.width;
  } else {
    rawLeft = cardRect.left + cardRect.width / 2 - popoverSize.width / 2;
  }
  const left = Math.round(Math.min(Math.max(rawLeft, margin), maxLeft));

  const maxTop = Math.max(12, viewport.height - popoverSize.height - 12);
  const rawTop = cardRect.top - 14;
  const top = Math.round(Math.min(Math.max(rawTop, 12), maxTop));

  return { left, top };
}

