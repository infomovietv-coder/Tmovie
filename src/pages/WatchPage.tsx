import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Film,
  Lightbulb,
  Send,
  Star,
  Tv,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  buildMediaDetailUrl,
  buildWatchUrl,
  formatRuntime,
  type MediaSummary,
  type VideoSourceRecord,
} from '../utils/media';
import { useApp, useDocumentSeo } from '../context/AppContext';
import { MediaCarousel } from '../components/MediaCarousel';
import { StreamingPlayer, type PlayerMode } from '../components/StreamingPlayer';
import {
  ANIME_DIRECT_PROVIDER_OPTIONS,
  DIRECT_PROVIDER_OPTIONS,
  getDefaultServerPreferences,
} from '../services/embedServers';
import { getQualityPillClasses } from '../services/directStreamClient';
import type { EmbedServerConfig, WatchPartySyncCommand } from '../types/stream';

interface EpisodeItem {
  id: number;
  episode_number: number;
  season_number: number;
  name: string;
  overview: string;
  air_date: string;
  runtime: number;
  vote_average: number;
  still_path: string | null;
}

interface PartyParticipant {
  id: string;
  name: string;
  isHost: boolean;
}

interface PartyChatMsg {
  id: string;
  senderName: string;
  text: string;
  createdAt: number;
}

