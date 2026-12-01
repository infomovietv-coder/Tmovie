import type { EpisodeSkipTimings } from '../types/stream';
import { findActiveSkipSegment, isValidSkipInterval } from '../utils/streamUtils';

export { findActiveSkipSegment };

const skipTimingCache = new Map<string, { value: EpisodeSkipTimings | null; expiresAt: number }>();
const SKIP_CACHE_TTL_MS = 10 * 60 * 1000;

export async function getEpisodeSkipTimings(params: {
  mediaType: 'movie' | 'tv' | 'anime';
  tmdbId?: number;
  anilistId?: number;
  malId?: number;
  season?: number;
  episode?: number;
  episodeLengthSeconds?: number;
}): Promise<EpisodeSkipTimings | null> {
  if (params.mediaType === 'movie') return null;

  const episode = params.episode || 1;
  const season = params.season || 1;
  if (!params.malId || params.malId <= 0) return null;

  const cacheKey = `${params.malId}:s${season}:e${episode}`;
  const cached = skipTimingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const lenQuery =
      params.episodeLengthSeconds && params.episodeLengthSeconds > 0
        ? `?episodeLength=${Math.round(params.episodeLengthSeconds)}`
        : '';
    const res = await fetch(`/api/aniskip/skip-times/${params.malId}/${episode}${lenQuery}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      found?: boolean;
      intervals?: Array<{ skipType: string; startTime: number; endTime: number }>;
    } | null;

    if (data?.found && Array.isArray(data.intervals) && data.intervals.length > 0) {
      const op = data.intervals.find((i) => i.skipType === 'op' || i.skipType === 'mixed-op');
      const recap = data.intervals.find((i) => i.skipType === 'recap');
      const ed = data.intervals.find((i) => i.skipType === 'ed' || i.skipType === 'mixed-ed');
      const result: EpisodeSkipTimings = {
        provider: params.anilistId ? 'anilist' : 'mal',
        providerId: String(params.anilistId || params.malId),
        season,
        episode,
        ...(op && isValidSkipInterval(op.startTime, op.endTime)
          ? { introStart: op.startTime, introEnd: op.endTime }
          : {}),
        ...(recap && isValidSkipInterval(recap.startTime, recap.endTime)
          ? { recapStart: recap.startTime, recapEnd: recap.endTime }
          : {}),
        ...(ed && isValidSkipInterval(ed.startTime, ed.endTime)
          ? { creditsStart: ed.startTime, creditsEnd: ed.endTime }
          : {}),
        source: 'aniskip',
      };
      if (result.introStart !== undefined || result.recapStart !== undefined || result.creditsStart !== undefined) {
        skipTimingCache.set(cacheKey, { value: result, expiresAt: Date.now() + SKIP_CACHE_TTL_MS });
        return result;
      }
    }
  } catch {
    // Fail safely
  }
  skipTimingCache.set(cacheKey, { value: null, expiresAt: Date.now() + SKIP_CACHE_TTL_MS });
  return null;
}
