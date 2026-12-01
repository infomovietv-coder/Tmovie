import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bookmark,
  Check,
  Film,
  Heart,
  Play,
  Share2,
  Star,
  X,
} from 'lucide-react';
import {
  buildMovieSeoMeta,
  buildTvSeoMeta,
  buildWatchUrl,
  extractYear,
  formatCompactCurrency,
  formatCurrency,
  formatLanguageName,
  formatLongDate,
  formatRuntime,
  resolveImageUrl,
  type MediaSummary,
} from '../utils/media';
import { useApp, useDocumentSeo } from '../context/AppContext';
import { MediaCard } from '../components/MediaCard';
import { MediaCarousel } from '../components/MediaCarousel';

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

interface DetailResponse {
  tmdbConfigured: boolean;
  detail: MediaSummary & {
    tagline?: string;
    status: string;
    budget?: number;
    revenue?: number;
    production_companies: { id: number; name: string; origin_country?: string }[];
    director?: string;
    creators?: string[];
    networks?: { id: number; name: string }[];
    last_air_date?: string;
    credits: {
      cast: { id: number; name: string; character: string; profile_path: string | null }[];
      crew: { id: number; name: string; job: string; department: string }[];
    };
    videos: { id: string; key: string; name: string; site: string; type: string }[];
    reviews: { id: string; author: string; content: string; rating: number; created_at: string }[];
    seasons?: {
      id: number;
      season_number: number;
      name: string;
      overview: string;
      episode_count: number;
      air_date: string;
      episodes: EpisodeItem[];
    }[];
    watch_providers?: {
      flatrate: { provider_id: number; provider_name: string }[];
      rent: { provider_id: number; provider_name: string }[];
    };
  };
  recommendations: MediaSummary[];
  similar: MediaSummary[];
}

