import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slugifyTitle,
  buildMediaDetailUrl,
  buildWatchUrl,
  formatRuntime,
  formatTimeSeconds,
  convertSrtToVtt,
  isSafeMediaUrl,
  selectNextAvailableSource,
  buildMovieSeoMeta,
  buildTvSeoMeta,
  filterAndSortMedia,
  formatCompactCurrency,
  formatLongDate,
  formatLanguageName,
  selectBestTmdbLogo,
  resolveGenreNames,
  computeHoverCardPosition,
  type VideoSourceRecord,
  type MediaSummary,
} from './media';

test('slugifyTitle and buildMediaDetailUrl produce clean SEO paths', () => {
  assert.equal(slugifyTitle('Fight Club'), 'fight-club');
  assert.equal(slugifyTitle('Dune: Part Two!'), 'dune-part-two');
  assert.equal(buildMediaDetailUrl('movie', 550, 'Fight Club'), '/movie/550/fight-club');
  assert.equal(buildWatchUrl('movie', 550), '/watch/movie/550');
  assert.equal(buildWatchUrl('tv', 247718, 1, 2), '/watch/tv/247718/1/2');
});

test('formatRuntime and formatTimeSeconds format durations accurately', () => {
  assert.equal(formatRuntime(139), '2h 19m');
  assert.equal(formatRuntime(45), '45m');
  assert.equal(formatRuntime(0), 'N/A');
  assert.equal(formatTimeSeconds(0), '0:00');
  assert.equal(formatTimeSeconds(65), '1:05');
  assert.equal(formatTimeSeconds(3665), '1:01:05');
});

test('convertSrtToVtt converts SRT numbering and commas into valid WebVTT', () => {
  const srt = `1\n00:00:01,500 --> 00:00:04,250\nHello world\n\n2\n00:00:05,000 --> 00:00:08,100\nSecond line`;
  const vtt = convertSrtToVtt(srt);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.ok(vtt.includes('00:00:01.500 --> 00:00:04.250'));
  assert.ok(vtt.includes('00:00:05.000 --> 00:00:08.100'));
  assert.ok(!vtt.includes('\n1\n'));
});

test('isSafeMediaUrl blocks dangerous schemes and protocol-relative URLs', () => {
  assert.equal(isSafeMediaUrl('https://cdn.tmovies.online/stream.m3u8'), true);
  assert.equal(isSafeMediaUrl('/test-media/sample-720p.mp4'), true);
  assert.equal(isSafeMediaUrl('//evil.example/stream.mp4'), false);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUrl('data:text/html,<script>'), false);
});

test('selectNextAvailableSource skips failed, offline, and unsafe sources', () => {
  const sources: VideoSourceRecord[] = [
    {
      id: 'offline-1',
      provider_name: 'Offline Node',
      media_type: 'all',
      media_id: 0,
      season_number: 0,
      episode_number: 0,
      stream_url: '/test-media/sample-720p.mp4',
      stream_type: 'mp4',
      available_quality: '720p',
      language: 'English',
      subtitles: [],
      audio_tracks: [],
      status: 'offline',
      is_test_media: true,
      priority: 1,
    },
    {
      id: 'failed-2',
      provider_name: 'Primary Broken',
      media_type: 'all',
      media_id: 0,
      season_number: 0,
      episode_number: 0,
      stream_url: '/api/test-media/broken',
      stream_type: 'mp4',
      available_quality: '1080p',
      language: 'English',
      subtitles: [],
      audio_tracks: [],
      status: 'active',
      is_test_media: true,
      priority: 2,
    },
    {
      id: 'fallback-3',
      provider_name: 'Backup HLS',
      media_type: 'all',
      media_id: 0,
      season_number: 0,
      episode_number: 0,
      stream_url: '/test-media/hls/master.m3u8',
      stream_type: 'hls',
      available_quality: '720p, 480p',
      language: 'English',
      subtitles: [],
      audio_tracks: [],
      status: 'active',
      is_test_media: true,
      priority: 3,
    },
  ];
  const failed = new Set(['failed-2']);
  const selected = selectNextAvailableSource(sources, failed);
  assert.equal(selected?.id, 'fallback-3');
  assert.equal(selectNextAvailableSource(sources, new Set(['failed-2', 'fallback-3'])), null);
});

