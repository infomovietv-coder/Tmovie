import { fetchTmdbJson } from './utils/helpers';

export interface AniListMappingRecord {
  anilistId: number;
  malId?: number;
  tmdbId: number | null;
  matchedTitle?: string;
  mediaKind: 'movie' | 'tv';
  format?: string;
  mappingSource: 'explicit_query' | 'cache' | 'tmdb_search' | 'unmapped';
  confidence: 'high' | 'medium' | 'none';
  resolvedAt: string;
}

const TMDB_MAP_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TMDB_MAP_CACHE = 500;
const tmdbMapCache = new Map<number, { expiresAt: number; value: AniListMappingRecord }>();

export function getCachedTmdbMappingForAnime(anilistId: number): AniListMappingRecord | null {
  const hit = tmdbMapCache.get(anilistId);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value;
  }
  return null;
}

function cacheMapping(anilistId: number, record: AniListMappingRecord) {
  if (tmdbMapCache.has(anilistId)) tmdbMapCache.delete(anilistId);
  tmdbMapCache.set(anilistId, { expiresAt: Date.now() + TMDB_MAP_TTL_MS, value: record });
  while (tmdbMapCache.size > MAX_TMDB_MAP_CACHE) {
    const oldest = tmdbMapCache.keys().next().value;
    if (oldest !== undefined) tmdbMapCache.delete(oldest);
    else break;
  }
}

export async function resolveTmdbIdForAnime(params: {
  anilistId: number;
  malId?: number;
  title: string;
  englishTitle?: string;
  romajiTitle?: string;
  year?: number;
  format?: string;
}): Promise<AniListMappingRecord> {
  const normFormat = String(params.format || '').trim().toUpperCase() || undefined;
  const isMovie = normFormat === 'MOVIE' || normFormat === 'ANIME_MOVIE';
  const mediaKind: 'movie' | 'tv' = isMovie ? 'movie' : 'tv';

  const existing = getCachedTmdbMappingForAnime(params.anilistId);
  if (existing && (!normFormat || existing.mediaKind === mediaKind)) {
    return existing;
  }

  const candidateQueries = Array.from(
    new Set([params.englishTitle, params.title, params.romajiTitle].map((t) => String(t || '').trim()).filter(Boolean))
  );

  let matchedTmdbId: number | null = null;
  let matchedTitle: string | undefined;
  let bestConfidence: 'high' | 'medium' | 'none' = 'none';

  for (const queryTitle of candidateQueries) {
    const data = await fetchTmdbJson<{ results?: any[] }>(
      `/search/${mediaKind}?query=${encodeURIComponent(queryTitle)}&include_adult=false`,
      5000
    );
    const candidates = Array.isArray(data?.results) ? data.results : [];
    const qLower = queryTitle.toLowerCase();

    const scored = candidates
      .map((c: any) => {
        const titleStr = String(c.title || c.name || '').trim();
        const origStr = String(c.original_title || c.original_name || '').trim();
        const releaseStr = String(c.release_date || c.first_air_date || '');
        const cYear = releaseStr ? parseInt(releaseStr.slice(0, 4), 10) : NaN;
        const genres: number[] = Array.isArray(c.genre_ids) ? c.genre_ids : [];
        const hasAnimationGenre = genres.includes(16);

        let score = 0;
        if (titleStr.toLowerCase() === qLower || origStr.toLowerCase() === qLower) score += 60;
        else if (titleStr.toLowerCase().includes(qLower) || qLower.includes(titleStr.toLowerCase())) score += 30;
        if (hasAnimationGenre) score += 25;
        if (params.year && Number.isFinite(cYear)) {
          const diff = Math.abs(cYear - params.year);
          if (diff === 0) score += 20;
          else if (diff === 1) score += 10;
          else if (diff > 3) score -= 25;
        }
        if (Array.isArray(c.origin_country) && c.origin_country.includes('JP')) score += 10;
        return { c, score, titleStr, hasAnimationGenre };
      })
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    const runnerUp = scored[1];
    const isAmbiguousTie =
      best &&
      runnerUp &&
      best.score === runnerUp.score &&
      best.c?.id !== runnerUp.c?.id &&
      best.score < 85 &&
      !best.hasAnimationGenre;

    if (best && !isAmbiguousTie && best.score >= 55 && Number.isInteger(best.c?.id)) {
      matchedTmdbId = Number(best.c.id);
      matchedTitle = best.titleStr;
      bestConfidence = best.score >= 85 ? 'high' : 'medium';
      break;
    }
  }

  const record: AniListMappingRecord = {
    anilistId: params.anilistId,
    malId: params.malId,
    tmdbId: matchedTmdbId,
    matchedTitle,
    mediaKind,
    format: normFormat,
    mappingSource: matchedTmdbId ? 'tmdb_search' : 'unmapped',
    confidence: bestConfidence,
    resolvedAt: new Date().toISOString(),
  };

  cacheMapping(params.anilistId, record);
  return record;
}
