export type AnimeAudioPreference = 'sub' | 'dub' | 'auto';

export interface UserPlayerSettings {
  defaultServerId: string;
  autoFallbackServer: boolean;
  rememberLastServer: boolean;
  defaultSubtitleLang: string;
  autoLoadSubtitles: boolean;
  subtitleSize: 'small' | 'medium' | 'large' | 'xlarge';
  subtitleColor: string;
  subtitleBackground: 'shadow' | 'box' | 'outline' | 'none';
  subtitlePosition: 'bottom' | 'top';
  subtitleDelay: number;
  defaultQuality: 'Auto' | '2160p' | '1080p' | '720p' | '480p';
  autoplayNextEpisode: boolean;
  autoPlayNextSeason: boolean;
  nextEpisodeCountdownSeconds: number;
  autoSkipIntro: boolean;
  skipRecap: boolean;
  skipCredits: boolean;
  autoResumePlayback: boolean;
  maintainFullscreen: boolean;
  preferredAudioLang: string;
  animeAudioPreference: AnimeAudioPreference;
  defaultSpeed: number;
  defaultTheaterMode: boolean;
}

export const DEFAULT_PLAYER_SETTINGS: UserPlayerSettings = {
  defaultServerId: 'server_1_direct',
  autoFallbackServer: true,
  rememberLastServer: true,
  defaultSubtitleLang: 'exyu',
  autoLoadSubtitles: true,
  subtitleSize: 'medium',
  subtitleColor: '#FFFFFF',
  subtitleBackground: 'shadow',
  subtitlePosition: 'bottom',
  subtitleDelay: 0,
  defaultQuality: 'Auto',
  autoplayNextEpisode: true,
  autoPlayNextSeason: true,
  nextEpisodeCountdownSeconds: 5,
  autoSkipIntro: false,
  skipRecap: false,
  skipCredits: false,
  autoResumePlayback: true,
  maintainFullscreen: true,
  preferredAudioLang: 'auto',
  animeAudioPreference: 'sub',
  defaultSpeed: 1,
  defaultTheaterMode: false,
};

const PLAYER_SETTINGS_STORAGE_KEY = 'tmovies_player_settings_v1';

export function getUserPlayerSettings(): UserPlayerSettings {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PLAYER_SETTINGS_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_PLAYER_SETTINGS, ...JSON.parse(raw) };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_PLAYER_SETTINGS };
}

export function saveUserPlayerSettings(patch: Partial<UserPlayerSettings>): UserPlayerSettings {
  const current = getUserPlayerSettings();
  const next: UserPlayerSettings = { ...current, ...patch };
  if (typeof next.nextEpisodeCountdownSeconds === 'number') {
    next.nextEpisodeCountdownSeconds = Math.max(0, Math.min(15, Math.round(next.nextEpisodeCountdownSeconds)));
  }
  if (typeof next.subtitleDelay === 'number') {
    next.subtitleDelay = Math.max(-10, Math.min(10, Math.round(next.subtitleDelay * 10) / 10));
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PLAYER_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tmovies_player_settings_changed', { detail: next }));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}
