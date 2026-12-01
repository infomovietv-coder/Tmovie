import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import * as dashjs from 'dashjs';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Cloud,
  Download,
  Languages,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings,
  SkipForward,
  Sliders,
  Sparkles,
  Subtitles,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DirectProviderResult,
  EpisodeNavTarget,
  EpisodeSkipTimings,
  NormalizedAudioTrack,
  ParsedCue,
  QualityInfo,
  ResolvedStream,
  SubtitleTrack,
  WatchPartySyncCommand,
} from '../types/stream';
import {
  cleanServerDisplay,
  detectStreamQualityFromDimensions,
  formatQualityBadge,
  getMediaQuality,
  getQualityPillClasses,
  reportStreamPlaybackOutcome,
  stripQualityFromName,
} from '../services/directStreamClient';
import { formatTimeSeconds } from '../utils/media';
import {
  findActiveSkipSegment,
  getActiveSubtitleText,
  normalizeHlsAudioTracks,
  normalizeLanguageCode,
  parseSubtitleCues,
  sortSubtitleTracks,
} from '../utils/streamUtils';
import { getUserPlayerSettings, saveUserPlayerSettings } from '../services/playerSettings';
import { LanguageFlag } from './LanguageFlag';
import { QualityBadge } from './QualityBadge';
import { PlayerLoadingSpinner } from './PlayerLoadingSpinner';
import { useApp } from '../context/AppContext';

export interface DirectVideoPlayerProps {
  mediaId?: number;
  tmdbId?: number;
  title: string;
  episodeTitle?: string;
  isMovie: boolean;
  isAnime?: boolean;
  animeAudioMode?: 'sub' | 'dub';
  availableAnimeAudioModes?: Array<'sub' | 'dub'>;
  onChangeAnimeAudio?: (mode: 'sub' | 'dub') => void;
  genres?: string[];
  releaseYear?: string | number;
  currentSeason?: number;
  currentEpisode?: number;
  providerResults: DirectProviderResult[];
  isFetchingStreams?: boolean;
  availableSubtitles?: SubtitleTrack[];
  skipTimings?: EpisodeSkipTimings | null;
  nextEpisodeTarget?: EpisodeNavTarget | null;
  onNextEpisode?: () => void;
  onPrevEpisode?: () => void;
  hasNextEpisode?: boolean;
  hasPrevEpisode?: boolean;
  storageKey?: string;
  initialResumeSeek?: number;
  onProgressUpdate?: (currentTime: number, duration: number, forceSync?: boolean) => void;
  onRefreshStreams?: () => void;
  isTheaterMode?: boolean;
  onToggleTheater?: () => void;
  isLightsDimmed?: boolean;
  onToggleLights?: () => void;
  backdropPath?: string;
  onResolvedQualityChange?: (qualityLabel: string) => void;
  onPlaybackSync?: (isPlaying: boolean, position: number) => void;
  externalSyncCommand?: WatchPartySyncCommand | null;
}

type ModalView =
  | 'none'
  | 'servers'
  | 'audio'
  | 'subtitles'
  | 'subtitle-style'
  | 'subtitle-delay'
  | 'settings'
  | 'quality'
  | 'speed'
  | 'volume-boost';

interface HudFeedback {
  id: number;
  type: string;
  text: string;
}

const RotateCcw15Icon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <text
      x="12"
      y="15.5"
      fontSize="7"
      fontWeight="900"
      textAnchor="middle"
      fill="currentColor"
      stroke="none"
      fontFamily="sans-serif"
    >
      15
    </text>
  </svg>
);

const RotateCw15Icon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <text
      x="12"
      y="15.5"
      fontSize="7"
      fontWeight="900"
      textAnchor="middle"
      fill="currentColor"
      stroke="none"
      fontFamily="sans-serif"
    >
      15
    </text>
  </svg>
);

