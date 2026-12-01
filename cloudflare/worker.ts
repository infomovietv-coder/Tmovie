import crypto from 'node:crypto';
import { PREVIEW_CATALOG, renderCatalogArtworkSvg } from '../server/catalog';
import { mapEmbedServerRow, validateEmbedServerInput, type EmbedServerRow } from '../server/embedServers';
import { isValidReportStatus, validateStreamReportInput } from '../server/reports';
import {
  buildMediaDetailUrl,
  buildMovieSeoMeta,
  buildTvSeoMeta,
  convertSrtToVtt,
  isSafeMediaUrl,
  type SortOption,
} from '../src/utils/media';
import {
  checkRateLimit,
  extractBearerToken,
  getAdminAuthStatus,
  hashPassword,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyAdminPasscode,
  verifyPassword,
  verifySessionToken,
} from './auth';
import { d1All, d1First, d1Run, ensureSeeded } from './d1';
import {
  errorResponse,
  escapeHtml,
  getCanonicalOrigin,
  getClientIp,
  jsonResponse,
  readJsonBody,
  sha256Short,
  type Env,
} from './env';
import {
  handleAniSkipRequest,
  handleProxyRequest,
  handleStreamRoutes,
  handleSubtitleProxyRequest,
} from './stream';
import {
  discoverMedia,
  fetchTmdbEndpoint,
  getGenreLists,
  getHomeCatalog,
  getMediaDetails,
  getTvSeasonDetails,
  isTmdbConfigured,
  searchCatalog,
} from './tmdb';

export { WatchPartyRoom } from './watch-party-do';

const STATIC_EXT_RE = /\.(?:js|mjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|json|webmanifest|mp4|webm|m3u8|ts|vtt|srt|txt|xml)$/i;

function isStaticAssetPath(pathname: string): boolean {
  if (pathname === '/robots.txt' || pathname === '/sitemap.xml') return false;
  if (pathname.startsWith('/assets/') || pathname.startsWith('/test-media/')) return true;
  return STATIC_EXT_RE.test(pathname);
}

async function buildSeoMetadata(env: Env, pathname: string, origin: string) {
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
    const res = await getMediaDetails(env, 'movie', Number(movieMatch[1]));
    if (res.detail) {
      const seo = buildMovieSeoMeta(res.detail);
      title = seo.title;
      description = seo.description;
      canonical = `${origin}${buildMediaDetailUrl('movie', res.detail.id, res.detail.title)}`;
    }
  }

  const tvMatch = pathname.match(/^\/tv\/(\d+)/);
  if (tvMatch) {
    const res = await getMediaDetails(env, 'tv', Number(tvMatch[1]));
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

  return { title, description, canonical, robots };
}

