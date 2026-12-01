import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerifiedQualityInfo,
  cleanServerDisplay,
  findActiveSkipSegment,
  formatQualityBadge,
  getActiveSubtitleText,
  isAllowedEmbedUrl,
  normalizeHlsAudioTracks,
  normalizeLanguageCode,
  parseSubtitleCues,
  resolveAdjacentEpisodes,
  sortSubtitleTracks,
  SUBTITLE_LANGUAGE_OPTIONS,
} from './streamUtils';
import type { SubtitleTrack } from '../types/stream';

test('parseSubtitleCues parses SRT and WebVTT, strips BOM and tags, and handles multiline cues', () => {
  const srt = `\uFEFF1\r\n00:00:01,500 --> 00:00:04,200\r\n<i>Hello</i> world\r\nLine two\r\n\r\n2\r\n00:00:05,000 --> 00:00:08,000\r\n<b>Second</b> cue`;
  const srtCues = parseSubtitleCues(srt);
  assert.equal(srtCues.length, 2);
  assert.equal(srtCues[0].start, 1.5);
  assert.equal(srtCues[0].end, 4.2);
  assert.equal(srtCues[0].text, 'Hello world\nLine two');
  assert.equal(srtCues[1].text, 'Second cue');

  const vtt = `WEBVTT\n\nNOTE comment here\n\n00:00:10.000 --> 00:00:12.500\n<c.cyan>VTT Cue</c>`;
  const vttCues = parseSubtitleCues(vtt);
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0].start, 10);
  assert.equal(vttCues[0].end, 12.5);
  assert.equal(vttCues[0].text, 'VTT Cue');
});

test('getActiveSubtitleText handles overlapping cues and delaySeconds offset', () => {
  const cues = [
    { start: 10, end: 15, text: 'Top line' },
    { start: 12, end: 16, text: 'Second overlapping' },
  ];
  assert.equal(getActiveSubtitleText(cues, 11), 'Top line');
  assert.equal(getActiveSubtitleText(cues, 13), 'Top line\nSecond overlapping');
  assert.equal(getActiveSubtitleText(cues, 11, -1.5), 'Top line\nSecond overlapping');
  assert.equal(getActiveSubtitleText(cues, 14, 5), '');
});

test('normalizeLanguageCode and sortSubtitleTracks prioritize Ex-Yu and OpenSubtitles v3', () => {
  assert.deepEqual(normalizeLanguageCode('srpski'), { normalizedCode: 'sr', label: 'Serbian' });
  assert.deepEqual(normalizeLanguageCode('hrv'), { normalizedCode: 'hr', label: 'Croatian' });
  assert.deepEqual(normalizeLanguageCode('bos'), { normalizedCode: 'bs', label: 'Bosnian' });
  assert.deepEqual(normalizeLanguageCode('eng'), { normalizedCode: 'en', label: 'English' });
  assert.deepEqual(normalizeLanguageCode('bulgarian2'), { normalizedCode: 'bg', label: 'Bulgarian' });
  assert.deepEqual(normalizeLanguageCode('est'), { normalizedCode: 'et', label: 'Estonian' });
  assert.deepEqual(normalizeLanguageCode('ukr'), { normalizedCode: 'uk', label: 'Ukrainian' });
  assert.deepEqual(normalizeLanguageCode('spl'), { normalizedCode: 'es', label: 'Spanish (LA)' });

  const tracks: SubtitleTrack[] = [
    {
      id: 'en-1',
      language: 'English',
      languageCode: 'en',
      label: 'English',
      format: 'srt',
      url: 'https://example.com/en.srt',
      source: 'opensubtitles_v3',
    },
    {
      id: 'sr-vdrk',
      language: 'Serbian',
      languageCode: 'sr',
      label: 'Serbian VDRK',
      format: 'srt',
      url: 'https://example.com/sr-vdrk.srt',
      source: 'vdrk_v1',
    },
    {
      id: 'sr-os',
      language: 'Serbian',
      languageCode: 'sr',
      label: 'Serbian OSv3',
      format: 'srt',
      url: 'https://example.com/sr-os.srt',
      source: 'opensubtitles_v3',
    },
    {
      id: 'hr-1',
      language: 'Croatian',
      languageCode: 'hr',
      label: 'Croatian',
      format: 'srt',
      url: 'https://example.com/hr.srt',
      source: 'vdrk_v2',
    },
  ];

  const sorted = sortSubtitleTracks(tracks);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['sr-os', 'sr-vdrk', 'hr-1', 'en-1']
  );
});

