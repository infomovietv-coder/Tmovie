import React, { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { BrowsePage } from './pages/BrowsePage';
import { DetailPage } from './pages/DetailPage';
import { WatchPage } from './pages/WatchPage';
import { SearchPage } from './pages/SearchPage';
import { WatchlistPage } from './pages/WatchlistPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminPage } from './pages/AdminPage';
import {
  AboutPage,
  ContactPage,
  FaqPage,
  InstallAppPage,
  LegalPage,
} from './pages/InfoPages';
import { useOnlineStatus } from './hooks/usePWAInstall';

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
};

const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="fixed bottom-4 left-4 z-50 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg">
      Offline Mode — Cached interface active
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <ScrollToTop />
        <div className="min-h-screen flex flex-col bg-[#050607] text-slate-100">
          <Navbar />
          <div className="flex-1">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/movies" element={<BrowsePage mode="movie" />} />
              <Route path="/series" element={<BrowsePage mode="tv" />} />
              <Route path="/tv" element={<BrowsePage mode="tv" />} />
              <Route path="/anime" element={<BrowsePage mode="anime" />} />
              <Route path="/trending" element={<BrowsePage mode="trending" />} />
              <Route path="/genres" element={<BrowsePage mode="genres" />} />

              <Route path="/movie/:id" element={<DetailPage mediaType="movie" />} />
              <Route path="/movie/:id/:slug" element={<DetailPage mediaType="movie" />} />
              <Route path="/tv/:id" element={<DetailPage mediaType="tv" />} />
              <Route path="/tv/:id/:slug" element={<DetailPage mediaType="tv" />} />

              <Route path="/watch/movie/:id" element={<WatchPage mediaType="movie" />} />
              <Route path="/watch/tv/:id/:season/:episode" element={<WatchPage mediaType="tv" />} />

              <Route path="/search" element={<SearchPage />} />
              <Route path="/watchlist" element={<WatchlistPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/admin" element={<AdminPage />} />

              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/dmca" element={<LegalPage kind="dmca" />} />
              <Route path="/privacy" element={<LegalPage kind="privacy" />} />
              <Route path="/terms" element={<LegalPage kind="terms" />} />
              <Route path="/cookies" element={<LegalPage kind="cookies" />} />
              <Route path="/faq" element={<FaqPage />} />
              <Route path="/install" element={<InstallAppPage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </div>
          <Footer />
          <OfflineBanner />
        </div>
      </BrowserRouter>
    </AppProvider>
  );
}