async function handleApiRequest(request: Request, env: Env, url: URL): Promise<Response> {
  const { pathname } = url;
  const method = request.method.toUpperCase();

  // Stream / Proxy / Subtitle Proxy / AniSkip routes
  if (pathname === '/api/proxy' || pathname.startsWith('/api/proxy/')) {
    return handleProxyRequest(request);
  }
  if (pathname === '/api/subtitle-proxy' || pathname.startsWith('/api/subtitle-proxy/')) {
    return handleSubtitleProxyRequest(request);
  }
  const aniskipMatch = pathname.match(/^\/api\/aniskip\/skip-times\/([^/]+)\/([^/]+)$/);
  if (method === 'GET' && aniskipMatch) {
    return handleAniSkipRequest(request, aniskipMatch[1], aniskipMatch[2]);
  }
  if (pathname === '/api/stream' || pathname.startsWith('/api/stream/')) {
    const subpath = pathname.slice('/api/stream'.length) || '/';
    return handleStreamRoutes(request, env, subpath);
  }

  // Health check
  if (method === 'GET' && pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      tmdbConfigured: isTmdbConfigured(env),
      runtime: 'cloudflare-worker',
      timestamp: Date.now(),
    });
  }

  if (method === 'GET' && pathname === '/api/test-media/unavailable-stream') {
    return jsonResponse({ error: 'Configured test node unavailable (simulated fallback verification).' }, 404);
  }

  // SVG artwork fallback
  const artMatch = pathname.match(/^\/api\/artwork\/([^/]+)\/([^/]+)$/);
  if (method === 'GET' && artMatch) {
    const kindRaw = artMatch[1];
    const kind = kindRaw === 'backdrop' ? 'backdrop' : kindRaw === 'profile' ? 'profile' : 'poster';
    const id = Number(artMatch[2].replace(/\.svg$/i, '')) || 1;
    const svg = renderCatalogArtworkSvg(kind, id);
    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  // Local test-media SRT -> VTT converter via static ASSETS
  if (method === 'GET' && pathname === '/api/subtitles/vtt') {
    const rawUrl = url.searchParams.get('src') || '';
    if (!rawUrl.startsWith('/test-media/subtitles/') || rawUrl.includes('..') || rawUrl.includes('\\')) {
      return new Response('Invalid subtitle path', { status: 400 });
    }
    const assetRes = await env.ASSETS.fetch(new Request(new URL(rawUrl, url.origin)));
    if (!assetRes.ok) {
      return new Response('Subtitle file not found', { status: 404 });
    }
    const content = await assetRes.text();
    const vtt = rawUrl.endsWith('.srt') ? convertSrtToVtt(content) : content;
    return new Response(vtt, {
      status: 200,
      headers: { 'Content-Type': 'text/vtt; charset=utf-8' },
    });
  }

  await ensureSeeded(env);

  // Bootstrap public config
  if (method === 'GET' && pathname === '/api/bootstrap') {
    const [providers, announcements, settingRows, embedRows, adminStatus] = await Promise.all([
      d1All(env.DB, 'SELECT id, name, tmdb_provider_id, description, sort_order FROM streaming_providers WHERE is_enabled = 1 ORDER BY sort_order ASC'),
      d1All(env.DB, 'SELECT id, title, message, severity, created_at FROM announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 3'),
      d1All<{ key: string; value: string }>(
        env.DB,
        "SELECT key, value FROM site_settings WHERE key NOT IN ('admin_password_hash', 'embed_servers_seeded', 'vidora_embed_seeded')"
      ),
      d1All<EmbedServerRow>(env.DB, 'SELECT * FROM embed_servers WHERE is_enabled = 1 ORDER BY sort_order ASC, created_at ASC'),
      getAdminAuthStatus(env),
    ]);

    const settings: Record<string, string> = {};
    for (const row of settingRows) settings[row.key] = row.value;

    return jsonResponse({
      tmdbConfigured: isTmdbConfigured(env),
      adminStatus,
      providers,
      announcements,
      settings,
      embedServers: embedRows.map(mapEmbedServerRow),
    });
  }

  // Catalog & TMDB proxy routes
  if (method === 'GET' && pathname === '/api/home') {
    return jsonResponse(await getHomeCatalog(env));
  }
  if (method === 'GET' && pathname === '/api/genres') {
    return jsonResponse(getGenreLists());
  }
  if (method === 'GET' && pathname === '/api/discover') {
    const mediaTypeParam = url.searchParams.get('type') || 'movie';
    const mediaType =
      mediaTypeParam === 'tv' || mediaTypeParam === 'anime' || mediaTypeParam === 'trending' ? mediaTypeParam : 'movie';
    const sortParam = url.searchParams.get('sort') || 'popular';
    const sortBy: SortOption =
      sortParam === 'rating' || sortParam === 'newest' || sortParam === 'oldest' || sortParam === 'title'
        ? sortParam
        : 'popular';

    const result = await discoverMedia(env, {
      mediaType,
      category: url.searchParams.get('category') || undefined,
      genreId: url.searchParams.get('genre') ? Number(url.searchParams.get('genre')) : undefined,
      year: url.searchParams.get('year') || undefined,
      minRating: url.searchParams.get('rating') ? Number(url.searchParams.get('rating')) : undefined,
      language: url.searchParams.get('lang') || undefined,
      provider: url.searchParams.get('provider') || undefined,
      sortBy,
      page: url.searchParams.get('page') ? Number(url.searchParams.get('page')) : 1,
    });
    return jsonResponse(result);
  }
  if (method === 'GET' && pathname === '/api/search') {
    const limited = checkRateLimit(request, pathname, 60, 60_000);
    if (limited) return limited;
    const q = (url.searchParams.get('q') || '').slice(0, 120);
    const typeParam = url.searchParams.get('type') || 'all';
    const type = typeParam === 'movie' || typeParam === 'tv' || typeParam === 'anime' ? typeParam : 'all';
    const sortParam = url.searchParams.get('sort') || 'relevance';
    const sort =
      sortParam === 'popular' || sortParam === 'rating' || sortParam === 'newest' ? sortParam : 'relevance';
    const page = url.searchParams.get('page') ? Number(url.searchParams.get('page')) : 1;
    const genreId = url.searchParams.get('genre') ? Number(url.searchParams.get('genre')) : undefined;
    const year = url.searchParams.get('year') ? String(url.searchParams.get('year')).slice(0, 12) : undefined;
    const personId = url.searchParams.get('personId') ? Number(url.searchParams.get('personId')) : undefined;
    return jsonResponse(
      await searchCatalog(env, {
        query: q,
        type,
        sort,
        page: Number.isFinite(page) ? page : 1,
        genreId: genreId && Number.isFinite(genreId) ? genreId : undefined,
        year,
        personId: personId && Number.isFinite(personId) ? personId : undefined,
      })
    );
  }

  const mediaMatch = pathname.match(/^\/api\/media\/(movie|tv)\/(\d+)$/);
  if (method === 'GET' && mediaMatch) {
    const mediaType = mediaMatch[1] as 'movie' | 'tv';
    const id = Number(mediaMatch[2]);
    if (!Number.isFinite(id) || id <= 0) {
      return errorResponse('Invalid media ID', 400);
    }
    const result = await getMediaDetails(env, mediaType, id);
    if (!result.detail) {
      return errorResponse('Title not found', 404, { tmdbConfigured: result.tmdbConfigured });
    }
    return jsonResponse(result);
  }

  const seasonMatch = pathname.match(/^\/api\/tv\/(\d+)\/season\/(\d+)$/);
  if (method === 'GET' && seasonMatch) {
    const tvId = Number(seasonMatch[1]);
    const seasonNum = Number(seasonMatch[2]);
    if (!Number.isFinite(tvId) || tvId <= 0 || !Number.isFinite(seasonNum) || seasonNum < 0) {
      return errorResponse('Invalid TV ID or season number', 400);
    }
    return jsonResponse(await getTvSeasonDetails(env, tvId, seasonNum));
  }

  const extMatch = pathname.match(/^\/api\/tmdb\/(movie|tv)\/(\d+)\/external_ids$/);
  if (method === 'GET' && extMatch) {
    const mediaType = extMatch[1] as 'movie' | 'tv';
    const id = Number(extMatch[2]);
    if (!Number.isFinite(id) || id <= 0) {
      return errorResponse('Invalid media ID', 400);
    }
    const result = await fetchTmdbEndpoint<Record<string, unknown>>(env, `/${mediaType}/${id}/external_ids`);
    return jsonResponse(result.data || {});
  }

  if (method === 'GET' && pathname.startsWith('/api/tmdb/')) {
    const tmdbPath = pathname.slice('/api/tmdb'.length) + url.search;
    const res = await fetchTmdbEndpoint(env, tmdbPath);
    if (!res.data) {
      return errorResponse(
        'TMDB API key not configured or upstream error',
        res.tmdbConfigured ? 502 : 503,
        { tmdbConfigured: res.tmdbConfigured }
      );
    }
    return jsonResponse({ tmdbConfigured: true, data: res.data });
  }

  // Video Sources Resolver
  const sourcesMatch = pathname.match(/^\/api\/sources\/(movie|tv)\/(\d+)$/);
  if (method === 'GET' && sourcesMatch) {
    const mediaType = sourcesMatch[1] as 'movie' | 'tv';
    const mediaId = Number(sourcesMatch[2]);
    const season = Number(url.searchParams.get('season') || 0);
    const episode = Number(url.searchParams.get('episode') || 0);

    const rows = await d1All<Record<string, unknown>>(
      env.DB,
      `SELECT * FROM video_sources
       WHERE status != 'offline'
         AND (
           (media_id = ? AND (media_type = ? OR media_type = 'all') AND (season_number = 0 OR season_number = ?) AND (episode_number = 0 OR episode_number = ?))
           OR media_id = 0
         )
       ORDER BY is_test_media ASC, media_id DESC, priority ASC`,
      mediaId,
      mediaType,
      season,
      episode
    );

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

    return jsonResponse({
      authorizedSources,
      testSources,
      hasAuthorizedStream: authorizedSources.length > 0,
    });
  }

  // Analytics & Stream Reports
  if (method === 'POST' && pathname === '/api/analytics/event') {
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON payload', 400);
    const { eventType, mediaId, mediaType, title } = body;

    if (eventType === 'stream_report') {
      const validated = validateStreamReportInput(body);
      if (!validated.ok) return errorResponse(validated.error, 400);
      const reporterHash = sha256Short(getClientIp(request));
      const d = validated.data;
      const result = await d1Run(
        env.DB,
        `INSERT INTO stream_reports
         (media_id, media_type, title, season_number, episode_number, reason, notes, server_id, provider_key, status, reporter_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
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
      return jsonResponse({ ok: true, id: Number(result.meta?.last_row_id || 0) }, 201);
    }

    if (eventType !== 'pageview' && eventType !== 'watch_start' && eventType !== 'search') {
      return errorResponse('Invalid event type', 400);
    }
    const visitorHash = sha256Short(getClientIp(request));
    await d1Run(
      env.DB,
      'INSERT INTO analytics_events (event_type, media_id, media_type, title, visitor_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      eventType,
      mediaId ? Number(mediaId) : null,
      mediaType ? String(mediaType).slice(0, 16) : null,
      title ? String(title).slice(0, 120) : null,
      visitorHash,
      Date.now()
    );
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/reports') {
    const limited = checkRateLimit(request, pathname, 15, 60_000);
    if (limited) return limited;
    const body = await readJsonBody<Record<string, unknown>>(request);
    const validated = validateStreamReportInput(body);
    if (!validated.ok) return errorResponse(validated.error, 400);
    const reporterHash = sha256Short(getClientIp(request));
    const d = validated.data;
    const result = await d1Run(
      env.DB,
      `INSERT INTO stream_reports
       (media_id, media_type, title, season_number, episode_number, reason, notes, server_id, provider_key, status, reporter_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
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
    return jsonResponse({ ok: true, id: Number(result.meta?.last_row_id || 0) }, 201);
  }

  // Watch Party REST endpoints
  if (method === 'POST' && pathname === '/api/party/create') {
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const roomCode = crypto.randomBytes(3).toString('hex').toUpperCase();
    const now = Date.now();
    await d1Run(
      env.DB,
      `INSERT INTO watch_party_sessions
       (room_code, media_id, media_type, season_number, episode_number, host_name, is_playing, playback_position, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      roomCode,
      Number(body.mediaId || 0),
      body.mediaType === 'tv' ? 'tv' : 'movie',
      Number(body.seasonNumber || 0),
      Number(body.episodeNumber || 0),
      String(body.hostName || 'Host').slice(0, 32),
      now,
      now
    );
    return jsonResponse({ roomCode });
  }

  const partyMatch = pathname.match(/^\/api\/party\/([^/]+)$/);
  if (method === 'GET' && partyMatch) {
    const code = partyMatch[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
    const session = await d1First(env.DB, 'SELECT * FROM watch_party_sessions WHERE room_code = ?', code);
    if (!session) return errorResponse('Watch Party room not found', 404);
    return jsonResponse({ session });
  }

  // User Authentication & Synchronization
  if (method === 'POST' && pathname === '/api/auth/register') {
    const limited = checkRateLimit(request, pathname, 15, 60_000);
    if (limited) return limited;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanUsername = String(body.username || '').trim();
    const cleanPassword = String(body.password || '');

    if (!cleanEmail.includes('@') || cleanUsername.length < 2 || cleanPassword.length < 6) {
      return errorResponse('Valid email, username (min 2 chars), and password (min 6 chars) are required.', 400);
    }

    const existing = await d1First(env.DB, 'SELECT id FROM users WHERE email = ? OR username = ?', cleanEmail, cleanUsername);
    if (existing) {
      return errorResponse('An account with this email or username already exists.', 409);
    }

    const userId = crypto.randomUUID();
    const now = Date.now();
    const passwordHash = hashPassword(cleanPassword);

    await env.DB.batch([
      env.DB
        .prepare('INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(userId, cleanEmail, cleanUsername, passwordHash, 'user', '#38BDF8', now),
      env.DB.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').bind(userId, now),
    ]);

    const token = signSessionToken(env, { userId, email: cleanEmail, username: cleanUsername, role: 'user' });
    return jsonResponse(
      {
        token,
        user: { id: userId, email: cleanEmail, username: cleanUsername, role: 'user', avatar_color: '#38BDF8' },
      },
      201
    );
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const limited = checkRateLimit(request, pathname, 20, 60_000);
    if (limited) return limited;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanPassword = String(body.password || '');

    const OWNER_EMAIL = (env.ADMIN_EMAIL?.trim() || '9stream.online@gmail.com').toLowerCase();
    let user = await d1First<Record<string, unknown>>(env.DB, 'SELECT * FROM users WHERE email = ?', cleanEmail);

    if (!user && cleanEmail === OWNER_EMAIL && cleanPassword.length > 0 && (await verifyAdminPasscode(env, cleanPassword))) {
      const userId = crypto.randomUUID();
      const now = Date.now();
      const hash = hashPassword(cleanPassword);
      const usernameConflict = await d1First(env.DB, 'SELECT id FROM users WHERE username = ?', 'Admin');
      const finalUsername = usernameConflict ? `Admin_${userId.slice(0, 6)}` : 'Admin';
      await env.DB.batch([
        env.DB
          .prepare('INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(userId, cleanEmail, finalUsername, hash, 'admin', '#F5C400', now),
        env.DB.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').bind(userId, now),
      ]);
      user = await d1First<Record<string, unknown>>(env.DB, 'SELECT * FROM users WHERE id = ?', userId);
    }

    if (!user || !verifyPassword(cleanPassword, String(user.password_hash))) {
      return errorResponse('Invalid email or password.', 401);
    }

    const role = user.role === 'admin' ? 'admin' : 'user';
    const token = signSessionToken(env, {
      userId: String(user.id),
      email: String(user.email),
      username: String(user.username),
      role,
    });

    return jsonResponse({
      token,
      user: {
        id: String(user.id),
        email: String(user.email),
        username: String(user.username),
        role,
        avatar_color: String(user.avatar_color || '#38BDF8'),
      },
    });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const user = await d1First(
      env.DB,
      'SELECT id, email, username, role, avatar_color, created_at FROM users WHERE id = ?',
      auth.auth.userId
    );
    if (!user) return errorResponse('User not found', 404);
    return jsonResponse({ user });
  }

  // Protected User Library & Preferences
  if (method === 'GET' && pathname === '/api/user/library') {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const userId = auth.auth.userId;
    const [watchlist, favorites, continueWatching, history, preferences] = await Promise.all([
      d1All(env.DB, 'SELECT * FROM watchlists WHERE user_id = ? ORDER BY added_at DESC', userId),
      d1All(env.DB, 'SELECT * FROM favorites WHERE user_id = ? ORDER BY added_at DESC', userId),
      d1All(env.DB, 'SELECT * FROM continue_watching WHERE user_id = ? ORDER BY last_watched_at DESC LIMIT 20', userId),
      d1All(env.DB, 'SELECT * FROM watch_history WHERE user_id = ? ORDER BY watched_at DESC LIMIT 40', userId),
      d1First(env.DB, 'SELECT * FROM user_preferences WHERE user_id = ?', userId),
    ]);
    return jsonResponse({ watchlist, favorites, continueWatching, history, preferences });
  }

  if (method === 'POST' && pathname === '/api/user/watchlist') {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const userId = auth.auth.userId;
    if (!body.mediaId || !body.title) return errorResponse('Missing media details', 400);

    const mediaType = body.mediaType === 'tv' ? 'tv' : 'movie';
    if (body.action === 'remove') {
      await d1Run(
        env.DB,
        'DELETE FROM watchlists WHERE user_id = ? AND media_id = ? AND media_type = ?',
        userId,
        Number(body.mediaId),
        mediaType
      );
    } else {
      await d1Run(
        env.DB,
        `INSERT OR REPLACE INTO watchlists (user_id, media_id, media_type, title, poster_path, vote_average, release_date, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        userId,
        Number(body.mediaId),
        mediaType,
        String(body.title).slice(0, 200),
        body.posterPath ? String(body.posterPath) : null,
        Number(body.voteAverage || 0),
        body.releaseDate ? String(body.releaseDate) : null,
        Date.now()
      );
    }
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/user/favorites') {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const userId = auth.auth.userId;
    if (!body.mediaId || !body.title) return errorResponse('Missing media details', 400);

    const mediaType = body.mediaType === 'tv' ? 'tv' : 'movie';
    if (body.action === 'remove') {
      await d1Run(
        env.DB,
        'DELETE FROM favorites WHERE user_id = ? AND media_id = ? AND media_type = ?',
        userId,
        Number(body.mediaId),
        mediaType
      );
    } else {
      await d1Run(
        env.DB,
        `INSERT OR REPLACE INTO favorites (user_id, media_id, media_type, title, poster_path, vote_average, release_date, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        userId,
        Number(body.mediaId),
        mediaType,
        String(body.title).slice(0, 200),
        body.posterPath ? String(body.posterPath) : null,
        Number(body.voteAverage || 0),
        body.releaseDate ? String(body.releaseDate) : null,
        Date.now()
      );
    }
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/user/progress') {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const userId = auth.auth.userId;
    if (!body.mediaId || !body.title) return errorResponse('Missing media details', 400);

    const now = Date.now();
    const type = body.mediaType === 'tv' ? 'tv' : 'movie';
    const s = Number(body.seasonNumber || 0);
    const e = Number(body.episodeNumber || 0);

    await d1Run(
      env.DB,
      `INSERT OR REPLACE INTO continue_watching
       (user_id, media_id, media_type, title, poster_path, backdrop_path, season_number, episode_number, episode_title, position_seconds, duration_seconds, last_watched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      Number(body.mediaId),
      type,
      String(body.title).slice(0, 200),
      body.posterPath ? String(body.posterPath) : null,
      body.backdropPath ? String(body.backdropPath) : null,
      s,
      e,
      body.episodeTitle ? String(body.episodeTitle).slice(0, 200) : null,
      Number(body.positionSeconds || 0),
      Number(body.durationSeconds || 0),
      now
    );

    const prefs = await d1First<{ privacy_hide_history: number }>(
      env.DB,
      'SELECT privacy_hide_history FROM user_preferences WHERE user_id = ?',
      userId
    );
    if (!prefs?.privacy_hide_history) {
      await d1Run(
        env.DB,
        `INSERT INTO watch_history (user_id, media_id, media_type, title, poster_path, season_number, episode_number, episode_title, watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        userId,
        Number(body.mediaId),
        type,
        String(body.title).slice(0, 200),
        body.posterPath ? String(body.posterPath) : null,
        s,
        e,
        body.episodeTitle ? String(body.episodeTitle).slice(0, 200) : null,
        now
      );
    }

    return jsonResponse({ ok: true });
  }

  const cwDelMatch = pathname.match(/^\/api\/user\/continue-watching\/([^/]+)\/(\d+)$/);
  if (method === 'DELETE' && cwDelMatch) {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const mediaType = cwDelMatch[1] === 'tv' ? 'tv' : 'movie';
    await d1Run(
      env.DB,
      'DELETE FROM continue_watching WHERE user_id = ? AND media_id = ? AND media_type = ?',
      auth.auth.userId,
      Number(cwDelMatch[2]),
      mediaType
    );
    return jsonResponse({ ok: true });
  }

  const histDelMatch = pathname.match(/^\/api\/user\/history\/(\d+)$/);
  if (method === 'DELETE' && histDelMatch) {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    await d1Run(env.DB, 'DELETE FROM watch_history WHERE id = ? AND user_id = ?', Number(histDelMatch[1]), auth.auth.userId);
    return jsonResponse({ ok: true });
  }

  if (method === 'PUT' && pathname === '/api/user/preferences') {
    const auth = requireAuth(request, env);
    if (!auth.ok) return auth.response;
    const p = (await readJsonBody<Record<string, unknown>>(request)) || {};
    await d1Run(
      env.DB,
      `INSERT OR REPLACE INTO user_preferences
       (user_id, preferred_subtitle_lang, autoplay_next, default_quality, default_audio_lang, autoplay_video, reduce_motion, privacy_hide_history, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      auth.auth.userId,
      String(p.preferred_subtitle_lang || 'en').slice(0, 12),
      p.autoplay_next ? 1 : 0,
      String(p.default_quality || 'auto').slice(0, 12),
      String(p.default_audio_lang || 'en').slice(0, 12),
      p.autoplay_video ? 1 : 0,
      p.reduce_motion ? 1 : 0,
      p.privacy_hide_history ? 1 : 0,
      Date.now()
    );
    return jsonResponse({ ok: true });
  }

  // Admin Authentication & Dashboard
  if (method === 'GET' && pathname === '/api/admin/status') {
    const token = extractBearerToken(request);
    const payload = token ? verifySessionToken(env, token) : null;
    const status = await getAdminAuthStatus(env);
    return jsonResponse({
      ...status,
      authenticated: Boolean(payload && payload.role === 'admin'),
      tmdbConfigured: isTmdbConfigured(env),
    });
  }

  if (method === 'POST' && pathname === '/api/admin/claim') {
    const limited = checkRateLimit(request, pathname, 10, 60_000);
    if (limited) return limited;

    const status = await getAdminAuthStatus(env);
    if (status.mode !== 'unclaimed') {
      return errorResponse('Administrator account is already configured.', 409);
    }

    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const rawEmail = String(body.email || '').trim().toLowerCase();
    const rawUsername = String(body.username || '').trim();
    const password = String(body.password || '');

    const cleanEmail = rawEmail || 'admin@tmovies.online';
    const cleanUsername = rawUsername || 'Admin';

    if (!cleanEmail.includes('@') || cleanUsername.length < 2) {
      return errorResponse('Valid email and username (min 2 chars) are required.', 400);
    }
    if (password.length < 8) {
      return errorResponse('Administrator password must be at least 8 characters.', 400);
    }

    const conflict = await d1First(env.DB, 'SELECT id FROM users WHERE email = ? OR username = ?', cleanEmail, cleanUsername);
    if (conflict) {
      return errorResponse('An account with this email or username already exists.', 409);
    }

    const hash = hashPassword(password);
    const userId = crypto.randomUUID();
    const now = Date.now();

    const claimLock = await d1Run(
      env.DB,
      `INSERT INTO site_settings (key, value, updated_at)
       SELECT 'admin_password_hash', ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM site_settings WHERE key = 'admin_password_hash')
         AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')`,
      hash,
      now
    );

    if (!claimLock.meta?.changes || claimLock.meta.changes === 0) {
      return errorResponse('Administrator account is already configured.', 409);
    }

    try {
      await env.DB.batch([
        env.DB
          .prepare('INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(userId, cleanEmail, cleanUsername, hash, 'admin', '#F5C400', now),
        env.DB.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').bind(userId, now),
      ]);
    } catch {
      await d1Run(env.DB, "DELETE FROM site_settings WHERE key = 'admin_password_hash' AND value = ?", hash).catch(() => {});
      return errorResponse('Failed to create administrator account.', 500);
    }

    const user = { id: userId, email: cleanEmail, username: cleanUsername, role: 'admin' as const, avatar_color: '#F5C400' };
    const token = signSessionToken(env, { userId, email: cleanEmail, username: cleanUsername, role: 'admin' });
    return jsonResponse({ token, user }, 201);
  }

  if (method === 'POST' && pathname === '/api/admin/login') {
    const limited = checkRateLimit(request, pathname, 15, 60_000);
    if (limited) return limited;

    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const envConfigured = Boolean(env.ADMIN_PASSCODE?.trim() && !env.ADMIN_PASSCODE.trim().startsWith('MY_'));

    if (envConfigured) {
      if (!(await verifyAdminPasscode(env, password))) {
        return errorResponse('Invalid administrator credentials.', 401);
      }
      const adminRow = (cleanEmail
        ? await d1First<{ id: string; email: string; username: string; avatar_color: string }>(
            env.DB,
            "SELECT id, email, username, avatar_color FROM users WHERE email = ? AND role = 'admin'",
            cleanEmail
          )
        : await d1First<{ id: string; email: string; username: string; avatar_color: string }>(
            env.DB,
            "SELECT id, email, username, avatar_color FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
          )) || undefined;
      const user = adminRow
        ? { ...adminRow, role: 'admin' as const }
        : { id: 'admin', email: 'admin@tmovies.online', username: 'Admin', role: 'admin' as const, avatar_color: '#F5C400' };
      const token = signSessionToken(env, { userId: user.id, email: user.email, username: user.username, role: 'admin' });
      return jsonResponse({ token, user });
    }

    if (cleanEmail) {
      const adminRow = await d1First<{ id: string; email: string; username: string; password_hash: string; avatar_color: string }>(
        env.DB,
        "SELECT id, email, username, password_hash, avatar_color FROM users WHERE email = ? AND role = 'admin'",
        cleanEmail
      );
      if (!adminRow || !verifyPassword(password, adminRow.password_hash)) {
        return errorResponse('Invalid administrator email or password.', 401);
      }
      const user = {
        id: adminRow.id,
        email: adminRow.email,
        username: adminRow.username,
        role: 'admin' as const,
        avatar_color: adminRow.avatar_color || '#F5C400',
      };
      const token = signSessionToken(env, { userId: user.id, email: user.email, username: user.username, role: 'admin' });
      return jsonResponse({ token, user });
    }

    if (!(await verifyAdminPasscode(env, password))) {
      return errorResponse('Invalid administrator credentials.', 401);
    }
    const adminRow = await d1First<{ id: string; email: string; username: string; avatar_color: string }>(
      env.DB,
      "SELECT id, email, username, avatar_color FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
    );
    const user = adminRow
      ? { ...adminRow, role: 'admin' as const }
      : { id: 'admin', email: 'admin@tmovies.online', username: 'Admin', role: 'admin' as const, avatar_color: '#F5C400' };
    const token = signSessionToken(env, { userId: user.id, email: user.email, username: user.username, role: 'admin' });
    return jsonResponse({ token, user });
  }

  if (method === 'GET' && pathname === '/api/admin/overview') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;

    const [
      usersRow,
      visitorsRow,
      pageviewsRow,
      mostWatched,
      featured,
      providers,
      sources,
      announcements,
      settings,
      embedRows,
      errors,
      reports,
      openReportsRow,
      adminUsers,
    ] = await Promise.all([
      d1First<{ c: number }>(env.DB, 'SELECT COUNT(*) as c FROM users'),
      d1First<{ c: number }>(env.DB, 'SELECT COUNT(DISTINCT visitor_hash) as c FROM analytics_events'),
      d1First<{ c: number }>(env.DB, "SELECT COUNT(*) as c FROM analytics_events WHERE event_type = 'pageview'"),
      d1All(
        env.DB,
        `SELECT media_id, media_type, title, COUNT(*) as plays
         FROM analytics_events WHERE event_type = 'watch_start' AND media_id IS NOT NULL
         GROUP BY media_id, media_type ORDER BY plays DESC LIMIT 10`
      ),
      d1All(env.DB, 'SELECT * FROM featured_content ORDER BY sort_order ASC, id DESC'),
      d1All(env.DB, 'SELECT * FROM streaming_providers ORDER BY sort_order ASC'),
      d1All(env.DB, 'SELECT * FROM video_sources ORDER BY is_test_media ASC, priority ASC'),
      d1All(env.DB, 'SELECT * FROM announcements ORDER BY created_at DESC'),
      d1All(env.DB, "SELECT key, value FROM site_settings WHERE key NOT IN ('admin_password_hash', 'embed_servers_seeded', 'vidora_embed_seeded')"),
      d1All<EmbedServerRow>(env.DB, 'SELECT * FROM embed_servers ORDER BY sort_order ASC, created_at ASC'),
      d1All(env.DB, 'SELECT * FROM app_errors ORDER BY created_at DESC LIMIT 25'),
      d1All(
        env.DB,
        "SELECT id, media_id, media_type, title, season_number, episode_number, reason, notes, server_id, provider_key, status, created_at FROM stream_reports ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100"
      ),
      d1First<{ c: number }>(env.DB, "SELECT COUNT(*) as c FROM stream_reports WHERE status = 'open'"),
      d1All(env.DB, "SELECT id, email, username, created_at FROM users WHERE role = 'admin' ORDER BY created_at ASC"),
    ]);

    return jsonResponse({
      stats: {
        usersCount: Number(usersRow?.c || 0),
        visitorsCount: Number(visitorsRow?.c || 0),
        pageviewsCount: Number(pageviewsRow?.c || 0),
        openReportsCount: Number(openReportsRow?.c || 0),
      },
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
      tmdbConfigured: isTmdbConfigured(env),
    });
  }

  const reportMatch = pathname.match(/^\/api\/admin\/reports\/(\d+)$/);
  if (reportMatch) {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const reportId = Number(reportMatch[1]);
    if (!Number.isInteger(reportId) || reportId <= 0) {
      return errorResponse('Valid report ID is required.', 400);
    }
    if (method === 'PATCH') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      const status = body?.status;
      if (!isValidReportStatus(status)) {
        return errorResponse('Valid report ID and status (open or resolved) are required.', 400);
      }
      const res = await d1Run(env.DB, 'UPDATE stream_reports SET status = ? WHERE id = ?', status, reportId);
      if (!res.meta?.changes) return errorResponse('Report not found.', 404);
      return jsonResponse({ ok: true });
    }
    if (method === 'DELETE') {
      await d1Run(env.DB, 'DELETE FROM stream_reports WHERE id = ?', reportId);
      return jsonResponse({ ok: true });
    }
  }

  if (method === 'POST' && pathname === '/api/admin/accounts') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const limited = checkRateLimit(request, pathname, 10, 60_000);
    if (limited) return limited;

    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanUsername = String(body.username || '').trim();
    const password = String(body.password || '');

    if (!cleanEmail.includes('@') || cleanUsername.length < 2) {
      return errorResponse('Valid email and username (min 2 chars) are required.', 400);
    }
    if (password.length < 8) {
      return errorResponse('Admin password must be at least 8 characters.', 400);
    }

    const existing = await d1First(env.DB, 'SELECT id FROM users WHERE email = ? OR username = ?', cleanEmail, cleanUsername);
    if (existing) {
      return errorResponse('An account with this email or username already exists.', 409);
    }

    const userId = crypto.randomUUID();
    const now = Date.now();
    const hash = hashPassword(password);
    await env.DB.batch([
      env.DB
        .prepare('INSERT INTO users (id, email, username, password_hash, role, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(userId, cleanEmail, cleanUsername, hash, 'admin', '#F5C400', now),
      env.DB.prepare('INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)').bind(userId, now),
    ]);

    return jsonResponse({ user: { id: userId, email: cleanEmail, username: cleanUsername, role: 'admin', created_at: now } }, 201);
  }

  if (method === 'POST' && pathname === '/api/admin/hero') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    if (!body.mediaId || !body.title) return errorResponse('mediaId and title are required', 400);
    await d1Run(
      env.DB,
      `INSERT INTO featured_content (media_id, media_type, title, overview, backdrop_path, poster_path, release_year, rating, sort_order, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
      Number(body.mediaId),
      body.mediaType === 'tv' ? 'tv' : 'movie',
      String(body.title).slice(0, 140),
      String(body.overview || '').slice(0, 500),
      `/api/artwork/backdrop/${Number(body.mediaId)}.svg`,
      `/api/artwork/poster/${Number(body.mediaId)}.svg`,
      String(body.releaseYear || ''),
      Number(body.rating || 0),
      Date.now()
    );
    return jsonResponse({ ok: true });
  }

  const heroDelMatch = pathname.match(/^\/api\/admin\/hero\/(\d+)$/);
  if (method === 'DELETE' && heroDelMatch) {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    await d1Run(env.DB, 'DELETE FROM featured_content WHERE id = ?', Number(heroDelMatch[1]));
    return jsonResponse({ ok: true });
  }

  const provMatch = pathname.match(/^\/api\/admin\/providers\/([^/]+)$/);
  if (method === 'PUT' && provMatch) {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    await d1Run(env.DB, 'UPDATE streaming_providers SET is_enabled = ? WHERE id = ?', body.is_enabled ? 1 : 0, provMatch[1]);
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/sources') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const { providerName, mediaType, mediaId, seasonNumber, episodeNumber, streamUrl, streamType, quality, language } = body;
    if (!providerName || !streamUrl || !isSafeMediaUrl(String(streamUrl))) {
      return errorResponse('Valid providerName and safe HTTP/HTTPS or relative streamUrl required.', 400);
    }
    const id = `src-${crypto.randomBytes(4).toString('hex')}`;
    await d1Run(
      env.DB,
      `INSERT INTO video_sources
       (id, provider_name, media_type, media_id, season_number, episode_number, stream_url, stream_type, available_quality, language, subtitles_json, audio_tracks_json, status, is_test_media, priority, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 'active', 0, 5, ?)`,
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
    return jsonResponse({ ok: true, id }, 201);
  }

  const srcDelMatch = pathname.match(/^\/api\/admin\/sources\/([^/]+)$/);
  if (method === 'DELETE' && srcDelMatch) {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    await d1Run(env.DB, 'DELETE FROM video_sources WHERE id = ?', srcDelMatch[1]);
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/embed-servers') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const body = await readJsonBody<Record<string, unknown>>(request);
    const checked = validateEmbedServerInput(body);
    if (!checked.ok) return errorResponse(checked.error, 400);

    const id = `srv_${crypto.randomBytes(4).toString('hex')}`;
    const now = Date.now();
    const d = checked.data;
    await d1Run(
      env.DB,
      `INSERT INTO embed_servers
       (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      d.name,
      d.badge,
      d.dotColor,
      d.movieUrlTemplate,
      d.tvUrlTemplate,
      d.isEnabled,
      d.sortOrder,
      now,
      now
    );
    const created = await d1First<EmbedServerRow>(env.DB, 'SELECT * FROM embed_servers WHERE id = ?', id);
    return jsonResponse({ ok: true, server: created ? mapEmbedServerRow(created) : null }, 201);
  }

  const embedMatch = pathname.match(/^\/api\/admin\/embed-servers\/([^/]+)$/);
  if (embedMatch) {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const id = decodeURIComponent(embedMatch[1]).trim();

    if (method === 'PUT') {
      const existing = await d1First<EmbedServerRow>(env.DB, 'SELECT * FROM embed_servers WHERE id = ?', id);
      if (!existing) return errorResponse('Embed server not found.', 404);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const checked = validateEmbedServerInput(body, existing);
      if (!checked.ok) return errorResponse(checked.error, 400);
      const now = Date.now();
      const d = checked.data;
      await d1Run(
        env.DB,
        `UPDATE embed_servers
         SET name = ?, badge = ?, dot_color = ?, movie_url_template = ?, tv_url_template = ?, is_enabled = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        d.name,
        d.badge,
        d.dotColor,
        d.movieUrlTemplate,
        d.tvUrlTemplate,
        d.isEnabled,
        d.sortOrder,
        now,
        id
      );
      const updated = await d1First<EmbedServerRow>(env.DB, 'SELECT * FROM embed_servers WHERE id = ?', id);
      return jsonResponse({ ok: true, server: updated ? mapEmbedServerRow(updated) : null });
    }

    if (method === 'DELETE') {
      const res = await d1Run(env.DB, 'DELETE FROM embed_servers WHERE id = ?', id);
      if (!res.meta?.changes) return errorResponse('Embed server not found.', 404);
      return jsonResponse({ ok: true });
    }
  }

  if (method === 'POST' && pathname === '/api/admin/announcements') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const body = (await readJsonBody<Record<string, unknown>>(request)) || {};
    if (!body.title || !body.message) return errorResponse('Title and message are required', 400);
    await d1Run(
      env.DB,
      'INSERT INTO announcements (title, message, severity, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      String(body.title).slice(0, 100),
      String(body.message).slice(0, 400),
      body.severity === 'warning' ? 'warning' : 'info',
      Date.now()
    );
    return jsonResponse({ ok: true });
  }

  const annDelMatch = pathname.match(/^\/api\/admin\/announcements\/(\d+)$/);
  if (method === 'DELETE' && annDelMatch) {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    await d1Run(env.DB, 'DELETE FROM announcements WHERE id = ?', Number(annDelMatch[1]));
    return jsonResponse({ ok: true });
  }

  if (method === 'PUT' && pathname === '/api/admin/settings') {
    const auth = requireAdmin(request, env);
    if (!auth.ok) return auth.response;
    const updates = (await readJsonBody<Record<string, unknown>>(request)) || {};
    const now = Date.now();
    const stmts = [];
    for (const [k, v] of Object.entries(updates)) {
      if (k === 'admin_password_hash' || k === 'embed_servers_seeded' || k === 'vidora_embed_seeded') continue;
      stmts.push(
        env.DB
          .prepare('INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)')
          .bind(String(k).slice(0, 64), String(v).slice(0, 255), now)
      );
    }
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ ok: true });
  }

  return errorResponse('API endpoint not found', 404);
}

export async function handleWorkerRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const canonicalHost = env.CANONICAL_HOST || 'tmovies.online';

  // Redirect www.<domain> -> <domain>
  if (url.hostname === `www.${canonicalHost}`) {
    const target = new URL(request.url);
    target.hostname = canonicalHost;
    target.protocol = 'https:';
    return Response.redirect(target.toString(), 301);
  }

  // Watch Party WebSocket upgrade routed to Durable Object
  if (url.pathname === '/ws/party') {
    const roomCode = (url.searchParams.get('room') || 'DEFAULT').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const id = env.WATCH_PARTY.idFromName(roomCode || 'DEFAULT');
    const stub = env.WATCH_PARTY.get(id);
    return stub.fetch(request);
  }

  // API routes (ensure auth/user/admin responses are never edge-cached)
  if (url.pathname.startsWith('/api/')) {
    const apiRes = await handleApiRequest(request, env, url);
    if (
      url.pathname.startsWith('/api/auth/') ||
      url.pathname.startsWith('/api/user/') ||
      url.pathname.startsWith('/api/admin/')
    ) {
      const headers = new Headers(apiRes.headers);
      headers.set('Cache-Control', 'private, no-store, max-age=0');
      return new Response(apiRes.body, {
        status: apiRes.status,
        statusText: apiRes.statusText,
        headers,
      });
    }
    return apiRes;
  }

  // robots.txt
  if (url.pathname === '/robots.txt') {
    const origin = getCanonicalOrigin(request, env);
    return new Response(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /profile\nDisallow: /settings\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`,
      { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  }

  // sitemap.xml
  if (url.pathname === '/sitemap.xml') {
    const origin = getCanonicalOrigin(request, env);
    const staticPaths = [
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
    const all = [...staticPaths, ...mediaRoutes];
    const urls = all.map((p) => `  <url><loc>${escapeHtml(origin + p)}</loc><changefreq>daily</changefreq></url>`);
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`,
      { headers: { 'Content-Type': 'application/xml; charset=utf-8' } }
    );
  }

  // Direct static assets (JS, CSS, images, PWA manifest/SW, test-media)
  if (isStaticAssetPath(url.pathname)) {
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) {
      return assetResponse;
    }
  }

  // SPA HTML fallback with dynamic SSR SEO meta tag injection
  const indexReq = new Request(new URL('/index.html', url.origin), { method: 'GET', headers: request.headers });
  const indexRes = await env.ASSETS.fetch(indexReq);
  if (!indexRes.ok) {
    return indexRes;
  }

  let html = await indexRes.text();
  const origin = getCanonicalOrigin(request, env);
  const seo = await buildSeoMetadata(env, url.pathname, origin);
  html = html
    .replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(seo.title)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtml(seo.description)}" />\n    <meta name="robots" content="${seo.robots}" />`
    )
    .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`)
    .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escapeHtml(seo.title)}" />`)
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${escapeHtml(seo.description)}" />`
    )
    .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${escapeHtml(seo.canonical)}" />`);

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
    },
  });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
};