export const DirectVideoPlayer: React.FC<DirectVideoPlayerProps> = ({
  mediaId,
  tmdbId,
  title,
  episodeTitle,
  isMovie,
  isAnime = false,
  animeAudioMode,
  availableAnimeAudioModes = [],
  onChangeAnimeAudio,
  genres = [],
  releaseYear,
  currentSeason = 1,
  currentEpisode = 1,
  providerResults,
  isFetchingStreams = false,
  availableSubtitles = [],
  skipTimings = null,
  nextEpisodeTarget = null,
  onNextEpisode,
  hasNextEpisode = false,
  storageKey,
  initialResumeSeek,
  onProgressUpdate,
  isTheaterMode: _isTheaterMode,
  onToggleTheater,
  onResolvedQualityChange,
  onPlaybackSync,
  externalSyncCommand,
}) => {
  const { preferences, updatePreferences } = useApp();
  const [playerSettings, setPlayerSettings] = useState(() => getUserPlayerSettings());

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dashRef = useRef<dashjs.MediaPlayerClass | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const isDraggingScrubberRef = useRef(false);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchTimeRef = useRef<number>(0);
  const isRemoteSyncRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const resumeKey = storageKey ? `tmovies_resume_${storageKey}` : undefined;
  const qualityMediaRef = `${isMovie ? 'movie' : 'tv'}_${tmdbId || mediaId || 0}`;

  // Flatten all available stream candidates across active providers
  const allStreams = useMemo(() => {
    const flattened: Array<ResolvedStream & { providerKey: string; providerName: string }> = [];
    for (const pr of providerResults) {
      for (const st of pr.streams) {
        flattened.push({
          ...st,
          providerKey: pr.provider,
          providerName: pr.providerName,
        });
      }
    }
    return flattened;
  }, [providerResults]);

  const [selectedStreamIndex, setSelectedStreamIndex] = useState(0);
  const activeStream = allStreams[selectedStreamIndex] || allStreams[0] || null;

  // Player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedTime, setBufferedTime] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPiP, setIsPiP] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isTouchMode, setIsTouchMode] = useState(false);
  const [activeModal, setActiveModal] = useState<ModalView>('none');
  const [hudFeedback, setHudFeedback] = useState<HudFeedback | null>(null);

  // Scrubber tooltip
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPosition, setHoverPosition] = useState<number | null>(null);

  // Quality & Audio
  const [availableQualities, setAvailableQualities] = useState<string[]>(['Auto']);
  const [selectedQuality, setSelectedQuality] = useState<string>('Auto');
  const [streamResolution, setStreamResolution] = useState<{ width: number; height: number } | null>(null);
  const [streamQuality, setStreamQuality] = useState<QualityInfo>(() => getMediaQuality(qualityMediaRef));
  const [detectedStreamQualities, setDetectedStreamQualities] = useState<Record<string, string>>({});
  const [audioTracks, setAudioTracks] = useState<NormalizedAudioTrack[]>([]);
  const [selectedAudioTrackId, setSelectedAudioTrackId] = useState(0);

  // Media customization
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(playerSettings.defaultSpeed || 1);
  const [volumeBoost, setVolumeBoost] = useState(100);
  const [brightness, setBrightness] = useState(100);
  const [aspectRatio, setAspectRatio] = useState<'fit' | 'fill' | '16:9' | '4:3'>('fit');
  const [isMirrored, setIsMirrored] = useState(false);
  const [isLoop, setIsLoop] = useState(false);
  const [autoplayNext, setAutoplayNext] = useState<boolean>(preferences.autoplay_next);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState<number | null>(null);

  // Subtitles state
  const [uploadedSubs, setUploadedSubs] = useState<Array<SubtitleTrack & { parsedCues?: ParsedCue[] }>>([]);
  const [activeSubTrackUrl, setActiveSubTrackUrl] = useState<string | null>(null);
  const [subSearchQuery, setSubSearchQuery] = useState('');
  const [expandedLanguages, setExpandedLanguages] = useState<Record<string, boolean>>({});
  const [cues, setCues] = useState<ParsedCue[]>([]);
  const [customSubtitleText, setCustomSubtitleText] = useState('');
  const [subDelay, setSubDelay] = useState<number>(playerSettings.subtitleDelay || 0);
  const [subFontSize, setSubFontSize] = useState<number>(
    playerSettings.subtitleSize === 'small'
      ? 80
      : playerSettings.subtitleSize === 'large'
      ? 125
      : playerSettings.subtitleSize === 'xlarge'
      ? 150
      : 100
  );
  const [subTextColor, setSubTextColor] = useState<string>(playerSettings.subtitleColor || '#FFFFFF');
  const [subBgColor, setSubBgColor] = useState<string>(
    playerSettings.subtitleBackground === 'none' || playerSettings.subtitleBackground === 'shadow'
      ? 'transparent'
      : '#000000'
  );
  const [subBgOpacity, setSubBgOpacity] = useState<number>(60);
  const [subPosition, setSubPosition] = useState<'bottom' | 'top'>(playerSettings.subtitlePosition || 'bottom');

  const failoverSeekRef = useRef<number>(0);
  const preferredServerKeyRef = useRef<string | null>(null);
  const preferredAudioCodeRef = useRef<string>(
    isAnime ? (animeAudioMode === 'dub' ? 'en' : 'ja') : preferences.default_audio_lang || 'auto'
  );
  const hasExplicitAudioChoiceRef = useRef(false);
  const prevStorageKeyRef = useRef<string | undefined>(storageKey);
  const prevAnimeAudioRef = useRef<'sub' | 'dub' | undefined>(animeAudioMode);
  const episodeAdvanceLockRef = useRef<string | null>(null);
  const reportedOutcomeRef = useRef<string | null>(null);
  const autoSkippedKeysRef = useRef<Set<string>>(new Set());
  const autoSelectedSubForStorageRef = useRef<string | null>(null);
  const failedSubUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setAutoplayNext(preferences.autoplay_next);
  }, [preferences.autoplay_next]);

  useEffect(() => {
    const onSettingsChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail) setPlayerSettings(detail);
    };
    window.addEventListener('tmovies_player_settings_changed', onSettingsChanged);
    return () => window.removeEventListener('tmovies_player_settings_changed', onSettingsChanged);
  }, []);

  const triggerHud = useCallback((type: string, text: string) => {
    setHudFeedback({ id: Date.now(), type, text });
    if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);
    hudTimeoutRef.current = setTimeout(() => setHudFeedback(null), 1600);
  }, []);

  // Merge provider subtitles + external search subtitles + uploaded tracks
  const combinedSubtitles = useMemo(() => {
    const list: SubtitleTrack[] = [...uploadedSubs];
    const seen = new Set(list.map((s) => s.url));

    for (const pr of providerResults) {
      for (const s of pr.subtitles || []) {
        if (!s.url || seen.has(s.url)) continue;
        seen.add(s.url);
        const { normalizedCode, label } = normalizeLanguageCode(s.language || s.label || 'en');
        list.push({
          id: `prov_${pr.provider}_${list.length}_${normalizedCode}`,
          language: label,
          languageCode: normalizedCode,
          label: s.label || label,
          format: s.url.toLowerCase().endsWith('.srt') ? 'srt' : 'vtt',
          url: s.url,
          source: 'provider',
        });
      }
    }

    for (const ext of availableSubtitles) {
      if (!ext.url || seen.has(ext.url)) continue;
      seen.add(ext.url);
      list.push(ext);
    }

    return sortSubtitleTracks(list);
  }, [uploadedSubs, providerResults, availableSubtitles]);

  // Auto-select preferred subtitle track when tracks arrive for this title/episode
  useEffect(() => {
    const key = storageKey || 'default';
    if (autoSelectedSubForStorageRef.current === key) return;
    if (!combinedSubtitles.length) return;

    const pref = (preferences.preferred_subtitle_lang || playerSettings.defaultSubtitleLang || 'exyu').toLowerCase();
    if (pref === 'off') {
      autoSelectedSubForStorageRef.current = key;
      return;
    }

    const candidates = pref === 'exyu' ? ['sr', 'hr', 'bs', 'en'] : [pref, 'en'];
    for (const code of candidates) {
      const match = combinedSubtitles.find((s) => s.languageCode === code);
      if (match) {
        setActiveSubTrackUrl(match.url);
        autoSelectedSubForStorageRef.current = key;
        return;
      }
    }
    autoSelectedSubForStorageRef.current = key;
  }, [combinedSubtitles, storageKey, preferences.preferred_subtitle_lang, playerSettings.defaultSubtitleLang]);

  const filteredSubtitles = useMemo(() => {
    if (!subSearchQuery.trim()) return combinedSubtitles;
    const q = subSearchQuery.toLowerCase().trim();
    return combinedSubtitles.filter(
      (s) =>
        (s.label && s.label.toLowerCase().includes(q)) ||
        (s.language && s.language.toLowerCase().includes(q)) ||
        (s.languageCode && s.languageCode.toLowerCase().includes(q)) ||
        (s.source && s.source.toLowerCase().includes(q))
    );
  }, [combinedSubtitles, subSearchQuery]);

  // Language-grouped subtitle list for dropdown accordions
  const languageGroups = useMemo(() => {
    const groupsMap = new Map<string, { languageCode: string; language: string; tracks: SubtitleTrack[] }>();
    for (const track of filteredSubtitles) {
      const code = (track.languageCode || 'other').toLowerCase();
      let langName = track.language || 'Other';
      if (code === 'sr') langName = 'Serbian';
      else if (code === 'hr') langName = 'Croatian';
      else if (code === 'bs') langName = 'Bosnian';
      else if (code === 'en') langName = 'English';

      const existing = groupsMap.get(code);
      if (existing) {
        existing.tracks.push(track);
      } else {
        groupsMap.set(code, {
          languageCode: code,
          language: langName,
          tracks: [track],
        });
      }
    }
    return Array.from(groupsMap.values());
  }, [filteredSubtitles]);

  // Auto-expand language containing the active subtitle track
  useEffect(() => {
    if (activeSubTrackUrl) {
      const activeTrack = combinedSubtitles.find((s) => s.url === activeSubTrackUrl);
      const langKey = activeTrack?.languageCode?.toLowerCase();
      if (langKey) {
        setExpandedLanguages((prev) => (prev[langKey] ? prev : { ...prev, [langKey]: true }));
      }
    }
  }, [activeSubTrackUrl, combinedSubtitles]);

  // Failover to next working stream candidate
  const triggerFailover = useCallback(
    (reason: string) => {
      if (
        activeStream &&
        !activeStream.providerKey.startsWith('test_') &&
        reportedOutcomeRef.current !== `${activeStream.url}:fail`
      ) {
        reportedOutcomeRef.current = `${activeStream.url}:fail`;
        void reportStreamPlaybackOutcome(activeStream.providerKey, false, reason);
      }

      const v = videoRef.current;
      if (v && v.currentTime > 3) {
        failoverSeekRef.current = v.currentTime;
      }

      if (selectedStreamIndex + 1 < allStreams.length) {
        const nextIdx = selectedStreamIndex + 1;
        const nextStream = allStreams[nextIdx];
        setSelectedStreamIndex(nextIdx);
        triggerHud('server', `Switched to ${cleanServerDisplay(nextStream.providerName || nextStream.server)}`);
      } else {
        setLoadError(
          `Playback failed (${reason}). Try selecting another server or switching to a Mirror server below.`
        );
        setIsLoading(false);
      }
    },
    [activeStream, selectedStreamIndex, allStreams, triggerHud]
  );

  // Reset per-episode/title transient state
  useEffect(() => {
    if (prevStorageKeyRef.current !== storageKey) {
      prevStorageKeyRef.current = storageKey;
      autoSelectedSubForStorageRef.current = null;
      episodeAdvanceLockRef.current = null;
      failoverSeekRef.current = 0;
      reportedOutcomeRef.current = null;
      autoSkippedKeysRef.current.clear();
      setNextEpisodeCountdown(null);
      setCurrentTime(0);
      setBufferedTime(0);
      setLoadError(null);
      setSelectedQuality('Auto');
      setAvailableQualities(['Auto']);
      setStreamResolution(null);
      setStreamQuality(getMediaQuality(qualityMediaRef));

      if (playerSettings.rememberLastServer && preferredServerKeyRef.current && allStreams.length > 0) {
        const idx = allStreams.findIndex((s) => s.providerKey === preferredServerKeyRef.current);
        setSelectedStreamIndex(idx >= 0 ? idx : 0);
      } else {
        setSelectedStreamIndex(0);
      }
    }
  }, [storageKey, allStreams, playerSettings.rememberLastServer, qualityMediaRef]);

  // Preserve timestamp on anime Sub <-> Dub switch
  useEffect(() => {
    if (prevAnimeAudioRef.current !== animeAudioMode) {
      prevAnimeAudioRef.current = animeAudioMode;
      const t = videoRef.current?.currentTime || 0;
      if (t > 3 && failoverSeekRef.current <= 0) {
        failoverSeekRef.current = t;
      }
      if (animeAudioMode === 'dub') preferredAudioCodeRef.current = 'en';
      else if (animeAudioMode === 'sub') preferredAudioCodeRef.current = 'ja';
    }
  }, [animeAudioMode]);

  // Report Watch Party sync on user actions
  const emitPartySync = useCallback(
    (playing: boolean, pos: number) => {
      if (isRemoteSyncRef.current) return;
      onPlaybackSync?.(playing, pos);
    },
    [onPlaybackSync]
  );

  // Apply incoming Watch Party remote command cleanly
  useEffect(() => {
    if (!externalSyncCommand || !videoRef.current) return;
    const v = videoRef.current;
    isRemoteSyncRef.current = true;
    if (Math.abs(v.currentTime - externalSyncCommand.position) > 1.2) {
      try {
        v.currentTime = externalSyncCommand.position;
      } catch {
        // ignore seek error before metadata
      }
    }
    if (externalSyncCommand.isPlaying) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
    const t = setTimeout(() => {
      isRemoteSyncRef.current = false;
    }, 250);
    return () => clearTimeout(t);
  }, [externalSyncCommand]);

  // Initialize / attach HLS, DASH, or MP4 playback engine
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeStream) return;

    setIsLoading(true);
    setLoadError(null);
    setSelectedQuality('Auto');
    setAvailableQualities(['Auto']);
    setStreamResolution(null);
    reportedOutcomeRef.current = null;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (dashRef.current) {
      dashRef.current.reset();
      dashRef.current = null;
    }

    const streamUrl = activeStream.playUrl || activeStream.url;
    const isDash = activeStream.type === 'dash' || streamUrl.includes('.mpd');
    const isHls = !isDash && (activeStream.type === 'hls' || streamUrl.includes('.m3u8'));

    let initialSeek = 0;
    if (failoverSeekRef.current > 0) {
      initialSeek = failoverSeekRef.current;
      failoverSeekRef.current = 0;
    } else if (playerSettings.autoResumePlayback) {
      if (initialResumeSeek && initialResumeSeek > 10) {
        initialSeek = initialResumeSeek;
      } else if (resumeKey) {
        try {
          const saved = localStorage.getItem(resumeKey);
          if (saved) {
            const parsed = parseFloat(saved);
            if (parsed > 10) initialSeek = parsed;
          }
        } catch {
          // ignore
        }
      }
    }

    const attemptAutoplay = () => {
      const v = videoRef.current;
      if (!v) return;
      if (playbackSpeed !== 1) {
        try {
          v.playbackRate = playbackSpeed;
        } catch {
          // ignore
        }
      }
      if (initialSeek > 0 && Math.abs(v.currentTime - initialSeek) > 2) {
        try {
          v.currentTime = initialSeek;
        } catch {
          // ignore
        }
      }
      const playPromise = v.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsPlaying(true);
            setIsLoading(false);
          })
          .catch(() => {
            if (preferences.autoplay_video) {
              v.muted = true;
              setIsMuted(true);
              v.play()
                .then(() => {
                  setIsPlaying(true);
                  setIsLoading(false);
                })
                .catch(() => {
                  setIsPlaying(false);
                  setIsLoading(false);
                });
            } else {
              setIsPlaying(false);
              setIsLoading(false);
            }
          });
      } else {
        setIsLoading(false);
      }
    };

    const reportQualityDims = (w: number, h: number) => {
      if (h > 0) {
        setStreamResolution({ width: w, height: h });
        const info = detectStreamQualityFromDimensions(w, h, qualityMediaRef, streamUrl);
        setStreamQuality(info);
        setDetectedStreamQualities((prev) => ({ ...prev, [streamUrl]: info.label }));
        onResolvedQualityChange?.(info.label);
      }
    };

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
      });
      hlsRef.current = hls;
      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (hls.levels && hls.levels.length > 0) {
          const heights = Array.from(new Set(hls.levels.map((l) => l.height).filter((h) => h > 0))).sort(
            (a, b) => b - a
          );
          if (heights.length > 0) {
            setAvailableQualities(['Auto', ...heights.map((h) => (h >= 2160 ? '4K (2160p)' : `${h}p`))]);
            const top = hls.levels.reduce((prev, curr) => (curr.height > prev.height ? curr : prev), hls.levels[0]);
            if (top && top.height > 0) reportQualityDims(top.width || 0, top.height);
          }
        }
        if (hls.audioTracks && hls.audioTracks.length > 0) {
          const normalized = normalizeHlsAudioTracks(
            hls.audioTracks.map((t, idx) => ({
              id: idx,
              lang: t.lang,
              name: t.name,
              default: t.default,
            }))
          );
          setAudioTracks(normalized);
          const prefCode = preferredAudioCodeRef.current;
          const matched = prefCode !== 'auto' ? normalized.find((t) => t.code === prefCode) : undefined;
          if (matched) {
            hls.audioTrack = matched.id;
            setSelectedAudioTrackId(matched.id);
          } else {
            const fallback = normalized.find((t) => t.isDefault) || normalized[0];
            if (fallback) {
              hls.audioTrack = fallback.id;
              setSelectedAudioTrackId(fallback.id);
            }
          }
        } else {
          setAudioTracks([
            { id: 0, code: 'und', languageName: 'Default', displayName: 'Default Audio Track', isDefault: true },
          ]);
          setSelectedAudioTrackId(0);
        }
        attemptAutoplay();
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lvl = hls.levels?.[data.level];
        if (lvl && lvl.height > 0) {
          reportQualityDims(lvl.width || 0, lvl.height);
        }
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          triggerFailover(data.details || 'HLS stream error');
        }
      });
    } else if (isDash) {
      try {
        const dash = dashjs.MediaPlayer().create();
        dashRef.current = dash;
        dash.initialize(video, streamUrl, Boolean(preferences.autoplay_video));
        dash.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
          setIsLoading(false);
        });
        dash.on(dashjs.MediaPlayer.events.ERROR, () => {
          triggerFailover('DASH playback error');
        });
      } catch {
        triggerFailover('DASH initialization failed');
      }
    } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
      attemptAutoplay();
    } else {
      let cancelled = false;
      fetch(streamUrl, { method: 'HEAD' })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok) {
            triggerFailover(`HTTP ${res.status}`);
          } else {
            video.src = streamUrl;
            video.load();
            attemptAutoplay();
          }
        })
        .catch(() => {
          if (!cancelled) {
            video.src = streamUrl;
            video.load();
            attemptAutoplay();
          }
        });
      return () => {
        cancelled = true;
      };
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (dashRef.current) {
        dashRef.current.reset();
        dashRef.current = null;
      }
    };
  }, [activeStream]);

  // Bind HTML5 video events + progress tracking
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let lastSavedAt = 0;

    const persistProgress = (force = false) => {
      const t = video.currentTime || 0;
      const d = video.duration || 0;
      if (d <= 0) return;
      if (resumeKey && t > 5 && t < d - 15) {
        try {
          localStorage.setItem(resumeKey, String(Math.floor(t)));
        } catch {
          // ignore
        }
      }
      const now = Date.now();
      if (force || now - lastSavedAt >= 12000) {
        lastSavedAt = now;
        onProgressUpdate?.(t, d, force);
      }
    };

    const onLoadedMetadata = () => {
      setDuration(video.duration || 0);
      const streamUrl = activeStream?.playUrl || activeStream?.url;
      if (video.videoHeight > 0) {
        setStreamResolution({ width: video.videoWidth, height: video.videoHeight });
        const info = detectStreamQualityFromDimensions(video.videoWidth, video.videoHeight, qualityMediaRef, streamUrl);
        setStreamQuality(info);
        if (streamUrl) {
          setDetectedStreamQualities((prev) => ({ ...prev, [streamUrl]: info.label }));
        }
        onResolvedQualityChange?.(info.label);
      }
      setIsLoading(false);
    };

    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime || 0);
      setDuration(video.duration || 0);
      if (video.buffered.length > 0) {
        setBufferedTime(video.buffered.end(video.buffered.length - 1));
      }
      persistProgress(false);
    };

    const onDurationChange = () => setDuration(video.duration || 0);
    const onPlay = () => {
      setIsPlaying(true);
      setIsLoading(false);
      if (
        activeStream &&
        !activeStream.providerKey.startsWith('test_') &&
        reportedOutcomeRef.current !== `${activeStream.url}:ok`
      ) {
        reportedOutcomeRef.current = `${activeStream.url}:ok`;
        void reportStreamPlaybackOutcome(activeStream.providerKey, true);
      }
    };
    const onPause = () => {
      setIsPlaying(false);
      persistProgress(true);
    };
    const onWaiting = () => setIsLoading(true);
    const onPlaying = () => {
      setIsLoading(false);
      setIsPlaying(true);
    };
    const onEnded = () => {
      setIsPlaying(false);
      persistProgress(true);
      if (resumeKey) {
        try {
          localStorage.removeItem(resumeKey);
        } catch {
          // ignore
        }
      }
      const canAdvance =
        autoplayNext &&
        hasNextEpisode &&
        nextEpisodeTarget &&
        (!nextEpisodeTarget.isSeasonTransition || playerSettings.autoPlayNextSeason);
      if (canAdvance) {
        setActiveModal('none');
        setNextEpisodeCountdown(playerSettings.nextEpisodeCountdownSeconds ?? 5);
      }
    };
    const onError = () => {
      triggerFailover('Media decode error');
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') persistProgress(true);
    };
    const onPageHide = () => persistProgress(true);

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', onDurationChange);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);

    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('durationchange', onDurationChange);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
    };
  }, [
    activeStream,
    resumeKey,
    autoplayNext,
    hasNextEpisode,
    nextEpisodeTarget,
    onProgressUpdate,
    onResolvedQualityChange,
    qualityMediaRef,
    triggerFailover,
    playerSettings.autoPlayNextSeason,
    playerSettings.nextEpisodeCountdownSeconds,
  ]);

  const triggerNextEpisodeOnce = useCallback(() => {
    const lockKey = storageKey || `${currentSeason}_${currentEpisode}`;
    if (episodeAdvanceLockRef.current === lockKey) return;
    episodeAdvanceLockRef.current = lockKey;
    setNextEpisodeCountdown(null);
    onNextEpisode?.();
  }, [storageKey, currentSeason, currentEpisode, onNextEpisode]);

  useEffect(() => {
    if (nextEpisodeCountdown === null) return;
    if (nextEpisodeCountdown <= 0) {
      triggerNextEpisodeOnce();
      return;
    }
    const timer = setTimeout(() => setNextEpisodeCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [nextEpisodeCountdown, triggerNextEpisodeOnce]);

  // Intro / Recap / Credits skip segment
  const activeSkipSegment = useMemo(
    () => findActiveSkipSegment(skipTimings, currentTime, duration),
    [skipTimings, currentTime, duration]
  );

  const handleJumpSkipSegment = useCallback(
    (endSeconds: number, kindLabel: string, automatic = false) => {
      const video = videoRef.current;
      if (!video) return;
      const clampedTarget = duration > 0 ? Math.min(duration - 0.5, endSeconds) : endSeconds;
      if (clampedTarget > video.currentTime) {
        video.currentTime = clampedTarget;
        setCurrentTime(clampedTarget);
        emitPartySync(!video.paused, clampedTarget);
        triggerHud('seek', automatic ? `Auto-skipped ${kindLabel}` : `Skipped ${kindLabel}`);
      }
    },
    [duration, emitPartySync, triggerHud]
  );

  useEffect(() => {
    if (!activeSkipSegment) return;
    const shouldAuto =
      (activeSkipSegment.kind === 'intro' && playerSettings.autoSkipIntro) ||
      (activeSkipSegment.kind === 'recap' && playerSettings.skipRecap) ||
      (activeSkipSegment.kind === 'credits' && playerSettings.skipCredits);
    if (!shouldAuto) return;
    const segKey = `${storageKey || 'media'}_${activeSkipSegment.kind}`;
    if (autoSkippedKeysRef.current.has(segKey)) return;
    autoSkippedKeysRef.current.add(segKey);
    handleJumpSkipSegment(activeSkipSegment.end, activeSkipSegment.kind, true);
  }, [
    activeSkipSegment,
    playerSettings.autoSkipIntro,
    playerSettings.skipRecap,
    playerSettings.skipCredits,
    storageKey,
    handleJumpSkipSegment,
  ]);

  // Auto-hide controls
  const handleMouseMove = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (isPlaying && activeModal === 'none') {
        setShowControls(false);
      }
    }, 3500);
  }, [isPlaying, activeModal]);

  const handleTouchActivity = useCallback(() => {
    lastTouchTimeRef.current = Date.now();
    setIsTouchMode(true);
    handleMouseMove();
  }, [handleMouseMove]);

  useEffect(() => {
    if (isPlaying && activeModal === 'none') {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = setTimeout(() => setShowControls(false), 3500);
    } else {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      setShowControls(true);
    }
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [isPlaying, activeModal]);

  // Fetch & parse selected subtitle track
  useEffect(() => {
    if (!activeSubTrackUrl) {
      setCustomSubtitleText('');
      setCues([]);
      return;
    }

    const uploaded = uploadedSubs.find((s) => s.url === activeSubTrackUrl);
    if (uploaded?.parsedCues) {
      setCues(uploaded.parsedCues);
      return;
    }

    let isMounted = true;
    async function loadSubtitleTrack() {
      let text = '';
      const targetUrl = activeSubTrackUrl!;
      const isLocalPath = targetUrl.startsWith('/');

      if (isLocalPath) {
        const localUrl = targetUrl.endsWith('.srt')
          ? `/api/subtitles/vtt?src=${encodeURIComponent(targetUrl)}`
          : targetUrl;
        try {
          const res = await fetch(localUrl);
          if (res.ok) text = await res.text();
        } catch {
          // ignore
        }
      } else {
        try {
          const res = await fetch(`/api/subtitle-proxy?url=${encodeURIComponent(targetUrl)}`);
          if (res.ok) text = await res.text();
        } catch {
          // ignore
        }
      }

      if (!isMounted) return;

      const parsed = text ? parseSubtitleCues(text) : [];
      if (parsed.length > 0) {
        setCues(parsed);
        return;
      }

      failedSubUrlsRef.current.add(targetUrl);
      const currentTrack = combinedSubtitles.find((t) => t.url === targetUrl);
      const sameLangNext = currentTrack
        ? combinedSubtitles.find(
            (t) =>
              t.languageCode === currentTrack.languageCode &&
              t.url !== targetUrl &&
              !failedSubUrlsRef.current.has(t.url)
          )
        : undefined;
      const fallbackNext =
        sameLangNext ||
        combinedSubtitles.find((t) => t.url !== targetUrl && !failedSubUrlsRef.current.has(t.url));

      if (fallbackNext) {
        setActiveSubTrackUrl(fallbackNext.url);
      } else {
        setCues([]);
      }
    }

    void loadSubtitleTrack();
    return () => {
      isMounted = false;
    };
  }, [activeSubTrackUrl, uploadedSubs, combinedSubtitles]);

  // Sync active subtitle text with time + delay
  useEffect(() => {
    if (!cues.length || !activeSubTrackUrl) {
      setCustomSubtitleText('');
      return;
    }
    setCustomSubtitleText(getActiveSubtitleText(cues, currentTime, subDelay));
  }, [currentTime, cues, subDelay, activeSubTrackUrl]);

  // Player controls
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      emitPartySync(true, v.currentTime);
      triggerHud('play', 'Playing');
      handleMouseMove();
    } else {
      v.pause();
      emitPartySync(false, v.currentTime);
      setShowControls(true);
      triggerHud('pause', 'Paused');
    }
  }, [emitPartySync, handleMouseMove, triggerHud]);

  const handleSkip = useCallback(
    (seconds: number) => {
      const v = videoRef.current;
      if (!v) return;
      const target = Math.max(0, Math.min(v.duration || 0, v.currentTime + seconds));
      v.currentTime = target;
      setCurrentTime(target);
      emitPartySync(!v.paused, target);
      triggerHud('seek', seconds > 0 ? `+${seconds}s` : `${seconds}s`);
    },
    [emitPartySync, triggerHud]
  );

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const nextMuted = !v.muted;
    v.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted && volume === 0) {
      setVolume(0.5);
      v.volume = 0.5;
    }
    triggerHud('volume', nextMuted ? 'Muted' : `Volume ${Math.round((volume || 0.5) * 100)}%`);
  }, [volume, triggerHud]);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    const video = videoRef.current;
    if (video) {
      video.volume = val;
      video.muted = val === 0;
    }
    setIsMuted(val === 0);
  };

  // Fullscreen (with iOS Safari webkitEnterFullscreen fallback)
  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (!container) return;

    const fsDoc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const activeFs = document.fullscreenElement || fsDoc.webkitFullscreenElement;

    if (!activeFs) {
      if (container.requestFullscreen) {
        container
          .requestFullscreen()
          .then(() => setIsFullscreen(true))
          .catch(() => {
            if (video?.webkitEnterFullscreen) {
              try {
                video.webkitEnterFullscreen();
              } catch {}
            }
          });
      } else if (container.webkitRequestFullscreen) {
        container.webkitRequestFullscreen();
        setIsFullscreen(true);
      } else if (video?.webkitEnterFullscreen) {
        try {
          video.webkitEnterFullscreen();
        } catch {}
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
      } else if (fsDoc.webkitExitFullscreen) {
        fsDoc.webkitExitFullscreen();
        setIsFullscreen(false);
      }
    }
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      const fsDoc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || fsDoc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setIsPiP(false);
      } else if (document.pictureInPictureEnabled) {
        await v.requestPictureInPicture();
        setIsPiP(true);
      }
    } catch {
      // ignore PiP unavailable
    }
  };

  // Quality change
  const handleQualityChange = (q: string) => {
    setSelectedQuality(q);
    if (hlsRef.current) {
      if (q === 'Auto') {
        hlsRef.current.currentLevel = -1;
      } else {
        const heightTarget = q.includes('2160') ? 2160 : parseInt(q, 10);
        if (!Number.isNaN(heightTarget) && hlsRef.current.levels) {
          const matchedLevel = hlsRef.current.levels.findIndex((l) => l.height === heightTarget);
          if (matchedLevel !== -1) {
            hlsRef.current.currentLevel = matchedLevel;
            const lvl = hlsRef.current.levels[matchedLevel];
            if (lvl.height > 0) {
              setStreamResolution({ width: lvl.width || 0, height: lvl.height });
              setStreamQuality(
                detectStreamQualityFromDimensions(
                  lvl.width || 0,
                  lvl.height,
                  qualityMediaRef,
                  activeStream?.playUrl || activeStream?.url
                )
              );
            }
          }
        }
      }
    }
    triggerHud('quality', `Quality: ${q}`);
  };

  // Speed change
  const handleSpeedChange = (speed: number) => {
    setPlaybackSpeed(speed);
    if (videoRef.current) videoRef.current.playbackRate = speed;
    saveUserPlayerSettings({ defaultSpeed: speed });
    triggerHud('speed', `${speed}x Speed`);
  };

  // Aspect ratio change
  const handleAspectRatioCycle = () => {
    const ratios: Array<'fit' | 'fill' | '16:9' | '4:3'> = ['fit', 'fill', '16:9', '4:3'];
    const next = ratios[(ratios.indexOf(aspectRatio) + 1) % ratios.length];
    setAspectRatio(next);
    triggerHud('media', `Aspect Ratio: ${next.toUpperCase()}`);
  };

  // Volume boost via Web Audio GainNode
  const applyVolumeBoost = (boostPercent: number) => {
    setVolumeBoost(boostPercent);
    const v = videoRef.current;
    if (!v) return;
    if (!audioCtxRef.current) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaElementSource(v);
          const gain = ctx.createGain();
          source.connect(gain);
          gain.connect(ctx.destination);
          audioCtxRef.current = ctx;
          gainNodeRef.current = gain;
        }
      } catch {
        // CORS audio source may restrict Web Audio GainNode
      }
    }
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = boostPercent / 100;
    }
    triggerHud('volume', `Volume Boost: ${boostPercent}%`);
  };

  // Scrubber drag / click (mouse & touch)
  const handleSeekFromEvent = (clientX: number) => {
    const video = videoRef.current;
    const scrubber = scrubberRef.current;
    if (!video || !duration || !scrubber) return;
    const rect = scrubber.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const target = pos * duration;
    video.currentTime = target;
    setCurrentTime(target);
    emitPartySync(!video.paused, target);
  };

  const handleScrubberMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    isDraggingScrubberRef.current = true;
    handleSeekFromEvent(e.clientX);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (isDraggingScrubberRef.current) {
        handleSeekFromEvent(moveEvent.clientX);
      }
    };

    const onMouseUp = () => {
      isDraggingScrubberRef.current = false;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleScrubberMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverPosition(pos);
    setHoverTime(pos * duration);
  };

  const handleScrubberTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!e.touches.length) return;
    e.stopPropagation();
    isDraggingScrubberRef.current = true;
    handleTouchActivity();
    const clientX = e.touches[0].clientX;
    handleSeekFromEvent(clientX);
    if (duration && scrubberRef.current) {
      const rect = scrubberRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setHoverPosition(pos);
      setHoverTime(pos * duration);
    }
  };

  const handleScrubberTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isDraggingScrubberRef.current || !e.touches.length) return;
    e.stopPropagation();
    const clientX = e.touches[0].clientX;
    handleSeekFromEvent(clientX);
    if (duration && scrubberRef.current) {
      const rect = scrubberRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setHoverPosition(pos);
      setHoverTime(pos * duration);
    }
  };

  const handleScrubberTouchEnd = () => {
    isDraggingScrubberRef.current = false;
    setHoverPosition(null);
  };

  // Double click / tap on surface
  const lastClickRef = useRef<{ time: number; x: number }>({ time: 0, x: 0 });
  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeModal !== 'none') {
      setActiveModal('none');
      return;
    }

    const now = Date.now();
    const rect = e.currentTarget.getBoundingClientRect();
    const relativeX = (e.clientX - rect.left) / rect.width;
    const timeDiff = now - lastClickRef.current.time;
    const isRecentTouch = now - lastTouchTimeRef.current < 1000;

    if (timeDiff < 280) {
      if (relativeX < 0.35) {
        handleSkip(-15);
      } else if (relativeX > 0.65) {
        handleSkip(15);
      } else {
        if (isRecentTouch) {
          togglePlay();
        } else {
          toggleFullscreen();
        }
      }
      lastClickRef.current = { time: 0, x: 0 };
    } else {
      lastClickRef.current = { time: now, x: e.clientX };
      if (isRecentTouch) {
        if (!showControls) {
          handleMouseMove();
        } else if (isPlaying) {
          if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
          setShowControls(false);
        } else {
          togglePlay();
        }
      } else {
        togglePlay();
      }
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const video = videoRef.current;
      if (!video || !activeStream) return;

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'arrowright':
        case 'l':
          e.preventDefault();
          handleSkip(15);
          break;
        case 'arrowleft':
        case 'j':
          e.preventDefault();
          handleSkip(-15);
          break;
        case 'arrowup':
          e.preventDefault();
          setVolume((v) => {
            const next = Math.min(1, Math.round((v + 0.1) * 10) / 10);
            video.volume = next;
            triggerHud('volume', `Volume ${Math.round(next * 100)}%`);
            return next;
          });
          setIsMuted(false);
          video.muted = false;
          break;
        case 'arrowdown':
          e.preventDefault();
          setVolume((v) => {
            const next = Math.max(0, Math.round((v - 0.1) * 10) / 10);
            video.volume = next;
            triggerHud('volume', `Volume ${Math.round(next * 100)}%`);
            return next;
          });
          break;
        case 'm':
          e.preventDefault();
          toggleMute();
          break;
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'c':
          e.preventDefault();
          setActiveModal((curr) => (curr === 'subtitles' ? 'none' : 'subtitles'));
          break;
        case 's':
          e.preventDefault();
          setActiveModal((curr) => (curr === 'settings' ? 'none' : 'settings'));
          break;
        case 'escape':
          if (activeModal !== 'none') {
            setActiveModal('none');
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal, activeStream, togglePlay, handleSkip, toggleMute, toggleFullscreen, triggerHud]);

  // Custom subtitle upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        const customUrl = `custom_${Date.now()}`;
        const parsedCues = parseSubtitleCues(text);
        const newTrack: SubtitleTrack & { parsedCues?: ParsedCue[] } = {
          id: customUrl,
          label: file.name.replace(/\.[^/.]+$/, ''),
          language: 'custom',
          languageCode: 'custom',
          url: customUrl,
          format: 'vtt',
          source: 'custom',
          parsedCues,
        };
        setCues(parsedCues);
        setUploadedSubs((prev) => [newTrack, ...prev]);
        setActiveSubTrackUrl(customUrl);
        triggerHud('subtitle', `Uploaded: ${newTrack.label}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const resetSubtitleStyle = () => {
    setSubFontSize(100);
    setSubTextColor('#FFFFFF');
    setSubBgColor('#000000');
    setSubBgOpacity(60);
    setSubPosition('bottom');
    triggerHud('subtitle', 'Subtitle Style Reset');
  };

  const handleDownload = () => {
    const downloadUrl = activeStream?.playUrl || activeStream?.url;
    if (downloadUrl) {
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.target = '_blank';
      link.download = `${title.replace(/[^a-zA-Z0-9]/g, '_')}.mp4`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      triggerHud('download', 'Starting Download...');
    }
  };

  const handleSelectServer = (idx: number) => {
    if (allStreams[idx]) {
      const v = videoRef.current;
      if (v && v.currentTime > 2) {
        failoverSeekRef.current = v.currentTime;
      }
      if (playerSettings.rememberLastServer) {
        preferredServerKeyRef.current = allStreams[idx].providerKey;
      }
      setSelectedStreamIndex(idx);
      triggerHud('server', `Server: ${allStreams[idx].providerName || allStreams[idx].server}`);
      setActiveModal('none');
    }
  };

  const progressPercent = duration ? Math.min(100, (currentTime / duration) * 100) : 0;
  const displayGenres = genres.length > 0 ? genres : ['Adventure', 'Action'];

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onTouchStart={handleTouchActivity}
      className="relative w-full aspect-video bg-black select-none overflow-hidden group/player rounded-xl sm:rounded-2xl shadow-2xl font-sans touch-manipulation"
    >
      {/* Hidden File Input for Subtitle Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".vtt,.srt"
        className="hidden"
        onChange={handleFileUpload}
      />

      {/* HTML5 <video> Element */}
      <video
        ref={videoRef}
        playsInline
        autoPlay
        preload="auto"
        loop={isLoop}
        crossOrigin="anonymous"
        className={`w-full h-full cursor-pointer transition-all ${
          aspectRatio === 'fill'
            ? 'object-fill'
            : aspectRatio === '16:9'
            ? 'aspect-video object-cover'
            : aspectRatio === '4:3'
            ? 'aspect-[4/3] object-cover'
            : 'object-contain'
        }`}
        style={{
          filter: `brightness(${brightness}%)`,
          transform: isMirrored ? 'scaleX(-1)' : 'none',
        }}
      />

      {/* Surface Click Overlay for Double-Tap gestures & Play/Pause */}
      <div
        onClick={handleSurfaceClick}
        className="absolute inset-0 z-10 cursor-pointer"
        aria-label="Video Playback Surface"
      />

      {/* Subtitles Overlay with Live Customization */}
      {customSubtitleText && (
        <div
          className={`absolute inset-x-0 z-20 flex justify-center px-3 sm:px-8 pointer-events-none transition-all duration-200 ${
            subPosition === 'top'
              ? showControls
                ? 'top-14 sm:top-16'
                : 'top-4 sm:top-8'
              : showControls
              ? 'bottom-16 sm:bottom-28'
              : 'bottom-4 sm:bottom-12'
          }`}
        >
          <div
            className="text-center max-w-[94%] sm:max-w-[80%] whitespace-pre-line leading-snug font-semibold transition-all drop-shadow-lg select-none"
            style={{
              fontSize: `calc(clamp(0.85rem, 2.2vw, 1.65rem) * ${subFontSize / 100})`,
              color: subTextColor,
              backgroundColor:
                subBgColor === 'transparent' || subBgOpacity === 0
                  ? 'transparent'
                  : `${subBgColor}${Math.round((subBgOpacity / 100) * 255)
                      .toString(16)
                      .padStart(2, '0')}`,
              textShadow:
                subBgColor === 'transparent' || subBgOpacity === 0
                  ? '0 0 3px #000, 0 1px 2px #000, 0 2px 4px #000, 1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000'
                  : '0 1px 3px rgba(0,0,0,0.9)',
              padding: subBgColor === 'transparent' || subBgOpacity === 0 ? '0.1rem 0.5rem' : '0.35rem 0.85rem',
              borderRadius: '0.5rem',
            }}
          >
            {customSubtitleText}
          </div>
        </div>
      )}

      {/* HUD Toast Badge */}
      {hudFeedback && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-none">
          <div className="px-5 py-2.5 rounded-2xl bg-black/85 backdrop-blur-xl border border-white/15 text-white font-extrabold text-xs sm:text-sm flex items-center gap-2.5 shadow-2xl">
            <Sparkles className="w-4 h-4 text-[#F5C400]" />
            <span>{hudFeedback.text}</span>
          </div>
        </div>
      )}

      {/* Loading Spinner */}
      {(isLoading || isFetchingStreams) && !loadError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 pointer-events-none">
          <PlayerLoadingSpinner
            subtitle={
              isFetchingStreams
                ? 'Resolving best direct streaming server...'
                : 'High speed multi-server streaming with zero buffering.'
            }
          />
        </div>
      )}

      {/* Verified Skip Intro / Recap / Credits Action Button */}
      {activeSkipSegment && !isLoading && !isFetchingStreams && !loadError && nextEpisodeCountdown === null && (
        <div
          className={`absolute right-4 sm:right-6 z-30 transition-all duration-200 ${
            showControls ? 'bottom-20 sm:bottom-28' : 'bottom-6 sm:bottom-8'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleJumpSkipSegment(activeSkipSegment.end, activeSkipSegment.kind, false);
            }}
            className="px-4 py-2.5 rounded-xl bg-black/85 hover:bg-[#F5C400] text-white hover:text-black border border-white/25 hover:border-[#F5C400] font-black text-xs sm:text-sm tracking-wide flex items-center gap-2 shadow-2xl backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <SkipForward className="w-4 h-4" />
            <span>{activeSkipSegment.label}</span>
          </button>
        </div>
      )}

      {/* Next Episode / Next Season Countdown Overlay */}
      {nextEpisodeCountdown !== null && nextEpisodeTarget && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-8"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#141418]/95 border border-white/15 p-5 sm:p-6 text-left shadow-2xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#F5C400]">
              {nextEpisodeTarget.isSeasonTransition ? 'Next Season' : 'Next Episode'}
            </div>
            <h3 className="text-lg sm:text-xl font-black text-white mt-1 truncate">
              Season {nextEpisodeTarget.season} · Episode {nextEpisodeTarget.episode}
            </h3>
            {nextEpisodeTarget.episodeName && (
              <p className="text-xs sm:text-sm text-zinc-300 mt-0.5 truncate">{nextEpisodeTarget.episodeName}</p>
            )}
            <p className="text-xs text-zinc-400 mt-3 font-mono tabular-nums">
              Starts in {nextEpisodeCountdown} {nextEpisodeCountdown === 1 ? 'second' : 'seconds'}
            </p>
            <div className="flex items-center gap-2.5 mt-4">
              <button
                type="button"
                onClick={triggerNextEpisodeOnce}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#F5C400] hover:bg-[#e0b400] text-black font-black text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-black" />
                <span>Play Now</span>
              </button>
              <button
                type="button"
                onClick={() => setNextEpisodeCountdown(null)}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error Overlay with Next Server Action */}
      {loadError && !isFetchingStreams && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-black/90 backdrop-blur-md text-white">
          <AlertTriangle className="w-12 h-12 mb-3 text-[#F5C400] animate-bounce" />
          <h4 className="text-base font-bold text-white mb-1">Direct Stream Source Interrupted</h4>
          <p className="text-xs text-zinc-400 max-w-md mb-4">{loadError}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => triggerFailover('user_retry')}
              className="px-4 py-2 rounded-xl bg-[#F5C400] hover:bg-[#e0b400] text-black font-extrabold text-xs transition-colors flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Switch to Next Server</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('servers')}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-colors cursor-pointer"
            >
              Choose Server
            </button>
          </div>
        </div>
      )}

      {/* Top Header Controls (Mobile Title + Cloud Servers Icon + optional Theater) */}
      <div
        className={`absolute top-0 inset-x-0 z-30 p-2.5 sm:p-4 bg-gradient-to-b from-black/80 via-black/30 to-transparent transition-opacity duration-300 flex items-center justify-between gap-2 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Compact Title & Episode Indicator on Mobile */}
        <div className="sm:hidden flex items-center gap-1.5 min-w-0 flex-1 pointer-events-none">
          <span className="text-xs font-bold text-white truncate drop-shadow-md">{title}</span>
          {!isMovie && (
            <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-bold text-[#F5C400] shrink-0">
              S{currentSeason}·E{currentEpisode}
            </span>
          )}
        </div>
        <div className="hidden sm:block" />

        {/* Top-Right Cloud Server Icon */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onToggleTheater && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleTheater();
              }}
              className="hidden md:flex p-2 rounded-xl bg-black/40 hover:bg-black/70 text-zinc-300 hover:text-white border border-white/10 transition-colors cursor-pointer backdrop-blur-md"
              title="Theater mode"
              aria-label="Theater mode"
            >
              <Maximize className="w-4 h-4" />
            </button>
          )}

          {/* Cloud Servers Popover Trigger */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveModal((curr) => (curr === 'servers' ? 'none' : 'servers'));
            }}
            className={`min-w-[36px] min-h-[36px] p-2 rounded-xl transition-all cursor-pointer backdrop-blur-md flex items-center justify-center gap-1.5 ${
              activeModal === 'servers'
                ? 'bg-white text-black shadow-lg'
                : 'bg-black/45 hover:bg-black/70 text-zinc-200 hover:text-white border border-white/10'
            }`}
            title="Servers & Sources"
            aria-label="Servers"
          >
            <Cloud
              className={`w-4 h-4 ${
                activeModal === 'servers' ? 'fill-black text-black' : 'fill-zinc-300 text-zinc-300'
              }`}
            />
          </button>
        </div>
      </div>

      {/* =========================================================================
          POPOVERS & MODALS
         ========================================================================= */}

      {/* 1. SERVERS POPOVER */}
      {activeModal === 'servers' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-12 sm:top-14 inset-x-2.5 sm:inset-x-auto sm:right-6 z-50 sm:w-80 max-h-[calc(100%-3.75rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3 sm:p-4 text-left"
        >
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-white/10 text-xs font-bold text-zinc-300">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-zinc-300 fill-zinc-300" />
              <span>SERVERS</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveModal('none')}
              className="sm:hidden p-1 text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Close servers"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2 max-h-40 sm:max-h-72 overflow-y-auto no-scrollbar">
            {allStreams.map((st, idx) => {
              const isActive = idx === selectedStreamIndex;
              const rawLabel = st.server && st.server !== st.providerName ? st.server : st.providerName || st.server;
              const displayName = stripQualityFromName(cleanServerDisplay(rawLabel));
              const streamKey = st.playUrl || st.url;
              const qBadge = detectedStreamQualities[streamKey] || formatQualityBadge(st.quality, st.type);
              return (
                <div
                  key={`${st.server}-${idx}`}
                  onClick={() => handleSelectServer(idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleSelectServer(idx);
                  }}
                  className={`p-3 rounded-xl cursor-pointer transition-all ${
                    isActive
                      ? 'bg-[#1c1c22] border border-white/10 shadow-md'
                      : 'hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-white truncate">{displayName}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-black tracking-wide shrink-0 ${getQualityPillClasses(
                            qBadge
                          )}`}
                        >
                          {qBadge}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        {st.type === 'hls' ? `Multi Audio · HLS (${qBadge})` : `Direct CDN · MP4 (${qBadge})`}
                      </div>
                    </div>
                    {isActive ? (
                      <Check className="w-4 h-4 text-white shrink-0" />
                    ) : (
                      <span className="text-zinc-500 font-bold text-sm shrink-0">—</span>
                    )}
                  </div>

                  {/* Active Source Card */}
                  {isActive && (
                    <div className="mt-2.5 flex items-center justify-between bg-[#121215] px-3 py-2 rounded-lg border border-white/5 text-xs">
                      <span className="font-semibold text-white">Source 1 · {qBadge}</span>
                      <span className="text-[10px] font-bold text-emerald-400">Ready</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-3 mt-3 border-t border-white/10 text-center text-[10px] text-zinc-400">
            Choose a server or playback quality
          </div>
        </div>
      )}

      {/* 2. AUDIO POPOVER */}
      {activeModal === 'audio' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-16 z-50 sm:w-76 max-h-[calc(100%-3.75rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3 text-left"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10 text-xs font-bold text-zinc-300">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveModal('settings')}
                className="p-1 hover:text-white text-zinc-400 cursor-pointer"
                aria-label="Back to settings"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <Languages className="w-4 h-4 text-zinc-400" />
              <span>AUDIO LANGUAGE</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveModal('none')}
              className="sm:hidden p-1 text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Close audio"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isAnime && onChangeAnimeAudio && (
            <div className="mb-3 pb-2.5 border-b border-white/10">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-1 mb-1.5">
                Anime Audio Edition
              </div>
              <div className="space-y-1">
                {(
                  [
                    { mode: 'sub' as const, code: 'JA', label: 'Japanese Original (Sub)' },
                    { mode: 'dub' as const, code: 'EN', label: 'English Dub (Dub)' },
                  ]
                ).map((edition) => {
                  const isActiveEdition = animeAudioMode === edition.mode;
                  const isKnownAvailable =
                    availableAnimeAudioModes.length === 0 || availableAnimeAudioModes.includes(edition.mode);
                  return (
                    <button
                      key={edition.mode}
                      type="button"
                      disabled={!isKnownAvailable && !isActiveEdition}
                      onClick={() => {
                        if (isActiveEdition) {
                          setActiveModal('none');
                          return;
                        }
                        if (videoRef.current && videoRef.current.currentTime > 3) {
                          failoverSeekRef.current = videoRef.current.currentTime;
                        }
                        onChangeAnimeAudio(edition.mode);
                        triggerHud('audio', `Switching to ${edition.label}`);
                        setActiveModal('none');
                      }}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-medium transition-colors ${
                        isActiveEdition
                          ? 'bg-[#24242a] text-white border border-[#F5C400]/40 cursor-pointer'
                          : isKnownAvailable
                          ? 'hover:bg-white/5 text-zinc-200 cursor-pointer'
                          : 'text-zinc-500 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-white/10 text-zinc-200">
                          {edition.code}
                        </span>
                        <span className="truncate">{edition.label}</span>
                      </div>
                      {isActiveEdition ? (
                        <Check className="w-4 h-4 text-[#F5C400] shrink-0" />
                      ) : !isKnownAvailable ? (
                        <span className="text-[10px] text-zinc-500 shrink-0">Unavailable</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(audioTracks.length > 1 || !isAnime) && (
            <>
              {isAnime && audioTracks.length > 1 && (
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-1 mb-1.5">
                  Stream Manifest Tracks
                </div>
              )}
              <div className="space-y-1">
                {audioTracks.map((track) => {
                  const isSelected = track.id === selectedAudioTrackId;
                  return (
                    <button
                      key={`${track.id}-${track.code}`}
                      type="button"
                      onClick={() => {
                        setSelectedAudioTrackId(track.id);
                        if (track.code !== 'und') {
                          preferredAudioCodeRef.current = track.code;
                          hasExplicitAudioChoiceRef.current = true;
                          void updatePreferences({ default_audio_lang: track.code });
                        }
                        if (hlsRef.current && hlsRef.current.audioTracks?.length > 0 && track.id >= 0) {
                          hlsRef.current.audioTrack = track.id;
                        } else {
                          const vAny = videoRef.current as (HTMLVideoElement & { audioTracks?: Array<{ enabled: boolean }> }) | null;
                          if (vAny?.audioTracks && vAny.audioTracks.length > 0) {
                            for (let i = 0; i < vAny.audioTracks.length; i++) {
                              try {
                                vAny.audioTracks[i].enabled = i === track.id;
                              } catch {}
                            }
                          }
                        }
                        triggerHud('audio', `Audio: ${track.displayName}`);
                        setActiveModal('none');
                      }}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#24242a] text-white' : 'hover:bg-white/5 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        {track.code !== 'und' && (
                          <span className="text-[10px] font-mono uppercase text-zinc-400">{track.code}</span>
                        )}
                        <span className="truncate">{track.displayName}</span>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-[#F5C400] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {!isAnime && audioTracks.length <= 1 && (
            <div className="mt-2 pt-2 border-t border-white/10 text-[10px] text-zinc-400">
              Only the default audio track was exposed by this stream source.
            </div>
          )}
        </div>
      )}

      {/* 3. SUBTITLES POPOVER */}
      {activeModal === 'subtitles' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-12 z-50 sm:w-96 max-h-[calc(100%-3.5rem)] flex flex-col bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3 text-left"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10 text-xs font-bold text-zinc-300 shrink-0">
            <div className="flex items-center gap-2">
              <Subtitles className="w-4 h-4 text-zinc-400" />
              <span>SUBTITLES</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-zinc-300 font-medium">
                {combinedSubtitles.length} available
              </span>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="sm:hidden p-1 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close subtitles"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {combinedSubtitles.length > 4 && (
            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={subSearchQuery}
                onChange={(e) => setSubSearchQuery(e.target.value)}
                placeholder="Search language, release, or source..."
                aria-label="Search subtitles"
                className="w-full bg-[#1c1c22] border border-white/10 rounded-xl pl-8 pr-7 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#F5C400]/60 transition-colors"
              />
              {subSearchQuery && (
                <button
                  type="button"
                  onClick={() => setSubSearchQuery('')}
                  aria-label="Clear subtitle search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-white/5 text-xs text-white font-medium transition-colors cursor-pointer mb-1"
          >
            <span>Upload custom subtitle (.vtt / .srt)</span>
            <Upload className="w-4 h-4 text-zinc-400" />
          </button>

          <div className="space-y-1 flex-1 min-h-0 max-h-36 sm:max-h-72 overflow-y-auto no-scrollbar pr-0.5">
            <button
              type="button"
              onClick={() => {
                setActiveSubTrackUrl(null);
                triggerHud('subtitle', 'Subtitles Off');
              }}
              className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                activeSubTrackUrl === null ? 'bg-[#24242a] text-white' : 'hover:bg-white/5 text-zinc-300'
              }`}
            >
              <span>Off</span>
              {activeSubTrackUrl === null && <Check className="w-4 h-4 text-white" />}
            </button>

            {languageGroups.map((group) => {
              const isExpanded = subSearchQuery.trim() ? true : !!expandedLanguages[group.languageCode];
              const hasActiveTrack = group.tracks.some((t) => t.url === activeSubTrackUrl);

              return (
                <div
                  key={group.languageCode}
                  className="rounded-xl overflow-hidden bg-white/[0.03] border border-white/5 mb-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedLanguages((prev) => ({
                        ...prev,
                        [group.languageCode]: !isExpanded,
                      }));
                    }}
                    className={`w-full flex items-center justify-between p-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      hasActiveTrack ? 'bg-[#24242a] text-white' : 'hover:bg-white/5 text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <LanguageFlag
                        code={group.languageCode}
                        name={group.language}
                        className="w-5 h-3.5 shadow-sm rounded-[2px]"
                      />
                      <span className="truncate">{group.language}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-zinc-400 font-mono">
                        {group.tracks.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {hasActiveTrack && (
                        <span className="w-2 h-2 rounded-full bg-[#F5C400] ring-2 ring-[#F5C400]/30" />
                      )}
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-zinc-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-zinc-400" />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="p-1 pl-3 space-y-1 bg-black/30 border-t border-white/5">
                      {group.tracks.map((track, idx) => {
                        const isSelected = activeSubTrackUrl === track.url;
                        const itemLabel =
                          track.source === 'custom' || track.id?.startsWith('custom_')
                            ? track.label || `Custom Subtitle ${idx + 1}`
                            : `${group.language} ${idx + 1}`;

                        return (
                          <button
                            key={track.url}
                            type="button"
                            onClick={() => {
                              setActiveSubTrackUrl(track.url);
                              triggerHud('subtitle', `Subtitles: ${itemLabel}`);
                            }}
                            className={`w-full flex items-center justify-between py-2 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#F5C400]/15 text-[#F5C400] font-semibold border border-[#F5C400]/30'
                                : 'hover:bg-white/5 text-zinc-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <LanguageFlag
                                code={track.languageCode || group.languageCode}
                                name={group.language}
                                className="w-4 h-3 opacity-90 rounded-[2px]"
                              />
                              <span className="truncate">{itemLabel}</span>
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 text-[#F5C400] shrink-0 ml-1.5" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {languageGroups.length === 0 && (
              <div className="py-6 text-center text-xs text-zinc-500">
                {subSearchQuery ? `No subtitles matching "${subSearchQuery}"` : 'No subtitles found for this title.'}
              </div>
            )}
          </div>

          <div className="pt-2 mt-2 border-t border-white/10 grid grid-cols-2 gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveModal('subtitle-style')}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <span>Style</span>
              <Sliders className="w-3.5 h-3.5 text-zinc-400" />
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('subtitle-delay')}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <span>Delay</span>
              <Clock className="w-3.5 h-3.5 text-zinc-400" />
            </button>
          </div>
        </div>
      )}

      {/* 4. SUBTITLE STYLE MENU */}
      {activeModal === 'subtitle-style' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-12 z-50 sm:w-80 max-h-[calc(100%-3.5rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3.5 sm:p-4 text-left"
        >
          <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-white/10 text-xs font-bold text-white">
            <button
              type="button"
              onClick={() => setActiveModal('subtitles')}
              className="p-1 hover:text-white text-zinc-400 cursor-pointer"
              aria-label="Back to subtitles"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <Subtitles className="w-4 h-4 text-zinc-400" />
            <span>SUBTITLE STYLE</span>
          </div>

          <div className="space-y-3.5 text-xs">
            <div>
              <div className="flex justify-between text-zinc-300 font-medium mb-1.5">
                <span>Font Size</span>
                <span className="font-mono text-white">{subFontSize}%</span>
              </div>
              <input
                type="range"
                aria-label="Subtitle font size"
                min="50"
                max="200"
                step="5"
                value={subFontSize}
                onChange={(e) => setSubFontSize(parseInt(e.target.value, 10))}
                className="w-full accent-white bg-white/20 h-1.5 rounded-full cursor-pointer"
              />
            </div>

            <div>
              <div className="text-zinc-300 font-medium mb-2">Text Color</div>
              <div className="flex items-center gap-3">
                {[
                  { name: 'White', hex: '#FFFFFF' },
                  { name: 'Yellow', hex: '#FFFF00' },
                  { name: 'Cyan', hex: '#00E5FF' },
                  { name: 'Green', hex: '#00FF88' },
                ].map((color) => {
                  const isSelected = subTextColor.toLowerCase() === color.hex.toLowerCase();
                  return (
                    <button
                      key={color.hex}
                      type="button"
                      onClick={() => setSubTextColor(color.hex)}
                      className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                        isSelected
                          ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#121215]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: color.hex }}
                      title={color.name}
                      aria-label={`Text color ${color.name}`}
                    />
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-zinc-300 font-medium mb-2">Background</div>
              <div className="flex items-center gap-3">
                {[
                  { name: 'Black', hex: '#000000' },
                  { name: 'White', hex: '#FFFFFF' },
                  { name: 'Transparent', hex: 'transparent' },
                ].map((bg) => {
                  const isSelected = subBgColor === bg.hex;
                  return (
                    <button
                      key={bg.hex}
                      type="button"
                      onClick={() => setSubBgColor(bg.hex)}
                      className={`w-7 h-7 rounded-lg border border-white/20 transition-transform cursor-pointer flex items-center justify-center ${
                        isSelected
                          ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#121215]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: bg.hex === 'transparent' ? 'transparent' : bg.hex }}
                      title={bg.name}
                      aria-label={`Background ${bg.name}`}
                    />
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex justify-between text-zinc-300 font-medium mb-1.5">
                <span>Background Opacity</span>
                <span className="font-mono text-white">{subBgOpacity}%</span>
              </div>
              <input
                type="range"
                aria-label="Subtitle background opacity"
                min="0"
                max="100"
                step="5"
                value={subBgOpacity}
                onChange={(e) => setSubBgOpacity(parseInt(e.target.value, 10))}
                className="w-full accent-white bg-white/20 h-1.5 rounded-full cursor-pointer"
              />
            </div>

            <div>
              <div className="text-zinc-300 font-medium mb-2">Position</div>
              <div className="grid grid-cols-2 gap-2">
                {(['bottom', 'top'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setSubPosition(pos)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold capitalize transition-colors cursor-pointer ${
                      subPosition === pos
                        ? 'bg-[#F5C400] text-black'
                        : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={resetSubtitleStyle}
              className="w-full py-2.5 mt-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
            >
              Reset Style
            </button>
          </div>
        </div>
      )}

      {/* 5. SUBTITLE DELAY MENU */}
      {activeModal === 'subtitle-delay' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-12 z-50 sm:w-80 max-h-[calc(100%-3.5rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3.5 sm:p-4 text-left"
        >
          <div className="flex items-center gap-2 pb-2.5 mb-2 border-b border-white/10 text-xs font-bold text-white">
            <button
              type="button"
              onClick={() => setActiveModal('subtitles')}
              className="p-1 hover:text-white text-zinc-400 cursor-pointer"
              aria-label="Back to subtitles"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <Subtitles className="w-4 h-4 text-zinc-400" />
            <span>SUBTITLE DELAY</span>
          </div>

          <div className="py-4 text-center">
            <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight tabular-nums">
              {subDelay > 0 ? `+${subDelay.toFixed(1)}s` : `${subDelay.toFixed(1)}s`}
            </div>
            <div className="text-xs text-zinc-400 mt-1">
              {subDelay === 0
                ? 'Subtitles are synchronized'
                : subDelay > 0
                ? 'Subtitles show later (+delay)'
                : 'Subtitles show earlier (-delay)'}
            </div>

            <div className="mt-5 px-1">
              <input
                type="range"
                aria-label="Subtitle timing delay in seconds"
                min="-10"
                max="10"
                step="0.1"
                value={subDelay}
                onChange={(e) => setSubDelay(parseFloat(e.target.value))}
                className="w-full accent-white bg-white/20 h-2 rounded-full cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 font-mono font-bold mt-2">
                <span>-10s</span>
                <span>0s</span>
                <span>+10s</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSubDelay(0)}
              className="w-full py-2.5 mt-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
            >
              Reset Delay
            </button>
          </div>
        </div>
      )}

      {/* 6. PLAYER SETTINGS DRAWER */}
      {activeModal === 'settings' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-10 z-50 sm:w-84 max-h-[calc(100%-3.5rem)] sm:max-h-[80%] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3.5 sm:p-4 text-left"
        >
          <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-3" />

          <div className="mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">PLAYER SETTINGS</h3>
            <p className="text-[10px] text-zinc-400 mt-0.5">Customize your playback experience.</p>
          </div>

          <div className="space-y-4 text-xs">
            {/* Category 1: SOURCE */}
            <div>
              <div className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider mb-1.5">SOURCE</div>
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveModal('quality')}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">Quality</span>
                    <QualityBadge quality={streamQuality} variant="card" className="scale-90 origin-left" />
                  </div>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{selectedQuality === 'Auto' ? `Auto (${streamQuality.label})` : selectedQuality}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('audio')}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Audio</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span className="truncate max-w-[120px]">
                      {audioTracks.find((t) => t.id === selectedAudioTrackId)?.displayName || 'Default Audio Track'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('subtitles')}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Subtitles</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{activeSubTrackUrl ? 'On' : 'Off'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Download</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>MP4</span>
                    <Download className="w-3.5 h-3.5" />
                  </div>
                </button>
              </div>
            </div>

            {/* Category 2: MEDIA */}
            <div>
              <div className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider mb-1.5">MEDIA</div>
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={handleAspectRatioCycle}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Aspect Ratio</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span className="capitalize">{aspectRatio}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <div className="p-2 rounded-xl bg-white/5 flex flex-col gap-1.5">
                  <div className="flex justify-between items-center text-zinc-300">
                    <span className="font-semibold text-white">Brightness</span>
                    <span className="font-mono">{brightness}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Video brightness"
                    min="50"
                    max="150"
                    step="5"
                    value={brightness}
                    onChange={(e) => setBrightness(parseInt(e.target.value, 10))}
                    className="w-full accent-white bg-white/20 h-1.5 rounded-full cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsMirrored((prev) => !prev);
                    triggerHud('mirror', `Mirror: ${!isMirrored ? 'On' : 'Off'}`);
                  }}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Mirror</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{isMirrored ? 'On' : 'Off'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={togglePiP}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Picture-in-Picture</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{isPiP ? 'On' : 'Off'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>
              </div>
            </div>

            {/* Category 3: PLAYBACK */}
            <div>
              <div className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider mb-1.5">PLAYBACK</div>
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveModal('speed')}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Playback Speed</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{playbackSpeed}x</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('volume-boost')}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Volume Boost</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{volumeBoost}%</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsLoop((prev) => !prev);
                    triggerHud('loop', `Loop: ${!isLoop ? 'On' : 'Off'}`);
                  }}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-white">Loop</span>
                  <div className="flex items-center gap-1 text-zinc-400">
                    <span>{isLoop ? 'On' : 'Off'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={autoplayNext}
                  onClick={() => {
                    const nextVal = !autoplayNext;
                    setAutoplayNext(nextVal);
                    void updatePreferences({ autoplay_next: nextVal });
                    saveUserPlayerSettings({ autoplayNextEpisode: nextVal });
                    triggerHud('autoplay', `Autoplay Next Episode: ${nextVal ? 'On' : 'Off'}`);
                  }}
                  className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-zinc-200 transition-colors cursor-pointer"
                >
                  <div className="text-left pr-2">
                    <div className="font-semibold text-white">Autoplay Next Episode</div>
                    <div className="text-[10px] text-zinc-400">
                      {isMovie ? 'Applies to TV series episodes' : 'Play next episode automatically'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[11px] font-bold ${autoplayNext ? 'text-[#F5C400]' : 'text-zinc-400'}`}>
                      {autoplayNext ? 'On' : 'Off'}
                    </span>
                    <span
                      className={`w-8 h-4.5 rounded-full relative transition-colors ${
                        autoplayNext ? 'bg-[#F5C400]' : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                          autoplayNext ? 'translate-x-3.5' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('none')}
            className="w-full py-2.5 mt-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* 7. VIDEO QUALITY SUBMENU */}
      {activeModal === 'quality' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-10 z-50 sm:w-80 max-h-[calc(100%-3.5rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3.5 sm:p-4 text-left"
        >
          <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-3" />

          <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-white/10 text-xs font-bold text-white">
            <button
              type="button"
              onClick={() => setActiveModal('settings')}
              className="p-1 hover:text-white text-zinc-400 cursor-pointer"
              aria-label="Back to settings"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>VIDEO QUALITY</span>
          </div>

          <div className="p-3 mb-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
            <div>
              <div className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider">Stream Quality</div>
              <div className="text-xs font-black text-white mt-0.5">{streamQuality.fullLabel}</div>
              <div className="text-[10px] text-zinc-400 mt-0.5 font-mono">
                {streamResolution ? `${streamResolution.width} × ${streamResolution.height}` : streamQuality.resolution}
              </div>
            </div>
            <QualityBadge quality={streamQuality} variant="card" />
          </div>

          <div className="space-y-1">
            {availableQualities.map((q) => {
              const isSelected = selectedQuality === q;
              return (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    handleQualityChange(q);
                    setActiveModal('settings');
                  }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#24242a] text-white' : 'hover:bg-white/5 text-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span>{q}</span>
                    {q === 'Auto' && <span className="text-[10px] text-zinc-400">({streamQuality.label})</span>}
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-white" />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('none')}
            className="w-full py-2.5 mt-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* 8. PLAYBACK SPEED SUBMENU */}
      {activeModal === 'speed' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-10 z-50 sm:w-80 max-h-[calc(100%-3.5rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3.5 sm:p-4 text-left"
        >
          <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-3" />

          <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-white/10 text-xs font-bold text-white">
            <button
              type="button"
              onClick={() => setActiveModal('settings')}
              className="p-1 hover:text-white text-zinc-400 cursor-pointer"
              aria-label="Back to settings"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>PLAYBACK SPEED</span>
          </div>

          <div className="space-y-1">
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => {
              const isSelected = playbackSpeed === spd;
              return (
                <button
                  key={spd}
                  type="button"
                  onClick={() => {
                    handleSpeedChange(spd);
                    setActiveModal('settings');
                  }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#24242a] text-white' : 'hover:bg-white/5 text-zinc-300'
                  }`}
                >
                  <span>{spd === 1 ? 'Normal (1x)' : `${spd}x`}</span>
                  {isSelected && <Check className="w-4 h-4 text-white" />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('none')}
            className="w-full py-2.5 mt-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* 9. VOLUME BOOST SUBMENU */}
      {activeModal === 'volume-boost' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-12 sm:bottom-16 inset-x-2.5 sm:inset-x-auto sm:right-10 z-50 sm:w-80 max-h-[calc(100%-3.5rem)] overflow-y-auto no-scrollbar bg-[#121215]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl p-3.5 sm:p-4 text-left"
        >
          <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-3" />

          <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-white/10 text-xs font-bold text-white">
            <button
              type="button"
              onClick={() => setActiveModal('settings')}
              className="p-1 hover:text-white text-zinc-400 cursor-pointer"
              aria-label="Back to settings"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span>VOLUME BOOST</span>
          </div>

          <div className="space-y-1">
            {[100, 125, 150, 200].map((b) => {
              const isSelected = volumeBoost === b;
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => {
                    applyVolumeBoost(b);
                    setActiveModal('settings');
                  }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#24242a] text-white' : 'hover:bg-white/5 text-zinc-300'
                  }`}
                >
                  <span>{b === 100 ? '100% (Default)' : `${b}% Boost`}</span>
                  {isSelected && <Check className="w-4 h-4 text-white" />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('none')}
            className="w-full py-2.5 mt-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* Center Play / Pause Button on the Player */}
      {!isLoading && !loadError && activeModal === 'none' && (!isPlaying || (isTouchMode && showControls)) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-14 h-14 sm:w-20 sm:h-20 rounded-full flex items-center justify-center backdrop-blur-md shadow-2xl transition-all hover:scale-110 active:scale-95 cursor-pointer ${
            !isPlaying
              ? 'bg-black/75 hover:bg-black/90 border-2 border-[#F5C400] text-white ring-4 ring-[#F5C400]/20'
              : 'bg-black/60 hover:bg-black/80 border border-white/25 text-white'
          }`}
          aria-label={isPlaying ? 'Pause Video' : 'Play Video'}
        >
          {isPlaying ? (
            <Pause className="w-6 h-6 sm:w-9 sm:h-9 fill-white text-white" />
          ) : (
            <Play className="w-7 h-7 sm:w-10 sm:h-10 fill-[#F5C400] text-[#F5C400] ml-1" />
          )}
        </button>
      )}

      {/* =========================================================================
          BOTTOM CONTROLS BAR: Now Playing + Scrubber + Control Row
         ========================================================================= */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute bottom-0 inset-x-0 z-30 px-2 pb-2 pt-6 sm:p-6 bg-gradient-to-t from-black/95 via-black/70 to-transparent transition-opacity duration-300 flex flex-col justify-end ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* "Now Playing" Metadata (shown on sm+ desktop/tablet; mobile shows compact title at top) */}
        <div className="hidden sm:flex flex-col gap-1 max-w-lg pointer-events-none mb-3">
          <div className="text-xs font-semibold tracking-wide text-zinc-400">Now Playing</div>

          <h2 className="text-xl font-black text-white truncate drop-shadow-md tracking-tight leading-tight">
            {title}
          </h2>

          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300 flex-wrap">
            <span>
              {isMovie
                ? 'Movie'
                : `Season ${currentSeason} · Episode ${currentEpisode}${episodeTitle ? ` — ${episodeTitle}` : ''}`}
            </span>
            {displayGenres.slice(0, 2).map((genre, idx) => (
              <React.Fragment key={idx}>
                <span aria-hidden="true" className="text-zinc-500">
                  ·
                </span>
                <span>{genre}</span>
              </React.Fragment>
            ))}
            {releaseYear && (
              <>
                <span aria-hidden="true" className="text-zinc-500">
                  ·
                </span>
                <span className="tabular-nums">{releaseYear}</span>
              </>
            )}
          </div>
        </div>

        {/* Scrubber Bar with Mouse + Mobile Touch Drag Support */}
        <div className="w-full flex items-center gap-1.5 sm:gap-3 mb-1 sm:mb-3">
          <span className="text-[10px] sm:text-[11px] font-mono text-zinc-300 sm:text-zinc-400 select-none shrink-0 w-8 sm:w-10 text-left tabular-nums">
            {formatTimeSeconds(currentTime)}
          </span>

          <div
            ref={scrubberRef}
            onMouseDown={handleScrubberMouseDown}
            onMouseMove={handleScrubberMouseMove}
            onMouseLeave={() => setHoverPosition(null)}
            onTouchStart={handleScrubberTouchStart}
            onTouchMove={handleScrubberTouchMove}
            onTouchEnd={handleScrubberTouchEnd}
            onTouchCancel={handleScrubberTouchEnd}
            className="relative flex-1 py-3 -my-3 cursor-pointer flex items-center group/bar touch-none"
          >
            <div className="relative w-full h-1 sm:h-1 group-hover/bar:h-1.5 rounded-full bg-white/25 transition-all flex items-center">
              <div
                className="absolute left-0 top-0 bottom-0 bg-white/30 rounded-full transition-all"
                style={{ width: `${duration ? (bufferedTime / duration) * 100 : 0}%` }}
              />

              <div
                className="absolute left-0 top-0 bottom-0 bg-[#F5C400] sm:bg-white rounded-full flex items-center justify-end"
                style={{ width: `${progressPercent}%` }}
              >
                <div className="w-3 h-3 bg-[#F5C400] sm:bg-white rounded-full shadow-lg -mr-1.5 scale-100 sm:scale-0 sm:group-hover/bar:scale-100 transition-transform" />
              </div>

              {hoverPosition !== null && hoverTime !== null && (
                <div
                  className="absolute -top-7 -translate-x-1/2 px-2 py-0.5 bg-black/90 text-white text-[10px] font-mono font-bold rounded border border-white/20 pointer-events-none shadow-md"
                  style={{ left: `${hoverPosition * 100}%` }}
                >
                  {formatTimeSeconds(hoverTime)}
                </div>
              )}
            </div>
          </div>

          <span className="text-[10px] sm:text-[11px] font-mono text-zinc-300 sm:text-zinc-400 select-none shrink-0 w-9 sm:w-12 text-right tabular-nums">
            {formatTimeSeconds(duration)}
          </span>
        </div>

        {/* Bottom Row Controls */}
        <div className="w-full flex items-center justify-between gap-0.5 sm:gap-1 min-w-0">
          {/* Left Controls */}
          <div className="flex items-center gap-0.5 sm:gap-3.5 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              className="min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg text-white hover:text-zinc-200 active:bg-white/15 transition-all active:scale-90 cursor-pointer"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 sm:w-6 sm:h-6 fill-white" />
              ) : (
                <Play className="w-4 h-4 sm:w-6 sm:h-6 fill-white ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSkip(-15)}
              className="min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg text-white hover:text-zinc-200 active:bg-white/15 transition-all active:scale-90 cursor-pointer"
              title="Skip backward 15s"
              aria-label="Rewind 15 seconds"
            >
              <RotateCcw15Icon className="w-4 h-4 sm:w-6 sm:h-6" />
            </button>

            <button
              type="button"
              onClick={() => handleSkip(15)}
              className="min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg text-white hover:text-zinc-200 active:bg-white/15 transition-all active:scale-90 cursor-pointer"
              title="Skip forward 15s"
              aria-label="Fast forward 15 seconds"
            >
              <RotateCw15Icon className="w-4 h-4 sm:w-6 sm:h-6" />
            </button>

            {/* Volume with Desktop Hover Reveal */}
            <div className="flex items-center group/vol gap-1 sm:gap-2">
              <button
                type="button"
                onClick={toggleMute}
                className="min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg text-white hover:text-zinc-200 active:bg-white/15 transition-colors cursor-pointer"
                title={isMuted ? 'Unmute' : 'Mute'}
                aria-label="Volume"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 sm:w-6 sm:h-6" />
                ) : volume < 0.5 ? (
                  <Volume1 className="w-4 h-4 sm:w-6 sm:h-6" />
                ) : (
                  <Volume2 className="w-4 h-4 sm:w-6 sm:h-6" />
                )}
              </button>

              <div className="hidden sm:flex w-0 group-hover/vol:w-20 overflow-hidden transition-all duration-200 items-center">
                <input
                  type="range"
                  aria-label="Volume slider"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  className="w-20 accent-white h-1 bg-white/30 rounded-full cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Right Controls: Audio Language, Subtitles, Settings, Fullscreen */}
          <div className="flex items-center gap-0.5 sm:gap-2.5 shrink-0">
            {(isAnime || audioTracks.length > 1) && (
              <button
                type="button"
                onClick={() => setActiveModal((curr) => (curr === 'audio' ? 'none' : 'audio'))}
                className={`h-8 sm:h-[38px] px-1.5 sm:px-2 flex items-center justify-center gap-1 rounded-lg transition-colors cursor-pointer active:bg-white/15 ${
                  activeModal === 'audio' ? 'bg-white/20 text-white' : 'text-zinc-200 hover:text-white'
                }`}
                title="Audio Language"
                aria-label="Audio Language"
              >
                <Languages className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#F5C400]">
                  {isAnime && animeAudioMode
                    ? animeAudioMode === 'dub'
                      ? 'DUB'
                      : 'SUB'
                    : (audioTracks.find((t) => t.id === selectedAudioTrackId)?.code || '').toUpperCase() || 'AUD'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveModal((curr) => (curr === 'subtitles' ? 'none' : 'subtitles'))}
              className={`min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg transition-colors cursor-pointer active:bg-white/15 ${
                activeModal === 'subtitles' || activeSubTrackUrl
                  ? 'text-white'
                  : 'text-zinc-300 sm:text-zinc-400 hover:text-white'
              }`}
              title="Subtitles"
              aria-label="Subtitles"
            >
              <Subtitles className="w-4 h-4 sm:w-6 sm:h-6" />
            </button>

            <button
              type="button"
              onClick={() => setActiveModal((curr) => (curr === 'settings' ? 'none' : 'settings'))}
              className={`min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg transition-colors cursor-pointer active:bg-white/15 ${
                activeModal === 'settings' ? 'bg-white/20 text-white' : 'text-zinc-300 hover:text-white'
              }`}
              title="Player Settings"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4 sm:w-6 sm:h-6" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="min-w-[32px] min-h-[32px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center text-zinc-300 hover:text-white active:bg-white/15 transition-colors cursor-pointer rounded-lg"
              title={isFullscreen ? 'Exit full screen (f)' : 'Full screen (f)'}
              aria-label="Fullscreen"
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4 sm:w-6 sm:h-6" />
              ) : (
                <Maximize className="w-4 h-4 sm:w-6 sm:h-6" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
