import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tv,
  Zap,
} from 'lucide-react';
import type {
  DirectProviderResult,
  EmbedServerConfig,
  EpisodeSkipTimings,
  SubtitleTrack,
  WatchPartySyncCommand,
} from '../types/stream';
import type { MediaSummary, VideoSourceRecord } from '../utils/media';
import { resolveImageUrl } from '../utils/media';
import { fetchDirectStreams, formatQualityBadge } from '../services/directStreamClient';
import { searchSubtitles } from '../services/subtitles';
import { getEpisodeSkipTimings } from '../services/introSkip';
import {
  ANIME_DIRECT_PROVIDER_OPTIONS,
  DEFAULT_SERVERS,
  DIRECT_PROVIDER_OPTIONS,
  getDefaultServerPreferences,
  isAllowedEmbedUrl,
  resolveEmbedUrl,
} from '../services/embedServers';
import {
  resolveAdjacentEpisodes,
  type SimpleEpisodeRef,
  type SimpleSeasonRef,
} from '../utils/streamUtils';
import { getUserPlayerSettings, saveUserPlayerSettings } from '../services/playerSettings';
import { DirectVideoPlayer } from './DirectVideoPlayer';
import { PlayerLoadingSpinner } from './PlayerLoadingSpinner';

export type PlayerMode = 'direct' | 'web';

const HLS_CLUSTERS = [
  { id: 'cinejoy', name: 'Aether Cluster', desc: 'Fastest Primary Streams (4K/1080p)' },
  { id: 'cinesrc', name: 'Vortex Cluster', desc: 'High-Speed Direct Streams' },
  { id: 'vidrock', name: 'Krypton Cluster', desc: 'HD Adaptive HLS Nodes' },
  { id: 'vidup', name: 'Cobalt Cluster', desc: 'Multi-Audio Adaptive Mirrors' },
  { id: 'hexa', name: 'Helios Cluster', desc: 'High-Availability Fallback' },
  { id: 'boxmovie', name: 'Vertex Cluster', desc: 'Reliable Edge CDN' },
];

const ANIME_HLS_CLUSTERS = [
  { id: 'solari', name: 'Solari Cluster', desc: 'Direct Anime HLS (Sub & Dub)' },
  { id: 'kaizen', name: 'Kaizen Cluster', desc: 'Multi-Mirror Anime Streams' },
  { id: 'zyra', name: 'Zyra Cluster', desc: 'Fast Alternative Anime Nodes' },
];

export interface StreamingPlayerProps {
  media: MediaSummary & {
    genres?: { id: number; name: string }[];
    seasons?: SimpleSeasonRef[];
  };
  mediaType: 'movie' | 'tv';
  currentSeason: number;
  currentEpisode: number;
  episodes: SimpleEpisodeRef[];
  currentEpisodeTitle?: string;
  adminAuthorizedSources?: VideoSourceRecord[];
  embedServers?: EmbedServerConfig[];
  playerMode: PlayerMode;
  onPlayerModeChange: (mode: PlayerMode) => void;
  webServer: string;
  onWebServerChange: (serverId: string) => void;
  activeCluster: string;
  onActiveClusterChange: (clusterId: string) => void;
  onEpisodeSelect: (season: number, episode: number) => void;
  onProgressUpdate: (currentTime: number, duration: number) => void;
  isTheaterMode: boolean;
  onToggleTheater?: () => void;
  isLightsDimmed: boolean;
  onToggleLights: () => void;
  onPlaybackSync?: (isPlaying: boolean, position: number) => void;
  externalSyncCommand?: WatchPartySyncCommand | null;
  onStreamQualityDetected?: (label: string) => void;
}

function mapSourceRecordToDirectResult(records: VideoSourceRecord[], prefixLabel: string): DirectProviderResult[] {
  if (!records.length) return [];
  const subs: DirectProviderResult['subtitles'] = [];
  const streams = records.map((r) => {
    for (const s of r.subtitles || []) {
      subs.push({ label: s.label, url: s.url, language: s.lang, type: s.format });
    }
    return {
      quality: r.available_quality || '1080p',
      type: r.stream_type,
      url: r.stream_url,
      playUrl: r.stream_url,
      directUrl: r.stream_url,
      server: r.provider_name || prefixLabel,
    };
  });
  return [
    {
      provider: 'admin_source',
      providerName: records[0].provider_name || prefixLabel,
      streams,
      subtitles: subs,
    },
  ];
}

