import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { TmoviesLogo } from './Navbar';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const Footer: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  return (
    <footer className="mt-16 border-t border-white/8 bg-[#050607]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <TmoviesLogo />
            <p className="text-xs text-slate-400 leading-relaxed max-w-xs">
              TMOVIES (tmovies.online) is a modern movie, TV series, and anime discovery platform with modular streaming playback and synchronized Watch Parties.
            </p>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              This product uses the TMDB API for catalog metadata but is not endorsed or certified by TMDB.
            </p>

            {!isInstalled && (isInstallable || isIOS) && (
              <button
                type="button"
                onClick={() => (isInstallable ? install() : setShowIosGuide(true))}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#111419] hover:bg-[#1A1F28] border border-white/12 text-xs font-medium text-white transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                {isIOS ? 'Install on iOS' : 'Install TMOVIES App'}
              </button>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-3">Movies</h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li><Link to="/movies?sort=popular" className="hover:text-white transition-colors">Popular Movies</Link></li>
              <li><Link to="/movies?sort=rating" className="hover:text-white transition-colors">Top Rated Movies</Link></li>
              <li><Link to="/movies?sort=newest" className="hover:text-white transition-colors">Latest Releases</Link></li>
              <li><Link to="/movies?category=upcoming" className="hover:text-white transition-colors">Upcoming Movies</Link></li>
              <li><Link to="/anime" className="hover:text-white transition-colors">Anime Discovery</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-3">Shows & Discovery</h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li><Link to="/series" className="hover:text-white transition-colors">Popular TV Series</Link></li>
              <li><Link to="/tv?sort=rating" className="hover:text-white transition-colors">Top Rated TV Shows</Link></li>
              <li><Link to="/trending" className="hover:text-white transition-colors">Trending Weekly</Link></li>
              <li><Link to="/genres" className="hover:text-white transition-colors">Browse by Genre</Link></li>
              <li><Link to="/search" className="hover:text-white transition-colors">Search Catalog</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-3">Account & Support</h3>
            <ul className="space-y-2 text-xs text-slate-400">
              <li><Link to="/profile" className="hover:text-white transition-colors">User Profile</Link></li>
              <li><Link to="/watchlist" className="hover:text-white transition-colors">Watchlist & Favorites</Link></li>
              <li><Link to="/settings" className="hover:text-white transition-colors">Playback Settings</Link></li>
              <li><Link to="/install" className="hover:text-white transition-colors">App Installation</Link></li>
              <li><Link to="/admin" className="hover:text-sky-400 transition-colors">Admin Dashboard</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-2">
            <Link to="/about" className="hover:text-slate-300">About Us</Link>
            <Link to="/privacy" className="hover:text-slate-300">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-slate-300">Terms of Service</Link>
            <Link to="/dmca" className="hover:text-slate-300">DMCA</Link>
            <Link to="/cookies" className="hover:text-slate-300">Cookie Policy</Link>
            <Link to="/faq" className="hover:text-slate-300">FAQ</Link>
            <Link to="/contact" className="hover:text-slate-300">Contact</Link>
            <a href="/sitemap.xml" className="hover:text-slate-300">Sitemap</a>
          </div>
          <div>© {new Date().getFullYear()} TMOVIES · tmovies.online</div>
        </div>
      </div>

      {showIosGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111419] border border-white/12 p-6">
            <h4 className="font-display text-base font-bold text-white">Install TMOVIES on iOS</h4>
            <p className="mt-2 text-xs text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.<br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="mt-4 w-full py-2 rounded-lg bg-white text-slate-950 text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </footer>
  );
};
