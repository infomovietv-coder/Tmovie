import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Film,
  Flag,
  KeyRound,
  Megaphone,
  Pencil,
  Plus,
  RotateCcw,
  Server,
  Settings,
  Shield,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import { useApp, useDocumentSeo } from '../context/AppContext';
import { buildWatchUrl } from '../utils/media';
import type { EmbedServerConfig } from '../types/stream';

interface AdminStatusResponse {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
  authenticated: boolean;
  tmdbConfigured: boolean;
}

interface StreamReportItem {
  id: number;
  media_id: number;
  media_type: 'movie' | 'tv';
  title: string;
  season_number: number;
  episode_number: number;
  reason: string;
  notes: string | null;
  server_id: string | null;
  provider_key: string | null;
  status: 'open' | 'resolved';
  created_at: number;
}

interface AdminOverview {
  stats: { usersCount: number; visitorsCount: number; pageviewsCount: number; openReportsCount?: number };
  mostWatched: { media_id: number; media_type: string; title: string; plays: number }[];
  featured: { id: number; media_id: number; media_type: string; title: string; release_year: string; rating: number }[];
  providers: { id: string; name: string; tmdb_provider_id: number; is_enabled: number }[];
  sources: {
    id: string;
    provider_name: string;
    media_type: string;
    media_id: number;
    stream_url: string;
    stream_type: string;
    status: string;
    is_test_media: number;
  }[];
  embedServers?: EmbedServerConfig[];
  announcements: { id: number; title: string; message: string; severity: string; created_at: number }[];
  settings: { key: string; value: string }[];
  errors: { id: number; source: string; message: string; context: string | null; created_at: number }[];
  reports?: StreamReportItem[];
  adminUsers?: { id: string; email: string; username: string; created_at: number }[];
  tmdbConfigured: boolean;
}