test('quality formatting, verified quality tiers, and server label cleaning', () => {
  assert.equal(formatQualityBadge('2160p', 'hls'), '4K');
  assert.equal(formatQualityBadge('1080p Full HD', 'mp4'), '1080p');
  assert.equal(formatQualityBadge('', 'hls'), 'Auto');

  const q4k = buildVerifiedQualityInfo(3840, 2160);
  assert.equal(q4k.tag, '4K');
  assert.equal(q4k.is4K, true);
  assert.equal(q4k.verified, true);

  const q1080 = buildVerifiedQualityInfo(1920, 1080);
  assert.equal(q1080.tag, '1080p');
  assert.equal(q1080.is1080p, true);

  assert.equal(cleanServerDisplay('Aether · Primary Cluster'), 'Aether · Primary Cluster');
  assert.equal(cleanServerDisplay('EdgeNode - S01E02 1080p WEB-DL'), 'EdgeNode');
});

test('isAllowedEmbedUrl permits allowlisted HTTPS hosts and blocks unsafe or private URLs', () => {
  assert.equal(isAllowedEmbedUrl('https://fmov.my/e/movie/550'), true);
  assert.equal(isAllowedEmbedUrl('https://movietvapi.stream/embed/movie/550'), true);
  assert.equal(isAllowedEmbedUrl('https://vidsrc.sh/embed/tv/1396/1/1'), true);

  assert.equal(isAllowedEmbedUrl('http://fmov.my/e/movie/550'), false);
  assert.equal(isAllowedEmbedUrl('https://localhost:3000/embed'), false);
  assert.equal(isAllowedEmbedUrl('https://127.0.0.1/embed'), false);
  assert.equal(isAllowedEmbedUrl('https://192.168.1.1/embed'), false);
  assert.equal(isAllowedEmbedUrl('https://evil-unlisted.example/embed/550'), false);
});

test('resolveAdjacentEpisodes handles intra-season and cross-season transitions cleanly', () => {
  const seasons = [
    { season_number: 1, episode_count: 2 },
    { season_number: 2, episode_count: 3 },
  ];

  const midS1 = resolveAdjacentEpisodes({
    isMovie: false,
    currentSeason: 1,
    currentEpisode: 2,
    seasonsList: seasons,
  });
  assert.equal(midS1.hasPrev, true);
  assert.deepEqual(midS1.prev, { season: 1, episode: 1, episodeName: undefined, isSeasonTransition: false });
  assert.equal(midS1.hasNext, true);
  assert.deepEqual(midS1.next, { season: 2, episode: 1, episodeName: undefined, isSeasonTransition: true });

  const startS2 = resolveAdjacentEpisodes({
    isMovie: false,
    currentSeason: 2,
    currentEpisode: 1,
    seasonsList: seasons,
  });
  assert.equal(startS2.hasPrev, true);
  assert.deepEqual(startS2.prev, { season: 1, episode: 2, episodeName: undefined, isSeasonTransition: true });
});

test('findActiveSkipSegment and normalizeHlsAudioTracks work deterministically', () => {
  const timings = {
    provider: 'mal' as const,
    providerId: '123',
    season: 1,
    episode: 1,
    introStart: 15,
    introEnd: 105,
    recapStart: 0,
    recapEnd: 10,
    creditsStart: 1200,
    creditsEnd: 1320,
    source: 'aniskip' as const,
  };
  assert.equal(findActiveSkipSegment(timings, 5)?.kind, 'recap');
  assert.equal(findActiveSkipSegment(timings, 45)?.kind, 'intro');
  assert.equal(findActiveSkipSegment(timings, 1250)?.kind, 'credits');
  assert.equal(findActiveSkipSegment(timings, 500), null);

  const audio = normalizeHlsAudioTracks([
    { id: 0, lang: 'jpn', name: 'Japanese', default: true },
    { id: 1, lang: 'sr', name: 'Srpski' },
  ]);
  assert.equal(audio[0].code, 'ja');
  assert.equal(audio[0].displayName, 'Japanese — Original');
  assert.equal(audio[1].code, 'sr');
  assert.equal(audio[1].languageName, 'Serbian');
});

test('SUBTITLE_LANGUAGE_OPTIONS includes all supported subtitle languages without duplicate codes', () => {
  assert.ok(SUBTITLE_LANGUAGE_OPTIONS.length >= 40);
  const codes = SUBTITLE_LANGUAGE_OPTIONS.map((o) => o.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const expected of ['en', 'sr', 'hr', 'bs', 'de', 'fr', 'es', 'ar', 'ja', 'ko', 'zh', 'uk', 'tr']) {
    assert.ok(codes.includes(expected), `Expected ${expected} in SUBTITLE_LANGUAGE_OPTIONS`);
  }
});
