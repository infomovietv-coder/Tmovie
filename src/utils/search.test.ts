import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaSummary } from './media';
import {
  dedupeAndFilterSearchResults,
  filterAndRankPeople,
  isAnimeSummary,
  matchGenresForQuery,
  normalizeSearchQuery,
  parseSearchFilter,
  parseSearchSort,
  rankPersonFilmography,
  scoreSearchRelevance,
} from './search';

const SAMPLE_ITEMS: MediaSummary[] = [
  {
    id: 1,
    media_type: 'movie',
    title: 'Dune',
    original_title: 'Dune',
    overview: 'A mythic journey across Arrakis.',
    poster_path: '/dune.jpg',
    backdrop_path: '/dune-bg.jpg',
    release_date: '2021-10-22',
    vote_average: 7.8,
    vote_count: 10500,
    genre_ids: [878, 12],
    original_language: 'en',
    popularity: 240,
  },
  {
    id: 2,
    media_type: 'movie',
    title: 'Dune: Part Two',
    original_title: 'Dune: Part Two',
    overview: 'Paul Atreides unites with Chani.',
    poster_path: '/dune2.jpg',
    backdrop_path: '/dune2-bg.jpg',
    release_date: '2024-02-27',
    vote_average: 8.3,
    vote_count: 6200,
    genre_ids: [878, 12],
    original_language: 'en',
    popularity: 420,
  },
  {
    id: 3,
    media_type: 'tv',
    title: 'Solo Leveling',
    original_title: '俺だけレベルアップな件',
    overview: 'Hunters enter deadly dungeons.',
    poster_path: '/solo.jpg',
    backdrop_path: '/solo-bg.jpg',
    release_date: '2024-01-07',
    vote_average: 8.6,
    vote_count: 2100,
    genre_ids: [16, 10759],
    original_language: 'ja',
    popularity: 380,
  },
  {
    id: 4,
    media_type: 'tv',
    title: 'Dune: Prophecy',
    original_title: 'Dune: Prophecy',
    overview: 'Two Harkonnen sisters combat forces.',
    poster_path: '/prophecy.jpg',
    backdrop_path: null,
    release_date: '2024-11-17',
    vote_average: 7.3,
    vote_count: 450,
    genre_ids: [10765, 18],
    original_language: 'en',
    popularity: 180,
  },
  {
    id: 5,
    media_type: 'movie',
    title: 'Blade Runner',
    original_title: 'Blade Runner',
    overview: 'A blade runner must pursue replicants.',
    poster_path: '/br.jpg',
    backdrop_path: '/br-bg.jpg',
    release_date: '1982-06-25',
    vote_average: 7.9,
    vote_count: 13500,
    genre_ids: [878, 18, 53],
    original_language: 'en',
    popularity: 110,
  },
];

test('normalizeSearchQuery folds diacritics and collapses whitespace', () => {
  assert.equal(normalizeSearchQuery('  Café   Amélie  '), 'cafe amelie');
  assert.equal(normalizeSearchQuery('SCI-FI'), 'sci-fi');
});

test('isAnimeSummary detects Japanese animation accurately', () => {
  assert.equal(isAnimeSummary(SAMPLE_ITEMS[2]), true);
  assert.equal(isAnimeSummary(SAMPLE_ITEMS[0]), false);
  assert.equal(isAnimeSummary({ ...SAMPLE_ITEMS[0], is_anime: true }), true);
});

test('matchGenresForQuery resolves English and Serbian genre keywords', () => {
  const sciFi = matchGenresForQuery('sci-fi');
  assert.ok(sciFi.some((g) => g.id === 878 && g.mediaType === 'movie'));
  const horror = matchGenresForQuery('horor');
  assert.ok(horror.some((g) => g.id === 27 && g.mediaType === 'movie'));
  assert.deepEqual(matchGenresForQuery('Inception'), []);
});

test('scoreSearchRelevance prioritizes exact matches over prefix and substring matches', () => {
  const exactScore = scoreSearchRelevance(SAMPLE_ITEMS[0], 'dune');
  const prefixScore = scoreSearchRelevance(SAMPLE_ITEMS[1], 'dune');
  assert.ok(exactScore > prefixScore);
});

test('scoreSearchRelevance elevates person credits above obscure zero-vote featurettes', () => {
  const featurette: MediaSummary = {
    id: 999,
    media_type: 'movie',
    title: "Inside Christopher Nolan's Oppenheimer",
    original_title: "Inside Christopher Nolan's Oppenheimer",
    overview: 'Making-of featurette.',
    poster_path: null,
    backdrop_path: null,
    release_date: '2023-07-21',
    vote_average: 0,
    vote_count: 0,
    genre_ids: [99],
    original_language: 'en',
    popularity: 1.5,
  };
  const realFilm: MediaSummary = {
    id: 27205,
    media_type: 'movie',
    title: 'Inception',
    original_title: 'Inception',
    overview: 'Cobb steals secrets through dreams.',
    poster_path: '/inception.jpg',
    backdrop_path: '/inception-bg.jpg',
    release_date: '2010-07-15',
    vote_average: 8.4,
    vote_count: 36000,
    genre_ids: [28, 878],
    original_language: 'en',
    popularity: 140,
  };
  const credits = new Set(['movie:27205']);
  assert.ok(
    scoreSearchRelevance(realFilm, 'christopher nolan', credits) >
      scoreSearchRelevance(featurette, 'christopher nolan', credits)
  );
});