export const StreamingPlayer: React.FC<StreamingPlayerProps> = ({
  media,
  mediaType,
  currentSeason,
  currentEpisode,
  episodes,
  currentEpisodeTitle,
  adminAuthorizedSources = [],
  embedServers: propEmbedServers,
  playerMode,
  onPlayerModeChange,
  webServer,
  onWebServerChange,
  activeCluster,
  onActiveClusterChange,
  onEpisodeSelect,
  onProgressUpdate,
  isTheaterMode,
  onToggleTheater,
  isLightsDimmed,
  onToggleLights,
  onPlaybackSync,
  externalSyncCommand,
  onStreamQualityDetected,
}) => {
  const isMovie = mediaType === 'movie';
  const isAnime = Boolean(
    media.is_anime || (media.genre_ids?.includes(16) && media.original_language === 'ja')
  );

  const [directResults, setDirectResults] = useState<DirectProviderResult[]>([]);
  const [loadingDirect, setLoadingDirect] = useState(true);
  const [directFailed, setDirectFailed] = useState(false);
  const [isScanningAlternative, setIsScanningAlternative] = useState(false);
  const [streamReloadTick, setStreamReloadTick] = useState(0);
  const [iframeReloadKey, setIframeReloadKey] = useState(0);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [skipTimings, setSkipTimings] = useState<EpisodeSkipTimings | null>(null);
  const [ambientGlow, setAmbientGlow] = useState(true);
  const [animeAudioPref, setAnimeAudioPref] = useState<'sub' | 'dub'>(() => {
    const saved = getUserPlayerSettings().animeAudioPreference;
    return saved === 'dub' ? 'dub' : 'sub';
  });

  const defaultPrefs = useMemo(() => getDefaultServerPreferences(), []);

  // Load 2-phase progressive direct streams
  useEffect(() => {
    if (playerMode !== 'direct') {
      setLoadingDirect(false);
      setIsScanningAlternative(false);
      return;
    }

    let isMounted = true;
    const adminDirect = mapSourceRecordToDirectResult(adminAuthorizedSources, 'Authorized Source');
    const primaryCluster =
      activeCluster === 'all'
        ? isAnime
          ? defaultPrefs.animeDirectProvider || 'solari'
          : isMovie
          ? defaultPrefs.movieDirectProvider || 'cinejoy'
          : defaultPrefs.tvDirectProvider || 'cinejoy'
        : activeCluster;

    const releaseYearRaw = media.release_date ? parseInt(media.release_date.slice(0, 4), 10) : undefined;
    const releaseYear = Number.isFinite(releaseYearRaw) && (releaseYearRaw as number) > 1900 ? releaseYearRaw : undefined;
    const targetMediaType = isAnime ? 'anime' : mediaType;

    async function runProgressiveFetch() {
      setLoadingDirect(true);
      setDirectFailed(false);
      setIsScanningAlternative(true);
      if (adminDirect.length > 0) {
        setDirectResults(adminDirect);
      }

      try {
        const primaryResults = await fetchDirectStreams({
          tmdbId: media.id,
          mediaType: targetMediaType,
          year: releaseYear,
          title: media.title,
          audioType: isAnime ? animeAudioPref : undefined,
          season: isMovie ? undefined : currentSeason,
          episode: isMovie ? undefined : currentEpisode,
          provider: primaryCluster,
          single: activeCluster !== 'all',
        });

        if (!isMounted) return;

        if (primaryResults.length > 0) {
          const combined = [...adminDirect, ...primaryResults];
          setDirectResults(combined);
          const firstSt = combined[0]?.streams?.[0];
          if (firstSt && onStreamQualityDetected) {
            onStreamQualityDetected(formatQualityBadge(firstSt.quality, firstSt.type));
          }
          setLoadingDirect(false);

          fetchDirectStreams({
            tmdbId: media.id,
            mediaType: targetMediaType,
            year: releaseYear,
            title: media.title,
            audioType: isAnime ? animeAudioPref : undefined,
            season: isMovie ? undefined : currentSeason,
            episode: isMovie ? undefined : currentEpisode,
            exclude: [primaryCluster],
          })
            .then((remaining) => {
              if (!isMounted || !remaining.length) return;
              setDirectResults((prev) => {
                const seen = new Set(prev.map((p) => p.provider));
                const extras = remaining.filter((r) => !seen.has(r.provider));
                return extras.length > 0 ? [...prev, ...extras] : prev;
              });
            })
            .catch(() => {})
            .finally(() => {
              if (isMounted) setIsScanningAlternative(false);
            });
          return;
        }

        const remaining = await fetchDirectStreams({
          tmdbId: media.id,
          mediaType: targetMediaType,
          year: releaseYear,
          title: media.title,
          audioType: isAnime ? animeAudioPref : undefined,
          season: isMovie ? undefined : currentSeason,
          episode: isMovie ? undefined : currentEpisode,
          exclude: activeCluster !== 'all' ? [primaryCluster] : undefined,
        });

        if (!isMounted) return;
        const combined = [...adminDirect, ...remaining];
        setDirectResults(combined);
        if (combined.length === 0) {
          setDirectFailed(true);
        } else {
          const firstSt = combined[0]?.streams?.[0];
          if (firstSt && onStreamQualityDetected) {
            onStreamQualityDetected(formatQualityBadge(firstSt.quality, firstSt.type));
          }
        }
        setLoadingDirect(false);
        setIsScanningAlternative(false);
      } catch {
        if (isMounted) {
          if (adminDirect.length > 0) {
            setDirectResults(adminDirect);
            setDirectFailed(false);
          } else {
            setDirectFailed(true);
          }
          setLoadingDirect(false);
          setIsScanningAlternative(false);
        }
      }
    }

    void runProgressiveFetch();
    return () => {
      isMounted = false;
    };
  }, [
    playerMode,
    adminAuthorizedSources,
    media.id,
    media.title,
    media.release_date,
    mediaType,
    isMovie,
    isAnime,
    currentSeason,
    currentEpisode,
    activeCluster,
    animeAudioPref,
    streamReloadTick,
    defaultPrefs,
  ]);

  // Load multi-provider subtitles
  useEffect(() => {
    let isMounted = true;

    async function loadSubs() {
      const results = await searchSubtitles({
        mediaType,
        tmdbId: media.id,
        imdbId: media.imdb_id,
        season: isMovie ? undefined : currentSeason,
        episode: isMovie ? undefined : currentEpisode,
      });
      if (isMounted) {
        setSubtitles(results);
      }
    }

    void loadSubs();
    return () => {
      isMounted = false;
    };
  }, [media.id, media.imdb_id, mediaType, isMovie, currentSeason, currentEpisode]);

  // Load AniSkip OP/Recap/Credits timings if available
  useEffect(() => {
    let isMounted = true;
    setSkipTimings(null);
    if (isMovie || !isAnime) return;
    getEpisodeSkipTimings({
      mediaType: 'anime',
      tmdbId: media.id,
      season: currentSeason,
      episode: currentEpisode,
    }).then((t) => {
      if (isMounted) setSkipTimings(t);
    });
    return () => {
      isMounted = false;
    };
  }, [media.id, isMovie, isAnime, currentSeason, currentEpisode]);

  const adjacent = useMemo(
    () =>
      resolveAdjacentEpisodes({
        isMovie,
        currentSeason,
        currentEpisode,
        seasonsList: media.seasons,
        loadedSeasonsMap: episodes.length > 0 ? { [currentSeason]: episodes } : undefined,
      }),
    [isMovie, currentSeason, currentEpisode, media.seasons, episodes]
  );

  const configuredEmbedServers = useMemo(() => {
    if (propEmbedServers !== undefined) {
      return propEmbedServers.filter((s) => s.type === 'embed' && s.enabled);
    }
    return DEFAULT_SERVERS.filter((s) => s.type === 'embed' && s.enabled);
  }, [propEmbedServers]);

  const activeEmbedServer = useMemo(
    () =>
      configuredEmbedServers.find((s) => s.id === webServer || s.id.includes(webServer)) ||
      configuredEmbedServers[0] ||
      null,
    [configuredEmbedServers, webServer]
  );

  const extraEmbedHosts = useMemo(() => {
    const hosts: string[] = [];
    for (const srv of configuredEmbedServers) {
      for (const tmpl of [srv.movieUrlTemplate, srv.tvUrlTemplate]) {
        if (!tmpl) continue;
        try {
          const sample = resolveEmbedUrl(tmpl, { id: 550, season: 1, episode: 1 });
          const parsed = new URL(sample);
          if (parsed.protocol === 'https:' && parsed.hostname) {
            hosts.push(parsed.hostname.toLowerCase());
          }
        } catch {
          // ignore invalid template
        }
      }
    }
    return Array.from(new Set(hosts));
  }, [configuredEmbedServers]);

  const resolvedSafeEmbedUrl = useMemo(() => {
    if (playerMode !== 'web' || !activeEmbedServer) return null;
    const template = isMovie ? activeEmbedServer.movieUrlTemplate : activeEmbedServer.tvUrlTemplate;
    if (!template) return null;
    const candidate = resolveEmbedUrl(template, {
      id: media.id,
      season: currentSeason,
      episode: currentEpisode,
    });
    return isAllowedEmbedUrl(candidate, extraEmbedHosts) ? candidate : null;
  }, [playerMode, activeEmbedServer, extraEmbedHosts, isMovie, media.id, currentSeason, currentEpisode]);

  const availableAnimeAudioModes = useMemo(() => {
    const set = new Set<'sub' | 'dub'>();
    for (const pr of directResults) {
      if (Array.isArray(pr.availableAudio)) {
        for (const mode of pr.availableAudio) set.add(mode);
      }
      if (pr.audioType) set.add(pr.audioType);
    }
    return Array.from(set);
  }, [directResults]);

  const handleChangeAnimeAudio = (pref: 'sub' | 'dub') => {
    if (pref === animeAudioPref) return;
    setAnimeAudioPref(pref);
    saveUserPlayerSettings({ animeAudioPreference: pref });
  };

  const backdropSrc = resolveImageUrl(media.backdrop_path || media.poster_path, media.id, 'backdrop', 'w780');
  const storageKey = isMovie ? `movie_${media.id}` : `tv_${media.id}_s${currentSeason}_e${currentEpisode}`;
  const showDirectPlayerStage =
    playerMode === 'direct' && (directResults.length > 0 || (loadingDirect && !directFailed));
  const activeClusterList = isAnime ? ANIME_DIRECT_PROVIDER_OPTIONS : DIRECT_PROVIDER_OPTIONS;
  const activeClusterDisplayName = useMemo(() => {
    if (activeCluster === 'all') return 'Auto-Route (Fastest)';
    const matchedOption = activeClusterList.find((c) => c.id === activeCluster);
    if (matchedOption) return matchedOption.name.replace(' (Default)', '') + ' Cluster';
    const fallbackCluster = (isAnime ? ANIME_HLS_CLUSTERS : HLS_CLUSTERS).find((c) => c.id === activeCluster);
    return fallbackCluster?.name || activeCluster;
  }, [activeCluster, activeClusterList, isAnime]);

  return (
    <div className="relative w-full">
      {/* Cinematic Ambient Atmosphere Glow */}
      {ambientGlow && !isLightsDimmed && (
        <div
          className="absolute inset-0 md:-inset-6 rounded-3xl opacity-25 sm:opacity-40 blur-2xl sm:blur-3xl pointer-events-none transition-opacity duration-700 z-0 overflow-hidden"
          aria-hidden="true"
        >
          <img
            src={backdropSrc}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover filter brightness-75 contrast-125 scale-110"
          />
        </div>
      )}

      <div className="relative z-10 w-full rounded-xl sm:rounded-2xl overflow-hidden bg-[#0a0a0d] border border-[#3A3A40] shadow-2xl transition-all duration-300 ring-1 ring-white/5">
        <div className="relative w-full aspect-video bg-black flex items-center justify-center overflow-hidden">
          {playerMode === 'web' ? (
            /* Third-Party Web Embed Player View */
            <div className="w-full h-full flex flex-col bg-black relative group">
              <div className="flex-1 w-full h-full relative">
                {resolvedSafeEmbedUrl ? (
                  <>
                    <iframe
                      key={`${resolvedSafeEmbedUrl}_${iframeReloadKey}`}
                      src={resolvedSafeEmbedUrl}
                      title={`${media.title} Embed Player`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full border-0 bg-black"
                      allowFullScreen
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    />
                    <button
                      type="button"
                      onClick={() => setIframeReloadKey((k) => k + 1)}
                      className="absolute top-3 right-3 z-10 p-2 rounded-lg bg-black/75 hover:bg-black/95 text-slate-300 hover:text-white border border-white/15 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                      title="Reload embed player"
                      aria-label="Reload embed player"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-zinc-400">
                    <ShieldCheck className="w-8 h-8 text-[#F5C400] mb-2" />
                    <p className="text-sm font-bold text-white">Embed mirror unavailable for this title.</p>
                    <p className="text-xs mt-1">
                      Switch back to Direct Stream or choose another Embed Server from the bar above.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : showDirectPlayerStage ? (
            directResults.length > 0 ? (
              <DirectVideoPlayer
                mediaId={media.id}
                tmdbId={media.id}
                title={media.title}
                episodeTitle={currentEpisodeTitle}
                isMovie={isMovie}
                isAnime={isAnime}
                animeAudioMode={animeAudioPref}
                availableAnimeAudioModes={availableAnimeAudioModes}
                onChangeAnimeAudio={handleChangeAnimeAudio}
                genres={media.genres?.map((g) => g.name)}
                releaseYear={media.release_date?.slice(0, 4)}
                currentSeason={currentSeason}
                currentEpisode={currentEpisode}
                providerResults={directResults}
                isFetchingStreams={isScanningAlternative}
                availableSubtitles={subtitles}
                skipTimings={skipTimings}
                nextEpisodeTarget={adjacent.next}
                hasNextEpisode={adjacent.hasNext}
                hasPrevEpisode={Boolean(adjacent.prev)}
                onNextEpisode={() => {
                  if (adjacent.next) onEpisodeSelect(adjacent.next.season, adjacent.next.episode);
                }}
                onPrevEpisode={() => {
                  if (adjacent.prev) onEpisodeSelect(adjacent.prev.season, adjacent.prev.episode);
                }}
                storageKey={storageKey}
                onProgressUpdate={(pos, dur) => onProgressUpdate(pos, dur)}
                onRefreshStreams={() => setStreamReloadTick((t) => t + 1)}
                isTheaterMode={isTheaterMode}
                onToggleTheater={onToggleTheater}
                isLightsDimmed={isLightsDimmed}
                onToggleLights={onToggleLights}
                backdropPath={backdropSrc}
                onResolvedQualityChange={onStreamQualityDetected}
                onPlaybackSync={onPlaybackSync}
                externalSyncCommand={externalSyncCommand}
              />
            ) : (
              <PlayerLoadingSpinner
                title="Connecting Direct Stream"
                serverName={activeClusterDisplayName}
              />
            )
          ) : (
            /* Direct HLS Stream Unavailable / Cluster Failover State */
            <div className="flex flex-col items-center justify-start sm:justify-center p-3.5 sm:p-8 text-center max-w-xl bg-gradient-to-b from-[#121215] to-[#0a0a0d] w-full h-full relative overflow-y-auto no-scrollbar">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-2 sm:mb-3 text-[#F5C400] shrink-0">
                <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6 text-[#F5C400]" />
              </div>

              <h3 className="text-xs sm:text-lg font-black text-white mb-1 uppercase tracking-wider">
                Direct Stream Unavailable Right Now
              </h3>
              <p className="text-[11px] sm:text-xs text-[#A6A6AC] mb-3 sm:mb-5 max-w-md leading-relaxed">
                No working stream responded on the selected server. Select another server cluster below or sweep all available providers:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full mb-4">
                {(isAnime ? ANIME_HLS_CLUSTERS : HLS_CLUSTERS).map((cluster) => {
                  const isActive = activeCluster === cluster.id;
                  return (
                    <button
                      key={cluster.id}
                      type="button"
                      disabled={isScanningAlternative}
                      onClick={() => {
                        onActiveClusterChange(cluster.id);
                        setStreamReloadTick((t) => t + 1);
                      }}
                      className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#25252d] border-[#F5C400] text-white shadow-md'
                          : 'bg-[#15151a] border-[#2e2e34] hover:bg-[#202026] text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Zap className="w-3 h-3 text-[#F5C400]" />
                          <span className="text-xs font-bold text-white">{cluster.name}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5 truncate">{cluster.desc}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onActiveClusterChange('all');
                    setStreamReloadTick((t) => t + 1);
                  }}
                  disabled={isScanningAlternative}
                  className="px-5 py-2.5 rounded-xl bg-[#2b2b32] hover:bg-[#383842] text-white border border-[#3A3A40] font-bold text-xs transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningAlternative ? 'animate-spin text-[#F5C400]' : ''}`} />
                  <span>{isScanningAlternative ? 'Scanning Servers...' : 'Sweep All Direct Servers'}</span>
                </button>
                {configuredEmbedServers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onPlayerModeChange('web');
                      onWebServerChange(configuredEmbedServers[0].id);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#15151a] hover:bg-[#202026] text-white border border-[#3A3A40] font-bold text-xs transition-colors cursor-pointer flex items-center gap-2"
                  >
                    <Tv className="w-3.5 h-3.5 text-[#F5C400]" />
                    <span>Switch to Mirror Embed</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sub-bar matching TStream */}
        <div className="px-3 sm:px-4 py-2 sm:py-2.5 bg-[#121215] border-t border-[#3A3A40]/60 flex items-center justify-between text-[11px] text-[#A6A6AC] flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                playerMode === 'direct' ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="font-bold text-white truncate">
              {playerMode === 'direct'
                ? `First-Party Direct Player (${activeClusterDisplayName})`
                : `Embed Server · ${activeEmbedServer?.name || 'Mirror'}`}
            </span>
            <span className="hidden sm:inline text-[#3A3A40]">|</span>
            <span
              className={`font-medium ${
                playerMode === 'direct' ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {playerMode === 'direct'
                ? "If Direct Stream isn't working, switch to an Embed Server above"
                : 'External Embed (May display third-party ads)'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isAnime && playerMode === 'direct' && (
              <div
                className="inline-flex items-center rounded-md border border-white/10 bg-[#18181d] p-0.5 text-[10px] font-bold"
                title="Switch anime audio language (Sub / Dub)"
              >
                <span className="px-1.5 text-zinc-400 hidden sm:inline">Audio:</span>
                {(['sub', 'dub'] as const).map((pref) => {
                  const isKnownAvailable =
                    availableAnimeAudioModes.length === 0 || availableAnimeAudioModes.includes(pref);
                  const isActivePref = animeAudioPref === pref;
                  const labelText = pref === 'sub' ? 'SUB' : 'DUB';
                  return (
                    <button
                      key={pref}
                      type="button"
                      disabled={!isKnownAvailable && !isActivePref}
                      onClick={() => handleChangeAnimeAudio(pref)}
                      title={
                        isKnownAvailable
                          ? pref === 'sub'
                            ? 'Japanese Original (Sub)'
                            : 'English Dub (Dub)'
                          : `${labelText} is not available for this episode on active servers`
                      }
                      className={`px-2 py-0.5 rounded uppercase transition-colors ${
                        isActivePref
                          ? 'bg-[#F5C400] text-black font-black cursor-pointer'
                          : isKnownAvailable
                          ? 'text-zinc-300 hover:text-white cursor-pointer'
                          : 'text-zinc-600 cursor-not-allowed opacity-50'
                      }`}
                    >
                      {labelText}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setAmbientGlow((prev) => !prev)}
              className={`px-2 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer border ${
                ambientGlow
                  ? 'bg-amber-500/15 border-[#F5C400]/40 text-[#F5C400]'
                  : 'bg-transparent border-white/10 text-slate-400 hover:text-white'
              }`}
              title="Toggle cinematic ambient atmospheric glow"
            >
              <Sparkles className="w-3 h-3" />
              <span className="hidden xs:inline">Ambient Glow</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
