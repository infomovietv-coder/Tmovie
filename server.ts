import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase } from './server/db';
import {
  getAdminAuthStatus,
  hashPassword,
  rateLimit,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyAdminPasscode,
  verifyPassword,
  verifySessionToken,
  extractBearerToken,
  type AuthedRequest,
} from './server/auth';
import { isValidReportStatus, validateStreamReportInput } from './server/reports';
import { mapEmbedServerRow, validateEmbedServerInput, type EmbedServerRow } from './server/embedServers';
import {
  discoverMedia,
  fetchTmdbEndpoint,
  getGenreLists,
  getHomeCatalog,
  getMediaDetails,
  getTvSeasonDetails,
  isTmdbConfigured,
  searchCatalog,
} from './server/tmdb';
import { aniSkipRouter, proxyRouter, streamRouter, subtitleProxyRouter } from './server/stream/routes';
import { PREVIEW_CATALOG, renderCatalogArtworkSvg } from './server/catalog';
import {
  buildMediaDetailUrl,
  buildMovieSeoMeta,
  buildTvSeoMeta,
  convertSrtToVtt,
  isSafeMediaUrl,
} from './src/utils/media';

initDatabase();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// Static public directory (icons, test-media MP4/HLS/subtitles)
const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
app.use(
  express.static(PUBLIC_DIR, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.m3u8')) {
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      } else if (filePath.endsWith('.ts')) {
        res.setHeader('Content-Type', 'video/mp2t');
      } else if (filePath.endsWith('.vtt')) {
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      } else if (filePath.endsWith('.srt')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
    },
  })
);

