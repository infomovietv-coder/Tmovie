import type { SubtitleTrack } from '../types/stream';
import { normalizeLanguageCode, sortSubtitleTracks } from '../utils/streamUtils';

export interface SubtitleSearchParams {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  imdbId?: string;
  season?: number;
  episode?: number;
}

async function resolveImdbId(mediaType: 'movie' | 'tv', tmdbId: number): Promise<string | null> {
  if (!tmdbId || typeof window === 'undefined') return null;
  try {
    const res = await fetch(`/api/tmdb/${mediaType}/${tmdbId}/external_ids`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.imdb_id === 'string' && data.imdb_id.startsWith('tt') ? data.imdb_id : null;
  } catch {
    return null;
  }
}

export async function searchSubtitles(params: SubtitleSearchParams): Promise<SubtitleTrack[]> {
  const tmdbId = params.tmdbId;
  if (!tmdbId && !params.imdbId) return [];

  const isTv = params.mediaType === 'tv';
  const season = params.season || 1;
  const episode = params.episode || 1;

  let imdbId = params.imdbId;
  if (!imdbId && tmdbId > 0) {
    imdbId = (await resolveImdbId(params.mediaType, tmdbId)) || undefined;
  }

  const tracks: SubtitleTrack[] = [];
  const seenUrls = new Set<string>();
  const fetchTasks: Promise<void>[] = [];

  // 1. OpenSubtitles v3 Stremio Addon
  if (imdbId) {
    const stremioUrl = isTv
      ? `https://opensubtitles-v3.strem.io/subtitles/series/${imdbId}:${season}:${episode}.json`
      : `https://opensubtitles-v3.strem.io/subtitles/movie/${imdbId}.json`;

    fetchTasks.push(
      (async () => {
        try {
          const res = await fetch(stremioUrl, {
            signal: AbortSignal.timeout(6000),
            headers: { Accept: 'application/json' },
          });
          if (!res.ok) return;
          const data = await res.json();
          const list = Array.isArray(data?.subtitles) ? data.subtitles : [];
          for (const item of list) {
            const fileUrl = item?.url;
            if (!fileUrl || seenUrls.has(fileUrl)) continue;
            seenUrls.add(fileUrl);

            const { normalizedCode, label: langName } = normalizeLanguageCode(item.lang || item.language || 'en');
            const fpsStr = item.fpsMilli
              ? `${(item.fpsMilli / 1000).toFixed(item.fpsMilli % 1000 === 0 ? 0 : 2)} fps`
              : '';
            const tagParts = [fpsStr, item.releaseGroup, item.releaseFormat].filter(Boolean);
            const tag = tagParts.length > 0 ? ` (${tagParts.join(', ')})` : '';

            tracks.push({
              id: `os_${item.id || tracks.length}_${normalizedCode}`,
              language: langName,
              languageCode: normalizedCode,
              label: `${langName}${tag}`,
              format: fileUrl.toLowerCase().endsWith('.vtt') ? 'vtt' : 'srt',
              url: fileUrl,
              source: 'opensubtitles_v3',
            });
          }
        } catch {
          // Non-fatal
        }
      })()
    );
  }

  // 2. VDRK v1 & v2 Subtitles
  if (tmdbId > 0) {
    const vdrkEndpoints = [
      {
        url: isTv
          ? `https://sub.vdrk.site/v1/tv/${tmdbId}/${season}/${episode}`
          : `https://sub.vdrk.site/v1/movie/${tmdbId}`,
        source: 'vdrk_v1' as const,
      },
      {
        url: isTv
          ? `https://sub.vdrk.site/v2/tv/${tmdbId}/${season}/${episode}`
          : `https://sub.vdrk.site/v2/movie/${tmdbId}`,
        source: 'vdrk_v2' as const,
      },
    ];

    for (const ep of vdrkEndpoints) {
      fetchTasks.push(
        (async () => {
          try {
            const res = await fetch(ep.url, {
              signal: AbortSignal.timeout(6000),
              headers: { Accept: 'application/json' },
            });
            if (!res.ok) return;
            const data = await res.json();
            if (!Array.isArray(data)) return;
            for (const item of data) {
              const fileUrl = item?.file || item?.url;
              if (!fileUrl || seenUrls.has(fileUrl)) continue;
              seenUrls.add(fileUrl);

              const rawLabel = item.label || 'Subtitles';
              const { normalizedCode, label: langName } = normalizeLanguageCode(rawLabel);

              tracks.push({
                id: `vdrk_${tracks.length}_${normalizedCode}`,
                language: langName,
                languageCode: normalizedCode,
                label: langName,
                format: fileUrl.toLowerCase().endsWith('.srt') ? 'srt' : 'vtt',
                url: fileUrl,
                source: ep.source,
              });
            }
          } catch {
            // Non-fatal
          }
        })()
      );
    }
  }

  await Promise.allSettled(fetchTasks);
  return sortSubtitleTracks(tracks);
}
