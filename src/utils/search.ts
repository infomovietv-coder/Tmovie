import { extractYear, type MediaSummary } from './media';

export type SearchMediaFilter = 'all' | 'movie' | 'tv' | 'anime';
export type SearchSortOption = 'relevance' | 'popular' | 'rating' | 'newest';

export interface SearchPersonSummary {
  id: number;
  name: string;
  known_for_department: string;
  profile_path: string | null;
  known_for: MediaSummary[];
}

export interface SearchGenreMatch {
  id: number;
  name: string;
  mediaType: 'movie' | 'tv';
}

export interface SearchResponse {
  tmdbConfigured: boolean;
  query: string;
  type: SearchMediaFilter;
  sort: SearchSortOption;
  page: number;
  totalPages: number;
  totalResults: number;
  results: MediaSummary[];
  people: SearchPersonSummary[];
  matchedGenres?: SearchGenreMatch[];
  activePerson?: { id: number; name: string; department?: string } | null;
}

const GENRE_KEYWORD_MAP: Array<{ aliases: string[]; matches: SearchGenreMatch[] }> = [
  {
    aliases: ['action', 'akcija'],
    matches: [
      { id: 28, name: 'Action', mediaType: 'movie' },
      { id: 10759, name: 'Action & Adventure', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['adventure', 'avantura'],
    matches: [
      { id: 12, name: 'Adventure', mediaType: 'movie' },
      { id: 10759, name: 'Action & Adventure', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['animation', 'animated', 'animirani', 'crtani'],
    matches: [
      { id: 16, name: 'Animation', mediaType: 'movie' },
      { id: 16, name: 'Animation', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['comedy', 'komedija'],
    matches: [
      { id: 35, name: 'Comedy', mediaType: 'movie' },
      { id: 35, name: 'Comedy', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['crime', 'krimi'],
    matches: [
      { id: 80, name: 'Crime', mediaType: 'movie' },
      { id: 80, name: 'Crime', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['documentary', 'dokumentarac', 'doc'],
    matches: [
      { id: 99, name: 'Documentary', mediaType: 'movie' },
      { id: 99, name: 'Documentary', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['drama'],
    matches: [
      { id: 18, name: 'Drama', mediaType: 'movie' },
      { id: 18, name: 'Drama', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['family', 'porodicni'],
    matches: [
      { id: 10751, name: 'Family', mediaType: 'movie' },
      { id: 10751, name: 'Family', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['fantasy', 'fantazija'],
    matches: [
      { id: 14, name: 'Fantasy', mediaType: 'movie' },
      { id: 10765, name: 'Sci-Fi & Fantasy', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['history', 'historical', 'istorija'],
    matches: [{ id: 36, name: 'History', mediaType: 'movie' }],
  },
  {
    aliases: ['horror', 'horor'],
    matches: [{ id: 27, name: 'Horror', mediaType: 'movie' }],
  },
  {
    aliases: ['mystery', 'misterija'],
    matches: [
      { id: 9648, name: 'Mystery', mediaType: 'movie' },
      { id: 9648, name: 'Mystery', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['romance', 'romantic', 'romantika'],
    matches: [{ id: 10749, name: 'Romance', mediaType: 'movie' }],
  },
  {
    aliases: ['sci-fi', 'scifi', 'sci fi', 'science fiction', 'naucna fantastika'],
    matches: [
      { id: 878, name: 'Science Fiction', mediaType: 'movie' },
      { id: 10765, name: 'Sci-Fi & Fantasy', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['thriller', 'triler'],
    matches: [{ id: 53, name: 'Thriller', mediaType: 'movie' }],
  },
  {
    aliases: ['war', 'ratni'],
    matches: [
      { id: 10752, name: 'War', mediaType: 'movie' },
      { id: 10768, name: 'War & Politics', mediaType: 'tv' },
    ],
  },
  {
    aliases: ['western', 'vestern'],
    matches: [
      { id: 37, name: 'Western', mediaType: 'movie' },
      { id: 37, name: 'Western', mediaType: 'tv' },
    ],
  },
];

export function normalizeSearchQuery(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAnimeSummary(item: MediaSummary): boolean {
  if (item.is_anime) return true;
  const hasAnimationGenre =
    (Array.isArray(item.genre_ids) && item.genre_ids.includes(16)) ||
    (Array.isArray(item.genres) && item.genres.some((g) => g.id === 16));
  return hasAnimationGenre && (item.original_language || '').toLowerCase() === 'ja';
}

export function matchGenresForQuery(query: string): SearchGenreMatch[] {
  const norm = normalizeSearchQuery(query);
  if (!norm || norm.length < 3) return [];
  const exact = GENRE_KEYWORD_MAP.find((entry) => entry.aliases.includes(norm));
  if (exact) return exact.matches;
  return [];
}

function hasWholeWordMatch(text: string, query: string): boolean {
  if (!text || !query) return false;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
}

export function scoreSearchRelevance(
  item: MediaSummary,
  normalizedQuery: string,
  personCreditIds?: Set<string>
): number {
  const title = normalizeSearchQuery(item.title || '');
  const orig = normalizeSearchQuery(item.original_title || '');
  const key = `${item.media_type}:${item.id}`;
  const isPersonCredit = Boolean(personCreditIds?.has(key));
  const voteCount = item.vote_count || 0;
  let score = 0;

  if (normalizedQuery) {
    if (title === normalizedQuery || (orig && orig === normalizedQuery)) {
      score += 1200;
    } else if (title.startsWith(normalizedQuery) || (orig && orig.startsWith(normalizedQuery))) {
      score += 550;
    } else if (hasWholeWordMatch(title, normalizedQuery) || (orig && hasWholeWordMatch(orig, normalizedQuery))) {
      score += 360;
    } else {
      const tokens = normalizedQuery.split(' ').filter((t) => t.length >= 2);
      const haystack = `${title} ${orig}`.trim();
      if (tokens.length > 0 && tokens.every((t) => hasWholeWordMatch(haystack, t))) {
        score += 240;
      } else if (tokens.length > 0 && tokens.every((t) => haystack.includes(t))) {
        score += 140;
      } else if (haystack.includes(normalizedQuery)) {
        score += 100;
      } else if (normalizeSearchQuery(item.overview || '').includes(normalizedQuery)) {
        score += 40;
      }
    }
  }

  // If this item is a verified credit for a top matching actor/director, boost real feature films/series
  // above obscure 0-vote documentaries whose title simply contains the person's name.
  if (isPersonCredit) {
    score += 420;
    if (voteCount >= 500) score += 260;
    else if (voteCount >= 50) score += 140;
  }

  if (item.poster_path) score += 50;
  if (item.backdrop_path) score += 15;
  if (voteCount >= 1000) score += 120;
  else if (voteCount >= 100) score += 65;
  else if (voteCount >= 20) score += 25;
  else if (voteCount < 5) score -= 90;

  const popBoost = Math.log10(Math.max(1, (item.popularity || 0) + 1)) * 34;
  const ratingBoost = voteCount >= 20 ? (item.vote_average || 0) * 6 : (item.vote_average || 0) * 1.5;
  return score + popBoost + ratingBoost;
}

export interface PersonCreditEntry {
  item: MediaSummary;
  role: 'cast' | 'crew';
  character?: string;
  department?: string;
  job?: string;
}

const TALK_NEWS_GENRE_IDS = new Set([10767, 10763]);

export function isTalkShowSelfCredit(entry: PersonCreditEntry): boolean {
  if (entry.role !== 'cast') return false;
  const charNorm = normalizeSearchQuery(entry.character || '');
  if (
    charNorm === 'self' ||
    charNorm.startsWith('self ') ||
    charNorm.startsWith('self -') ||
    charNorm === 'himself' ||
    charNorm === 'herself' ||
    charNorm.includes('archive footage')
  ) {
    return true;
  }
  const hasTalkOrNews =
    (Array.isArray(entry.item.genre_ids) && entry.item.genre_ids.some((id) => TALK_NEWS_GENRE_IDS.has(id))) ||
    (Array.isArray(entry.item.genres) && entry.item.genres.some((g) => TALK_NEWS_GENRE_IDS.has(g.id)));
  return hasTalkOrNews && !charNorm;
}

export function rankPersonFilmography(
  entries: PersonCreditEntry[],
  knownForDepartment?: string
): MediaSummary[] {
  const dept = (knownForDepartment || '').toLowerCase();
  const bestByKey = new Map<string, { item: MediaSummary; score: number }>();

  for (const entry of entries) {
    if (!entry.item || !entry.item.id) continue;
    if (entry.item.media_type !== 'movie' && entry.item.media_type !== 'tv') continue;
    if (isTalkShowSelfCredit(entry)) continue;

    const key = `${entry.item.media_type}:${entry.item.id}`;
    let roleScore = 250;
    if (entry.role === 'crew') {
      const entryDept = (entry.department || '').toLowerCase();
      const entryJob = (entry.job || '').toLowerCase();
      if (entryJob === 'director' || (dept && entryDept === dept)) {
        roleScore = 700;
      } else {
        roleScore = 450;
      }
    } else if (dept === 'acting' || !dept) {
      roleScore = 650;
    }

    const voteCount = entry.item.vote_count || 0;
    const credibility =
      Math.log10(Math.max(1, voteCount + 1)) * 115 +
      (voteCount >= 50 ? (entry.item.vote_average || 0) * 14 : (entry.item.vote_average || 0) * 3) +
      Math.log10(Math.max(1, (entry.item.popularity || 0) + 1)) * 22 +
      (entry.item.poster_path ? 40 : 0);

    const total = roleScore + credibility;
    const prev = bestByKey.get(key);
    if (!prev || total > prev.score) {
      bestByKey.set(key, { item: entry.item, score: total });
    }
  }

  return Array.from(bestByKey.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

export function filterAndRankPeople(
  rawPeople: Array<SearchPersonSummary & { popularity?: number }>,
  normalizedQuery: string
): SearchPersonSummary[] {
  const seen = new Set<number>();
  const unique: Array<SearchPersonSummary & { popularity?: number }> = [];
  for (const p of rawPeople) {
    if (!p || !p.id || !p.name || seen.has(p.id)) continue;
    seen.add(p.id);
    unique.push(p);
  }

  // Prefer entries with profile photos when available, otherwise entries with known_for works
  const withPhoto = unique.filter((p) => Boolean(p.profile_path));
  const meaningful = unique.filter((p) => Boolean(p.profile_path) || p.known_for.length > 0);
  const pool = withPhoto.length > 0 ? withPhoto : meaningful.length > 0 ? meaningful : unique;

  pool.sort((a, b) => {
    const aName = normalizeSearchQuery(a.name);
    const bName = normalizeSearchQuery(b.name);
    const aScore =
      (aName === normalizedQuery ? 500 : aName.startsWith(normalizedQuery) ? 200 : 0) +
      (a.profile_path ? 140 : 0) +
      Math.min(4, a.known_for.length) * 45 +
      Math.log10(Math.max(1, (a.popularity || 0) + 1)) * 30;
    const bScore =
      (bName === normalizedQuery ? 500 : bName.startsWith(normalizedQuery) ? 200 : 0) +
      (b.profile_path ? 140 : 0) +
      Math.min(4, b.known_for.length) * 45 +
      Math.log10(Math.max(1, (b.popularity || 0) + 1)) * 30;
    return bScore - aScore;
  });

  return pool.slice(0, 6).map(({ popularity: _pop, ...rest }) => rest);
}

export interface DedupeFilterOptions {
  query: string;
  type?: SearchMediaFilter;
  sort?: SearchSortOption;
  genreId?: number | null;
  year?: string | null;
  personCreditIds?: Set<string>;
  preserveOrder?: boolean;
}

export function dedupeAndFilterSearchResults(items: MediaSummary[], opts: DedupeFilterOptions): MediaSummary[] {
  const normQuery = normalizeSearchQuery(opts.query);
  const type = opts.type || 'all';
  const sort = opts.sort || 'relevance';

  const seen = new Set<string>();
  const deduped: MediaSummary[] = [];
  for (const item of items) {
    if (!item || !item.id || (item.media_type !== 'movie' && item.media_type !== 'tv')) continue;
    const key = `${item.media_type}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  const filtered = deduped.filter((item) => {
    if (type === 'movie' && item.media_type !== 'movie') return false;
    if (type === 'tv' && item.media_type !== 'tv') return false;
    if (type === 'anime' && !isAnimeSummary(item)) return false;

    if (opts.genreId) {
      const hasGenre =
        (Array.isArray(item.genre_ids) && item.genre_ids.includes(opts.genreId)) ||
        (Array.isArray(item.genres) && item.genres.some((g) => g.id === opts.genreId));
      if (!hasGenre) return false;
    }

    if (opts.year && opts.year.trim()) {
      const targetYear = opts.year.trim();
      const itemYear = extractYear(item.release_date);
      if (targetYear === 'classic') {
        const yNum = Number(itemYear);
        if (!Number.isFinite(yNum) || yNum >= 2010) return false;
      } else if (itemYear !== targetYear) {
        return false;
      }
    }

    return true;
  });

  if (sort === 'relevance' && opts.preserveOrder) {
    return filtered;
  }

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sort === 'popular') {
      return (b.popularity || 0) - (a.popularity || 0);
    }
    if (sort === 'rating') {
      const aCredible = (a.vote_count || 0) >= 25;
      const bCredible = (b.vote_count || 0) >= 25;
      if (aCredible !== bCredible) return aCredible ? -1 : 1;

      const aTitleMatch = hasWholeWordMatch(normalizeSearchQuery(a.title), normQuery) ? 1 : 0;
      const bTitleMatch = hasWholeWordMatch(normalizeSearchQuery(b.title), normQuery) ? 1 : 0;
      if (normQuery && aTitleMatch !== bTitleMatch) return bTitleMatch - aTitleMatch;

      const voteDiff = (b.vote_average || 0) - (a.vote_average || 0);
      if (Math.abs(voteDiff) > 0.05) return voteDiff;
      return (b.vote_count || 0) - (a.vote_count || 0);
    }
    if (sort === 'newest') {
      const da = a.release_date || '0000-00-00';
      const db = b.release_date || '0000-00-00';
      if (db !== da) return db.localeCompare(da);
      return (b.popularity || 0) - (a.popularity || 0);
    }
    return scoreSearchRelevance(b, normQuery, opts.personCreditIds) - scoreSearchRelevance(a, normQuery, opts.personCreditIds);
  });

  return sorted;
}

export function parseSearchFilter(raw: string | null | undefined): SearchMediaFilter {
  if (raw === 'movie' || raw === 'tv' || raw === 'anime') return raw;
  return 'all';
}

export function parseSearchSort(raw: string | null | undefined): SearchSortOption {
  if (raw === 'popular' || raw === 'rating' || raw === 'newest') return raw;
  return 'relevance';
}