export const AdminPage: React.FC = () => {
  const { adminToken, authToken, user, setAdminToken, applyAdminSession, logout, refreshBootstrap } = useApp();
  const effectiveToken = adminToken || (user?.role === 'admin' ? authToken : null);
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [email, setEmail] = useState('9stream.online@gmail.com');
  const [username, setUsername] = useState('Admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'reports' | 'embedServers' | 'hero' | 'providers' | 'sources' | 'announcements' | 'settings' | 'errors'
  >('overview');
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'resolved'>('all');

  // Form states
  const [heroMediaId, setHeroMediaId] = useState('550');
  const [heroType, setHeroType] = useState<'movie' | 'tv'>('movie');
  const [heroTitle, setHeroTitle] = useState('');
  const [heroOverview, setHeroOverview] = useState('');
  const [heroYear, setHeroYear] = useState('1999');
  const [heroRating, setHeroRating] = useState('8.4');

  const [srcProvider, setSrcProvider] = useState('');
  const [srcType, setSrcType] = useState<'all' | 'movie' | 'tv'>('movie');
  const [srcMediaId, setSrcMediaId] = useState('550');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcFormat, setSrcFormat] = useState<'hls' | 'mp4' | 'dash'>('hls');
  const [srcQuality, setSrcQuality] = useState('1080p');
  const [srcError, setSrcError] = useState<string | null>(null);

  const [editingEmbedId, setEditingEmbedId] = useState<string | null>(null);
  const [embedName, setEmbedName] = useState('');
  const [embedMovieUrl, setEmbedMovieUrl] = useState('');
  const [embedTvUrl, setEmbedTvUrl] = useState('');
  const [embedBadge, setEmbedBadge] = useState('1080p');
  const [embedDotColor, setEmbedDotColor] = useState('#38BDF8');
  const [embedOrder, setEmbedOrder] = useState('10');
  const [embedEnabled, setEmbedEnabled] = useState(true);
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [embedSaving, setEmbedSaving] = useState(false);

  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');

  const [newAdminEmail, setNewAdminEmail] = useState('9stream.online@gmail.com');
  const [newAdminUsername, setNewAdminUsername] = useState('Admin');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminMsg, setNewAdminMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useDocumentSeo('Admin Dashboard | TMOVIES', 'TMOVIES server-authorized administration console.', '/admin', null, true);

  const loadStatus = useCallback(async () => {
    const res = await fetch('/api/admin/status', {
      headers: effectiveToken ? { Authorization: `Bearer ${effectiveToken}` } : {},
    });
    const data = await res.json();
    setStatus(data);
  }, [effectiveToken]);

  const loadOverview = useCallback(async () => {
    if (!effectiveToken) return;
    const res = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${effectiveToken}` },
    });
    if (res.status === 401 || res.status === 403) {
      setAdminToken(null);
      return;
    }
    const data = await res.json();
    setOverview(data);
  }, [effectiveToken, setAdminToken]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (effectiveToken) loadOverview();
  }, [effectiveToken, loadOverview]);

  const handleClaimOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const isUnclaimed = status?.mode === 'unclaimed';
    if (isUnclaimed && password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    const endpoint = isUnclaimed ? '/api/admin/claim' : '/api/admin/login';
    const payload = isUnclaimed
      ? { email, username, password }
      : { email: email.trim() || undefined, password };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'Authorization failed');
      return;
    }
    await applyAdminSession(data.token, data.user || null);
    setPassword('');
    setConfirmPassword('');
    await loadStatus();
  };

  if (!status) {
    return (
      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-12">
        <div className="h-40 rounded-xl bg-[#0B0D11] animate-pulse" />
      </main>
    );
  }

  if (!effectiveToken || !status.authenticated) {
    const isUnclaimed = status.mode === 'unclaimed';
    return (
      <main className="max-w-md mx-auto px-4 py-16">
        <div className="rounded-xl bg-[#0B0D11] border border-white/12 p-6">
          <div className="flex items-center gap-2.5 text-[#F5C400] mb-2">
            <Shield className="w-5 h-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">Server-Authorized Access</span>
          </div>
          <h1 className="font-display text-xl font-bold text-white">
            {isUnclaimed ? 'Create Admin Account' : 'Administrator Sign In'}
          </h1>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed">
            {isUnclaimed
              ? 'No administrator account is configured yet. Create your administrator account below using your email and a strong password (minimum 8 characters).'
              : status.mode === 'env'
              ? 'Enter the server administrator passcode configured in Secrets, or sign in via Account with an admin user.'
              : 'Sign in with your administrator email and password to manage hero slides, video sources, providers, and site configuration.'}
          </p>

          <form onSubmit={handleClaimOrLogin} className="mt-5 space-y-3">
            {status.mode !== 'env' && (
              <div>
                <label htmlFor="admin-email" className="block text-xs text-slate-400 mb-1">
                  Admin Email {isUnclaimed ? '' : '(optional if using passcode)'}
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required={isUnclaimed}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="9stream.online@gmail.com"
                  className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/12 text-sm text-white focus:border-[#F5C400] focus:outline-none"
                />
              </div>
            )}

            {isUnclaimed && (
              <div>
                <label htmlFor="admin-username" className="block text-xs text-slate-400 mb-1">
                  Admin Username
                </label>
                <input
                  id="admin-username"
                  type="text"
                  required
                  minLength={2}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Admin"
                  className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/12 text-sm text-white focus:border-[#F5C400] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="admin-passcode" className="block text-xs text-slate-400 mb-1">
                {isUnclaimed ? 'New Admin Password (min 8 characters)' : 'Admin Password'}
              </label>
              <input
                id="admin-passcode"
                type="password"
                required
                minLength={isUnclaimed ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/12 text-sm text-white focus:border-[#F5C400] focus:outline-none"
              />
            </div>

            {isUnclaimed && (
              <div>
                <label htmlFor="admin-passcode-confirm" className="block text-xs text-slate-400 mb-1">
                  Confirm Admin Password
                </label>
                <input
                  id="admin-passcode-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/12 text-sm text-white focus:border-[#F5C400] focus:outline-none"
                />
              </div>
            )}

            {authError && <div className="text-xs text-red-400">{authError}</div>}
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#F5C400] hover:bg-[#ffd633] text-black text-xs font-bold transition-colors cursor-pointer"
            >
              {isUnclaimed ? 'Create Admin Account & Open Console' : 'Unlock Admin Console'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Admin Console
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage featured content, streaming providers, authorized video sources, announcements, and platform settings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAdminToken(null);
            if (user?.role === 'admin') logout();
          }}
          className="px-4 py-2 rounded-lg bg-[#111419] border border-white/12 text-xs font-semibold text-slate-200 hover:text-white self-start cursor-pointer"
        >
          Lock Console
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-white/10 mb-6">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'reports', label: 'Stream Reports', badge: overview?.stats.openReportsCount || 0 },
          { id: 'embedServers', label: 'Embed Servers' },
          { id: 'hero', label: 'Hero Slides' },
          { id: 'providers', label: 'Providers' },
          { id: 'sources', label: 'Video Sources' },
          { id: 'announcements', label: 'Announcements' },
          { id: 'settings', label: 'Integrations & Settings' },
          { id: 'errors', label: 'Error Logs' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as typeof activeTab)}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === t.id
                ? 'border-sky-400 text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <span>{t.label}</span>
            {typeof t.badge === 'number' && t.badge > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[#F5C400] text-black text-[10px] font-black tabular-nums leading-none">
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {!overview ? (
        <div className="h-48 rounded-xl bg-[#0B0D11] animate-pulse" />
      ) : (
        <>
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {(!overview.adminUsers || overview.adminUsers.length === 0) && (
                <div className="rounded-xl bg-[#F5C400]/10 border border-[#F5C400]/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#F5C400] uppercase tracking-wider">
                      Personal Admin Login
                    </div>
                    <p className="text-xs text-slate-200 mt-1">
                      Create an email + password admin account for <span className="font-semibold text-white">9stream.online@gmail.com</span> so you can also sign in via Account.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="px-4 py-2 rounded-lg bg-[#F5C400] hover:bg-[#ffd633] text-black text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Create Admin User
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Users className="w-4 h-4 text-sky-400" />
                    Registered Users
                  </div>
                  <div className="mt-2 text-2xl font-bold text-white tabular-nums">{overview.stats.usersCount}</div>
                </div>
                <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Tv className="w-4 h-4 text-sky-400" />
                    Unique Visitors
                  </div>
                  <div className="mt-2 text-2xl font-bold text-white tabular-nums">{overview.stats.visitorsCount}</div>
                </div>
                <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Film className="w-4 h-4 text-sky-400" />
                    Tracked Pageviews
                  </div>
                  <div className="mt-2 text-2xl font-bold text-white tabular-nums">{overview.stats.pageviewsCount}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('reports')}
                  className="text-left rounded-xl bg-[#0B0D11] border border-white/10 hover:border-[#F5C400]/50 p-5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Flag className="w-4 h-4 text-[#F5C400]" />
                    Open Stream Reports
                  </div>
                  <div className="mt-2 text-2xl font-bold text-white tabular-nums">
                    {overview.stats.openReportsCount ?? 0}
                  </div>
                </button>
              </div>

              <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <h2 className="font-display text-base font-bold text-white mb-3">Most Watched Content</h2>
                {overview.mostWatched.length === 0 ? (
                  <p className="text-xs text-slate-400">No playback events recorded yet.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className="py-2">Title</th>
                        <th className="py-2">Type</th>
                        <th className="py-2 text-right">Plays</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/8">
                      {overview.mostWatched.map((row) => (
                        <tr key={`${row.media_type}-${row.media_id}`}>
                          <td className="py-2.5 text-white font-medium">{row.title || `#${row.media_id}`}</td>
                          <td className="py-2.5 text-slate-400 uppercase">{row.media_type}</td>
                          <td className="py-2.5 text-right text-slate-200 tabular-nums">{row.plays}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {activeTab === 'reports' && (() => {
            const allReports = overview.reports || [];
            const openCount = allReports.filter((r) => r.status === 'open').length;
            const resolvedCount = allReports.filter((r) => r.status === 'resolved').length;
            const visibleReports =
              reportFilter === 'all' ? allReports : allReports.filter((r) => r.status === reportFilter);

            return (
              <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2 text-[#F5C400] text-xs font-semibold">
                    <Flag className="w-4 h-4" />
                    <span>User Stream Issue Reports</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([
                      { id: 'all', label: `All (${allReports.length})` },
                      { id: 'open', label: `Open (${openCount})` },
                      { id: 'resolved', label: `Resolved (${resolvedCount})` },
                    ] as const).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setReportFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                          reportFilter === f.id
                            ? 'bg-[#F5C400] text-black border-[#F5C400]'
                            : 'bg-[#111419] text-slate-300 border-white/10 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleReports.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4">
                    {allReports.length === 0
                      ? 'No stream issue reports submitted yet. Reports submitted from the player "Report a problem" modal appear here.'
                      : 'No reports match the selected filter.'}
                  </p>
                ) : (
                  <div className="divide-y divide-white/8">
                    {visibleReports.map((rep) => {
                      const watchHref =
                        rep.media_type === 'tv'
                          ? buildWatchUrl('tv', rep.media_id, Math.max(1, rep.season_number || 1), Math.max(1, rep.episode_number || 1))
                          : buildWatchUrl('movie', rep.media_id);
                      const isResolved = rep.status === 'resolved';
                      return (
                        <div key={rep.id} className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                                  isResolved
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                    : 'bg-amber-400/15 border-amber-400/40 text-[#F5C400]'
                                }`}
                              >
                                {isResolved ? 'Resolved' : 'Open'}
                              </span>
                              <Link
                                to={watchHref}
                                className="text-sm font-semibold text-white hover:text-[#F5C400] inline-flex items-center gap-1 transition-colors"
                              >
                                <span>{rep.title}</span>
                                {rep.media_type === 'tv' && (
                                  <span className="text-xs text-[#F5C400] tabular-nums">
                                    S{rep.season_number || 1}E{rep.episode_number || 1}
                                  </span>
                                )}
                                <ExternalLink className="w-3 h-3 opacity-70" />
                              </Link>
                              <span className="text-[11px] text-slate-500 uppercase tabular-nums">
                                {rep.media_type} #{rep.media_id}
                              </span>
                            </div>

                            <div className="text-xs font-medium text-slate-200">{rep.reason}</div>

                            {rep.notes && (
                              <p className="text-xs text-slate-400 bg-[#111419] border border-white/8 rounded-lg px-3 py-2 max-w-2xl whitespace-pre-wrap break-words">
                                {rep.notes}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                              {rep.server_id && <span>Server: {rep.server_id}</span>}
                              {rep.provider_key && (
                                <>
                                  <span>·</span>
                                  <span>Provider: {rep.provider_key}</span>
                                </>
                              )}
                              <span>·</span>
                              <span>{new Date(rep.created_at).toLocaleString()}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`/api/admin/reports/${rep.id}`, {
                                  method: 'PATCH',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${effectiveToken}`,
                                  },
                                  body: JSON.stringify({ status: isResolved ? 'open' : 'resolved' }),
                                });
                                await loadOverview();
                              }}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                isResolved
                                  ? 'bg-[#111419] border-white/12 text-slate-300 hover:text-white'
                                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                              }`}
                            >
                              {isResolved ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Reopen
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Mark Resolved
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`/api/admin/reports/${rep.id}`, {
                                  method: 'DELETE',
                                  headers: { Authorization: `Bearer ${effectiveToken}` },
                                });
                                await loadOverview();
                              }}
                              className="p-2 text-slate-400 hover:text-red-400 cursor-pointer"
                              aria-label={`Delete report ${rep.id}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {activeTab === 'hero' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await fetch('/api/admin/hero', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${effectiveToken}` },
                    body: JSON.stringify({
                      mediaId: Number(heroMediaId),
                      mediaType: heroType,
                      title: heroTitle,
                      overview: heroOverview,
                      releaseYear: heroYear,
                      rating: Number(heroRating),
                    }),
                  });
                  setHeroTitle('');
                  setHeroOverview('');
                  await loadOverview();
                }}
                className="lg:col-span-5 rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-3"
              >
                <h2 className="font-display text-base font-bold text-white">Add Featured Hero Slide</h2>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">TMDB ID</label>
                    <input
                      type="number"
                      required
                      value={heroMediaId}
                      onChange={(e) => setHeroMediaId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Type</label>
                    <select
                      value={heroType}
                      onChange={(e) => setHeroType(e.target.value as 'movie' | 'tv')}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                    >
                      <option value="movie">Movie</option>
                      <option value="tv">TV Series</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={heroTitle}
                    onChange={(e) => setHeroTitle(e.target.value)}
                    placeholder="Fight Club"
                    className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Overview</label>
                  <textarea
                    rows={3}
                    value={heroOverview}
                    onChange={(e) => setHeroOverview(e.target.value)}
                    className="w-full p-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={heroYear}
                    onChange={(e) => setHeroYear(e.target.value)}
                    placeholder="Year"
                    className="h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={heroRating}
                    onChange={(e) => setHeroRating(e.target.value)}
                    placeholder="Rating"
                    className="h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                </div>
                <button type="submit" className="w-full py-2.5 rounded-lg bg-white text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5">
                  <Plus className="w-3.5 h-3.5" />
                  Add Hero Slide
                </button>
              </form>

              <div className="lg:col-span-7 rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <h2 className="font-display text-base font-bold text-white mb-3">Active Custom Slides</h2>
                {overview.featured.length === 0 ? (
                  <p className="text-xs text-slate-400">No custom overrides set — homepage uses trending catalog slides automatically.</p>
                ) : (
                  <div className="divide-y divide-white/8">
                    {overview.featured.map((slide) => (
                      <div key={slide.id} className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-semibold text-white">{slide.title}</div>
                          <div className="text-xs text-slate-400 tabular-nums">
                            {slide.media_type.toUpperCase()} #{slide.media_id} · {slide.release_year} · ★ {slide.rating}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await fetch(`/api/admin/hero/${slide.id}`, {
                              method: 'DELETE',
                              headers: { Authorization: `Bearer ${effectiveToken}` },
                            });
                            await loadOverview();
                          }}
                          className="p-2 text-slate-400 hover:text-red-400"
                          aria-label={`Delete slide ${slide.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'providers' && (
            <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
              <h2 className="font-display text-base font-bold text-white mb-4">Streaming Provider Display</h2>
              <div className="divide-y divide-white/8">
                {overview.providers.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">{p.name}</div>
                      <div className="text-xs text-slate-400 tabular-nums">TMDB Provider ID: {p.tmdb_provider_id}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/admin/providers/${p.id}`, {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${effectiveToken}` },
                          body: JSON.stringify({ is_enabled: !p.is_enabled }),
                        });
                        await loadOverview();
                        await refreshBootstrap();
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border ${
                        p.is_enabled
                          ? 'bg-sky-400 text-slate-950 border-sky-400'
                          : 'bg-[#111419] text-slate-400 border-white/10'
                      }`}
                    >
                      {p.is_enabled ? 'Enabled' : 'Hidden'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'sources' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSrcError(null);
                  const res = await fetch('/api/admin/sources', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${effectiveToken}` },
                    body: JSON.stringify({
                      providerName: srcProvider,
                      mediaType: srcType,
                      mediaId: Number(srcMediaId),
                      streamUrl: srcUrl,
                      streamType: srcFormat,
                      quality: srcQuality,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setSrcError(data.error || 'Failed to add source');
                    return;
                  }
                  setSrcProvider('');
                  setSrcUrl('');
                  await loadOverview();
                }}
                className="lg:col-span-5 rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold">
                  <Server className="w-4 h-4" />
                  Add Authorized Video Endpoint
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Provider Name</label>
                  <input
                    type="text"
                    required
                    value={srcProvider}
                    onChange={(e) => setSrcProvider(e.target.value)}
                    placeholder="CDN Primary Node"
                    className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Media Type</label>
                    <select
                      value={srcType}
                      onChange={(e) => setSrcType(e.target.value as 'all' | 'movie' | 'tv')}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                    >
                      <option value="movie">Movie</option>
                      <option value="tv">TV Series</option>
                      <option value="all">All</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">TMDB ID (0 = global)</label>
                    <input
                      type="number"
                      required
                      value={srcMediaId}
                      onChange={(e) => setSrcMediaId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Stream Manifest / Media URL</label>
                  <input
                    type="text"
                    required
                    value={srcUrl}
                    onChange={(e) => setSrcUrl(e.target.value)}
                    placeholder="https://cdn.example.com/master.m3u8"
                    className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={srcFormat}
                    onChange={(e) => setSrcFormat(e.target.value as 'hls' | 'mp4' | 'dash')}
                    className="h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  >
                    <option value="hls">HLS (.m3u8)</option>
                    <option value="mp4">MP4</option>
                    <option value="dash">DASH (.mpd)</option>
                  </select>
                  <input
                    type="text"
                    value={srcQuality}
                    onChange={(e) => setSrcQuality(e.target.value)}
                    placeholder="1080p, 720p"
                    className="h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                  />
                </div>
                {srcError && <div className="text-xs text-red-400">{srcError}</div>}
                <button type="submit" className="w-full py-2.5 rounded-lg bg-white text-slate-950 text-xs font-semibold">
                  Register Source
                </button>
              </form>

              <div className="lg:col-span-7 rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <h2 className="font-display text-base font-bold text-white mb-3">Configured Video Sources</h2>
                <div className="divide-y divide-white/8">
                  {overview.sources.map((s) => (
                    <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{s.provider_name}</div>
                        <div className="text-xs text-slate-400 truncate font-mono">
                          {s.stream_type.toUpperCase()} · ID:{s.media_id} · {s.stream_url}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/admin/sources/${s.id}`, {
                            method: 'DELETE',
                            headers: { Authorization: `Bearer ${effectiveToken}` },
                          });
                          await loadOverview();
                        }}
                        className="p-2 text-slate-400 hover:text-red-400 shrink-0"
                        aria-label={`Delete source ${s.provider_name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'embedServers' && (() => {
            const resetEmbedForm = () => {
              setEditingEmbedId(null);
              setEmbedName('');
              setEmbedMovieUrl('');
              setEmbedTvUrl('');
              setEmbedBadge('1080p');
              setEmbedDotColor('#38BDF8');
              setEmbedOrder('10');
              setEmbedEnabled(true);
              setEmbedError(null);
            };
            const embedList = overview.embedServers || [];
            return (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (embedSaving) return;
                    setEmbedError(null);
                    setEmbedSaving(true);
                    try {
                      const url = editingEmbedId
                        ? `/api/admin/embed-servers/${editingEmbedId}`
                        : '/api/admin/embed-servers';
                      const method = editingEmbedId ? 'PUT' : 'POST';
                      const res = await fetch(url, {
                        method,
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${effectiveToken}`,
                        },
                        body: JSON.stringify({
                          name: embedName,
                          movieUrlTemplate: embedMovieUrl,
                          tvUrlTemplate: embedTvUrl,
                          badge: embedBadge,
                          dotColor: embedDotColor,
                          order: Number(embedOrder || 10),
                          enabled: embedEnabled,
                        }),
                      });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        setEmbedError(data.error || 'Failed to save embed server.');
                        return;
                      }
                      resetEmbedForm();
                      await loadOverview();
                      await refreshBootstrap();
                    } catch {
                      setEmbedError('Network error while saving embed server.');
                    } finally {
                      setEmbedSaving(false);
                    }
                  }}
                  className="lg:col-span-5 rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-3 self-start"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[#F5C400] text-xs font-semibold">
                      <Server className="w-4 h-4" />
                      <span>{editingEmbedId ? 'Edit Embed Server' : 'Add New Embed Server'}</span>
                    </div>
                    {editingEmbedId && (
                      <button
                        type="button"
                        onClick={resetEmbedForm}
                        className="text-[11px] font-semibold text-slate-400 hover:text-white cursor-pointer"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  <div>
                    <label htmlFor="embed-name" className="block text-[11px] text-slate-400 mb-1">
                      Server Name
                    </label>
                    <input
                      id="embed-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={embedName}
                      onChange={(e) => setEmbedName(e.target.value)}
                      placeholder="e.g. VidSrc Pro"
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-[#F5C400] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="embed-movie-url" className="block text-[11px] text-slate-400 mb-1">
                      Movie URL Template (HTTPS, uses {'{id}'})
                    </label>
                    <input
                      id="embed-movie-url"
                      type="text"
                      value={embedMovieUrl}
                      onChange={(e) => setEmbedMovieUrl(e.target.value)}
                      placeholder="https://example.com/embed/movie/{id}"
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white font-mono focus:border-[#F5C400] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="embed-tv-url" className="block text-[11px] text-slate-400 mb-1">
                      TV URL Template (HTTPS, uses {'{id}'}, {'{season}'}, {'{episode}'})
                    </label>
                    <input
                      id="embed-tv-url"
                      type="text"
                      value={embedTvUrl}
                      onChange={(e) => setEmbedTvUrl(e.target.value)}
                      placeholder="https://example.com/embed/tv/{id}/{season}/{episode}"
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white font-mono focus:border-[#F5C400] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label htmlFor="embed-badge" className="block text-[11px] text-slate-400 mb-1">
                        Quality Badge
                      </label>
                      <input
                        id="embed-badge"
                        type="text"
                        value={embedBadge}
                        onChange={(e) => setEmbedBadge(e.target.value)}
                        placeholder="1080p"
                        className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-[#F5C400] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="embed-color" className="block text-[11px] text-slate-400 mb-1">
                        Dot Color
                      </label>
                      <input
                        id="embed-color"
                        type="text"
                        value={embedDotColor}
                        onChange={(e) => setEmbedDotColor(e.target.value)}
                        placeholder="#38BDF8"
                        className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white font-mono focus:border-[#F5C400] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="embed-order" className="block text-[11px] text-slate-400 mb-1">
                        Sort Order
                      </label>
                      <input
                        id="embed-order"
                        type="number"
                        min={0}
                        max={9999}
                        value={embedOrder}
                        onChange={(e) => setEmbedOrder(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-[#F5C400] focus:outline-none"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={embedEnabled}
                      onChange={(e) => setEmbedEnabled(e.target.checked)}
                      className="rounded border-white/20 bg-[#111419] accent-[#F5C400]"
                    />
                    <span>Show in Watch page Embed Server dropdown</span>
                  </label>

                  {embedError && <div className="text-xs text-red-400">{embedError}</div>}

                  <button
                    type="submit"
                    disabled={embedSaving}
                    className="w-full py-2.5 rounded-lg bg-[#F5C400] hover:bg-[#ffd633] disabled:opacity-60 text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{embedSaving ? 'Saving...' : editingEmbedId ? 'Save Changes' : 'Add Embed Server'}</span>
                  </button>
                </form>

                <div className="lg:col-span-7 rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="font-display text-base font-bold text-white">
                      Configured Embed Servers ({embedList.length})
                    </h2>
                  </div>

                  {embedList.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No embed servers configured. Add one on the left to display it in the Watch page Embed Server dropdown.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/8">
                      {embedList.map((srv) => (
                        <div key={srv.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: srv.dotColor || '#38BDF8' }}
                              />
                              <span className="text-sm font-semibold text-white">{srv.name}</span>
                              {srv.badge && (
                                <span className="px-1.5 py-0.5 rounded bg-white/8 text-[10px] font-bold text-slate-200">
                                  {srv.badge}
                                </span>
                              )}
                              <span className="text-[10px] font-mono text-slate-500">Order #{srv.order}</span>
                            </div>
                            {srv.movieUrlTemplate && (
                              <div className="text-[11px] text-slate-400 font-mono truncate mt-1">
                                Movie: {srv.movieUrlTemplate}
                              </div>
                            )}
                            {srv.tvUrlTemplate && (
                              <div className="text-[11px] text-slate-400 font-mono truncate">
                                TV: {srv.tvUrlTemplate}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`/api/admin/embed-servers/${srv.id}`, {
                                  method: 'PUT',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${effectiveToken}`,
                                  },
                                  body: JSON.stringify({ enabled: !srv.enabled }),
                                });
                                await loadOverview();
                                await refreshBootstrap();
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                srv.enabled
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : 'bg-[#111419] text-slate-400 border-white/10'
                              }`}
                            >
                              {srv.enabled ? 'Enabled' : 'Hidden'}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingEmbedId(srv.id);
                                setEmbedName(srv.name);
                                setEmbedMovieUrl(srv.movieUrlTemplate || '');
                                setEmbedTvUrl(srv.tvUrlTemplate || '');
                                setEmbedBadge(srv.badge || '1080p');
                                setEmbedDotColor(srv.dotColor || '#38BDF8');
                                setEmbedOrder(String(srv.order ?? 10));
                                setEmbedEnabled(Boolean(srv.enabled));
                                setEmbedError(null);
                              }}
                              className="p-2 rounded-lg text-slate-300 hover:text-[#F5C400] hover:bg-white/5 cursor-pointer"
                              aria-label={`Edit embed server ${srv.name}`}
                              title="Edit server"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                await fetch(`/api/admin/embed-servers/${srv.id}`, {
                                  method: 'DELETE',
                                  headers: { Authorization: `Bearer ${effectiveToken}` },
                                });
                                if (editingEmbedId === srv.id) resetEmbedForm();
                                await loadOverview();
                                await refreshBootstrap();
                              }}
                              className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-white/5 cursor-pointer"
                              aria-label={`Delete embed server ${srv.name}`}
                              title="Delete server"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {activeTab === 'announcements' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await fetch('/api/admin/announcements', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${effectiveToken}` },
                    body: JSON.stringify({ title: annTitle, message: annMessage, severity: 'info' }),
                  });
                  setAnnTitle('');
                  setAnnMessage('');
                  await loadOverview();
                  await refreshBootstrap();
                }}
                className="lg:col-span-5 rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold">
                  <Megaphone className="w-4 h-4" />
                  Post Platform Announcement
                </div>
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Announcement title"
                  className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                />
                <textarea
                  rows={3}
                  required
                  value={annMessage}
                  onChange={(e) => setAnnMessage(e.target.value)}
                  placeholder="Message displayed on homepage..."
                  className="w-full p-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
                />
                <button type="submit" className="w-full py-2.5 rounded-lg bg-white text-slate-950 text-xs font-semibold">
                  Publish Announcement
                </button>
              </form>

              <div className="lg:col-span-7 rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-3">
                <h2 className="font-display text-base font-bold text-white">Active Announcements</h2>
                {overview.announcements.map((a) => (
                  <div key={a.id} className="py-2.5 border-b border-white/8 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">{a.title}</div>
                      <div className="text-xs text-slate-400">{a.message}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/admin/announcements/${a.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${effectiveToken}` },
                        });
                        await loadOverview();
                        await refreshBootstrap();
                      }}
                      className="p-2 text-slate-400 hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-6">
              <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold mb-2">
                  <KeyRound className="w-4 h-4" />
                  External API Integrations
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">TMDB Metadata API</div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {overview.tmdbConfigured
                        ? 'Server environment variable TMDB_API_KEY is active and serving live TMDB metadata.'
                        : 'TMDB_API_KEY is not set on the server. Add TMDB_API_KEY to your server secrets or Cloudflare Worker environment variables to enable live catalog metadata.'}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${
                      overview.tmdbConfigured
                        ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                        : 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                    }`}
                  >
                    {overview.tmdbConfigured ? 'Connected (Server Env)' : 'Preview Fallback Active'}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <div className="flex items-center gap-2 text-[#F5C400] text-xs font-semibold mb-3">
                  <Users className="w-4 h-4" />
                  Administrator Accounts
                </div>
                {overview.adminUsers && overview.adminUsers.length > 0 ? (
                  <div className="divide-y divide-white/8 text-xs mb-4">
                    {overview.adminUsers.map((u) => (
                      <div key={u.id} className="py-2 flex items-center justify-between gap-4">
                        <div>
                          <span className="font-semibold text-white">{u.username}</span>
                          <span className="ml-2 text-slate-400">{u.email}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-[10px] font-bold uppercase text-amber-300">
                          Admin
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 mb-4">
                    No database admin user created yet. Add one below to sign in with email and password via Profile or Admin Console.
                  </p>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setNewAdminMsg(null);
                    const res = await fetch('/api/admin/accounts', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${effectiveToken}`,
                      },
                      body: JSON.stringify({
                        email: newAdminEmail,
                        username: newAdminUsername,
                        password: newAdminPassword,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) {
                      setNewAdminMsg({ ok: false, text: data.error || 'Failed to create admin user.' });
                      return;
                    }
                    setNewAdminPassword('');
                    setNewAdminMsg({ ok: true, text: `Admin account created for ${data.user.email}.` });
                    await loadOverview();
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
                >
                  <div>
                    <label htmlFor="create-admin-email" className="block text-[11px] text-slate-400 mb-1">
                      Email
                    </label>
                    <input
                      id="create-admin-email"
                      type="email"
                      required
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-[#F5C400] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="create-admin-user" className="block text-[11px] text-slate-400 mb-1">
                      Username
                    </label>
                    <input
                      id="create-admin-user"
                      type="text"
                      required
                      minLength={2}
                      value={newAdminUsername}
                      onChange={(e) => setNewAdminUsername(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-[#F5C400] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="create-admin-pass" className="block text-[11px] text-slate-400 mb-1">
                      Password (min 8 chars)
                    </label>
                    <input
                      id="create-admin-pass"
                      type="password"
                      required
                      minLength={8}
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-[#F5C400] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-lg bg-[#F5C400] hover:bg-[#ffd633] text-black text-xs font-bold transition-colors cursor-pointer"
                  >
                    Create Admin User
                  </button>
                </form>
                {newAdminMsg && (
                  <div className={`mt-2 text-xs ${newAdminMsg.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                    {newAdminMsg.text}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
                <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold mb-3">
                  <Settings className="w-4 h-4" />
                  Website Settings
                </div>
                <div className="divide-y divide-white/8 text-xs">
                  {overview.settings.map((s) => (
                    <div key={s.key} className="py-2.5 flex items-center justify-between gap-4">
                      <span className="font-mono text-slate-400">{s.key}</span>
                      <span className="text-white font-medium">{s.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'errors' && (
            <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
              <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold mb-3">
                <AlertTriangle className="w-4 h-4" />
                Recent Application Errors
              </div>
              {overview.errors.length === 0 ? (
                <p className="text-xs text-slate-400">No server or API errors logged.</p>
              ) : (
                <div className="divide-y divide-white/8 text-xs">
                  {overview.errors.map((err) => (
                    <div key={err.id} className="py-2.5">
                      <div className="flex justify-between text-slate-300">
                        <span className="font-semibold text-white">{err.source}</span>
                        <span className="tabular-nums text-slate-500">{new Date(err.created_at).toLocaleString()}</span>
                      </div>
                      <div className="text-slate-400 mt-0.5">{err.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
};