export const WatchPage: React.FC<{ mediaType: 'movie' | 'tv' }> = ({ mediaType }) => {
  const { id, season, episode } = useParams();
  const navigate = useNavigate();

  const numericId = Number(id);
  const currentSeason = mediaType === 'tv' ? Math.max(1, Number(season || 1)) : 0;
  const currentEpisode = mediaType === 'tv' ? Math.max(1, Number(episode || 1)) : 0;

  const { user, preferences, updatePreferences, recordProgress, embedServers } = useApp();

  // Media metadata
  const [detail, setDetail] = useState<
    | (MediaSummary & {
        status: string;
        videos?: { id: string; key: string; name: string; site: string; type: string }[];
        seasons?: { season_number: number; name: string; episode_count: number; episodes: EpisodeItem[] }[];
      })
    | null
  >(null);
  const [recommendations, setRecommendations] = useState<MediaSummary[]>([]);
  const [similar, setSimilar] = useState<MediaSummary[]>([]);
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);

  // Admin Sources from /api/sources
  const [authorizedSources, setAuthorizedSources] = useState<VideoSourceRecord[]>([]);
  const [showTrailerOverlay, setShowTrailerOverlay] = useState(false);

  // Player Mode & Server Selection
  const defaultPrefs = useMemo(() => getDefaultServerPreferences(), []);
  const [playerMode, setPlayerMode] = useState<PlayerMode>('direct');
  const [webServer, setWebServer] = useState<string>(
    (mediaType === 'movie' ? defaultPrefs.movieServerId : defaultPrefs.tvServerId) !== 'server_1_direct'
      ? mediaType === 'movie'
        ? defaultPrefs.movieServerId
        : defaultPrefs.tvServerId
      : 'server_2_movietvapi'
  );
  const [activeCluster, setActiveCluster] = useState<string>(
    mediaType === 'movie'
      ? defaultPrefs.movieDirectProvider || 'cinejoy'
      : defaultPrefs.tvDirectProvider || 'cinejoy'
  );
  const [detectedQuality, setDetectedQuality] = useState<string | null>(null);
  const [openServerMenu, setOpenServerMenu] = useState<'direct' | 'embed' | null>(null);
  const serverBarRef = useRef<HTMLDivElement | null>(null);

  // UI states
  const [lightsOff, setLightsOff] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Stream buffering or offline');
  const [reportNotes, setReportNotes] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Watch Party state
  const [partyModal, setPartyModal] = useState<'create' | 'join' | null>(null);
  const [partyCodeInput, setPartyCodeInput] = useState('');
  const [partyNameInput, setPartyNameInput] = useState(user?.username || 'Viewer');
  const [activePartyCode, setActivePartyCode] = useState<string | null>(null);
  const [partyParticipants, setPartyParticipants] = useState<PartyParticipant[]>([]);
  const [partyChat, setPartyChat] = useState<PartyChatMsg[]>([]);
  const [chatText, setChatText] = useState('');
  const [copiedRoom, setCopiedRoom] = useState(false);
  const [externalSyncCommand, setExternalSyncCommand] = useState<WatchPartySyncCommand | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const isMovie = mediaType === 'movie';
  const isAnime = Boolean(
    detail?.is_anime || (detail?.genre_ids?.includes(16) && detail?.original_language === 'ja')
  );

  const activeTitle = detail ? detail.title : `Media #${numericId}`;
  useDocumentSeo(
    mediaType === 'tv'
      ? `Watch ${activeTitle} S${currentSeason}E${currentEpisode} | TMOVIES`
      : `Watch ${activeTitle} | TMOVIES`,
    `Watch ${activeTitle} with multi-source adaptive streaming, Ex-Yu & global subtitles, and Watch Party sync on TMOVIES.`
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Load metadata and configured sources
  useEffect(() => {
    let active = true;
    setShowTrailerOverlay(false);
    setDetectedQuality(null);

    Promise.all([
      fetch(`/api/media/${mediaType}/${numericId}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/sources/${mediaType}/${numericId}?season=${currentSeason}&episode=${currentEpisode}`).then((r) =>
        r.ok ? r.json() : null
      ),
    ])
      .then(([mediaRes, sourceRes]) => {
        if (!active) return;
        const resolvedTitle = mediaRes?.detail?.title || `Media #${numericId}`;
        if (mediaRes?.detail) {
          const d = mediaRes.detail;
          setDetail(d);
          setRecommendations(mediaRes.recommendations || []);
          setSimilar(mediaRes.similar || []);

          const detectedAnime = Boolean(
            d.is_anime || (d.genre_ids?.includes(16) && d.original_language === 'ja')
          );
          if (detectedAnime) {
            setActiveCluster((prev) =>
              ['solari', 'kaizen', 'zyra', 'all'].includes(prev)
                ? prev
                : defaultPrefs.animeDirectProvider || 'solari'
            );
          }

          if (mediaType === 'tv') {
            const matchedSeason = d.seasons?.find(
              (s: { season_number: number }) => s.season_number === currentSeason
            );
            if (matchedSeason?.episodes?.length) {
              setEpisodes(matchedSeason.episodes);
            } else {
              fetch(`/api/tv/${numericId}/season/${currentSeason}`)
                .then((r) => r.json())
                .then((sRes) => {
                  if (active) setEpisodes(sRes.episodes || []);
                })
                .catch(() => {});
            }
          }
        }

        const authList: VideoSourceRecord[] = Array.isArray(sourceRes?.authorizedSources)
          ? sourceRes.authorizedSources
          : [];
        setAuthorizedSources(authList);

        fetch('/api/analytics/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType: 'watch_start', mediaId: numericId, mediaType, title: resolvedTitle }),
        }).catch(() => {});
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [mediaType, numericId, currentSeason, currentEpisode, defaultPrefs.animeDirectProvider]);

  // Watch Party WebSocket synchronization
  const sendPartySync = useCallback((playing: boolean, pos: number) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'party:sync', isPlaying: playing, position: pos }));
    }
  }, []);

  const connectToParty = useCallback(
    (code: string, displayName: string) => {
      if (wsRef.current) wsRef.current.close();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/party?room=${encodeURIComponent(
        code
      )}&name=${encodeURIComponent(displayName)}&mediaId=${numericId}&mediaType=${mediaType}&season=${currentSeason}&episode=${currentEpisode}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'party:init') {
            setActivePartyCode(code);
            setPartyParticipants(msg.participants || []);
            if (msg.state) {
              setExternalSyncCommand({
                seq: Date.now() + Math.random(),
                isPlaying: Boolean(msg.state.isPlaying),
                position: Number(msg.state.position || 0),
              });
            }
          } else if (msg.type === 'party:participants') {
            setPartyParticipants(msg.participants || []);
          } else if (msg.type === 'party:sync') {
            setExternalSyncCommand({
              seq: Date.now() + Math.random(),
              isPlaying: Boolean(msg.isPlaying),
              position: Number(msg.position || 0),
            });
          } else if (msg.type === 'party:chat') {
            setPartyChat((prev) => [...prev.slice(-40), msg]);
          }
        } catch {
          // Ignore malformed ws packet
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
      };
    },
    [numericId, mediaType, currentSeason, currentEpisode]
  );

  useEffect(() => {
    return () => {
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/party/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mediaId: numericId,
        mediaType,
        seasonNumber: currentSeason,
        episodeNumber: currentEpisode,
        hostName: partyNameInput || 'Host',
      }),
    });
    const data = await res.json();
    if (data.roomCode) {
      connectToParty(data.roomCode, partyNameInput || 'Host');
      setPartyModal(null);
    }
  };

  const handleJoinParty = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = partyCodeInput.trim().toUpperCase();
    if (!cleanCode) return;
    connectToParty(cleanCode, partyNameInput || 'Guest');
    setPartyModal(null);
  };

  // Episode navigation helpers
  const currentEpisodeObj = useMemo(
    () => episodes.find((ep) => ep.episode_number === currentEpisode) || null,
    [episodes, currentEpisode]
  );
  const prevEp = currentEpisode > 1 ? currentEpisode - 1 : null;
  const nextEp =
    episodes.length > 0 && currentEpisode < episodes[episodes.length - 1].episode_number
      ? currentEpisode + 1
      : null;

  const saveProgressSnapshot = useCallback(
    (pos: number, dur: number) => {
      if (!detail || dur <= 0) return;
      recordProgress({
        mediaId: detail.id,
        mediaType,
        title: detail.title,
        posterPath: detail.poster_path,
        backdropPath: detail.backdrop_path,
        seasonNumber: currentSeason,
        episodeNumber: currentEpisode,
        episodeTitle: currentEpisodeObj?.name,
        positionSeconds: pos,
        durationSeconds: dur,
      });
    },
    [detail, mediaType, currentSeason, currentEpisode, currentEpisodeObj, recordProgress]
  );

  const navigateToEpisode = useCallback(
    (targetSeason: number, targetEpisode: number) => {
      navigate(buildWatchUrl('tv', numericId, targetSeason, targetEpisode));
    },
    [navigate, numericId]
  );

  const primaryTrailer = detail?.videos?.find((v) => v.type === 'Trailer') || detail?.videos?.[0];

  const enabledEmbedServers = useMemo(
    () => embedServers.filter((s) => s.type === 'embed' && s.enabled),
    [embedServers]
  );

  const activeEmbedServer = useMemo(
    () => enabledEmbedServers.find((s) => s.id === webServer) || enabledEmbedServers[0] || null,
    [enabledEmbedServers, webServer]
  );

  const directStreamOptions = useMemo(() => {
    const base = isAnime ? ANIME_DIRECT_PROVIDER_OPTIONS : DIRECT_PROVIDER_OPTIONS;
    return [
      { id: 'all', name: 'Auto-Route (Fastest)', badge: 'Auto' },
      ...base.map((o) => ({ id: o.id, name: o.name, badge: o.badge })),
    ];
  }, [isAnime]);

  const activeDirectOption = useMemo(
    () => directStreamOptions.find((o) => o.id === activeCluster) || directStreamOptions[0],
    [directStreamOptions, activeCluster]
  );

  useEffect(() => {
    if (enabledEmbedServers.length > 0 && !enabledEmbedServers.some((s) => s.id === webServer)) {
      setWebServer(enabledEmbedServers[0].id);
    }
  }, [enabledEmbedServers, webServer]);

  useEffect(() => {
    if (!openServerMenu) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (serverBarRef.current && !serverBarRef.current.contains(ev.target as Node)) {
        setOpenServerMenu(null);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpenServerMenu(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openServerMenu]);

  const handleSelectDirectProvider = (clusterId: string) => {
    setShowTrailerOverlay(false);
    setActiveCluster(clusterId);
    setPlayerMode('direct');
    setOpenServerMenu(null);
  };

  const handleSelectEmbedServer = (srv: EmbedServerConfig) => {
    setShowTrailerOverlay(false);
    setWebServer(srv.id);
    setPlayerMode('web');
    setOpenServerMenu(null);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reportSubmitting) return;
    setReportSubmitting(true);
    setReportError(null);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mediaId: numericId,
          mediaType,
          title: activeTitle,
          seasonNumber: currentSeason,
          episodeNumber: currentEpisode,
          reason: reportReason,
          notes: reportNotes,
          serverId: playerMode === 'direct' ? 'server_1_direct' : activeEmbedServer?.id || webServer,
          providerKey: playerMode === 'direct' ? activeCluster : activeEmbedServer?.id || webServer,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReportError(data.error || 'Could not submit report. Please try again.');
        setReportSubmitting(false);
        return;
      }
      setReportModalOpen(false);
      setReportNotes('');
      showToast('Problem report submitted. Thank you!');
    } catch {
      setReportError('Network error while submitting report.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const streamingMediaProps: MediaSummary & {
    genres?: { id: number; name: string }[];
    seasons?: { season_number: number; name: string; episode_count: number; episodes: EpisodeItem[] }[];
  } = useMemo(
    () =>
      detail || {
        id: numericId,
        media_type: mediaType,
        title: activeTitle,
        overview: '',
        poster_path: null,
        backdrop_path: null,
        release_date: '',
        vote_average: 0,
        genre_ids: [],
        original_language: 'en',
        popularity: 0,
      },
    [detail, numericId, mediaType, activeTitle]
  );

  const releaseYear = detail?.release_date ? detail.release_date.slice(0, 4) : '';
  const genresDisplay =
    detail?.genres && detail.genres.length > 0
      ? detail.genres.slice(0, 3).map((g) => g.name).join(' · ')
      : isAnime
      ? 'Anime'
      : 'Cinema';
  const verifiedEpisodeCount =
    detail?.number_of_episodes ||
    detail?.seasons?.find((s) => s.season_number === currentSeason)?.episode_count ||
    episodes.length;

  const detailUrl = buildMediaDetailUrl(mediaType, numericId, activeTitle);

  return (
    <main className="relative min-h-screen overflow-x-clip bg-[#050607] text-[#F3F3F3] pb-16">
      {/* Lights Off Dimming Overlay */}
      {lightsOff && (
        <div
          onClick={() => setLightsOff(false)}
          className="fixed inset-0 z-20 bg-black/85 backdrop-blur-xs transition-opacity duration-500 cursor-pointer"
          aria-hidden="true"
        />
      )}

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-4 sm:right-6 z-50 max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-xl bg-[#232326] border border-[#F5C400]/40 text-white text-xs font-bold shadow-2xl flex items-center gap-2">
          <Check className="w-4 h-4 text-[#F5C400] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* COMPACT THEATER MODE CONTAINER */}
      <div className="w-full max-w-[1120px] mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
        {/* 1. Breadcrumbs */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[#A6A6AC] font-medium min-w-0">
            <Link to={detailUrl} className="hover:text-white transition-colors">
              {isAnime ? 'Anime Details' : isMovie ? 'Movie Details' : 'Series Details'}
            </Link>
            <span className="text-[#55555c]">/</span>
            <Link to={isMovie ? '/movies' : '/tv'} className="hover:text-white transition-colors">
              {isAnime ? 'Anime' : isMovie ? 'Movies' : 'TV Shows'}
            </Link>
            <span className="text-[#55555c]">/</span>
            <span className="text-slate-300 font-semibold truncate max-w-[200px] sm:max-w-md">{activeTitle}</span>
          </div>
        </div>

        {/* 2. Media Information Header (Directly above the Theater Player) */}
        <div className="flex items-start gap-3 sm:gap-4 mb-4">
          <div className="flex-1 min-w-0">
            <h1 className="text-xl sm:text-3xl font-black text-white tracking-tight leading-snug break-words">
              {activeTitle}
              {!isMovie && (
                <span className="block sm:inline text-[#F5C400] font-bold tracking-normal text-sm sm:text-xl mt-0.5 sm:mt-0 sm:ml-2 tabular-nums">
                  {isAnime ? `(Episode ${currentEpisode})` : `(Season ${currentSeason} — Episode ${currentEpisode})`}
                </span>
              )}
            </h1>

            {!isMovie && currentEpisodeObj && (
              <p className="mt-1 text-xs sm:text-sm font-semibold text-zinc-300 truncate">
                {currentEpisodeObj.name}
              </p>
            )}

            <div className="flex items-center gap-2 text-xs text-[#A6A6AC] mt-1.5 flex-wrap font-medium tabular-nums">
              {releaseYear && (
                <>
                  <span>{releaseYear}</span>
                  <span className="text-[#55555c]">·</span>
                </>
              )}
              <span>
                {isMovie
                  ? formatRuntime(detail?.runtime)
                  : verifiedEpisodeCount > 0
                  ? `${verifiedEpisodeCount} Episodes`
                  : 'Ongoing Series'}
              </span>
              <span className="text-[#55555c]">·</span>
              <span className="text-slate-300">{genresDisplay}</span>

              {detail?.vote_average && detail.vote_average > 0 ? (
                <>
                  <span className="text-[#55555c]">·</span>
                  <span className="inline-flex items-center gap-1 text-[#F5C400] font-bold">
                    <Star className="w-3.5 h-3.5 fill-[#F5C400] text-[#F5C400]" />
                    <span className="text-white">{detail.vote_average.toFixed(1)}</span>
                  </span>
                </>
              ) : null}

              {detectedQuality && (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-wider ${getQualityPillClasses(
                    detectedQuality
                  )}`}
                >
                  {detectedQuality}
                </span>
              )}
              <span className="px-2 py-0.5 rounded-md bg-[#1f1f25] border border-[#3A3A40] text-[10px] font-extrabold text-white uppercase tracking-wider">
                CC
              </span>
            </div>
          </div>
        </div>

        {/* 3. Player Top Control Bar (Lights Off, Direct Stream dropdown, Embed Server dropdown, Watch Party, Report) */}
        <div
          ref={serverBarRef}
          className="relative z-40 mb-2 px-2.5 sm:px-3.5 py-2 rounded-xl bg-[#101014] border border-[#27272e] shadow-lg flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLightsOff((l) => !l)}
              aria-pressed={lightsOff}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                lightsOff
                  ? 'bg-[#F5C400] text-black'
                  : 'text-slate-200 hover:text-white hover:bg-white/5'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{lightsOff ? 'Lights On' : 'Lights Off'}</span>
            </button>

            {/* Direct Stream Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openServerMenu === 'direct'}
                onClick={() => setOpenServerMenu((prev) => (prev === 'direct' ? null : 'direct'))}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  playerMode === 'direct'
                    ? 'bg-[#1b1b22] border-white/15 text-white'
                    : 'bg-[#15151a] border-[#2b2b33] text-slate-300 hover:text-white hover:border-white/15'
                }`}
              >
                <Zap className={`w-3.5 h-3.5 ${playerMode === 'direct' ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span>Direct Stream</span>
                {playerMode === 'direct' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                    <Check className="w-3 h-3" />
                    <span className="hidden sm:inline">{activeDirectOption.name.replace(' (Default)', '')}</span>
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    openServerMenu === 'direct' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {openServerMenu === 'direct' && (
                <div
                  role="menu"
                  aria-label="Direct Stream servers"
                  className="absolute left-0 mt-1.5 w-64 rounded-xl bg-[#15151b] border border-[#2d2d36] shadow-2xl py-1.5 z-50"
                >
                  <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-white/5">
                    Direct Stream Servers
                  </div>
                  <div className="max-h-72 overflow-y-auto py-1">
                    {directStreamOptions.map((opt) => {
                      const isSelected = playerMode === 'direct' && activeCluster === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isSelected}
                          onClick={() => handleSelectDirectProvider(opt.id)}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected ? 'bg-[#23232d] text-white font-semibold' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isSelected ? 'bg-emerald-400' : 'bg-zinc-600'
                              }`}
                            />
                            <span className="truncate">{opt.name}</span>
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="px-1.5 py-0.5 rounded bg-white/5 text-[10px] font-bold text-slate-300">
                              {opt.badge}
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Embed Server Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openServerMenu === 'embed'}
                onClick={() => setOpenServerMenu((prev) => (prev === 'embed' ? null : 'embed'))}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  playerMode === 'web'
                    ? 'bg-[#1b1b22] border-[#F5C400]/50 text-white'
                    : 'bg-[#15151a] border-[#2b2b33] text-slate-300 hover:text-white hover:border-white/15'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeEmbedServer?.dotColor || '#38BDF8' }}
                />
                <span>Embed Server</span>
                {playerMode === 'web' && activeEmbedServer && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F5C400]">
                    <Check className="w-3 h-3" />
                    <span className="hidden sm:inline">{activeEmbedServer.name}</span>
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    openServerMenu === 'embed' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {openServerMenu === 'embed' && (
                <div
                  role="menu"
                  aria-label="Embed servers"
                  className="absolute left-0 mt-1.5 w-64 rounded-xl bg-[#15151b] border border-[#2d2d36] shadow-2xl py-1.5 z-50"
                >
                  <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-white/5">
                    Embed Servers
                  </div>
                  {enabledEmbedServers.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-slate-400">
                      No embed servers configured.
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto py-1">
                      {enabledEmbedServers.map((srv) => {
                        const isSelected = playerMode === 'web' && activeEmbedServer?.id === srv.id;
                        return (
                          <button
                            key={srv.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isSelected}
                            onClick={() => handleSelectEmbedServer(srv)}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isSelected ? 'bg-[#23232d] text-white font-semibold' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: srv.dotColor || '#38BDF8' }}
                              />
                              <span className="truncate">{srv.name}</span>
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              {srv.badge && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getQualityPillClasses(
                                    srv.badge
                                  )}`}
                                >
                                  {srv.badge}
                                </span>
                              )}
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#F5C400]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {primaryTrailer && (
              <button
                type="button"
                onClick={() => setShowTrailerOverlay((v) => !v)}
                aria-pressed={showTrailerOverlay}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  showTrailerOverlay
                    ? 'bg-[#F5C400] text-black border-[#F5C400]'
                    : 'bg-[#17171d] border-[#2b2b33] text-slate-300 hover:text-white'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                <span>{showTrailerOverlay ? 'Back to Player' : 'Trailer'}</span>
              </button>
            )}

            {activePartyCode ? (
              <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#23232a] border border-[#F5C400]/50 text-xs text-white">
                <Users className="w-3.5 h-3.5 text-[#F5C400]" />
                <span className="font-mono font-bold text-[#F5C400]">{activePartyCode}</span>
                <span className="text-zinc-400">({partyParticipants.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(activePartyCode);
                    setCopiedRoom(true);
                    window.setTimeout(() => setCopiedRoom(false), 1800);
                  }}
                  aria-label="Copy room code"
                  className="text-zinc-300 hover:text-white cursor-pointer"
                >
                  {copiedRoom ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    wsRef.current?.close();
                    setActivePartyCode(null);
                    setPartyParticipants([]);
                  }}
                  aria-label="Leave Watch Party"
                  className="text-zinc-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPartyModal('create')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#17171d] hover:bg-[#23232a] border border-[#2b2b33] text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  <span>Create Party</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPartyModal('join')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#17171d] hover:bg-[#23232a] border border-[#2b2b33] text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  <span>Join Party</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              aria-label="Report a problem"
              title="Report a problem"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#17171d] hover:bg-[#23232a] border border-[#2b2b33] text-xs font-semibold text-amber-300 hover:text-[#F5C400] transition-colors cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Report</span>
            </button>
          </div>
        </div>

        {/* 4. Full-Width Theater Mode Video Player */}
        <div className="relative z-30">
          {showTrailerOverlay && primaryTrailer ? (
            <div className="relative aspect-video bg-black border border-[#3A3A40] rounded-xl sm:rounded-2xl overflow-hidden shadow-2xl">
              <iframe
                title={primaryTrailer.name}
                src={`https://www.youtube-nocookie.com/embed/${primaryTrailer.key}?autoplay=1`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
              <button
                type="button"
                onClick={() => setShowTrailerOverlay(false)}
                className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-black/90 border border-white/20 text-xs font-bold text-white cursor-pointer"
              >
                Close Trailer
              </button>
            </div>
          ) : (
            <StreamingPlayer
              media={streamingMediaProps}
              mediaType={mediaType}
              currentSeason={currentSeason}
              currentEpisode={currentEpisode}
              episodes={episodes}
              currentEpisodeTitle={currentEpisodeObj?.name}
              adminAuthorizedSources={authorizedSources}
              embedServers={embedServers}
              playerMode={playerMode}
              onPlayerModeChange={setPlayerMode}
              webServer={webServer}
              onWebServerChange={setWebServer}
              activeCluster={activeCluster}
              onActiveClusterChange={setActiveCluster}
              onEpisodeSelect={navigateToEpisode}
              onProgressUpdate={saveProgressSnapshot}
              isTheaterMode={true}
              isLightsDimmed={lightsOff}
              onToggleLights={() => setLightsOff((l) => !l)}
              onPlaybackSync={sendPartySync}
              externalSyncCommand={externalSyncCommand}
              onStreamQualityDetected={setDetectedQuality}
            />
          )}
        </div>

        {/* Active Watch Party Panel */}
        {activePartyCode && (
          <div className="mt-4 rounded-xl bg-[#16161a] border border-[#F5C400]/40 p-4 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-white/10 pb-3 md:pb-0 md:pr-4">
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[#F5C400]" />
                Participants ({partyParticipants.length})
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
                {partyParticipants.map((p) => (
                  <li key={p.id} className="flex items-center justify-between">
                    <span>{p.name}</span>
                    {p.isHost && <span className="text-[11px] font-bold text-[#F5C400]">Host</span>}
                  </li>
                ))}
              </ul>
            </div>

            <div className="md:col-span-8 flex flex-col">
              <div className="text-xs font-bold text-white mb-2">Watch Party Chat</div>
              <div className="h-28 overflow-y-auto space-y-1.5 text-xs text-slate-300 bg-[#0d0d10] rounded-lg p-2.5 border border-white/10 mb-2">
                {partyChat.length === 0 ? (
                  <div className="text-zinc-500">Synchronized playback active. Say hello to the room.</div>
                ) : (
                  partyChat.map((m) => (
                    <div key={m.id}>
                      <span className="font-semibold text-[#F5C400]">{m.senderName}: </span>
                      <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatText.trim() || !wsRef.current) return;
                  wsRef.current.send(JSON.stringify({ type: 'party:chat', text: chatText.trim() }));
                  setChatText('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Send a message..."
                  className="flex-1 h-9 px-3 rounded-lg bg-[#1b1b20] border border-[#303036] text-xs text-white focus:border-[#F5C400] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send Watch Party message"
                  className="px-3.5 h-9 rounded-lg bg-[#F5C400] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </div>
          </div>
        )}

        {/* 5. TV / Anime Season & Episode Grid Selector */}
        {!isMovie && (episodes.length > 0 || (detail?.seasons && detail.seasons.length > 0)) && (
          <div className="mt-4 p-4 rounded-xl bg-[#16161a] border border-[#303036]">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Tv className="w-4 h-4 text-[#F5C400]" />
                <span className="text-xs font-extrabold uppercase text-white tracking-wider">
                  {isAnime ? 'Select Episode:' : 'Select Season & Episode:'}
                </span>
                <div className="flex items-center gap-1.5 ml-1">
                  <button
                    type="button"
                    disabled={!prevEp}
                    onClick={() => prevEp && navigateToEpisode(currentSeason, prevEp)}
                    aria-label="Previous episode"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#232328] text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={!nextEp}
                    onClick={() => nextEp && navigateToEpisode(currentSeason, nextEp)}
                    aria-label="Next episode"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#232328] text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePreferences({ autoplay_next: !preferences.autoplay_next })}
                    aria-pressed={preferences.autoplay_next}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      preferences.autoplay_next
                        ? 'bg-[#F5C400] text-black'
                        : 'bg-[#232328] text-slate-300 hover:text-white'
                    }`}
                  >
                    Auto Next: {preferences.autoplay_next ? 'On' : 'Off'}
                  </button>
                </div>
              </div>

              {!isAnime && detail?.seasons && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {detail.seasons
                    .filter((s) => s.season_number > 0)
                    .map((s) => (
                      <button
                        key={s.season_number}
                        type="button"
                        onClick={() => navigateToEpisode(s.season_number, 1)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          s.season_number === currentSeason
                            ? 'bg-[#F5C400] text-black font-black'
                            : 'bg-[#232328] text-slate-300 hover:text-white border border-white/5'
                        }`}
                      >
                        S{s.season_number}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1.5 max-h-52 overflow-y-auto no-scrollbar pt-1">
              {(episodes.length > 0
                ? episodes
                : Array.from({ length: Math.max(1, verifiedEpisodeCount) }, (_, i) => ({
                    id: i + 1,
                    episode_number: i + 1,
                    season_number: currentSeason,
                    name: `Episode ${i + 1}`,
                    overview: '',
                    air_date: '',
                    runtime: 0,
                    vote_average: 0,
                    still_path: null,
                  }))
              ).map((epItem) => (
                <button
                  key={epItem.episode_number}
                  type="button"
                  onClick={() => navigateToEpisode(currentSeason, epItem.episode_number)}
                  title={epItem.name}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-bold text-left truncate transition-all cursor-pointer tabular-nums ${
                    epItem.episode_number === currentEpisode
                      ? 'bg-[#F5C400] text-black font-black ring-1 ring-[#F5C400]'
                      : 'bg-[#232328] hover:bg-[#2e2e36] text-slate-300'
                  }`}
                >
                  E{epItem.episode_number}
                  {epItem.name && !/^Episode\s+\d+$/i.test(epItem.name) ? ` · ${epItem.name}` : ''}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 6. ONLY Recommendations & Similar Carousels (Matching Details Page) */}
      {(recommendations.length > 0 || similar.length > 0) && (
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-10">
          <div className="border-t border-white/10" />
        </div>
      )}

      <MediaCarousel
        sectionId="recommendations"
        eyebrow="Recommended Next"
        title={isMovie ? 'Recommended Movies' : 'Recommended Shows'}
        items={recommendations}
      />

      <MediaCarousel
        sectionId="similar"
        eyebrow="More Like This"
        title={isMovie ? 'Similar Movies' : 'Similar Shows'}
        items={similar}
      />

      {/* Watch Party Modal */}
      {partyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#16161a] border border-[#303036] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold text-white">
                {partyModal === 'create' ? 'Create Watch Party' : 'Join Watch Party'}
              </h2>
              <button
                type="button"
                onClick={() => setPartyModal(null)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={partyModal === 'create' ? handleCreateParty : handleJoinParty} className="space-y-3">
              <div>
                <label htmlFor="party-name" className="block text-xs text-slate-400 mb-1">
                  Display Name
                </label>
                <input
                  id="party-name"
                  type="text"
                  required
                  value={partyNameInput}
                  onChange={(e) => setPartyNameInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#1b1b20] border border-[#303036] text-xs text-white"
                />
              </div>
              {partyModal === 'join' && (
                <div>
                  <label htmlFor="party-code" className="block text-xs text-slate-400 mb-1">
                    Room Code
                  </label>
                  <input
                    id="party-code"
                    type="text"
                    required
                    placeholder="e.g. A1B2C3"
                    value={partyCodeInput}
                    onChange={(e) => setPartyCodeInput(e.target.value.toUpperCase())}
                    className="w-full h-9 px-3 rounded-lg bg-[#1b1b20] border border-[#303036] text-xs text-white font-mono uppercase"
                  />
                </div>
              )}
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#F5C400] hover:bg-[#e0b400] text-black text-xs font-black transition-colors cursor-pointer"
              >
                {partyModal === 'create' ? 'Start Room & Connect' : 'Join Room'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Report a Problem Modal */}
      {reportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl bg-[#16161a] border border-[#303036] p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F5C400]" />
                <h2 className="font-display text-base font-bold text-white">Report a Stream Issue</h2>
              </div>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                aria-label="Close report modal"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReport} className="space-y-3">
              <div>
                <label htmlFor="report-reason" className="block text-xs text-slate-400 mb-1">
                  Issue Type
                </label>
                <select
                  id="report-reason"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#1b1b20] border border-[#303036] text-xs text-white"
                >
                  <option value="Stream buffering or offline">Stream buffering or offline</option>
                  <option value="Missing or out-of-sync subtitles">Missing or out-of-sync subtitles</option>
                  <option value="Wrong episode or audio language">Wrong episode or audio language</option>
                  <option value="Video quality issue">Video quality issue</option>
                </select>
              </div>
              <div>
                <label htmlFor="report-notes" className="block text-xs text-slate-400 mb-1">
                  Details (Optional)
                </label>
                <textarea
                  id="report-notes"
                  rows={3}
                  value={reportNotes}
                  onChange={(e) => setReportNotes(e.target.value)}
                  placeholder="Describe what happened..."
                  className="w-full p-3 rounded-lg bg-[#1b1b20] border border-[#303036] text-xs text-white placeholder:text-zinc-500"
                />
              </div>
              {reportError && <div className="text-xs text-red-400">{reportError}</div>}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setReportError(null);
                    setReportModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-[#232328] text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reportSubmitting}
                  className="px-4 py-2 rounded-lg bg-[#F5C400] hover:bg-[#e0b400] disabled:opacity-60 text-black text-xs font-black cursor-pointer"
                >
                  {reportSubmitting ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
};
