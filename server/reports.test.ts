import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidReportStatus, validateStreamReportInput } from './reports';

test('validateStreamReportInput accepts valid movie and TV reports', () => {
  const movieRes = validateStreamReportInput({
    mediaId: 550,
    mediaType: 'movie',
    title: 'Fight Club',
    seasonNumber: 2,
    episodeNumber: 4,
    reason: 'Stream buffering or offline',
    notes: 'Stalls at 12:30',
    serverId: 'server_1_direct',
    providerKey: 'cinejoy',
  });

  assert.equal(movieRes.ok, true);
  if (movieRes.ok) {
    assert.equal(movieRes.data.mediaId, 550);
    assert.equal(movieRes.data.mediaType, 'movie');
    assert.equal(movieRes.data.seasonNumber, 0);
    assert.equal(movieRes.data.episodeNumber, 0);
    assert.equal(movieRes.data.notes, 'Stalls at 12:30');
    assert.equal(movieRes.data.providerKey, 'cinejoy');
  }

  const tvRes = validateStreamReportInput({
    mediaId: 1399,
    mediaType: 'tv',
    title: 'Game of Thrones',
    seasonNumber: 1,
    episodeNumber: 9,
    reason: 'Missing or out-of-sync subtitles',
  });

  assert.equal(tvRes.ok, true);
  if (tvRes.ok) {
    assert.equal(tvRes.data.seasonNumber, 1);
    assert.equal(tvRes.data.episodeNumber, 9);
    assert.equal(tvRes.data.notes, null);
  }
});

test('validateStreamReportInput rejects invalid payloads and truncates oversized fields', () => {
  assert.equal(validateStreamReportInput(null).ok, false);
  assert.equal(validateStreamReportInput({ mediaId: 0, mediaType: 'movie', title: 'X', reason: 'Y' }).ok, false);
  assert.equal(validateStreamReportInput({ mediaId: 10, mediaType: 'anime', title: 'X', reason: 'Y' }).ok, false);
  assert.equal(validateStreamReportInput({ mediaId: 10, mediaType: 'movie', title: '   ', reason: 'Y' }).ok, false);
  assert.equal(validateStreamReportInput({ mediaId: 10, mediaType: 'movie', title: 'X', reason: '' }).ok, false);

  const longRes = validateStreamReportInput({
    mediaId: 10,
    mediaType: 'movie',
    title: 'A'.repeat(250),
    reason: 'B'.repeat(200),
    notes: 'C'.repeat(1500),
  });
  assert.equal(longRes.ok, true);
  if (longRes.ok) {
    assert.equal(longRes.data.title.length, 200);
    assert.equal(longRes.data.reason.length, 120);
    assert.equal(longRes.data.notes?.length, 1000);
  }
});

test('isValidReportStatus validates allowed states only', () => {
  assert.equal(isValidReportStatus('open'), true);
  assert.equal(isValidReportStatus('resolved'), true);
  assert.equal(isValidReportStatus('deleted'), false);
  assert.equal(isValidReportStatus(''), false);
});