test('filterAndRankPeople removes empty duplicate stubs and promotes complete profiles', () => {
  const ranked = filterAndRankPeople(
    [
      {
        id: 1,
        name: 'Christopher Nolan',
        known_for_department: 'Acting',
        profile_path: null,
        known_for: [],
        popularity: 0.2,
      },
      {
        id: 525,
        name: 'Christopher Nolan',
        known_for_department: 'Directing',
        profile_path: '/nolan.jpg',
        known_for: [SAMPLE_ITEMS[0]],
        popularity: 65,
      },
    ],
    'christopher nolan'
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 525);
});

test('rankPersonFilmography excludes Self talk-show appearances and ranks directed features first', () => {
  const talkShow: MediaSummary = {
    id: 59941,
    media_type: 'tv',
    title: 'The Tonight Show Starring Jimmy Fallon',
    original_title: 'The Tonight Show Starring Jimmy Fallon',
    overview: 'Late night talk show.',
    poster_path: '/tonight.jpg',
    backdrop_path: null,
    release_date: '2014-02-17',
    vote_average: 5.8,
    vote_count: 310,
    genre_ids: [10767, 35],
    original_language: 'en',
    popularity: 950,
  };
  const inception: MediaSummary = {
    id: 27205,
    media_type: 'movie',
    title: 'Inception',
    original_title: 'Inception',
    overview: 'Dream heist.',
    poster_path: '/inception.jpg',
    backdrop_path: '/inception-bg.jpg',
    release_date: '2010-07-15',
    vote_average: 8.4,
    vote_count: 36000,
    genre_ids: [28, 878],
    original_language: 'en',
    popularity: 140,
  };
  const ranked = rankPersonFilmography(
    [
      { item: talkShow, role: 'cast', character: 'Self - Guest' },
      { item: inception, role: 'crew', department: 'Directing', job: 'Director' },
    ],
    'Directing'
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].title, 'Inception');
});

test('dedupeAndFilterSearchResults deduplicates, filters by type/year/genre, and sorts cleanly', () => {
  const duplicated = [...SAMPLE_ITEMS, SAMPLE_ITEMS[0], SAMPLE_ITEMS[1]];

  const moviesOnly = dedupeAndFilterSearchResults(duplicated, {
    query: 'dune',
    type: 'movie',
    sort: 'relevance',
  });
  assert.equal(moviesOnly.length, 3);
  assert.equal(moviesOnly[0].title, 'Dune');

  const animeOnly = dedupeAndFilterSearchResults(duplicated, {
    query: '',
    type: 'anime',
    sort: 'rating',
  });
  assert.equal(animeOnly.length, 1);
  assert.equal(animeOnly[0].title, 'Solo Leveling');

  const classicSciFi = dedupeAndFilterSearchResults(duplicated, {
    query: '',
    type: 'movie',
    genreId: 878,
    year: 'classic',
    sort: 'popular',
  });
  assert.equal(classicSciFi.length, 1);
  assert.equal(classicSciFi[0].title, 'Blade Runner');

  const newest = dedupeAndFilterSearchResults(duplicated, {
    query: 'dune',
    type: 'all',
    sort: 'newest',
  });
  assert.equal(newest[0].id, 4);
});

test('rating sort prioritizes credible whole-word matches over substring or 1-vote stubs', () => {
  const oneVoteStub: MediaSummary = {
    id: 90,
    media_type: 'movie',
    title: 'Dune',
    original_title: 'Dune',
    overview: '',
    poster_path: null,
    backdrop_path: null,
    release_date: '1934-01-01',
    vote_average: 10,
    vote_count: 1,
    genre_ids: [],
    original_language: 'en',
    popularity: 0.3,
  };
  const falseSubstring: MediaSummary = {
    id: 91,
    media_type: 'movie',
    title: 'Anatomy of a Fall',
    original_title: "Anatomie d'une chute",
    overview: 'French courtroom drama.',
    poster_path: '/anat.jpg',
    backdrop_path: null,
    release_date: '2023-08-23',
    vote_average: 8.9,
    vote_count: 3500,
    genre_ids: [18],
    original_language: 'fr',
    popularity: 80,
  };

  const sorted = dedupeAndFilterSearchResults([oneVoteStub, falseSubstring, SAMPLE_ITEMS[1], SAMPLE_ITEMS[0]], {
    query: 'dune',
    type: 'movie',
    sort: 'rating',
  });
  assert.equal(sorted[0].title, 'Dune: Part Two');
  assert.equal(sorted[1].title, 'Dune');
  assert.equal(sorted[sorted.length - 1].id, 90);
});

test('parseSearchFilter and parseSearchSort validate allowed enum values', () => {
  assert.equal(parseSearchFilter('anime'), 'anime');
  assert.equal(parseSearchFilter('invalid'), 'all');
  assert.equal(parseSearchSort('rating'), 'rating');
  assert.equal(parseSearchSort('unknown'), 'relevance');
});
