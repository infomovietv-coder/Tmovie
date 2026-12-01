import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { MediaSummary } from '../utils/media';
import type { EmbedServerConfig } from '../types/stream';
import { DEFAULT_SERVERS } from '../services/embedServers';

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  role: 'user' | 'admin';
  avatar_color: string;
}

export interface LibraryItem {
  media_id: number;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path: string | null;
  vote_average: number;
  release_date: string;
  added_at: number;
}

export interface ContinueWatchingItem {
  media_id: number;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path: string | null;
  backdrop_path: string | null;
  season_number: number;
  episode_number: number;
  episode_title?: string | null;
  position_seconds: number;
  duration_seconds: number;
  last_watched_at: number;
}

export interface WatchHistoryItem {
  id: number;
  media_id: number;
  media_type: 'movie' | 'tv';
  title: string;
  poster_path: string | null;
  season_number: number;
  episode_number: number;
  episode_title?: string | null;
  watched_at: number;
}

export interface UserPreferences {
  preferred_subtitle_lang: string;
  autoplay_next: boolean;
  default_quality: string;
  default_audio_lang: string;
  autoplay_video: boolean;
  reduce_motion: boolean;
  privacy_hide_history: boolean;
}

export interface StreamingProviderMeta {
  id: string;
  name: string;
  tmdb_provider_id: number;
  description: string;
  sort_order: number;
}

export interface AnnouncementItem {
  id: number;
  title: string;
  message: string;
  severity: 'info' | 'warning';
  created_at: number;
}

const DEFAULT_PREFS: UserPreferences = {
  preferred_subtitle_lang: 'en',
  autoplay_next: true,
  default_quality: 'auto',
  default_audio_lang: 'en',
  autoplay_video: false,
  reduce_motion: false,
  privacy_hide_history: false,
};

const GUEST_STORAGE_KEY = 'tmovies_guest_state_v1';

interface GuestStorage {
  watchlist: LibraryItem[];
  favorites: LibraryItem[];
  continueWatching: ContinueWatchingItem[];
  history: WatchHistoryItem[];
  preferences: UserPreferences;
  recentSearches: string[];
}

function loadGuestStorage(): GuestStorage {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) {
      return {
        watchlist: [],
        favorites: [],
        continueWatching: [],
        history: [],
        preferences: DEFAULT_PREFS,
        recentSearches: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<GuestStorage>;
    return {
      watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      continueWatching: Array.isArray(parsed.continueWatching) ? parsed.continueWatching : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      preferences: { ...DEFAULT_PREFS, ...(parsed.preferences || {}) },
      recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches : [],
    };
  } catch {
    return {
      watchlist: [],
      favorites: [],
      continueWatching: [],
      history: [],
      preferences: DEFAULT_PREFS,
      recentSearches: [],
    };
  }
}

