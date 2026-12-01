import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Trash2, User } from 'lucide-react';
import { useApp, useDocumentSeo } from '../context/AppContext';
import { buildMediaDetailUrl, resolveImageUrl } from '../utils/media';

export const ProfilePage: React.FC = () => {
  const { user, login, register, logout, watchlist, favorites, history, removeHistoryItem } = useApp();
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useDocumentSeo('Account & Viewing History | TMOVIES', 'Manage your TMOVIES account, sync devices, and review viewing history.', '/profile', null, true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        authMode === 'login'
          ? await login(email, password)
          : await register(email, username, password);
      if (!res.ok) {
        setError(res.error || 'Authentication failed');
      } else {
        setPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Account / Auth Panel */}
        <section className="lg:col-span-4 rounded-xl bg-[#0B0D11] border border-white/10 p-6">
          {user ? (
            <div>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-sky-400/20 border border-sky-400/50 flex items-center justify-center text-sky-400">
                  <User className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="font-display text-lg font-bold text-white truncate">{user.username}</h1>
                    {user.role === 'admin' && (
                      <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                        Admin
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 truncate">{user.email}</p>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-3 text-center">
                <div className="rounded-lg bg-[#111419] border border-white/8 p-3">
                  <div className="text-xl font-bold text-white tabular-nums">{watchlist.length}</div>
                  <div className="text-xs text-slate-400 mt-0.5">Watchlist</div>
                </div>
                <div className="rounded-lg bg-[#111419] border border-white/8 p-3">
                  <div className="text-xl font-bold text-white tabular-nums">{favorites.length}</div>
                  <div className="text-xs text-slate-400 mt-0.5">Favorites</div>
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-2">
                {user.role === 'admin' && (
                  <Link
                    to="/admin"
                    className="w-full py-2.5 px-4 rounded-lg bg-[#F5C400] hover:bg-[#ffd633] text-black text-xs font-bold text-center transition-colors"
                  >
                    Open Admin Console
                  </Link>
                )}
                <Link
                  to="/settings"
                  className="w-full py-2.5 px-4 rounded-lg bg-[#111419] hover:bg-[#1A1F28] border border-white/10 text-xs font-semibold text-white text-center"
                >
                  Playback & Privacy Settings
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="w-full py-2.5 px-4 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-semibold text-red-300 inline-flex items-center justify-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                {authMode === 'login' ? 'Sign In to TMOVIES' : 'Create Account'}
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                Optional account sync across devices. Guest watchlists and history continue working locally.
              </p>

              <div className="mt-4 inline-flex p-1 rounded-lg bg-[#111419] border border-white/10 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-md text-xs font-semibold ${
                    authMode === 'login' ? 'bg-white text-slate-950' : 'text-slate-400'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setError(null);
                  }}
                  className={`flex-1 py-1.5 rounded-md text-xs font-semibold ${
                    authMode === 'register' ? 'bg-white text-slate-950' : 'text-slate-400'
                  }`}
                >
                  Sign Up
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="auth-email" className="block text-xs text-slate-400 mb-1">Email</label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>

                {authMode === 'register' && (
                  <div>
                    <label htmlFor="auth-username" className="block text-xs text-slate-400 mb-1">Username</label>
                    <input
                      id="auth-username"
                      type="text"
                      required
                      minLength={2}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="cinema_fan"
                      className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-password" className="block text-xs text-slate-400 mb-1">Password</label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>

                {error && <div className="text-xs text-red-400">{error}</div>}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-lg bg-white hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Processing...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
                </button>
              </form>

              <div className="mt-4 pt-3 border-t border-white/10 text-center">
                <Link to="/admin" className="text-xs text-[#F5C400] hover:underline font-medium">
                  Administrator Console Sign In →
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* Viewing History */}
        <section className="lg:col-span-8 rounded-xl bg-[#0B0D11] border border-white/10 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-bold text-white">Viewing History</h2>
            <span className="text-xs text-slate-400 tabular-nums">{history.length} entries</span>
          </div>

          {history.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No viewing history recorded yet. Titles you watch appear here unless history tracking is paused in Settings.
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {history.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                  <Link
                    to={buildMediaDetailUrl(item.media_type, item.media_id, item.title)}
                    className="flex items-center gap-3 min-w-0 flex-1 group"
                  >
                    <img
                      src={resolveImageUrl(item.poster_path, item.media_id, 'poster', 'w185')}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-10 h-14 object-cover rounded bg-[#111419] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate group-hover:text-sky-400">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-400 tabular-nums mt-0.5">
                        {item.media_type === 'tv'
                          ? `Season ${item.season_number || 1}, Episode ${item.episode_number || 1}`
                          : 'Movie'}{' '}
                        · {new Date(item.watched_at).toLocaleDateString()}
                      </div>
                    </div>
                  </Link>

                  <button
                    type="button"
                    onClick={() => removeHistoryItem(item.id)}
                    aria-label={`Remove ${item.title} from viewing history`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-white/5"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
};
