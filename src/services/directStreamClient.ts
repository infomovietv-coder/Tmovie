import type { DirectProviderResult, QualityInfo } from '../types/stream';
import {
  buildVerifiedQualityInfo,
  cleanServerDisplay,
  formatQualityBadge,
  getQualityPillClasses,
  parseQualityFromLabel,
  stripQualityFromName,
  unknownQualityInfo,
} from '../utils/streamUtils';

export { cleanServerDisplay, formatQualityBadge, getQualityPillClasses, stripQualityFromName };

const QUALITY_CACHE_TTL_MS = 10 * 60 * 1000;
const verifiedQualityCache = new Map<string, { info: QualityInfo; expiresAt: number }>();

export function cacheVerifiedStreamQuality(cacheKey: string, quality: QualityInfo, ttlMs = QUALITY_CACHE_TTL_MS): void {
  if (!cacheKey || !quality.verified) return;
  if (verifiedQualityCache.has(cacheKey)) verifiedQualityCache.delete(cacheKey);
  if (verifiedQualityCache.size >= 300) {
    const oldest = verifiedQualityCache.keys().next().value;
    if (oldest) verifiedQualityCache.delete(oldest);
  }
  verifiedQualityCache.set(cacheKey, { info: quality, expiresAt: Date.now() + ttlMs });
}

export function getCachedVerifiedStreamQuality(cacheKey?: string): QualityInfo | null {
  if (!cacheKey) return null;
  const entry = verifiedQualityCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    verifiedQualityCache.delete(cacheKey);
    return null;
  }
  return entry.info;
}

export function getMediaQuality(cacheKey?: string): QualityInfo {
  if (cacheKey) {
    const parsed = parseQualityFromLabel(cacheKey);
    if (parsed) return parsed;
    const cached = getCachedVerifiedStreamQuality(cacheKey);
    if (cached) return cached;
  }
  return unknownQualityInfo();
}

export function detectStreamQualityFromDimensions(
  width: number,
  height: number,
  fallbackKey?: string,
  sourceKey?: string
): QualityInfo {
  if (width <= 0 && height <= 0) {
    return getMediaQuality(fallbackKey || (sourceKey ? `src:${sourceKey}` : undefined));
  }
  const info = buildVerifiedQualityInfo(width, height);
  if (sourceKey) cacheVerifiedStreamQuality(`src:${sourceKey}`, info);
  if (fallbackKey) cacheVerifiedStreamQuality(fallbackKey, info);
  return info;
}

export async function reportStreamPlaybackOutcome(
  provider: string,
  succeeded: boolean,
  reason?: string,
  responseTimeMs?: number
): Promise<void> {
  if (!provider) return;
  try {
    await fetch('/api/stream/health/outcome', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, succeeded, reason, responseTimeMs }),
    });
  } catch {
    // non-fatal telemetry update
  }
}

export async function fetchDirectStreams(params: {
  tmdbId: number;
  mediaType: 'movie' | 'tv' | 'anime';
  anilistId?: number;
  malId?: number;
  mediaFormat?: string;
  year?: number;
  title?: string;
  audioType?: 'sub' | 'dub';
  season?: number;
  episode?: number;
  provider?: string;
  single?: boolean;
  exclude?: string[];
}): Promise<DirectProviderResult[]> {
  const query = new URLSearchParams();
  if (params.season != null && params.season > 0) query.set('season', params.season.toString());
  if (params.episode != null && params.episode > 0) query.set('episode', params.episode.toString());
  if (params.provider && params.provider !== 'all') query.set('provider', params.provider);
  if (params.single && params.provider && params.provider !== 'all') query.set('single', '1');
  if (params.exclude && params.exclude.length > 0) query.set('exclude', params.exclude.join(','));
  if (params.mediaType === 'anime') {
    if (params.tmdbId > 0) query.set('tmdbId', params.tmdbId.toString());
    if (params.malId) query.set('malId', params.malId.toString());
    if (params.mediaFormat) query.set('format', params.mediaFormat);
    if (params.year && params.year > 1900) query.set('year', params.year.toString());
    if (params.title) query.set('title', params.title);
    if (params.audioType) query.set('audio', params.audioType);
  }

  const queryStr = query.toString() ? `?${query.toString()}` : '';
  const targetRouteId = params.mediaType === 'anime' ? params.anilistId || params.tmdbId : params.tmdbId;
  if (!targetRouteId || targetRouteId <= 0) return [];

  try {
    const orchestratorRes = await fetch(`/api/stream/${params.mediaType}/${targetRouteId}${queryStr}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(18000),
    }).catch(() => null);

    if (orchestratorRes && orchestratorRes.ok) {
      const data = await orchestratorRes.json();
      if (data.success && Array.isArray(data.servers) && data.servers.length > 0) {
        const topAvailableAudio: Array<'sub' | 'dub'> | undefined = Array.isArray(data.availableAudio)
          ? data.availableAudio.filter((a: any): a is 'sub' | 'dub' => a === 'sub' || a === 'dub')
          : undefined;

        return data.servers.map((s: any) => {
          const itemAvailableAudio: Array<'sub' | 'dub'> | undefined = Array.isArray(s.availableAudio)
            ? s.availableAudio.filter((a: any): a is 'sub' | 'dub' => a === 'sub' || a === 'dub')
            : topAvailableAudio;

          return {
            provider: s.key,
            providerName: cleanServerDisplay(s.label),
            ...(s.audioType === 'sub' || s.audioType === 'dub' ? { audioType: s.audioType } : {}),
            ...(itemAvailableAudio && itemAvailableAudio.length > 0 ? { availableAudio: itemAvailableAudio } : {}),
            streams: (s.sources && s.sources.length > 0
              ? s.sources
              : [{ name: s.label, url: s.url, quality: s.quality, type: s.type }]
            ).map((sourceItem: any) => ({
              quality: sourceItem.quality || s.quality || (sourceItem.type === 'hls' ? 'Auto' : 'Unknown'),
              type: (sourceItem.type || s.type || 'hls') as 'hls' | 'mp4' | 'dash',
              url: sourceItem.url,
              playUrl: sourceItem.url,
              directUrl: sourceItem.url,
              server: cleanServerDisplay(sourceItem.name || s.label),
            })),
            subtitles: Array.isArray(s.subtitles)
              ? s.subtitles
                  .map((sub: any) => ({
                    label: sub.label || sub.language || 'Subtitles',
                    url: sub.url || sub.file || '',
                    language: sub.language,
                    type: sub.type,
                  }))
                  .filter((sub: any) => Boolean(sub.url))
              : [],
          };
        });
      }
    }
  } catch (err) {
    console.warn('Orchestrator route error:', err);
  }
  return [];
}