interface AppContextValue {
  user: UserProfile | null;
  authToken: string | null;
  adminToken: string | null;
  setAdminToken: (token: string | null) => void;
  applyAdminSession: (token: string, profile?: UserProfile | null) => Promise<void>;
  tmdbConfigured: boolean;
  providers: StreamingProviderMeta[];
  embedServers: EmbedServerConfig[];
  announcements: AnnouncementItem[];
  siteSettings: Record<string, string>;
  watchlist: LibraryItem[];
  favorites: LibraryItem[];
  continueWatching: ContinueWatchingItem[];
  history: WatchHistoryItem[];
  preferences: UserPreferences;
  recentSearches: string[];
  addRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;
  isInWatchlist: (mediaId: number, mediaType: 'movie' | 'tv') => boolean;
  isFavorite: (mediaId: number, mediaType: 'movie' | 'tv') => boolean;
  toggleWatchlist: (item: MediaSummary) => Promise<void>;
  toggleFavorite: (item: MediaSummary) => Promise<void>;
  recordProgress: (payload: {
    mediaId: number;
    mediaType: 'movie' | 'tv';
    title: string;
    posterPath: string | null;
    backdropPath: string | null;
    seasonNumber?: number;
    episodeNumber?: number;
    episodeTitle?: string;
    positionSeconds: number;
    durationSeconds: number;
  }) => Promise<void>;
  removeContinueWatching: (mediaType: 'movie' | 'tv', mediaId: number) => Promise<void>;
  removeHistoryItem: (id: number) => Promise<void>;
  updatePreferences: (next: Partial<UserPreferences>) => Promise<void>;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (email: string, username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  refreshBootstrap: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [guestData, setGuestData] = useState<GuestStorage>(() => loadGuestStorage());
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [tmdbConfigured, setTmdbConfigured] = useState<boolean>(false);
  const [providers, setProviders] = useState<StreamingProviderMeta[]>([]);
  const [embedServers, setEmbedServers] = useState<EmbedServerConfig[]>(() =>
    DEFAULT_SERVERS.filter((s) => s.type === 'embed')
  );
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [siteSettings, setSiteSettings] = useState<Record<string, string>>({});

  const [watchlist, setWatchlist] = useState<LibraryItem[]>(guestData.watchlist);
  const [favorites, setFavorites] = useState<LibraryItem[]>(guestData.favorites);
  const [continueWatching, setContinueWatching] = useState<ContinueWatchingItem[]>(guestData.continueWatching);
  const [history, setHistory] = useState<WatchHistoryItem[]>(guestData.history);
  const [preferences, setPreferences] = useState<UserPreferences>(guestData.preferences);

  const persistGuest = useCallback((next: Partial<GuestStorage>) => {
    setGuestData((prev) => {
      const merged = { ...prev, ...next };
      try {
        localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore storage quota errors
      }
      return merged;
    });
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap');
      if (!res.ok) return;
      const data = await res.json();
      setTmdbConfigured(Boolean(data.tmdbConfigured));
      if (Array.isArray(data.providers)) setProviders(data.providers);
      if (Array.isArray(data.embedServers)) setEmbedServers(data.embedServers);
      if (Array.isArray(data.announcements)) setAnnouncements(data.announcements);
      if (data.settings) setSiteSettings(data.settings);
    } catch {
      // Non-fatal bootstrap fetch
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  const syncAccountLibrary = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/user/library', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.watchlist)) setWatchlist(data.watchlist);
      if (Array.isArray(data.favorites)) setFavorites(data.favorites);
      if (Array.isArray(data.continueWatching)) setContinueWatching(data.continueWatching);
      if (Array.isArray(data.history)) setHistory(data.history);
      if (data.preferences) {
        setPreferences({
          preferred_subtitle_lang: data.preferences.preferred_subtitle_lang || 'en',
          autoplay_next: Boolean(data.preferences.autoplay_next),
          default_quality: data.preferences.default_quality || 'auto',
          default_audio_lang: data.preferences.default_audio_lang || 'en',
          autoplay_video: Boolean(data.preferences.autoplay_video),
          reduce_motion: Boolean(data.preferences.reduce_motion),
          privacy_hide_history: Boolean(data.preferences.privacy_hide_history),
        });
      }
    } catch {
      // Ignore network hiccup
    }
  }, []);

  const applyAdminSession = useCallback(
    async (token: string, profile?: UserProfile | null) => {
      setAdminToken(token);
      if (profile && profile.id !== 'admin') {
        setAuthToken(token);
        setUser(profile);
        await syncAccountLibrary(token);
      }
    },
    [syncAccountLibrary]
  );