test('buildMovieSeoMeta and buildTvSeoMeta generate structured metadata', () => {
  const movieSeo = buildMovieSeoMeta({
    id: 550,
    title: 'Fight Club',
    release_date: '1999-10-15',
    vote_average: 8.4,
  });
  assert.equal(movieSeo.title, 'Fight Club (1999) - Movie Details | TMOVIES');
  assert.ok(movieSeo.description.includes('Fight Club (1999)'));
  assert.equal(movieSeo.canonical, 'https://tmovies.online/movie/550/fight-club');
  assert.equal(movieSeo.jsonLd['@type'], 'Movie');

  const tvSeo = buildTvSeoMeta({
    id: 1396,
    name: 'Breaking Bad',
    first_air_date: '2008-01-20',
    number_of_seasons: 5,
    number_of_episodes: 62,
  });
  assert.equal(tvSeo.title, 'Breaking Bad (2008) - TV Series | TMOVIES');
  assert.equal(tvSeo.jsonLd['@type'], 'TVSeries');
});

test('filterAndSortMedia filters by genre, year, rating, and sorts accurately', () => {
  const items: MediaSummary[] = [
    {
      id: 1,
      media_type: 'movie',
      title: 'Beta Film',
      overview: 'Test',
      poster_path: null,
      backdrop_path: null,
      release_date: '2024-05-01',
      vote_average: 7.2,
      genre_ids: [28, 18],
      original_language: 'en',
      popularity: 100,
    },
    {
      id: 2,
      media_type: 'movie',
      title: 'Alpha Film',
      overview: 'Test',
      poster_path: null,
      backdrop_path: null,
      release_date: '2025-01-15',
      vote_average: 8.9,
      genre_ids: [28, 878],
      original_language: 'en',
      popularity: 80,
    },
  ];
  const filtered = filterAndSortMedia(items, { genreId: 28, minRating: 8.0, sortBy: 'rating' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 2);

  const sortedAlpha = filterAndSortMedia(items, { sortBy: 'title' });
  assert.equal(sortedAlpha[0].title, 'Alpha Film');
});

test('formatCompactCurrency, formatLongDate, formatLanguageName, and selectBestTmdbLogo format editorial ledger details', () => {
  assert.equal(formatCompactCurrency(82_000_000), '$82M');
  assert.equal(formatCompactCurrency(1_250_000_000), '$1.3B');
  assert.equal(formatCompactCurrency(450_000), '$450K');
  assert.equal(formatCompactCurrency(0), 'N/A');

  assert.equal(formatLongDate('2026-10-13'), 'October 13, 2026');
  assert.equal(formatLongDate(''), 'TBA');

  assert.equal(formatLanguageName('en'), 'English');
  assert.equal(formatLanguageName('ja'), 'Japanese');

  const logo = selectBestTmdbLogo([
    { file_path: '/fr-logo.png', iso_639_1: 'fr', width: 800, vote_average: 5 },
    { file_path: '/en-logo.svg', iso_639_1: 'en', width: 400, vote_average: 4 },
    { file_path: '/en-logo-hd.png', iso_639_1: 'en', width: 900, vote_average: 5.5 },
  ]);
  assert.equal(logo, '/en-logo-hd.png');
  assert.equal(selectBestTmdbLogo([]), null);
});

test('resolveGenreNames and computeHoverCardPosition work cleanly across viewport edges', () => {
  assert.deepEqual(resolveGenreNames([28, 878, 12, 18]), ['Action', 'Science Fiction', 'Adventure']);
  assert.deepEqual(
    resolveGenreNames([28], [{ id: 18, name: 'Drama' }, { id: 53, name: 'Thriller' }]),
    ['Drama', 'Thriller']
  );

  // Left-edge card anchors flush with its left edge (clamped >= 16)
  const leftEdge = computeHoverCardPosition(
    { left: 24, top: 200, width: 210, height: 315 },
    { width: 1440, height: 900 },
    { width: 320, height: 390 }
  );
  assert.equal(leftEdge.left, 24);
  assert.equal(leftEdge.top, 186);

  // Middle card centers horizontally over the poster
  const centered = computeHoverCardPosition(
    { left: 600, top: 220, width: 200, height: 300 },
    { width: 1440, height: 900 },
    { width: 320, height: 390 }
  );
  assert.equal(centered.left, 540);
  assert.equal(centered.top, 206);

  // Right-edge card anchors flush with its right edge inside viewport bounds
  const rightEdge = computeHoverCardPosition(
    { left: 1220, top: 700, width: 200, height: 300 },
    { width: 1440, height: 900 },
    { width: 320, height: 390 }
  );
  assert.equal(rightEdge.left, 1100);
  assert.equal(rightEdge.top, 498);

  const clampedRight = computeHoverCardPosition(
    { left: 1260, top: 700, width: 200, height: 300 },
    { width: 1440, height: 900 },
    { width: 320, height: 390 }
  );
  assert.equal(clampedRight.left, 1104);
});