function getCanonicalOrigin(req: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && !configured.startsWith('MY_')) {
    return configured.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'tmovies.online';
  return `${proto}://${host}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, tmdbConfigured: isTmdbConfigured(), timestamp: Date.now() });
});

// Bootstrap public config
app.get('/api/bootstrap', (_req, res) => {
  const providers = db
    .prepare('SELECT id, name, tmdb_provider_id, description, sort_order FROM streaming_providers WHERE is_enabled = 1 ORDER BY sort_order ASC')
    .all();
  const announcements = db
    .prepare('SELECT id, title, message, severity, created_at FROM announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 3')
    .all();
  const settingRows = db
    .prepare("SELECT key, value FROM site_settings WHERE key NOT IN ('admin_password_hash', 'embed_servers_seeded', 'vidora_embed_seeded')")
    .all() as { key: string; value: string }[];
  const settings: Record<string, string> = {};
  for (const row of settingRows) settings[row.key] = row.value;

  const embedRows = db
    .prepare('SELECT * FROM embed_servers WHERE is_enabled = 1 ORDER BY sort_order ASC, created_at ASC')
    .all() as unknown as EmbedServerRow[];

  res.json({
    tmdbConfigured: isTmdbConfigured(),
    adminStatus: getAdminAuthStatus(),
    providers,
    announcements,
    settings,
    embedServers: embedRows.map(mapEmbedServerRow),
  });
});

// Artwork SVG fallback / preview generator
app.get('/api/artwork/:kind/:filename', (req, res) => {
  const kindRaw = req.params.kind;
  const kind = kindRaw === 'backdrop' ? 'backdrop' : kindRaw === 'profile' ? 'profile' : 'poster';
  const id = Number(req.params.filename.replace(/\.svg$/i, '')) || 1;
  const svg = renderCatalogArtworkSvg(kind, id);
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});

// Convert local SRT subtitle track to WebVTT on the fly
app.get('/api/subtitles/vtt', (req, res) => {
  const rawUrl = String(req.query.src || '');
  if (!rawUrl.startsWith('/test-media/subtitles/') || rawUrl.includes('..')) {
    return res.status(400).send('Invalid subtitle path');
  }
  const resolved = path.resolve(PUBLIC_DIR, rawUrl.slice(1));
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).send('Subtitle file not found');
  }
  const content = fs.readFileSync(resolved, 'utf-8');
  const vtt = rawUrl.endsWith('.srt') ? convertSrtToVtt(content) : content;
  res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
  return res.send(vtt);
});

// Intentional broken endpoint to verify automatic source fallback deterministically
app.get('/api/test-media/unavailable-stream', (_req, res) => {
  res.status(404).json({ error: 'Configured test node unavailable (simulated fallback verification).' });
});

// Catalog & TMDB proxy routes
app.get('/api/home', async (_req, res) => {
  const home = await getHomeCatalog();
  res.json(home);
});

app.get('/api/genres', (_req, res) => {
  res.json(getGenreLists());
});

app.get('/api/discover', async (req, res) => {
  const mediaTypeParam = String(req.query.type || 'movie');
  const mediaType =
    mediaTypeParam === 'tv' || mediaTypeParam === 'anime' || mediaTypeParam === 'trending' ? mediaTypeParam : 'movie';
  const sortParam = String(req.query.sort || 'popular');
  const sortBy =
    sortParam === 'rating' || sortParam === 'newest' || sortParam === 'oldest' || sortParam === 'title'
      ? sortParam
      : 'popular';

  const result = await discoverMedia({
    mediaType,
    category: req.query.category ? String(req.query.category) : undefined,
    genreId: req.query.genre ? Number(req.query.genre) : undefined,
    year: req.query.year ? String(req.query.year) : undefined,
    minRating: req.query.rating ? Number(req.query.rating) : undefined,
    language: req.query.lang ? String(req.query.lang) : undefined,
    provider: req.query.provider ? String(req.query.provider) : undefined,
    sortBy,
    page: req.query.page ? Number(req.query.page) : 1,
  });
  res.json(result);
});

app.get('/api/search', rateLimit(60, 60_000), async (req, res) => {
  const q = String(req.query.q || '').slice(0, 120);
  const typeParam = String(req.query.type || 'all');
  const type = typeParam === 'movie' || typeParam === 'tv' || typeParam === 'anime' ? typeParam : 'all';
  const sortParam = String(req.query.sort || 'relevance');
  const sort =
    sortParam === 'popular' || sortParam === 'rating' || sortParam === 'newest' ? sortParam : 'relevance';
  const page = req.query.page ? Number(req.query.page) : 1;
  const genreId = req.query.genre ? Number(req.query.genre) : undefined;
  const year = req.query.year ? String(req.query.year).slice(0, 12) : undefined;
  const personId = req.query.personId ? Number(req.query.personId) : undefined;

  const result = await searchCatalog({
    query: q,
    type,
    sort,
    page: Number.isFinite(page) ? page : 1,
    genreId: genreId && Number.isFinite(genreId) ? genreId : undefined,
    year,
    personId: personId && Number.isFinite(personId) ? personId : undefined,
  });
  res.json(result);
});

app.get('/api/media/:type/:id', async (req, res) => {
  const mediaType = req.params.type === 'tv' ? 'tv' : 'movie';
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid media ID' });
  }
  const result = await getMediaDetails(mediaType, id);
  if (!result.detail) {
    return res.status(404).json({ error: 'Title not found', tmdbConfigured: result.tmdbConfigured });
  }
  return res.json(result);
});

app.get('/api/tv/:id/season/:season', async (req, res) => {
  const tvId = Number(req.params.id);
  const seasonNum = Number(req.params.season);
  if (!Number.isFinite(tvId) || tvId <= 0 || !Number.isFinite(seasonNum) || seasonNum < 0) {
    return res.status(400).json({ error: 'Invalid TV ID or season number' });
  }
  const data = await getTvSeasonDetails(tvId, seasonNum);
  return res.json(data);
});

app.get('/api/tmdb/:type/:id/external_ids', async (req, res) => {
  const mediaType = req.params.type === 'tv' ? 'tv' : 'movie';
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid media ID' });
  }
  const result = await fetchTmdbEndpoint<Record<string, unknown>>(`/${mediaType}/${id}/external_ids`);
  return res.json(result.data || {});
});

// Direct Streaming Providers, Stream Proxy, Subtitle Proxy & AniSkip
app.use('/api/proxy', proxyRouter);
app.use('/api/subtitle-proxy', subtitleProxyRouter);
app.use('/api/aniskip', aniSkipRouter);
app.use('/api/stream', streamRouter);

// Modular Video Source Resolver (strictly separate from TMDB metadata)
app.get('/api/sources/:type/:id', (req, res) => {
  const mediaType = req.params.type === 'tv' ? 'tv' : 'movie';
  const mediaId = Number(req.params.id);
  const season = Number(req.query.season || 0);
  const episode = Number(req.query.episode || 0);

  const rows = db
    .prepare(
      `SELECT * FROM video_sources
       WHERE status != 'offline'
         AND (
           (media_id = ? AND (media_type = ? OR media_type = 'all') AND (season_number = 0 OR season_number = ?) AND (episode_number = 0 OR episode_number = ?))
           OR media_id = 0
         )
       ORDER BY is_test_media ASC, media_id DESC, priority ASC`
    )
    .all(mediaId, mediaType, season, episode) as Record<string, unknown>[];

  const mapped = rows.map((r) => ({
    id: String(r.id),
    provider_name: String(r.provider_name),
    media_type: String(r.media_type),
    media_id: Number(r.media_id),
    season_number: Number(r.season_number),
    episode_number: Number(r.episode_number),
    stream_url: String(r.stream_url),
    stream_type: String(r.stream_type),
    available_quality: String(r.available_quality),
    language: String(r.language),
    subtitles: JSON.parse(String(r.subtitles_json || '[]')),
    audio_tracks: JSON.parse(String(r.audio_tracks_json || '[]')),
    status: String(r.status),
    is_test_media: Boolean(r.is_test_media),
    priority: Number(r.priority),
  }));

  const authorizedSources = mapped.filter((s) => !s.is_test_media);
  const testSources = mapped.filter((s) => s.is_test_media);

  res.json({
    authorizedSources,
    testSources,
    hasAuthorizedStream: authorizedSources.length > 0,
  });
});

// Analytics event tracking
app.post('/api/analytics/event', (req, res) => {
  const { eventType, mediaId, mediaType, title } = req.body || {};
  if (eventType === 'stream_report') {
    const validated = validateStreamReportInput(req.body);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const ip = req.ip || 'anon';
    const reporterHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
    const d = validated.data;
    const result = db
      .prepare(
        `INSERT INTO stream_reports
         (media_id, media_type, title, season_number, episode_number, reason, notes, server_id, provider_key, status, reporter_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
      )
      .run(
        d.mediaId,
        d.mediaType,
        d.title,
        d.seasonNumber,
        d.episodeNumber,
        d.reason,
        d.notes,
        d.serverId,
        d.providerKey,
        reporterHash,
        Date.now()
      );
    return res.status(201).json({ ok: true, id: Number(result.lastInsertRowid) });
  }
  if (eventType !== 'pageview' && eventType !== 'watch_start' && eventType !== 'search') {
    return res.status(400).json({ error: 'Invalid event type' });
  }
  const ip = req.ip || 'anon';
  const visitorHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
  db.prepare(
    'INSERT INTO analytics_events (event_type, media_id, media_type, title, visitor_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    eventType,
    mediaId ? Number(mediaId) : null,
    mediaType ? String(mediaType).slice(0, 16) : null,
    title ? String(title).slice(0, 120) : null,
    visitorHash,
    Date.now()
  );
  return res.json({ ok: true });
});

