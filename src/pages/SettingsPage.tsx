import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Lock } from 'lucide-react';
import { useApp, useDocumentSeo } from '../context/AppContext';
import { SUBTITLE_LANGUAGE_OPTIONS } from '../utils/streamUtils';

export const SettingsPage: React.FC = () => {
  const { preferences, updatePreferences, user, login, register } = useApp();
  const [savedNotice, setSavedNotice] = useState(false);

  // Auth gate state for unregistered visitors
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useDocumentSeo(
    'Playback & Account Settings | TMOVIES',
    'Customize subtitle language, autoplay next episode, playback quality, reduced motion, and privacy settings.',
    '/settings',
    null,
    true
  );

  const handleChange = async (patch: Partial<typeof preferences>) => {
    await updatePreferences(patch);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      const res =
        authMode === 'login'
          ? await login(email, password)
          : await register(email, username, password);
      if (!res.ok) {
        setAuthError(res.error || 'Authentication failed');
      } else {
        setPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <main className="max-w-md mx-auto px-4 sm:px-6 py-12">
        <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-6">
          <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold uppercase tracking-wider mb-2">
            <Lock className="w-4 h-4" />
            <span>Registered Members Only</span>
          </div>
          <h1 className="font-display text-xl font-bold text-white">
            Sign in to access Settings
          </h1>
          <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
            Playback and privacy settings are available to registered users only. Sign in or create a free account to customize your subtitle, quality, and privacy preferences.
          </p>

          <div className="mt-4 grid grid-cols-2 rounded-lg bg-[#050607] p-1 border border-white/8 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
              }}
              className={`py-2 rounded-md cursor-pointer ${
                authMode === 'login' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError(null);
              }}
              className={`py-2 rounded-md cursor-pointer ${
                authMode === 'register' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="settings-auth-email" className="block text-xs text-slate-400 mb-1">
                Email
              </label>
              <input
                id="settings-auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/10 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            {authMode === 'register' && (
              <div>
                <label htmlFor="settings-auth-username" className="block text-xs text-slate-400 mb-1">
                  Username
                </label>
                <input
                  id="settings-auth-username"
                  type="text"
                  required
                  minLength={2}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/10 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="settings-auth-password" className="block text-xs text-slate-400 mb-1">
                Password
              </label>
              <input
                id="settings-auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/10 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            {authError && <div className="text-xs text-red-400">{authError}</div>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              {submitting ? 'Please wait...' : authMode === 'login' ? 'Sign In & Open Settings' : 'Create Account & Open Settings'}
            </button>
          </form>

          <div className="mt-4 text-center">
            <Link to="/profile" className="text-xs text-slate-400 hover:text-white underline underline-offset-4">
              Go to Account Page
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-[900px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Settings
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Synced to your account ({user.username}).
          </p>
        </div>
        {savedNotice && (
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
            <Check className="w-4 h-4" />
            Saved
          </div>
        )}
      </div>

      <div className="space-y-4">
        <section className="rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-white">Playback Preferences</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="pref-sub-lang" className="block text-xs text-slate-400 mb-1">
                Preferred Subtitle Language
              </label>
              <select
                id="pref-sub-lang"
                value={preferences.preferred_subtitle_lang}
                onChange={(e) => handleChange({ preferred_subtitle_lang: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
              >
                <option value="off">Off</option>
                {SUBTITLE_LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pref-quality" className="block text-xs text-slate-400 mb-1">
                Default Playback Quality
              </label>
              <select
                id="pref-quality"
                value={preferences.default_quality}
                onChange={(e) => handleChange({ default_quality: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
              >
                <option value="auto">Auto (Adaptive)</option>
                <option value="1080p">1080p HD</option>
                <option value="720p">720p</option>
                <option value="480p">480p</option>
              </select>
            </div>

            <div>
              <label htmlFor="pref-audio" className="block text-xs text-slate-400 mb-1">
                Default Audio Language
              </label>
              <select
                id="pref-audio"
                value={preferences.default_audio_lang}
                onChange={(e) => handleChange({ default_audio_lang: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white"
              >
                <option value="en">English</option>
                <option value="ja">Japanese</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="de">German</option>
              </select>
            </div>
          </div>

          <div className="pt-2 space-y-3 divide-y divide-white/8">
            <label className="flex items-center justify-between gap-4 pt-2 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-white">Autoplay Next Episode</div>
                <div className="text-xs text-slate-400">Automatically queue the next TV episode with a countdown when one ends.</div>
              </div>
              <input
                type="checkbox"
                checked={preferences.autoplay_next}
                onChange={(e) => handleChange({ autoplay_next: e.target.checked })}
                className="w-4 h-4 accent-sky-400"
              />
            </label>

            <label className="flex items-center justify-between gap-4 pt-3 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-white">Auto-play on Player Open</div>
                <div className="text-xs text-slate-400">Start playback immediately when an authorized stream is ready.</div>
              </div>
              <input
                type="checkbox"
                checked={preferences.autoplay_video}
                onChange={(e) => handleChange({ autoplay_video: e.target.checked })}
                className="w-4 h-4 accent-sky-400"
              />
            </label>
          </div>
        </section>

        <section className="rounded-xl bg-[#0B0D11] border border-white/10 p-5 space-y-3 divide-y divide-white/8">
          <h2 className="font-display text-base font-bold text-white">Accessibility & Privacy</h2>

          <label className="flex items-center justify-between gap-4 pt-3 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-white">Reduce Motion</div>
              <div className="text-xs text-slate-400">Disable automatic hero carousel transitions and minimize interface motion.</div>
            </div>
            <input
              type="checkbox"
              checked={preferences.reduce_motion}
              onChange={(e) => handleChange({ reduce_motion: e.target.checked })}
              className="w-4 h-4 accent-sky-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 pt-3 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-white">Pause Viewing History</div>
              <div className="text-xs text-slate-400">Prevent newly watched titles from being added to your Viewing History log.</div>
            </div>
            <input
              type="checkbox"
              checked={preferences.privacy_hide_history}
              onChange={(e) => handleChange({ privacy_hide_history: e.target.checked })}
              className="w-4 h-4 accent-sky-400"
            />
          </label>
        </section>
      </div>
    </main>
  );
};
