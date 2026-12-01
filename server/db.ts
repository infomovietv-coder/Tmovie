import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'tmovies.sqlite');
export const db = new DatabaseSync(DB_PATH);

export function initDatabase() {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  const migrationPath = path.resolve(process.cwd(), 'migrations', '0001_initial.sql');
  const sql = fs.readFileSync(migrationPath, 'utf-8');
  db.exec(sql);

  const now = Date.now();

  // Seed default streaming providers if empty
  const providerCount = db.prepare('SELECT COUNT(*) as count FROM streaming_providers').get() as { count: number };
  if (providerCount.count === 0) {
    const insertProvider = db.prepare(
      'INSERT INTO streaming_providers (id, name, tmdb_provider_id, description, is_enabled, sort_order) VALUES (?, ?, ?, ?, 1, ?)'
    );
    const defaults = [
      ['netflix', 'Netflix', 8, 'Stream Netflix catalog highlights — original series, critically acclaimed films, and documentaries.', 1],
      ['disney', 'Disney+', 337, 'Explore animated classics, Pixar, Marvel, Star Wars, and National Geographic catalog picks.', 2],
      ['apple', 'Apple TV+', 350, 'Discover Apple Originals, award-winning dramas, sci-fi epics, and prestige films.', 3],
      ['prime', 'Prime Video', 9, 'Browse Amazon Prime Video catalog titles, originals, and popular cinema.', 4],
      ['max', 'Max', 1899, 'Explore HBO series, Warner Bros. films, and acclaimed drama releases.', 5],
      ['hulu', 'Hulu', 15, 'Discover next-day series, FX originals, anime favorites, and curated films.', 6],
    ] as const;
    for (const row of defaults) {
      insertProvider.run(row[0], row[1], row[2], row[3], row[4]);
    }
  }

  // Seed default video sources (strictly labeled as configured test media + fallback verification node)
  const sourceCount = db.prepare('SELECT COUNT(*) as count FROM video_sources').get() as { count: number };
  if (sourceCount.count === 0) {
    const insertSource = db.prepare(
      `INSERT INTO video_sources
       (id, provider_name, media_type, media_id, season_number, episode_number, stream_url, stream_type, available_quality, language, subtitles_json, audio_tracks_json, status, is_test_media, priority, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const subtitlesJson = JSON.stringify([
      { lang: 'en', label: 'English', url: '/test-media/subtitles/en.vtt', format: 'vtt' },
      { lang: 'es', label: 'Spanish', url: '/test-media/subtitles/es.vtt', format: 'vtt' },
      { lang: 'fr', label: 'French', url: '/test-media/subtitles/fr.vtt', format: 'vtt' },
      { lang: 'de', label: 'German', url: '/test-media/subtitles/de.vtt', format: 'vtt' },
      { lang: 'sr', label: 'Serbian', url: '/test-media/subtitles/sr.srt', format: 'srt' },
      { lang: 'hr', label: 'Croatian', url: '/test-media/subtitles/hr.srt', format: 'srt' },
    ]);

    const audioTracksJson = JSON.stringify([
      { lang: 'en', label: 'English (Stereo AAC)' },
    ]);

    insertSource.run(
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
    );

    insertSource.run(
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
    );

    insertSource.run(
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
    );
  }

  // Seed default site settings
  const settingCount = db.prepare('SELECT COUNT(*) as count FROM site_settings').get() as { count: number };
  if (settingCount.count === 0) {
    const insertSetting = db.prepare('INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)');
    insertSetting.run('site_name', 'TMOVIES', now);
    insertSetting.run('site_domain', 'https://tmovies.online', now);
    insertSetting.run('maintenance_mode', 'false', now);
    insertSetting.run('allow_guest_watch_party', 'true', now);
    insertSetting.run('show_anime_nav', 'true', now);
  }

  // Seed initial welcome announcement
  const announcementCount = db.prepare('SELECT COUNT(*) as count FROM announcements').get() as { count: number };
  if (announcementCount.count === 0) {
    db.prepare(
      'INSERT INTO announcements (title, message, severity, is_active, created_at) VALUES (?, ?, ?, 1, ?)'
    ).run(
      'Welcome to TMOVIES',
      'Discover movies, TV series, and anime with modular player controls and synchronized Watch Parties.',
      'info',
      now
    );
  }

  // Seed default third-party embed servers once so admins can edit or delete any old/default mirror
  const embedSeeded = db
    .prepare("SELECT value FROM site_settings WHERE key = 'embed_servers_seeded'")
    .get() as { value: string } | undefined;
  if (!embedSeeded) {
    const embedCount = (db.prepare('SELECT COUNT(*) as count FROM embed_servers').get() as { count: number }).count;
    if (embedCount === 0) {
      const insertEmbed = db.prepare(
        `INSERT INTO embed_servers
         (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      );
      const defaults = [
        [
          'server_2_movietvapi',
          'Mirage · Mirror',
          '1080p',
          '#38BDF8',
          'https://movietvapi.stream/embed/movie/{id}',
          'https://movietvapi.stream/embed/tv/{id}/{season}/{episode}',
          1,
        ],
        [
          'server_3_vidsrc',
          'Vesper · Mirror',
          '1080p',
          '#FBBF24',
          'https://vidsrc.sh/embed/movie/{id}',
          'https://vidsrc.sh/embed/tv/{id}/{season}/{episode}',
          2,
        ],
        [
          'server_4_fmov',
          'Solstice · Mirror',
          '4K / 1080p',
          '#F5C400',
          'https://fmov.my/embed/movie/{id}?color=38BDF8',
          'https://fmov.my/embed/series/{id}/{season}/{episode}?color=38BDF8',
          3,
        ],
      ] as const;
      for (const row of defaults) {
        insertEmbed.run(row[0], row[1], row[2], row[3], row[4], row[5], row[6], now, now);
      }
    }
    db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('embed_servers_seeded', '1', ?)").run(now);
  }

  const vidoraSeeded = db
    .prepare("SELECT value FROM site_settings WHERE key = 'vidora_embed_seeded'")
    .get() as { value: string } | undefined;
  if (!vidoraSeeded) {
    db.prepare(
      `INSERT OR IGNORE INTO embed_servers
       (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    ).run(
      'server_5_vidora',
      'Vidora · Mirror',
      '4K / 1080p',
      '#F5C400',
      'https://vidora.ac/movie/{id}?primaryColor=f5c400&secondaryColor=1f242d&iconColor=f8fafc&title=true&poster=true&autoplay=false',
      'https://vidora.ac/tv/{id}/{season}/{episode}?primaryColor=f5c400&secondaryColor=1f242d&iconColor=f8fafc&title=true&poster=true&autoplay=false&nextbutton=true',
      4,
      now,
      now
    );
    db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('vidora_embed_seeded', '1', ?)").run(now);
  }
}