  const login = async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || 'Login failed' };
    setAuthToken(data.token);
    setUser(data.user);
    if (data.user?.role === 'admin') {
      setAdminToken(data.token);
    }
    await syncAccountLibrary(data.token);
    return { ok: true };
  };

  const register = async (email: string, username: string, password: string) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password }),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || 'Registration failed' };
    setAuthToken(data.token);
    setUser(data.user);
    await syncAccountLibrary(data.token);
    return { ok: true };
  };

  const logout = () => {
    setAuthToken(null);
    setAdminToken(null);
    setUser(null);
    const local = loadGuestStorage();
    setWatchlist(local.watchlist);
    setFavorites(local.favorites);
    setContinueWatching(local.continueWatching);
    setHistory(local.history);
    setPreferences(local.preferences);
  };

  const isInWatchlist = useCallback(
    (mediaId: number, mediaType: 'movie' | 'tv') =>
      watchlist.some((w) => w.media_id === mediaId && w.media_type === mediaType),
    [watchlist]
  );

  const isFavorite = useCallback(
    (mediaId: number, mediaType: 'movie' | 'tv') =>
      favorites.some((f) => f.media_id === mediaId && f.media_type === mediaType),
    [favorites]
  );

  const toggleWatchlist = async (item: MediaSummary) => {
    const exists = isInWatchlist(item.id, item.media_type);
    const next = exists
      ? watchlist.filter((w) => !(w.media_id === item.id && w.media_type === item.media_type))
      : [
          {
            media_id: item.id,
            media_type: item.media_type,
            title: item.title,
            poster_path: item.poster_path,
            vote_average: item.vote_average,
            release_date: item.release_date,
            added_at: Date.now(),
          },
          ...watchlist,
        ];
    setWatchlist(next);

    if (authToken) {
      await fetch('/api/user/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          mediaId: item.id,
          mediaType: item.media_type,
          title: item.title,
          posterPath: item.poster_path,
          voteAverage: item.vote_average,
          releaseDate: item.release_date,
          action: exists ? 'remove' : 'add',
        }),
      });
    } else {
      persistGuest({ watchlist: next });
    }
  };

  const toggleFavorite = async (item: MediaSummary) => {
    const exists = isFavorite(item.id, item.media_type);
    const next = exists
      ? favorites.filter((f) => !(f.media_id === item.id && f.media_type === item.media_type))
      : [
          {
            media_id: item.id,
            media_type: item.media_type,
            title: item.title,
            poster_path: item.poster_path,
            vote_average: item.vote_average,
            release_date: item.release_date,
            added_at: Date.now(),
          },
          ...favorites,
        ];
    setFavorites(next);

    if (authToken) {
      await fetch('/api/user/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          mediaId: item.id,
          mediaType: item.media_type,
          title: item.title,
          posterPath: item.poster_path,
          voteAverage: item.vote_average,
          releaseDate: item.release_date,
          action: exists ? 'remove' : 'add',
        }),
      });
    } else {
      persistGuest({ favorites: next });
    }
  };

  const recordProgress = async (payload: {
    mediaId: number;
    mediaType: 'movie' | 'tv';
    title: string;
    posterPath: string | null;
    backdropPath: string | null;
    seasonNumber?: number;
    episodeNumber?: number;
    episodeTitle?: string;
    positionSeconds: number;
    durationSeconds: number;
  }) => {
    const now = Date.now();
    const s = payload.seasonNumber || 0;
    const e = payload.episodeNumber || 0;
    const entry: ContinueWatchingItem = {
      media_id: payload.mediaId,
      media_type: payload.mediaType,
      title: payload.title,
      poster_path: payload.posterPath,
      backdrop_path: payload.backdropPath,
      season_number: s,
      episode_number: e,
      episode_title: payload.episodeTitle || null,
      position_seconds: payload.positionSeconds,
      duration_seconds: payload.durationSeconds,
      last_watched_at: now,
    };

    const nextCw = [
      entry,
      ...continueWatching.filter(
        (c) =>
          !(
            c.media_id === payload.mediaId &&
            c.media_type === payload.mediaType &&
            c.season_number === s &&
            c.episode_number === e
          )
      ),
    ].slice(0, 20);
    setContinueWatching(nextCw);

    let nextHistory = history;
    if (!preferences.privacy_hide_history) {
      const histItem: WatchHistoryItem = {
        id: now,
        media_id: payload.mediaId,
        media_type: payload.mediaType,
        title: payload.title,
        poster_path: payload.posterPath,
        season_number: s,
        episode_number: e,
        episode_title: payload.episodeTitle || null,
        watched_at: now,
      };
      nextHistory = [
        histItem,
        ...history.filter(
          (h) =>
            !(
              h.media_id === payload.mediaId &&
              h.media_type === payload.mediaType &&
              h.season_number === s &&
              h.episode_number === e
            )
        ),
      ].slice(0, 40);
      setHistory(nextHistory);
    }

    if (authToken) {
      await fetch('/api/user/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(payload),
      });
    } else {
      persistGuest({ continueWatching: nextCw, history: nextHistory });
    }
  };

  const removeContinueWatching = async (mediaType: 'movie' | 'tv', mediaId: number) => {
    const next = continueWatching.filter((c) => !(c.media_id === mediaId && c.media_type === mediaType));
    setContinueWatching(next);
    if (authToken) {
      await fetch(`/api/user/continue-watching/${mediaType}/${mediaId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    } else {
      persistGuest({ continueWatching: next });
    }
  };

  const removeHistoryItem = async (id: number) => {
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    if (authToken) {
      await fetch(`/api/user/history/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    } else {
      persistGuest({ history: next });
    }
  };

  const updatePreferences = async (next: Partial<UserPreferences>) => {
    const merged = { ...preferences, ...next };
    setPreferences(merged);
    if (authToken) {
      await fetch('/api/user/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(merged),
      });
    } else {
      persistGuest({ preferences: merged });
    }
  };

  const addRecentSearch = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const next = [clean, ...guestData.recentSearches.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
    persistGuest({ recentSearches: next });
  };

  const clearRecentSearches = () => {
    persistGuest({ recentSearches: [] });
  };

  return (
    <AppContext.Provider
      value={{
        user,
        authToken,
        adminToken,
        setAdminToken,
        applyAdminSession,
        tmdbConfigured,
        providers,
        embedServers,
        announcements,
        siteSettings,
        watchlist,
        favorites,
        continueWatching,
        history,
        preferences,
        recentSearches: guestData.recentSearches,
        addRecentSearch,
        clearRecentSearches,
        isInWatchlist,
        isFavorite,
        toggleWatchlist,
        toggleFavorite,
        recordProgress,
        removeContinueWatching,
        removeHistoryItem,
        updatePreferences,
        login,
        register,
        logout,
        refreshBootstrap,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function useDocumentSeo(
  title: string,
  description: string,
  canonicalPath?: string,
  jsonLd?: Record<string, unknown> | null,
  noIndex = false
) {
  useEffect(() => {
    document.title = title;
    const setMeta = (selector: string, attr: string, value: string) => {
      let el = document.querySelector(selector);
      if (!el) {
        el = document.createElement('meta');
        if (selector.includes('property=')) {
          el.setAttribute('property', selector.match(/property="([^"]+)"/)?.[1] || '');
        } else {
          el.setAttribute('name', selector.match(/name="([^"]+)"/)?.[1] || '');
        }
        document.head.appendChild(el);
      }
      el.setAttribute(attr, value);
    };

    setMeta('meta[name="description"]', 'content', description);
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[property="og:description"]', 'content', description);
    setMeta('meta[name="twitter:title"]', 'content', title);
    setMeta('meta[name="twitter:description"]', 'content', description);
    setMeta('meta[name="robots"]', 'content', noIndex ? 'noindex, nofollow' : 'index, follow');

    const canonicalUrl = `https://tmovies.online${canonicalPath || window.location.pathname}`;
    let canonicalEl = document.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);
    setMeta('meta[property="og:url"]', 'content', canonicalUrl);

    const scriptId = 'tmovies-dynamic-jsonld';
    let scriptEl = document.getElementById(scriptId);
    if (jsonLd) {
      if (!scriptEl) {
        scriptEl = document.createElement('script');
        scriptEl.id = scriptId;
        scriptEl.setAttribute('type', 'application/ld+json');
        document.head.appendChild(scriptEl);
      }
      scriptEl.textContent = JSON.stringify(jsonLd);
    } else if (scriptEl) {
      scriptEl.remove();
    }
  }, [title, description, canonicalPath, jsonLd, noIndex]);
}