export const DetailPage: React.FC<{ mediaType: 'movie' | 'tv' }> = ({ mediaType }) => {
  const { id } = useParams();
  const numericId = Number(id);
  const { isFavorite, isInWatchlist, toggleFavorite, toggleWatchlist } = useApp();

  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>(mediaType === 'tv' ? 'episodes' : 'overview');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [seasonEpisodes, setSeasonEpisodes] = useState<EpisodeItem[]>([]);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActiveTab(mediaType === 'tv' ? 'episodes' : 'overview');
    setPosterFailed(false);
    setBackdropFailed(false);
    setLogoFailed(false);
    fetch(`/api/media/${mediaType}/${numericId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res: DetailResponse | null) => {
        if (!active) return;
        setData(res);
        if (res?.detail?.seasons?.length) {
          const firstS = res.detail.seasons[0].season_number;
          setSelectedSeason(firstS);
          setSeasonEpisodes(res.detail.seasons[0].episodes || []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mediaType, numericId]);

  useEffect(() => {
    if (mediaType !== 'tv' || !data?.detail) return;
    const localSeason = data.detail.seasons?.find((s) => s.season_number === selectedSeason);
    if (localSeason && localSeason.episodes.length > 0) {
      setSeasonEpisodes(localSeason.episodes);
      return;
    }
    let active = true;
    setLoadingEpisodes(true);
    fetch(`/api/tv/${numericId}/season/${selectedSeason}`)
      .then((r) => r.json())
      .then((res) => {
        if (active) setSeasonEpisodes(Array.isArray(res.episodes) ? res.episodes : []);
      })
      .finally(() => {
        if (active) setLoadingEpisodes(false);
      });
    return () => {
      active = false;
    };
  }, [mediaType, numericId, selectedSeason, data]);

  const detail = data?.detail;
  const seoMeta = detail
    ? mediaType === 'movie'
      ? buildMovieSeoMeta(detail)
      : buildTvSeoMeta({
          id: detail.id,
          name: detail.title,
          first_air_date: detail.release_date,
          overview: detail.overview,
          vote_average: detail.vote_average,
          number_of_seasons: detail.number_of_seasons,
          number_of_episodes: detail.number_of_episodes,
        })
    : {
        title: 'Loading Title | TMOVIES',
        description: 'View details on TMOVIES.',
        canonical: 'https://tmovies.online/',
        jsonLd: null,
      };

  useDocumentSeo(seoMeta.title, seoMeta.description, undefined, seoMeta.jsonLd);

  if (loading) {
    return (
      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-5 w-48 rounded bg-[#111419] animate-pulse" />
        <div className="flex flex-col md:flex-row gap-8">
          <div className="w-52 aspect-[2/3] rounded-lg bg-[#111419] animate-pulse shrink-0" />
          <div className="flex-1 space-y-4 pt-6">
            <div className="h-12 w-72 rounded bg-[#111419] animate-pulse" />
            <div className="h-4 w-64 rounded bg-[#111419] animate-pulse" />
            <div className="h-10 w-80 rounded bg-[#111419] animate-pulse" />
          </div>
        </div>
      </main>
    );
  }

  if (!detail) {
    return (
      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Title Not Found</h1>
        <p className="mt-2 text-sm text-slate-400">
          This title could not be found in the current catalog. If you haven&apos;t set <code className="font-mono text-sky-400">TMDB_API_KEY</code> yet, configure it on the server to look up any TMDB ID.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex px-5 py-2.5 rounded-md bg-white text-slate-950 text-xs font-semibold"
        >
          Back to Home
        </Link>
      </main>
    );
  }

  const favActive = isFavorite(detail.id, detail.media_type);
  const watchActive = isInWatchlist(detail.id, detail.media_type);
  const watchUrl = buildWatchUrl(detail.media_type, detail.id, selectedSeason, 1);
  const primaryTrailer = detail.videos.find((v) => v.type === 'Trailer') || detail.videos[0];
  const releaseYear = extractYear(detail.release_date);
  const categoryLabel = detail.is_anime
    ? mediaType === 'movie'
      ? 'ANIME FILM'
      : 'ANIME SERIES'
    : mediaType === 'tv'
    ? 'TV SERIES'
    : 'FEATURE FILM';

  const backdropSrc = backdropFailed
    ? `/api/artwork/backdrop/${detail.id}.svg`
    : resolveImageUrl(detail.backdrop_path, detail.id, 'backdrop', 'original');
  const posterSrc = posterFailed
    ? `/api/artwork/poster/${detail.id}.svg`
    : resolveImageUrl(detail.poster_path, detail.id, 'poster', 'w500');
  const logoSrc =
    detail.logo_path && !logoFailed
      ? resolveImageUrl(detail.logo_path, detail.id, 'poster', 'w500')
      : null;

  const tabs =
    mediaType === 'tv'
      ? [
          { id: 'episodes', num: '01', label: `Episodes (${detail.seasons?.length || 1}S)` },
          { id: 'overview', num: '02', label: 'Overview' },
          { id: 'credits', num: '03', label: 'Credits' },
          { id: 'reviews', num: '04', label: `Reviews` },
          { id: 'videos', num: '05', label: `Videos` },
          { id: 'recommendations', num: '06', label: 'Recommendations' },
          { id: 'similar', num: '07', label: 'Similar' },
        ]
      : [
          { id: 'overview', num: '01', label: 'Overview' },
          { id: 'credits', num: '02', label: 'Credits' },
          { id: 'reviews', num: '03', label: 'Reviews' },
          { id: 'videos', num: '04', label: 'Videos' },
          { id: 'recommendations', num: '05', label: 'Recommendations' },
          { id: 'similar', num: '06', label: 'Similar' },
        ];

  const ledgerRows =
    mediaType === 'tv'
      ? [
          { label: 'Creator', value: detail.creators?.join(', ') || 'N/A' },
          {
            label: 'Network',
            value: detail.networks?.[0]?.name || detail.production_companies?.[0]?.name || 'N/A',
          },
          { label: 'Runtime', value: formatRuntime(detail.runtime) },
          { label: 'First Aired', value: detail.release_date || 'TBA' },
          { label: 'Language', value: (detail.original_language || 'en').toUpperCase() },
          {
            label: 'Seasons',
            value: `${detail.number_of_seasons || detail.seasons?.length || 1} · ${detail.number_of_episodes || 0} ep`,
          },
        ]
      : [
          { label: 'Director', value: detail.director || 'N/A' },
          { label: 'Studio', value: detail.production_companies?.[0]?.name || 'N/A' },
          { label: 'Runtime', value: formatRuntime(detail.runtime) },
          { label: 'Released', value: detail.release_date || 'TBA' },
          { label: 'Language', value: (detail.original_language || 'en').toUpperCase() },
          { label: 'Budget', value: formatCompactCurrency(detail.budget) },
        ];

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <main className="pb-16 bg-[#050607]">
      {/* Atmospheric Cinematic Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0">
          <img
            src={backdropSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className="w-full h-full object-cover object-center opacity-[0.22]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#050607]/60 via-[#050607]/70 to-[#050607]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#050607]/85 via-transparent to-[#050607]/85" />
        </div>

        <div className="relative z-10 max-w-[1280px] mx-auto px-4 sm:px-6 pt-6 pb-8">
          {/* Quiet Top Eyebrow Strip */}
          <div className="flex items-center justify-between gap-4 mb-8 font-mono text-[11px] uppercase tracking-[0.22em] text-slate-400">
            <div className="flex items-center gap-2 min-w-0">
              <span>{categoryLabel}</span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0 tabular-nums tracking-[0.12em]">
              <span>{releaseYear}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Star className="w-3 h-3 text-slate-300 fill-slate-300" />
                {detail.vote_average ? detail.vote_average.toFixed(1) : 'NR'}
              </span>
            </div>
          </div>

          {/* 2-Column Hero Lockup */}
          <div className="flex flex-col md:flex-row gap-8 md:gap-11 items-start md:items-end">
            {/* Poster */}
            <div className="w-44 sm:w-52 md:w-[240px] shrink-0 rounded-md overflow-hidden bg-[#0B0D11] border border-white/12 shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
              <img
                src={posterSrc}
                alt={`${detail.title} poster`}
                referrerPolicy="no-referrer"
                onError={() => setPosterFailed(true)}
                className="w-full aspect-[2/3] object-cover"
              />
            </div>

            {/* Right Title Artwork, Meta & Actions */}
            <div className="flex-1 min-w-0 w-full pb-1">
              {logoSrc ? (
                <>
                  <img
                    src={logoSrc}
                    alt={detail.title}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="max-h-24 sm:max-h-32 max-w-[290px] sm:max-w-[420px] object-contain object-left mb-5"
                  />
                  <h1 className="sr-only">{detail.title}</h1>
                </>
              ) : (
                <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.06] text-balance mb-5">
                  {detail.title}
                </h1>
              )}

              {/* Dashed editorial rule + Monospace Metadata Strip */}
              <div className="border-t border-dashed border-white/10 pt-3.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400 tabular-nums">
                  <span>{releaseYear}</span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  {mediaType === 'movie' ? (
                    <span>{formatRuntime(detail.runtime).toUpperCase()}</span>
                  ) : (
                    <span>
                      {detail.number_of_seasons || detail.seasons?.length || 1} SEASONS ·{' '}
                      {detail.number_of_episodes || 0} EPISODES
                    </span>
                  )}
                  {detail.genres &&
                    detail.genres.slice(0, 3).map((g) => (
                      <React.Fragment key={g.id}>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>{g.name}</span>
                      </React.Fragment>
                    ))}
                </div>

                {detail.tagline && (
                  <p className="mt-2.5 text-xs sm:text-sm italic text-slate-400">
                    &ldquo;{detail.tagline}&rdquo;
                  </p>
                )}
              </div>

              {/* Action Row */}
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Link
                  to={watchUrl}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-white hover:bg-sky-400 text-[#050607] font-semibold text-xs sm:text-sm transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Watch now
                </Link>

                {primaryTrailer && (
                  <button
                    type="button"
                    onClick={() => setTrailerOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#0B0D11]/90 hover:bg-[#151922] border border-white/12 hover:border-white/25 text-xs sm:text-sm font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                  >
                    <Film className="w-4 h-4 text-slate-300" />
                    Trailer
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => toggleFavorite(detail)}
                  aria-pressed={favActive}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-md border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    favActive
                      ? 'bg-sky-500/15 border-sky-400/60 text-sky-400'
                      : 'bg-[#0B0D11]/90 hover:bg-[#151922] border-white/12 hover:border-white/25 text-slate-200 hover:text-white'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${favActive ? 'fill-current' : ''}`} />
                  {favActive ? 'Favorited' : 'Favorite'}
                </button>

                <button
                  type="button"
                  onClick={() => toggleWatchlist(detail)}
                  aria-pressed={watchActive}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-md border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    watchActive
                      ? 'bg-sky-500/15 border-sky-400/60 text-sky-400'
                      : 'bg-[#0B0D11]/90 hover:bg-[#151922] border-white/12 hover:border-white/25 text-slate-200 hover:text-white'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${watchActive ? 'fill-current' : ''}`} />
                  {watchActive ? 'In Watchlist' : 'Watchlist'}
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#0B0D11]/90 hover:bg-[#151922] border border-white/12 hover:border-white/25 text-xs sm:text-sm font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                >
                  {copiedShare ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
                  {copiedShare ? 'Copied' : 'Share'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial 2-Column Split: Synopsis & Ledger */}
      <section className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-4">
        <div className="border-t border-b border-white/10 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
          <div className="lg:col-span-7">
            <h2 className="font-mono text-[10px] uppercase tracking-[0.22em] text-slate-500 mb-3.5">
              Synopsis
            </h2>
            <p className="text-sm sm:text-[15px] text-slate-200 leading-relaxed max-w-2xl">
              {detail.overview || 'No synopsis available for this title.'}
            </p>
          </div>

          <div className="lg:col-span-5">
            <h2 className="font-mono text-[10px] uppercase tracking-[0.22em] text-slate-500 mb-3.5">
              Ledger
            </h2>
            <dl className="border-t border-white/10 divide-y divide-white/8">
              {ledgerRows.map((row) => (
                <div key={row.label} className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500 shrink-0">
                    {row.label}
                  </dt>
                  <dd className="font-mono text-xs sm:text-[13px] text-slate-100 text-right truncate tabular-nums">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* Numbered Tab Navigation + Panel */}
      <section className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-2">
        <div
          role="tablist"
          aria-label="Title information sections"
          className="flex items-center justify-start sm:justify-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar border-b border-white/10"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3.5 font-mono text-[11px] uppercase tracking-[0.18em] border-b-2 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  isActive
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-200'
                }`}
              >
                <span className={isActive ? 'text-slate-400' : 'text-slate-600'}>{tab.num}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="mt-7">
          {activeTab === 'overview' && (
            <div className="rounded-lg border border-white/10 bg-[#07080A]/80 p-6 sm:p-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-7">
                <div>
                  <div className="text-sm font-semibold text-white">Status</div>
                  <div className="mt-1.5 text-sm text-slate-400">{detail.status}</div>
                </div>

                <div>
                  <div className="text-sm font-semibold text-white">Original Title</div>
                  <div className="mt-1.5 text-sm text-slate-400 break-words">
                    {detail.original_title || detail.title}
                  </div>
                </div>

                <div>
                  <div className="text-sm font-semibold text-white">
                    {mediaType === 'tv' ? 'First Air Date' : 'Release Date'}
                  </div>
                  <div className="mt-1.5 text-sm text-slate-400 tabular-nums">
                    {formatLongDate(detail.release_date)}
                  </div>
                </div>

                <div>
                  <div className="text-sm font-semibold text-white">Language</div>
                  <div className="mt-1.5 text-sm text-slate-400">
                    {formatLanguageName(detail.original_language)}
                  </div>
                </div>

                <div>
                  <div className="text-sm font-semibold text-white">Runtime</div>
                  <div className="mt-1.5 text-sm text-slate-400 tabular-nums">
                    {detail.runtime && detail.runtime > 0 ? `${detail.runtime} min` : 'N/A'}
                  </div>
                </div>

                {mediaType === 'movie' ? (
                  <>
                    <div>
                      <div className="text-sm font-semibold text-white">Budget</div>
                      <div className="mt-1.5 text-sm text-slate-400 tabular-nums">
                        {formatCurrency(detail.budget)}
                      </div>
                    </div>

                    <div>
                      <div className="text-sm font-semibold text-white">Revenue</div>
                      <div className="mt-1.5 text-sm text-slate-400 tabular-nums">
                        {formatCurrency(detail.revenue)}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-sm font-semibold text-white">Seasons</div>
                      <div className="mt-1.5 text-sm text-slate-400 tabular-nums">
                        {detail.number_of_seasons || detail.seasons?.length || 1} Seasons
                      </div>
                    </div>

                    <div>
                      <div className="text-sm font-semibold text-white">Episodes</div>
                      <div className="mt-1.5 text-sm text-slate-400 tabular-nums">
                        {detail.number_of_episodes || 0} Episodes
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <div className="text-sm font-semibold text-white">Production Companies</div>
                  <div className="mt-1.5 text-sm text-slate-400 leading-relaxed">
                    {detail.production_companies.length
                      ? detail.production_companies.map((c) => c.name).join(', ')
                      : 'Not listed'}
                  </div>
                </div>
              </div>

              {detail.watch_providers?.flatrate?.length ? (
                <div className="mt-7 pt-5 border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono uppercase tracking-[0.14em]">Provider Availability Metadata</span>
                  <span className="text-slate-300">
                    {detail.watch_providers.flatrate.map((p) => p.provider_name).join(' · ')}
                  </span>
                </div>
              ) : null}
            </div>
          )}

          {activeTab === 'episodes' && mediaType === 'tv' && (
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-5">
                {(detail.seasons || []).map((s) => (
                  <button
                    key={s.season_number}
                    type="button"
                    onClick={() => setSelectedSeason(s.season_number)}
                    className={`px-4 py-2 rounded-md font-mono text-xs uppercase tracking-[0.1em] border transition-colors ${
                      selectedSeason === s.season_number
                        ? 'bg-white text-slate-950 border-white font-semibold'
                        : 'bg-[#0B0D11] text-slate-300 border-white/12 hover:border-white/30'
                    }`}
                  >
                    Season {s.season_number}
                  </button>
                ))}
              </div>

              {loadingEpisodes ? (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-28 rounded-lg bg-[#111419] animate-pulse" />
                  ))}
                </div>
              ) : seasonEpisodes.length === 0 ? (
                <div className="rounded-lg bg-[#07080A] border border-white/10 p-8 text-center text-sm text-slate-400">
                  No episodes available for Season {selectedSeason}.
                </div>
              ) : (
                <div className="space-y-3">
                  {seasonEpisodes.map((ep) => (
                    <div
                      key={ep.id}
                      className="rounded-lg bg-[#0B0D11] border border-white/10 p-3 sm:p-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center"
                    >
                      <Link
                        to={buildWatchUrl('tv', detail.id, selectedSeason, ep.episode_number)}
                        className="relative w-full sm:w-44 aspect-video rounded-md overflow-hidden bg-[#111419] shrink-0 group"
                      >
                        <img
                          src={resolveImageUrl(ep.still_path, ep.id, 'backdrop', 'w300')}
                          alt={ep.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = `/api/artwork/backdrop/${ep.id}.svg`;
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#050607]/85 text-[11px] font-mono text-white">
                          E{ep.episode_number}
                        </span>
                      </Link>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm sm:text-base font-semibold text-white">
                          {ep.episode_number}. {ep.name}
                        </h3>
                        <div className="mt-1 flex items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
                          <span>{ep.air_date || 'TBA'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{ep.runtime}m</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <Star className="w-3 h-3 fill-amber-400" />
                            {ep.vote_average ? ep.vote_average.toFixed(1) : 'NR'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-300 line-clamp-2">{ep.overview}</p>
                      </div>
                      <Link
                        to={buildWatchUrl('tv', detail.id, selectedSeason, ep.episode_number)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-white hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Watch now
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'credits' && (
            <div className="space-y-8">
              <div>
                <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400 mb-4">Cast</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3.5">
                  {detail.credits.cast.map((person) => (
                    <div key={person.id} className="rounded-lg bg-[#0B0D11] border border-white/10 overflow-hidden">
                      <img
                        src={resolveImageUrl(person.profile_path, person.id, 'profile', 'w185')}
                        alt={person.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = `/api/artwork/profile/${person.id}.svg`;
                        }}
                        className="w-full aspect-[3/4] object-cover bg-[#111419]"
                      />
                      <div className="p-2.5">
                        <div className="text-xs font-semibold text-white truncate">{person.name}</div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">{person.character}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {detail.credits.crew.length > 0 && (
                <div>
                  <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400 mb-4">Key Crew</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {detail.credits.crew.map((crew, idx) => (
                      <div key={`${crew.id}-${idx}`} className="rounded-lg bg-[#0B0D11] border border-white/10 p-3.5">
                        <div className="text-sm font-semibold text-white">{crew.name}</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {crew.job} · {crew.department}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'reviews' && (
            <div className="space-y-4">
              {detail.reviews.length === 0 ? (
                <div className="rounded-lg bg-[#07080A] border border-white/10 p-8 text-center text-sm text-slate-400">
                  No community reviews recorded yet for this title.
                </div>
              ) : (
                detail.reviews.map((rev) => (
                  <div key={rev.id} className="rounded-lg bg-[#0B0D11] border border-white/10 p-5">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm font-semibold text-white">{rev.author}</span>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {rev.rating ? `★ ${rev.rating}/10 · ` : ''}
                        {rev.created_at}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-300 leading-relaxed">{rev.content}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'videos' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {detail.videos.length === 0 ? (
                <div className="col-span-full rounded-lg bg-[#07080A] border border-white/10 p-8 text-center text-sm text-slate-400">
                  No trailers or promotional videos available.
                </div>
              ) : (
                detail.videos.map((v) => (
                  <div key={v.id} className="rounded-lg bg-[#0B0D11] border border-white/10 overflow-hidden">
                    <div className="aspect-video bg-black">
                      <iframe
                        title={v.name}
                        src={`https://www.youtube-nocookie.com/embed/${v.key}`}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                    <div className="p-3.5">
                      <div className="text-sm font-semibold text-white">{v.name}</div>
                      <div className="font-mono text-[11px] uppercase tracking-wider text-slate-400 mt-1">
                        {v.type} · {v.site}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'recommendations' && (
            <div>
              {data.recommendations.length === 0 ? (
                <div className="rounded-lg bg-[#07080A] border border-white/10 p-8 text-center text-sm text-slate-400">
                  No recommendations available for this title yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {data.recommendations.map((item) => (
                    <MediaCard key={item.id} item={item} />
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'similar' && (
            <div>
              {data.similar.length === 0 ? (
                <div className="rounded-lg bg-[#07080A] border border-white/10 p-8 text-center text-sm text-slate-400">
                  No similar titles available yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {data.similar.map((item) => (
                    <MediaCard key={item.id} item={item} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Bottom Horizontal Single-Row Carousels: Recommendations & Similar */}
      {(data.recommendations.length > 0 || data.similar.length > 0) && (
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-12">
          <div className="border-t border-white/10" />
        </div>
      )}

      {activeTab !== 'recommendations' && (
        <MediaCarousel
          sectionId="recommendations"
          eyebrow="Recommended Next"
          title={mediaType === 'tv' ? 'Recommended Shows' : 'Recommended Movies'}
          items={data.recommendations}
        />
      )}

      {activeTab !== 'similar' && (
        <MediaCarousel
          sectionId="similar"
          eyebrow="More Like This"
          title={mediaType === 'tv' ? 'Similar Shows' : 'Similar Movies'}
          items={data.similar}
        />
      )}

      {/* Trailer Modal */}
      {trailerOpen && primaryTrailer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          <div className="w-full max-w-4xl rounded-xl bg-[#0B0D11] border border-white/15 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="text-sm font-semibold text-white">{primaryTrailer.name}</div>
              <button
                type="button"
                onClick={() => setTrailerOpen(false)}
                aria-label="Close trailer modal"
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                title={primaryTrailer.name}
                src={`https://www.youtube-nocookie.com/embed/${primaryTrailer.key}?autoplay=1`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
