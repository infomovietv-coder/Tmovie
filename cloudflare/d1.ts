import type { D1Database, Env } from './env';

let isolateSeedPromise: Promise<void> | null = null;
let isolateSeedDone = false;

export async function d1All<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
  const res = await stmt.all<T>();
  return res.results || [];
}

export async function d1First<T = Record<string, unknown>>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T | null> {
  const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
  return stmt.first<T>();
}

export async function d1Run(db: D1Database, sql: string, ...params: unknown[]) {
  const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
  return stmt.run();
}

export function resetSeedCacheForTests() {
  isolateSeedDone = false;
  isolateSeedPromise = null;
}

export async function ensureSeeded(env: Env): Promise<void> {
  if (isolateSeedDone) return;
  if (!isolateSeedPromise) {
    isolateSeedPromise = runSeedCheck(env).then(
      () => {
        isolateSeedDone = true;
      },
      (err) => {
        isolateSeedPromise = null;
        throw err;
      }
    );
  }
  return isolateSeedPromise;
}

async function runSeedCheck(env: Env): Promise<void> {
  const db = env.DB;
  const now = Date.now();

  const vidoraFlag = await d1First<{ value: string }>(
    db,
    "SELECT value FROM site_settings WHERE key = 'vidora_embed_seeded'"
  );
  if (vidoraFlag?.value === '1') {
    return;
  }

  const providerCount = await d1First<{ count: number }>(db, 'SELECT COUNT(*) as count FROM streaming_providers');
  if (!providerCount || Number(providerCount.count) === 0) {
    const defaults = [
      ['netflix', 'Netflix', 8, 'Stream Netflix catalog highlights — original series, critically acclaimed films, and documentaries.', 1],
      ['disney', 'Disney+', 337, 'Explore animated classics, Pixar, Marvel, Star Wars, and National Geographic catalog picks.', 2],
      ['apple', 'Apple TV+', 350, 'Discover Apple Originals, award-winning dramas, sci-fi epics, and prestige films.', 3],
      ['prime', 'Prime Video', 9, 'Browse Amazon Prime Video catalog titles, originals, and popular cinema.', 4],
      ['max', 'Max', 1899, 'Explore HBO series, Warner Bros. films, and acclaimed drama releases.', 5],
      ['hulu', 'Hulu', 15, 'Discover next-day series, FX originals, anime favorites, and curated films.', 6],
    ] as const;
    await db.batch(
      defaults.map((row) =>
        db
          .prepare(
            'INSERT OR IGNORE INTO streaming_providers (id, name, tmdb_provider_id, description, is_enabled, sort_order) VALUES (?, ?, ?, ?, 1, ?)'
          )
          .bind(row[0], row[1], row[2], row[3], row[4])
      )
    );
  }

  const sourceCount = await d1First<{ count: number }>(db, 'SELECT COUNT(*) as count FROM video_sources');
  if (!sourceCount || Number(sourceCount.count) === 0) {
    const subtitlesJson = JSON.stringify([
      { lang: 'en', label: 'English', url: '/test-media/subtitles/en.vtt', format: 'vtt' },
      { lang: 'es', label: 'Spanish', url: '/test-media/subtitles/es.vtt', format: 'vtt' },
      { lang: 'fr', label: 'French', url: '/test-media/subtitles/fr.vtt', format: 'vtt' },
      { lang: 'de', label: 'German', url: '/test-media/subtitles/de.vtt', format: 'vtt' },
      { lang: 'sr', label: 'Serbian', url: '/test-media/subtitles/sr.srt', format: 'srt' },
      { lang: 'hr', label: 'Croatian', url: '/test-media/subtitles/hr.srt', format: 'srt' },
    ]);
    const audioTracksJson = JSON.stringify([{ lang: 'en', label: 'English (Stereo AAC)' }]);

    await db.batch([
      db
        .prepare(
          `INSERT OR IGNORE INTO video_sources
           (id, provider_name, media_type, media_id, season_number, episode_number, stream_url, stream_type, available_quality, language, subtitles_json, audio_tracks_json, status, is_test_media, priority, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'test-hls-primary',
          'TMOVIES Adaptive HLS (Test Media)',
          'all',
          0,
          0,
          0,
          '/test-media/hls/master.m3u8',
          'hls',
          '720p, 480p',
          'English',
          subtitlesJson,
          audioTracksJson,
          'active',
          1,
          10,
          now
        ),
      db
        .prepare(
          `INSERT OR IGNORE INTO video_sources
           (id, provider_name, media_type, media_id, season_number, episode_number, stream_url, stream_type, available_quality, language, subtitles_json, audio_tracks_json, status, is_test_media, priority, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'test-mp4-720',
          'TMOVIES Direct MP4 720p (Test Media)',
          'all',
          0,
          0,
          0,
          '/test-media/sample-720p.mp4',
          'mp4',
          '720p',
          'English',
          subtitlesJson,
          audioTracksJson,
          'active',
          1,
          20,
          now
        ),
      db
        .prepare(
          `INSERT OR IGNORE INTO video_sources
           (id, provider_name, media_type, media_id, season_number, episode_number, stream_url, stream_type, available_quality, language, subtitles_json, audio_tracks_json, status, is_test_media, priority, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'test-fallback-probe',
          'Backup Node (Simulated Outage for Fallback Test)',
          'all',
          0,
          0,
          0,
          '/api/test-media/unavailable-stream',
          'mp4',
          '1080p',
          'English',
          '[]',
          '[]',
          'degraded',
          1,
          30,
          now
        ),
    ]);
  }

  const settingCount = await d1First<{ count: number }>(db, 'SELECT COUNT(*) as count FROM site_settings');
  if (!settingCount || Number(settingCount.count) === 0) {
    const domain = env.APP_URL?.trim() || 'https://tmovies.online';
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)').bind('site_name', 'TMOVIES', now),
      db.prepare('INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)').bind('site_domain', domain, now),
      db.prepare('INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)').bind('maintenance_mode', 'false', now),
      db.prepare('INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)').bind('allow_guest_watch_party', 'true', now),
      db.prepare('INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)').bind('show_anime_nav', 'true', now),
    ]);
  }

  const announcementCount = await d1First<{ count: number }>(db, 'SELECT COUNT(*) as count FROM announcements');
  if (!announcementCount || Number(announcementCount.count) === 0) {
    await d1Run(
      db,
      'INSERT INTO announcements (title, message, severity, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      'Welcome to TMOVIES',
      'Discover movies, TV series, and anime with modular player controls and synchronized Watch Parties.',
      'info',
      now
    );
  }

  const embedSeeded = await d1First<{ value: string }>(
    db,
    "SELECT value FROM site_settings WHERE key = 'embed_servers_seeded'"
  );
  if (!embedSeeded) {
    const embedCount = await d1First<{ count: number }>(db, 'SELECT COUNT(*) as count FROM embed_servers');
    if (!embedCount || Number(embedCount.count) === 0) {
      await db.batch([
        db
          .prepare(
            `INSERT OR IGNORE INTO embed_servers
             (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .bind(
            'server_2_movietvapi',
            'Mirage · Mirror',
            '1080p',
            '#38BDF8',
            'https://movietvapi.stream/embed/movie/{id}',
            'https://movietvapi.stream/embed/tv/{id}/{season}/{episode}',
            1,
            now,
            now
          ),
        db
          .prepare(
            `INSERT OR IGNORE INTO embed_servers
             (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .bind(
            'server_3_vidsrc',
            'Vesper · Mirror',
            '1080p',
            '#FBBF24',
            'https://vidsrc.sh/embed/movie/{id}',
            'https://vidsrc.sh/embed/tv/{id}/{season}/{episode}',
            2,
            now,
            now
          ),
        db
          .prepare(
            `INSERT OR IGNORE INTO embed_servers
             (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
          )
          .bind(
            'server_4_fmov',
            'Solstice · Mirror',
            '4K / 1080p',
            '#F5C400',
            'https://fmov.my/embed/movie/{id}?color=38BDF8',
            'https://fmov.my/embed/series/{id}/{season}/{episode}?color=38BDF8',
            3,
            now,
            now
          ),
      ]);
    }
    await d1Run(db, "INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('embed_servers_seeded', '1', ?)", now);
  }

  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO embed_servers
         (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .bind(
        'server_5_vidora',
        'Vidora · Mirror',
        '4K / 1080p',
        '#F5C400',
        'https://vidora.ac/movie/{id}?primaryColor=f5c400&secondaryColor=1f242d&iconColor=f8fafc&title=true&poster=true&autoplay=false',
        'https://vidora.ac/tv/{id}/{season}/{episode}?primaryColor=f5c400&secondaryColor=1f242d&iconColor=f8fafc&title=true&poster=true&autoplay=false&nextbutton=true',
        4,
        now,
        now
      ),
    db
      .prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('vidora_embed_seeded', '1', ?)")
      .bind(now),
  ]);
}