// Stream issue reports submission
app.post('/api/reports', rateLimit(15, 60_000), (req, res) => {
  const validated = validateStreamReportInput(req.body);
  if (!validated.ok) {
    return res.status(400).json({ error: validated.error });
  }
  const ip = req.ip || 'anon';
  const reporterHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
  const d = validated.data;
  const result = db
    .prepare(
      `INSERT INTO stream_reports
       (media_id, media_type, title, season_number, episode_number, reason, notes, server_id, provider_key, status, reporter_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    )
    .run(
      d.mediaId,
      d.mediaType,
      d.title,
      d.seasonNumber,
      d.episodeNumber,
      d.reason,
      d.notes,
      d.serverId,
      d.providerKey,
      reporterHash,
      Date.now()
    );
  return res.status(201).json({ ok: true, id: Number(result.lastInsertRowid) });
});

// Watch Party REST endpoints
app.post('/api/party/create', (req, res) => {
  const { mediaId, mediaType, seasonNumber, episodeNumber, hostName } = req.body || {};
  const roomCode = crypto.randomBytes(3).toString('hex').toUpperCase();
  const now = Date.now();
  db.prepare(
    `INSERT INTO watch_party_sessions
     (room_code, media_id, media_type, season_number, episode_number, host_name, is_playing, playback_position, updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
  ).run(
    roomCode,
    Number(mediaId || 0),
    mediaType === 'tv' ? 'tv' : 'movie',
    Number(seasonNumber || 0),
    Number(episodeNumber || 0),
    String(hostName || 'Host').slice(0, 32),
    now,
    now
  );
  res.json({ roomCode });
});

app.get('/api/party/:roomCode', (req, res) => {
  const code = req.params.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const session = db.prepare('SELECT * FROM watch_party_sessions WHERE room_code = ?').get(code);
  if (!session) {
    return res.status(404).json({ error: 'Watch Party room not found' });
  }
  return res.json({ session });
});

// User Authentication & Synchronization
app.post('/api/auth/register', rateLimit(15, 60_000), (req, res) => {
  const { email, username, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanUsername = String(username || '').trim();
  const cleanPassword = String(password || '');

  if (!cleanEmail.includes('@') || cleanUsername.length < 2 || cleanPassword.length < 6) {
    return res.status(400).json({ error: 'Valid email, username (min 2 chars), and password (min 6 chars) are required.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').get(cleanEmail, cleanUsername);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email or username already exists.' });
  }

  const userId = crypto.randomUUID();
  const now = Date.now();
  const passwordHash = hashPassword(cleanPassword);

  db.prepare(
    'INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, cleanEmail, cleanUsername, passwordHash, 'user', '#38BDF8', now);

  db.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').run(userId, now);

  const token = signSessionToken({ userId, email: cleanEmail, username: cleanUsername, role: 'user' });
  return res.status(201).json({
    token,
    user: { id: userId, email: cleanEmail, username: cleanUsername, role: 'user', avatar_color: '#38BDF8' },
  });
});

app.post('/api/auth/login', rateLimit(20, 60_000), (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  const OWNER_EMAIL = (process.env.ADMIN_EMAIL?.trim() || '9stream.online@gmail.com').toLowerCase();
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as Record<string, unknown> | undefined;
  if (!user && cleanEmail === OWNER_EMAIL && cleanPassword.length > 0 && verifyAdminPasscode(cleanPassword)) {
    const userId = crypto.randomUUID();
    const now = Date.now();
    const hash = hashPassword(cleanPassword);
    const usernameConflict = db.prepare('SELECT id FROM users WHERE username = ?').get('Admin');
    const finalUsername = usernameConflict ? `Admin_${userId.slice(0, 6)}` : 'Admin';
    db.prepare(
      'INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(userId, cleanEmail, finalUsername, hash, 'admin', '#F5C400', now);
    db.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').run(userId, now);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  }

  if (!user || !verifyPassword(cleanPassword, String(user.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const role = user.role === 'admin' ? 'admin' : 'user';
  const token = signSessionToken({
    userId: String(user.id),
    email: String(user.email),
    username: String(user.username),
    role,
  });

  return res.json({
    token,
    user: {
      id: String(user.id),
      email: String(user.email),
      username: String(user.username),
      role,
      avatar_color: String(user.avatar_color || '#38BDF8'),
    },
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = db
    .prepare('SELECT id, email, username, role, avatar_color, created_at FROM users WHERE id = ?')
    .get(req.auth!.userId);
  if (!user) return res.status(404).json({ error: 'User not found' });
  return res.json({ user });
});

app.get('/api/user/library', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const watchlist = db.prepare('SELECT * FROM watchlists WHERE user_id = ? ORDER BY added_at DESC').all(userId);
  const favorites = db.prepare('SELECT * FROM favorites WHERE user_id = ? ORDER BY added_at DESC').all(userId);
  const continueWatching = db
    .prepare('SELECT * FROM continue_watching WHERE user_id = ? ORDER BY last_watched_at DESC LIMIT 20')
    .all(userId);
  const history = db.prepare('SELECT * FROM watch_history WHERE user_id = ? ORDER BY watched_at DESC LIMIT 40').all(userId);
  const preferences = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(userId);
  res.json({ watchlist, favorites, continueWatching, history, preferences });
});

app.post('/api/user/watchlist', requireAuth, (req: AuthedRequest, res) => {
  const { mediaId, mediaType, title, posterPath, voteAverage, releaseDate, action } = req.body || {};
  const userId = req.auth!.userId;
  if (!mediaId || !title) return res.status(400).json({ error: 'Missing media details' });

  if (action === 'remove') {
    db.prepare('DELETE FROM watchlists WHERE user_id = ? AND media_id = ? AND media_type = ?').run(
      userId,
      Number(mediaId),
      mediaType === 'tv' ? 'tv' : 'movie'
    );
  } else {
    db.prepare(
      `INSERT OR REPLACE INTO watchlists (user_id, media_id, media_type, title, poster_path, vote_average, release_date, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      Number(mediaId),
      mediaType === 'tv' ? 'tv' : 'movie',
      String(title).slice(0, 200),
      posterPath ? String(posterPath) : null,
      Number(voteAverage || 0),
      releaseDate ? String(releaseDate) : null,
      Date.now()
    );
  }
  res.json({ ok: true });
});

app.post('/api/user/favorites', requireAuth, (req: AuthedRequest, res) => {
  const { mediaId, mediaType, title, posterPath, voteAverage, releaseDate, action } = req.body || {};
  const userId = req.auth!.userId;
  if (!mediaId || !title) return res.status(400).json({ error: 'Missing media details' });

  if (action === 'remove') {
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND media_id = ? AND media_type = ?').run(
      userId,
      Number(mediaId),
      mediaType === 'tv' ? 'tv' : 'movie'
    );
  } else {
    db.prepare(
      `INSERT OR REPLACE INTO favorites (user_id, media_id, media_type, title, poster_path, vote_average, release_date, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      Number(mediaId),
      mediaType === 'tv' ? 'tv' : 'movie',
      String(title).slice(0, 200),
      posterPath ? String(posterPath) : null,
      Number(voteAverage || 0),
      releaseDate ? String(releaseDate) : null,
      Date.now()
    );
  }
  res.json({ ok: true });
});

app.post('/api/user/progress', requireAuth, (req: AuthedRequest, res) => {
  const {
    mediaId,
    mediaType,
    title,
    posterPath,
    backdropPath,
    seasonNumber,
    episodeNumber,
    episodeTitle,
    positionSeconds,
    durationSeconds,
  } = req.body || {};
  const userId = req.auth!.userId;
  if (!mediaId || !title) return res.status(400).json({ error: 'Missing media details' });

  const now = Date.now();
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const s = Number(seasonNumber || 0);
  const e = Number(episodeNumber || 0);

  db.prepare(
    `INSERT OR REPLACE INTO continue_watching
     (user_id, media_id, media_type, title, poster_path, backdrop_path, season_number, episode_number, episode_title, position_seconds, duration_seconds, last_watched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    Number(mediaId),
    type,
    String(title).slice(0, 200),
    posterPath ? String(posterPath) : null,
    backdropPath ? String(backdropPath) : null,
    s,
    e,
    episodeTitle ? String(episodeTitle).slice(0, 200) : null,
    Number(positionSeconds || 0),
    Number(durationSeconds || 0),
    now
  );

  const prefs = db.prepare('SELECT privacy_hide_history FROM user_preferences WHERE user_id = ?').get(userId) as
    | { privacy_hide_history: number }
    | undefined;
  if (!prefs?.privacy_hide_history) {
    db.prepare(
      `INSERT INTO watch_history (user_id, media_id, media_type, title, poster_path, season_number, episode_number, episode_title, watched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      Number(mediaId),
      type,
      String(title).slice(0, 200),
      posterPath ? String(posterPath) : null,
      s,
      e,
      episodeTitle ? String(episodeTitle).slice(0, 200) : null,
      now
    );
  }

  res.json({ ok: true });
});

app.delete('/api/user/continue-watching/:mediaType/:mediaId', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const mediaType = req.params.mediaType === 'tv' ? 'tv' : 'movie';
  const mediaId = Number(req.params.mediaId);
  db.prepare('DELETE FROM continue_watching WHERE user_id = ? AND media_id = ? AND media_type = ?').run(
    userId,
    mediaId,
    mediaType
  );
  res.json({ ok: true });
});

app.delete('/api/user/history/:id', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  db.prepare('DELETE FROM watch_history WHERE id = ? AND user_id = ?').run(Number(req.params.id), userId);
  res.json({ ok: true });
});

app.put('/api/user/preferences', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const p = req.body || {};
  db.prepare(
    `INSERT OR REPLACE INTO user_preferences
     (user_id, preferred_subtitle_lang, autoplay_next, default_quality, default_audio_lang, autoplay_video, reduce_motion, privacy_hide_history, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    String(p.preferred_subtitle_lang || 'en').slice(0, 12),
    p.autoplay_next ? 1 : 0,
    String(p.default_quality || 'auto').slice(0, 12),
    String(p.default_audio_lang || 'en').slice(0, 12),
    p.autoplay_video ? 1 : 0,
    p.reduce_motion ? 1 : 0,
    p.privacy_hide_history ? 1 : 0,
    Date.now()
  );
  res.json({ ok: true });
});

// Admin authentication & endpoints
app.get('/api/admin/status', (req, res) => {
  const token = extractBearerToken(req);
  const payload = token ? verifySessionToken(token) : null;
  res.json({
    ...getAdminAuthStatus(),
    authenticated: Boolean(payload && payload.role === 'admin'),
    tmdbConfigured: isTmdbConfigured(),
  });
});

app.post('/api/admin/claim', rateLimit(10, 60_000), (req, res) => {
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const rawUsername = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  const cleanEmail = rawEmail || 'admin@tmovies.online';
  const cleanUsername = rawUsername || 'Admin';

  if (!cleanEmail.includes('@') || cleanUsername.length < 2) {
    return res.status(400).json({ error: 'Valid email and username (min 2 chars) are required.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
  }

  const hash = hashPassword(password);
  const userId = crypto.randomUUID();
  const now = Date.now();

  try {
    db.exec('BEGIN IMMEDIATE');
    const status = getAdminAuthStatus();
    if (status.mode !== 'unclaimed') {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Administrator account is already configured.' });
    }

    const conflict = db
      .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
      .get(cleanEmail, cleanUsername);
    if (conflict) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'An account with this email or username already exists.' });
    }

    db.prepare(
      'INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(userId, cleanEmail, cleanUsername, hash, 'admin', '#F5C400', now);
    db.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').run(userId, now);
    db.prepare('INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      'admin_password_hash',
      hash,
      now
    );
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    console.error('Admin claim failed:', err);
    return res.status(500).json({ error: 'Failed to create administrator account.' });
  }

  const user = {
    id: userId,
    email: cleanEmail,
    username: cleanUsername,
    role: 'admin' as const,
    avatar_color: '#F5C400',
  };
  const token = signSessionToken({ userId, email: cleanEmail, username: cleanUsername, role: 'admin' });
  return res.status(201).json({ token, user });
});

app.post('/api/admin/login', rateLimit(15, 60_000), (req, res) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const envConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());

  if (envConfigured) {
    if (!verifyAdminPasscode(password)) {
      return res.status(401).json({ error: 'Invalid administrator credentials.' });
    }
    const adminRow = (cleanEmail
      ? db
          .prepare("SELECT id, email, username, avatar_color FROM users WHERE email = ? AND role = 'admin'")
          .get(cleanEmail)
      : db.prepare("SELECT id, email, username, avatar_color FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1").get()) as
      | { id: string; email: string; username: string; avatar_color: string }
      | undefined;
    const user = adminRow
      ? { ...adminRow, role: 'admin' as const }
      : { id: 'admin', email: 'admin@tmovies.online', username: 'Admin', role: 'admin' as const, avatar_color: '#F5C400' };
    const token = signSessionToken({ userId: user.id, email: user.email, username: user.username, role: 'admin' });
    return res.json({ token, user });
  }

  if (cleanEmail) {
    const adminRow = db
      .prepare("SELECT id, email, username, password_hash, avatar_color FROM users WHERE email = ? AND role = 'admin'")
      .get(cleanEmail) as
      | { id: string; email: string; username: string; password_hash: string; avatar_color: string }
      | undefined;
    if (!adminRow || !verifyPassword(password, adminRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid administrator email or password.' });
    }
    const user = {
      id: adminRow.id,
      email: adminRow.email,
      username: adminRow.username,
      role: 'admin' as const,
      avatar_color: adminRow.avatar_color || '#F5C400',
    };
    const token = signSessionToken({ userId: user.id, email: user.email, username: user.username, role: 'admin' });
    return res.json({ token, user });
  }

  if (!verifyAdminPasscode(password)) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }
  const adminRow = db
    .prepare("SELECT id, email, username, avatar_color FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string; email: string; username: string; avatar_color: string } | undefined;
  const user = adminRow
    ? { ...adminRow, role: 'admin' as const }
    : { id: 'admin', email: 'admin@tmovies.online', username: 'Admin', role: 'admin' as const, avatar_color: '#F5C400' };
  const token = signSessionToken({ userId: user.id, email: user.email, username: user.username, role: 'admin' });
  return res.json({ token, user });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const visitorsCount = (db.prepare('SELECT COUNT(DISTINCT visitor_hash) as c FROM analytics_events').get() as { c: number }).c;
  const pageviewsCount = (
    db.prepare("SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'pageview'").get() as { c: number }
  ).c;
  const mostWatched = db
    .prepare(
      `SELECT media_id, media_type, title, COUNT(*) as plays
       FROM analytics_events WHERE event_type = 'watch_start' AND media_id IS NOT NULL
       GROUP BY media_id, media_type ORDER BY plays DESC LIMIT 10`
    )
    .all();

  const featured = db.prepare('SELECT * FROM featured_content ORDER BY sort_order ASC, id DESC').all();
  const providers = db.prepare('SELECT * FROM streaming_providers ORDER BY sort_order ASC').all();
  const sources = db.prepare('SELECT * FROM video_sources ORDER BY is_test_media ASC, priority ASC').all();
  const announcements = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all();
  const settings = db
    .prepare("SELECT key, value FROM site_settings WHERE key NOT IN ('admin_password_hash', 'embed_servers_seeded', 'vidora_embed_seeded')")
    .all();
  const embedRows = db
    .prepare('SELECT * FROM embed_servers ORDER BY sort_order ASC, created_at ASC')
    .all() as unknown as EmbedServerRow[];
  const errors = db.prepare('SELECT * FROM app_errors ORDER BY created_at DESC LIMIT 25').all();
  const reports = db
    .prepare(
      "SELECT id, media_id, media_type, title, season_number, episode_number, reason, notes, server_id, provider_key, status, created_at FROM stream_reports ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100"
    )
    .all();
  const openReportsCount = (
    db.prepare("SELECT COUNT(*) as c FROM stream_reports WHERE status = 'open'").get() as { c: number }
  ).c;
  const adminUsers = db
    .prepare("SELECT id, email, username, created_at FROM users WHERE role = 'admin' ORDER BY created_at ASC")
    .all();

  res.json({
    stats: { usersCount, visitorsCount, pageviewsCount, openReportsCount },
    mostWatched,
    featured,
    providers,
    sources,
    embedServers: embedRows.map(mapEmbedServerRow),
    announcements,
    settings,
    errors,
    reports,
    adminUsers,
    tmdbConfigured: isTmdbConfigured(),
  });
});

app.patch('/api/admin/reports/:id', requireAdmin, (req, res) => {
  const reportId = Number(req.params.id);
  const status = req.body?.status;
  if (!Number.isInteger(reportId) || reportId <= 0 || !isValidReportStatus(status)) {
    return res.status(400).json({ error: 'Valid report ID and status (open or resolved) are required.' });
  }
  const result = db.prepare('UPDATE stream_reports SET status = ? WHERE id = ?').run(status, reportId);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Report not found.' });
  }
  return res.json({ ok: true });
});

app.delete('/api/admin/reports/:id', requireAdmin, (req, res) => {
  const reportId = Number(req.params.id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    return res.status(400).json({ error: 'Valid report ID is required.' });
  }
  db.prepare('DELETE FROM stream_reports WHERE id = ?').run(reportId);
  return res.json({ ok: true });
});

app.post('/api/admin/accounts', requireAdmin, rateLimit(10, 60_000), (req, res) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  const cleanUsername = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!cleanEmail.includes('@') || cleanUsername.length < 2) {
    return res.status(400).json({ error: 'Valid email and username (min 2 chars) are required.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
    .get(cleanEmail, cleanUsername);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email or username already exists.' });
  }

  const userId = crypto.randomUUID();
  const now = Date.now();
  const hash = hashPassword(password);

  db.prepare(
    'INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, cleanEmail, cleanUsername, hash, 'admin', '#F5C400', now);
  db.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').run(userId, now);

  return res.status(201).json({
    user: { id: userId, email: cleanEmail, username: cleanUsername, role: 'admin', created_at: now },
  });
});

app.post('/api/admin/hero', requireAdmin, (req, res) => {
  const { mediaId, mediaType, title, overview, releaseYear, rating } = req.body || {};
  if (!mediaId || !title) return res.status(400).json({ error: 'mediaId and title are required' });
  db.prepare(
    `INSERT INTO featured_content (media_id, media_type, title, overview, backdrop_path, poster_path, release_year, rating, sort_order, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`
  ).run(
    Number(mediaId),
    mediaType === 'tv' ? 'tv' : 'movie',
    String(title).slice(0, 140),
    String(overview || '').slice(0, 500),
    `/api/artwork/backdrop/${Number(mediaId)}.svg`,
    `/api/artwork/poster/${Number(mediaId)}.svg`,
    String(releaseYear || ''),
    Number(rating || 0),
    Date.now()
  );
  res.json({ ok: true });
});

app.delete('/api/admin/hero/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM featured_content WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.put('/api/admin/providers/:id', requireAdmin, (req, res) => {
  const isEnabled = req.body?.is_enabled ? 1 : 0;
  db.prepare('UPDATE streaming_providers SET is_enabled = ? WHERE id = ?').run(isEnabled, req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/sources', requireAdmin, (req, res) => {
  const { providerName, mediaType, mediaId, seasonNumber, episodeNumber, streamUrl, streamType, quality, language } =
    req.body || {};
  if (!providerName || !streamUrl || !isSafeMediaUrl(String(streamUrl))) {
    return res.status(400).json({ error: 'Valid providerName and safe HTTP/HTTPS or relative streamUrl required.' });
  }
  const id = `src-${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(
    `INSERT INTO video_sources
     (id, provider_name, media_type, media_id, season_number, episode_number, stream_url, stream_type, available_quality, language, subtitles_json, audio_tracks_json, status, is_test_media, priority, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 'active', 0, 5, ?)`
  ).run(
    id,
    String(providerName).slice(0, 80),
    mediaType === 'tv' ? 'tv' : mediaType === 'movie' ? 'movie' : 'all',
    Number(mediaId || 0),
    Number(seasonNumber || 0),
    Number(episodeNumber || 0),
    String(streamUrl).trim(),
    streamType === 'hls' || streamType === 'dash' ? streamType : 'mp4',
    String(quality || '1080p'),
    String(language || 'English'),
    Date.now()
  );
  res.status(201).json({ ok: true, id });
});

app.delete('/api/admin/sources/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM video_sources WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/embed-servers', requireAdmin, (req, res) => {
  const checked = validateEmbedServerInput(req.body);
  if (!checked.ok) {
    return res.status(400).json({ error: checked.error });
  }
  const id = `srv_${crypto.randomBytes(4).toString('hex')}`;
  const now = Date.now();
  const d = checked.data;
  db.prepare(
    `INSERT INTO embed_servers
     (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, d.name, d.badge, d.dotColor, d.movieUrlTemplate, d.tvUrlTemplate, d.isEnabled, d.sortOrder, now, now);

  const created = db.prepare('SELECT * FROM embed_servers WHERE id = ?').get(id) as unknown as EmbedServerRow;
  return res.status(201).json({ ok: true, server: mapEmbedServerRow(created) });
});

app.put('/api/admin/embed-servers/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id || '').trim();
  const existing = db.prepare('SELECT * FROM embed_servers WHERE id = ?').get(id) as unknown as EmbedServerRow | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Embed server not found.' });
  }
  const checked = validateEmbedServerInput(req.body, existing);
  if (!checked.ok) {
    return res.status(400).json({ error: checked.error });
  }
  const now = Date.now();
  const d = checked.data;
  db.prepare(
    `UPDATE embed_servers
     SET name = ?, badge = ?, dot_color = ?, movie_url_template = ?, tv_url_template = ?, is_enabled = ?, sort_order = ?, updated_at = ?
     WHERE id = ?`
  ).run(d.name, d.badge, d.dotColor, d.movieUrlTemplate, d.tvUrlTemplate, d.isEnabled, d.sortOrder, now, id);

  const updated = db.prepare('SELECT * FROM embed_servers WHERE id = ?').get(id) as unknown as EmbedServerRow;
  return res.json({ ok: true, server: mapEmbedServerRow(updated) });
});

app.delete('/api/admin/embed-servers/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id || '').trim();
  const result = db.prepare('DELETE FROM embed_servers WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Embed server not found.' });
  }
  return res.json({ ok: true });
});

app.post('/api/admin/announcements', requireAdmin, (req, res) => {
  const { title, message, severity } = req.body || {};
  if (!title || !message) return res.status(400).json({ error: 'Title and message are required' });
  db.prepare('INSERT INTO announcements (title, message, severity, is_active, created_at) VALUES (?, ?, ?, 1, ?)').run(
    String(title).slice(0, 100),
    String(message).slice(0, 400),
    severity === 'warning' ? 'warning' : 'info',
    Date.now()
  );
  res.json({ ok: true });
});

app.delete('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM announcements WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const updates = req.body || {};
  const stmt = db.prepare('INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)');
  const now = Date.now();
  for (const [k, v] of Object.entries(updates)) {
    if (k === 'admin_password_hash') continue;
    stmt.run(String(k).slice(0, 64), String(v).slice(0, 255), now);
  }
  res.json({ ok: true });
});

// SEO: robots.txt and sitemap.xml
app.get('/robots.txt', (req, res) => {
  const origin = getCanonicalOrigin(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /profile\nDisallow: /settings\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
  );
});

app.get('/sitemap.xml', (req, res) => {
  const origin = getCanonicalOrigin(req);
  const staticRoutes = [
    '/',
    '/movies',
    '/series',
    '/tv',
    '/anime',
    '/trending',
    '/genres',
    '/about',
    '/contact',
    '/dmca',
    '/privacy',
    '/terms',
    '/cookies',
    '/faq',
    '/install',
  ];
  const mediaRoutes = PREVIEW_CATALOG.map((m) => buildMediaDetailUrl(m.media_type, m.id, m.title));
  const all = [...staticRoutes, ...mediaRoutes];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all
    .map((p) => `  <url><loc>${escapeHtml(origin + p)}</loc><changefreq>daily</changefreq></url>`)
    .join('\n')}\n</urlset>`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(xml);
});

// HTTP Server + WebSocket Server for Real-Time Watch Party
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

interface PartyMember {
  id: string;
  name: string;
  isHost: boolean;
  ws: WebSocket;
}

interface PartyRoomMem {
  roomCode: string;
  isPlaying: boolean;
  position: number;
  updatedAt: number;
  members: Map<string, PartyMember>;
}

const partyRooms = new Map<string, PartyRoomMem>();

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', 'http://localhost');
  if (url.pathname === '/ws/party') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

wss.on('connection', (ws, request) => {
  const url = new URL(request.url || '/', 'http://localhost');
  const roomCode = (url.searchParams.get('room') || 'DEFAULT').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const name = (url.searchParams.get('name') || 'Viewer').slice(0, 32);

  let room = partyRooms.get(roomCode);
  if (!room) {
    const dbRow = db.prepare('SELECT is_playing, playback_position, updated_at FROM watch_party_sessions WHERE room_code = ?').get(
      roomCode
    ) as { is_playing: number; playback_position: number; updated_at: number } | undefined;
    room = {
      roomCode,
      isPlaying: Boolean(dbRow?.is_playing),
      position: Number(dbRow?.playback_position || 0),
      updatedAt: Number(dbRow?.updated_at || Date.now()),
      members: new Map(),
    };
    partyRooms.set(roomCode, room);
  }

  const memberId = crypto.randomUUID();
  const member: PartyMember = {
    id: memberId,
    name,
    isHost: room.members.size === 0,
    ws,
  };
  room.members.set(memberId, member);

  const serializeMembers = () =>
    Array.from(room!.members.values()).map((m) => ({ id: m.id, name: m.name, isHost: m.isHost }));

  const broadcast = (payload: unknown, excludeId?: string) => {
    const raw = JSON.stringify(payload);
    for (const m of room!.members.values()) {
      if (m.id === excludeId) continue;
      if (m.ws.readyState === WebSocket.OPEN) {
        m.ws.send(raw);
      }
    }
  };

  ws.send(
    JSON.stringify({
      type: 'party:init',
      participant: { id: member.id, name: member.name, isHost: member.isHost },
      state: { roomCode, isPlaying: room.isPlaying, position: room.position, updatedAt: room.updatedAt },
      participants: serializeMembers(),
    })
  );

  broadcast({ type: 'party:participants', participants: serializeMembers() }, memberId);

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(String(data));
      if (msg.type === 'party:sync') {
        room!.isPlaying = Boolean(msg.isPlaying);
        room!.position = Math.max(0, Number(msg.position || 0));
        room!.updatedAt = Date.now();
        db.prepare(
          'UPDATE watch_party_sessions SET is_playing = ?, playback_position = ?, updated_at = ? WHERE room_code = ?'
        ).run(room!.isPlaying ? 1 : 0, room!.position, room!.updatedAt, roomCode);

        broadcast(
          {
            type: 'party:sync',
            isPlaying: room!.isPlaying,
            position: room!.position,
            senderId: member.id,
            senderName: member.name,
            updatedAt: room!.updatedAt,
          },
          memberId
        );
      } else if (msg.type === 'party:chat' && typeof msg.text === 'string') {
        const text = msg.text.trim().slice(0, 240);
        if (text) {
          broadcast({
            type: 'party:chat',
            id: crypto.randomUUID(),
            senderName: member.name,
            text,
            createdAt: Date.now(),
          });
        }
      }
    } catch {
      // Ignore malformed messages
    }
  });

  ws.on('close', () => {
    room!.members.delete(memberId);
    if (room!.members.size === 0) {
      partyRooms.delete(roomCode);
    } else {
      broadcast({ type: 'party:participants', participants: serializeMembers() });
    }
  });
});

async function injectDynamicSeo(html: string, req: express.Request): Promise<string> {
  const pathname = req.path;
  const origin = getCanonicalOrigin(req);
  let title = 'TMOVIES – Stream & Discover Movies, TV Series & Anime';
  let description =
    'Discover trending movies, TV shows, and anime with detailed cast credits, trailers, watchlists, and modular streaming playback on TMOVIES.';
  let canonical = `${origin}${pathname}`;
  let robots = 'index, follow';

  if (pathname.startsWith('/admin') || pathname.startsWith('/profile') || pathname.startsWith('/settings')) {
    robots = 'noindex, nofollow';
  }

  const movieMatch = pathname.match(/^\/movie\/(\d+)/);
  if (movieMatch) {
    const res = await getMediaDetails('movie', Number(movieMatch[1]));
    if (res.detail) {
      const seo = buildMovieSeoMeta(res.detail);
      title = seo.title;
      description = seo.description;
      canonical = `${origin}${buildMediaDetailUrl('movie', res.detail.id, res.detail.title)}`;
    }
  }

  const tvMatch = pathname.match(/^\/tv\/(\d+)/);
  if (tvMatch) {
    const res = await getMediaDetails('tv', Number(tvMatch[1]));
    if (res.detail) {
      const seo = buildTvSeoMeta({
        id: res.detail.id,
        name: res.detail.title,
        first_air_date: res.detail.release_date,
        overview: res.detail.overview,
        vote_average: res.detail.vote_average,
        number_of_seasons: res.detail.number_of_seasons,
        number_of_episodes: res.detail.number_of_episodes,
      });
      title = seo.title;
      description = seo.description;
      canonical = `${origin}${buildMediaDetailUrl('tv', res.detail.id, res.detail.title)}`;
    }
  }

  return html
    .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(
      /<meta name="description" content=".*?" \/>/,
      `<meta name="description" content="${escapeHtml(description)}" />\n    <meta name="robots" content="${robots}" />`
    )
    .replace(/<link rel="canonical" href=".*?" \/>/, `<link rel="canonical" href="${escapeHtml(canonical)}" />`)
    .replace(/<meta property="og:title" content=".*?" \/>/, `<meta property="og:title" content="${escapeHtml(title)}" />`)
    .replace(
      /<meta property="og:description" content=".*?" \/>/,
      `<meta property="og:description" content="${escapeHtml(description)}" />`
    )
    .replace(/<meta property="og:url" content=".*?" \/>/, `<meta property="og:url" content="${escapeHtml(canonical)}" />`);
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server },
        hmr: hmrDisabled ? false : true,
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/') || req.originalUrl.startsWith('/ws/')) {
        return next();
      }
      try {
        const template = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        const withSeo = await injectDynamicSeo(transformed, req);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(withSeo);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/') || req.originalUrl.startsWith('/ws/')) {
        return next();
      }
      const template = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
      const withSeo = await injectDynamicSeo(template, req);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(withSeo);
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TMOVIES server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
