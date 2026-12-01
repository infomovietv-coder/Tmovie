export type StreamMediaType = 'movie' | 'tv' | 'anime';

export interface SubtitleTrack {
  id: string;
  language: string;
  languageCode: string;
  label: string;
  format: 'vtt' | 'srt' | 'ass';
  url: string;
  source?: 'opensubtitles_v3' | 'vdrk_v1' | 'vdrk_v2' | 'provider' | 'custom';
}

export interface ParsedCue {
  start: number;
  end: number;
  text: string;
}

export interface EpisodeNavTarget {
  season: number;
  episode: number;
  episodeName?: string;
  isSeasonTransition: boolean;
}

export interface AdjacentEpisodeResult {
  hasNext: boolean;
  hasPrev: boolean;
  next: EpisodeNavTarget | null;
  prev: EpisodeNavTarget | null;
}

export interface NormalizedAudioTrack {
  id: number;
  code: string;
  languageName: string;
  displayName: string;
  isDefault: boolean;
}

export interface QualityInfo {
  tag: '4K' | '1440p' | '1080p' | '720p' | '480p' | '360p' | 'Unknown';
  label: string;
  fullLabel: string;
  resolution: string;
  badgeClass: string;
  is4K: boolean;
  is1080p: boolean;
  is720p: boolean;
  isCam: boolean;
  verified: boolean;
}

export interface ResolvedStream {
  quality: string;
  type: 'hls' | 'mp4' | 'dash';
  url: string;
  playUrl: string;
  directUrl: string;
  server: string;
  headers?: Record<string, string>;
  subtitles?: Array<{ label: string; url: string; language?: string; type?: string }>;
}

export interface DirectProviderResult {
  provider: string;
  providerName: string;
  streams: ResolvedStream[];
  subtitles: Array<{ label: string; url: string; language?: string; type?: string }>;
  audioType?: 'sub' | 'dub';
  availableAudio?: Array<'sub' | 'dub'>;
}

export interface EpisodeSkipTimings {
  provider: 'tmdb' | 'anilist' | 'mal';
  providerId: string;
  season: number;
  episode: number;
  introStart?: number;
  introEnd?: number;
  recapStart?: number;
  recapEnd?: number;
  creditsStart?: number;
  creditsEnd?: number;
  source: 'admin' | 'aniskip';
  updatedAt?: string;
}

export interface ActiveSkipSegment {
  kind: 'intro' | 'recap' | 'credits';
  label: string;
  start: number;
  end: number;
}

export interface EmbedServerConfig {
  id: string;
  name: string;
  type: 'direct' | 'embed';
  badge?: string;
  dotColor: string;
  enabled: boolean;
  order: number;
  movieUrlTemplate?: string;
  tvUrlTemplate?: string;
  isCustom?: boolean;
}

export interface WatchPartySyncCommand {
  seq: number;
  isPlaying: boolean;
  position: number;
}
