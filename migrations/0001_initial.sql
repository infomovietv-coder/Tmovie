-- TMOVIES Database Schema (Cloudflare D1 / SQLite Compatible)
-- Migration: 0001_initial.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user', -- 'user' | 'admin'
  avatar_color TEXT NOT NULL DEFAULT '#38BDF8',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY,
  preferred_subtitle_lang TEXT NOT NULL DEFAULT 'en',
  autoplay_next INTEGER NOT NULL DEFAULT 1,
  default_quality TEXT NOT NULL DEFAULT 'auto',
  default_audio_lang TEXT NOT NULL DEFAULT 'en',
  autoplay_video INTEGER NOT NULL DEFAULT 0,
  reduce_motion INTEGER NOT NULL DEFAULT 0,
  privacy_hide_history INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS watchlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL, -- 'movie' | 'tv'
  title TEXT NOT NULL,
  poster_path TEXT,
  vote_average REAL DEFAULT 0,
  release_date TEXT,
  added_at INTEGER NOT NULL,
  UNIQUE(user_id, media_id, media_type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL, -- 'movie' | 'tv'
  title TEXT NOT NULL,
  poster_path TEXT,
  vote_average REAL DEFAULT 0,
  release_date TEXT,
  added_at INTEGER NOT NULL,
  UNIQUE(user_id, media_id, media_type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS continue_watching (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL, -- 'movie' | 'tv'
  title TEXT NOT NULL,
  poster_path TEXT,
  backdrop_path TEXT,
  season_number INTEGER DEFAULT 0,
  episode_number INTEGER DEFAULT 0,
  episode_title TEXT,
  position_seconds REAL NOT NULL DEFAULT 0,
  duration_seconds REAL NOT NULL DEFAULT 0,
  last_watched_at INTEGER NOT NULL,
  UNIQUE(user_id, media_id, media_type, season_number, episode_number),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS watch_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL,
  title TEXT NOT NULL,
  poster_path TEXT,
  season_number INTEGER DEFAULT 0,
  episode_number INTEGER DEFAULT 0,
  episode_title TEXT,
  watched_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS featured_content (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL,
  title TEXT NOT NULL,
  overview TEXT,
  backdrop_path TEXT,
  poster_path TEXT,
  release_year TEXT,
  rating REAL DEFAULT 0,
  genres TEXT,
  runtime TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS streaming_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tmdb_provider_id INTEGER NOT NULL,
  description TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS video_sources (
  id TEXT PRIMARY KEY,
  provider_name TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'all', -- 'all' | 'movie' | 'tv'
  media_id INTEGER DEFAULT 0, -- 0 means global template / test stream
  season_number INTEGER DEFAULT 0,
  episode_number INTEGER DEFAULT 0,
  stream_url TEXT NOT NULL,
  stream_type TEXT NOT NULL, -- 'hls' | 'mp4' | 'dash'
  available_quality TEXT NOT NULL DEFAULT '1080p, 720p, 480p',
  language TEXT NOT NULL DEFAULT 'English',
  subtitles_json TEXT NOT NULL DEFAULT '[]',
  audio_tracks_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'degraded' | 'offline'
  is_test_media INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 10,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_party_sessions (
  room_code TEXT PRIMARY KEY,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL,
  season_number INTEGER DEFAULT 0,
  episode_number INTEGER DEFAULT 0,
  host_name TEXT NOT NULL,
  is_playing INTEGER NOT NULL DEFAULT 0,
  playback_position REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info', -- 'info' | 'warning'
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL, -- 'pageview' | 'watch_start' | 'search'
  media_id INTEGER,
  media_type TEXT,
  title TEXT,
  visitor_hash TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  context TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stream_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_id INTEGER NOT NULL,
  media_type TEXT NOT NULL, -- 'movie' | 'tv'
  title TEXT NOT NULL,
  season_number INTEGER DEFAULT 0,
  episode_number INTEGER DEFAULT 0,
  reason TEXT NOT NULL,
  notes TEXT,
  server_id TEXT,
  provider_key TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'resolved'
  reporter_hash TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS embed_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  badge TEXT NOT NULL DEFAULT '1080p',
  dot_color TEXT NOT NULL DEFAULT '#38BDF8',
  movie_url_template TEXT NOT NULL DEFAULT '',
  tv_url_template TEXT NOT NULL DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user ON watchlists(user_id);
CREATE INDEX IF NOT EXISTS idx_favorites_user ON favorites(user_id);
CREATE INDEX IF NOT EXISTS idx_continue_user ON continue_watching(user_id, last_watched_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_user ON watch_history(user_id, watched_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_type ON analytics_events(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stream_reports_status ON stream_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_embed_servers_order ON embed_servers(is_enabled, sort_order ASC, created_at ASC);
