import type { MediaSummary } from '../src/utils/media';

export interface GenreItem {
  id: number;
  name: string;
}

export const MOVIE_GENRES: GenreItem[] = [
  { id: 28, name: 'Action' },
  { id: 12, name: 'Adventure' },
  { id: 16, name: 'Animation' },
  { id: 35, name: 'Comedy' },
  { id: 80, name: 'Crime' },
  { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' },
  { id: 10751, name: 'Family' },
  { id: 14, name: 'Fantasy' },
  { id: 36, name: 'History' },
  { id: 27, name: 'Horror' },
  { id: 10402, name: 'Music' },
  { id: 9648, name: 'Mystery' },
  { id: 10749, name: 'Romance' },
  { id: 878, name: 'Science Fiction' },
  { id: 53, name: 'Thriller' },
  { id: 10752, name: 'War' },
  { id: 37, name: 'Western' },
];

export const TV_GENRES: GenreItem[] = [
  { id: 10759, name: 'Action & Adventure' },
  { id: 16, name: 'Animation' },
  { id: 35, name: 'Comedy' },
  { id: 80, name: 'Crime' },
  { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' },
  { id: 10751, name: 'Family' },
  { id: 10762, name: 'Kids' },
  { id: 9648, name: 'Mystery' },
  { id: 10765, name: 'Sci-Fi & Fantasy' },
  { id: 10768, name: 'War & Politics' },
  { id: 37, name: 'Western' },
];

export interface CatalogDetail extends MediaSummary {
  tagline?: string;
  status: string;
  budget?: number;
  revenue?: number;
  production_companies: { id: number; name: string; origin_country?: string }[];
  director?: string;
  creators?: string[];
  networks?: { id: number; name: string }[];
  last_air_date?: string;
  credits: {
    cast: { id: number; name: string; character: string; profile_path: string | null }[];
    crew: { id: number; name: string; job: string; department: string }[];
  };
  videos: { id: string; key: string; name: string; site: string; type: string }[];
  reviews: { id: string; author: string; content: string; rating: number; created_at: string }[];
  seasons?: {
    id: number;
    season_number: number;
    name: string;
    overview: string;
    episode_count: number;
    air_date: string;
    episodes: {
      id: number;
      episode_number: number;
      season_number: number;
      name: string;
      overview: string;
      air_date: string;
      runtime: number;
      vote_average: number;
      still_path: string | null;
    }[];
  }[];
  watch_providers?: {
    flatrate: { provider_id: number; provider_name: string }[];
    rent: { provider_id: number; provider_name: string }[];
  };
}

const makeEpisodes = (showId: number, seasonNum: number, titles: string[], baseDate: string) =>
  titles.map((name, idx) => ({
    id: showId * 1000 + seasonNum * 100 + (idx + 1),
    episode_number: idx + 1,
    season_number: seasonNum,
    name,
    overview: `Episode ${idx + 1} of Season ${seasonNum} deepens the central conflict as allegiances shift and high-stakes decisions force the main characters into uncharted territory.`,
    air_date: baseDate,
    runtime: 46 + ((idx * 5) % 14),
    vote_average: Number((8.1 + ((idx % 4) * 0.2)).toFixed(1)),
    still_path: `/api/artwork/backdrop/${showId + seasonNum * 10 + idx}.svg`,
  }));

export const PREVIEW_CATALOG: CatalogDetail[] = [
  {
    id: 550,
    media_type: 'movie',
    title: 'Fight Club',
    original_title: 'Fight Club',
    tagline: 'Mischief. Mayhem. Soap.',
    overview:
      'A ticking-time-bomb insomniac and a slippery soap salesman channel primal male aggression into a shocking new form of therapy. Their concept catches on, with underground fight clubs forming in every town.',
    poster_path: '/api/artwork/poster/550.svg',
    backdrop_path: '/api/artwork/backdrop/550.svg',
    release_date: '1999-10-15',
    vote_average: 8.4,
    vote_count: 29400,
    genre_ids: [18, 53],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 53, name: 'Thriller' },
    ],
    original_language: 'en',
    popularity: 185.4,
    runtime: 139,
    status: 'Released',
    budget: 63000000,
    revenue: 100853753,
    director: 'David Fincher',
    production_companies: [
      { id: 508, name: 'Regency Enterprises', origin_country: 'US' },
      { id: 711, name: 'Fox 2000 Pictures', origin_country: 'US' },
    ],
    providers: ['hulu', 'max'],
    credits: {
      cast: [
        { id: 819, name: 'Edward Norton', character: 'The Narrator', profile_path: '/api/artwork/profile/819.svg' },
        { id: 287, name: 'Brad Pitt', character: 'Tyler Durden', profile_path: '/api/artwork/profile/287.svg' },
        { id: 1283, name: 'Helena Bonham Carter', character: 'Marla Singer', profile_path: '/api/artwork/profile/1283.svg' },
        { id: 7470, name: 'Meat Loaf', character: 'Robert Paulson', profile_path: '/api/artwork/profile/7470.svg' },
        { id: 7499, name: 'Jared Leto', character: 'Angel Face', profile_path: '/api/artwork/profile/7499.svg' },
      ],
      crew: [
        { id: 7467, name: 'David Fincher', job: 'Director', department: 'Directing' },
        { id: 7468, name: 'Jim Uhls', job: 'Screenplay', department: 'Writing' },
      ],
    },
    videos: [
      { id: 'fc-trailer', key: 'SUXWAEX2jlg', name: 'Fight Club — Official Trailer', site: 'YouTube', type: 'Trailer' },
    ],
    reviews: [
      {
        id: 'rev-fc-1',
        author: 'CinemaJournal',
        content: 'Razor-sharp direction and unforgettable performances make this psychological satire endlessly rewatchable.',
        rating: 9,
        created_at: '2025-02-14',
      },
    ],
    watch_providers: {
      flatrate: [
        { provider_id: 15, provider_name: 'Hulu' },
        { provider_id: 1899, provider_name: 'Max' },
      ],
      rent: [{ provider_id: 2, provider_name: 'Apple TV+' }],
    },
  },
  {
    id: 245891,
    media_type: 'movie',
    title: 'John Wick',
    original_title: 'John Wick',
    tagline: "Don't set him off.",
    overview:
      'Ex-hitman John Wick comes out of retirement to track down the gangsters that took everything from him, unleashing a relentless tactical vendetta across New York City.',
    poster_path: '/api/artwork/poster/245891.svg',
    backdrop_path: '/api/artwork/backdrop/245891.svg',
    release_date: '2014-10-22',
    vote_average: 7.4,
    vote_count: 19200,
    genre_ids: [28, 53, 80],
    genres: [
      { id: 28, name: 'Action' },
      { id: 53, name: 'Thriller' },
      { id: 80, name: 'Crime' },
    ],
    original_language: 'en',
    popularity: 245.1,
    runtime: 101,
    status: 'Released',
    budget: 20000000,
    revenue: 88761661,
    director: 'Chad Stahelski',
    production_companies: [
      { id: 3528, name: 'Thunder Road', origin_country: 'US' },
      { id: 23008, name: '87Eleven', origin_country: 'US' },
    ],
    providers: ['netflix', 'prime'],
    credits: {
      cast: [
        { id: 6384, name: 'Keanu Reeves', character: 'John Wick', profile_path: '/api/artwork/profile/6384.svg' },
        { id: 6972, name: 'Michael Nyqvist', character: 'Viggo Tarasov', profile_path: '/api/artwork/profile/6972.svg' },
        { id: 5293, name: 'Alfie Allen', character: 'Iosef Tarasov', profile_path: '/api/artwork/profile/5293.svg' },
        { id: 5294, name: 'Willem Dafoe', character: 'Marcus', profile_path: '/api/artwork/profile/5294.svg' },
        { id: 690, name: 'Ian McShane', character: 'Winston', profile_path: '/api/artwork/profile/690.svg' },
      ],
      crew: [
        { id: 40644, name: 'Chad Stahelski', job: 'Director', department: 'Directing' },
        { id: 1126400, name: 'Derek Kolstad', job: 'Writer', department: 'Writing' },
      ],
    },
    videos: [
      { id: 'jw-trailer', key: '2AUmvWm5ZDQ', name: 'John Wick — Official Theatrical Trailer', site: 'YouTube', type: 'Trailer' },
    ],
    reviews: [
      {
        id: 'rev-jw-1',
        author: 'ActionReview',
        content: 'Precision stunt choreography and sleek neon-noir worldbuilding redefine modern action cinema.',
        rating: 8.5,
        created_at: '2025-01-19',
      },
    ],
    watch_providers: {
      flatrate: [{ provider_id: 8, provider_name: 'Netflix' }],
      rent: [{ provider_id: 9, provider_name: 'Amazon Prime Video' }],
    },
  },
  {
    id: 693134,
    media_type: 'movie',
    title: 'Dune: Part Two',
    original_title: 'Dune: Part Two',
    tagline: 'Long live the fighters.',
    overview:
      'Follow the mythic journey of Paul Atreides as he unites with Chani and the Fremen while on a warpath of revenge against the conspirators who destroyed his family.',
    poster_path: '/api/artwork/poster/693134.svg',
    backdrop_path: '/api/artwork/backdrop/693134.svg',
    release_date: '2024-02-27',
    vote_average: 8.2,
    vote_count: 5890,
    genre_ids: [878, 12],
    genres: [
      { id: 878, name: 'Science Fiction' },
      { id: 12, name: 'Adventure' },
    ],
    original_language: 'en',
    popularity: 412.6,
    runtime: 166,
    status: 'Released',
    budget: 190000000,
    revenue: 714444358,
    director: 'Denis Villeneuve',
    production_companies: [{ id: 923, name: 'Legendary Pictures', origin_country: 'US' }],
    providers: ['max', 'netflix'],
    credits: {
      cast: [
        { id: 1190668, name: 'Timothee Chalamet', character: 'Paul Atreides', profile_path: '/api/artwork/profile/1190668.svg' },
        { id: 505710, name: 'Zendaya', character: 'Chani', profile_path: '/api/artwork/profile/505710.svg' },
        { id: 933238, name: 'Rebecca Ferguson', character: 'Jessica', profile_path: '/api/artwork/profile/933238.svg' },
        { id: 3810, name: 'Javier Bardem', character: 'Stilgar', profile_path: '/api/artwork/profile/3810.svg' },
      ],
      crew: [{ id: 137427, name: 'Denis Villeneuve', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'dune-trailer', key: 'Way9Dexny3w', name: 'Dune: Part Two — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [
      {
        id: 'rev-dune-1',
        author: 'SciFiWeekly',
        content: 'Monumental scale, thunderous sound design, and commanding visual storytelling.',
        rating: 9.5,
        created_at: '2025-03-01',
      },
    ],
    watch_providers: {
      flatrate: [{ provider_id: 1899, provider_name: 'Max' }],
      rent: [{ provider_id: 2, provider_name: 'Apple TV+' }],
    },
  },
  {
    id: 157336,
    media_type: 'movie',
    title: 'Interstellar',
    original_title: 'Interstellar',
    tagline: 'Mankind was born on Earth. It was never meant to die here.',
    overview:
      'The adventures of a group of explorers who make use of a newly discovered wormhole to surpass the limitations on human space travel and conquer the vast distances involved in an interstellar voyage.',
    poster_path: '/api/artwork/poster/157336.svg',
    backdrop_path: '/api/artwork/backdrop/157336.svg',
    release_date: '2014-11-05',
    vote_average: 8.4,
    vote_count: 35600,
    genre_ids: [12, 18, 878],
    genres: [
      { id: 12, name: 'Adventure' },
      { id: 18, name: 'Drama' },
      { id: 878, name: 'Science Fiction' },
    ],
    original_language: 'en',
    popularity: 310.2,
    runtime: 169,
    status: 'Released',
    budget: 165000000,
    revenue: 701729206,
    director: 'Christopher Nolan',
    production_companies: [{ id: 9996, name: 'Syncopy', origin_country: 'GB' }],
    providers: ['apple', 'prime'],
    credits: {
      cast: [
        { id: 10297, name: 'Matthew McConaughey', character: 'Cooper', profile_path: '/api/artwork/profile/10297.svg' },
        { id: 1813, name: 'Anne Hathaway', character: 'Brand', profile_path: '/api/artwork/profile/1813.svg' },
        { id: 83002, name: 'Jessica Chastain', character: 'Murph', profile_path: '/api/artwork/profile/83002.svg' },
      ],
      crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'int-trailer', key: 'zSWdZVtXT7E', name: 'Interstellar — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: {
      flatrate: [{ provider_id: 9, provider_name: 'Amazon Prime Video' }],
      rent: [{ provider_id: 2, provider_name: 'Apple TV+' }],
    },
  },
  {
    id: 872585,
    media_type: 'movie',
    title: 'Oppenheimer',
    original_title: 'Oppenheimer',
    tagline: 'The world forever changes.',
    overview:
      'The story of J. Robert Oppenheimer and his role in the development of the atomic bomb during World War II.',
    poster_path: '/api/artwork/poster/872585.svg',
    backdrop_path: '/api/artwork/backdrop/872585.svg',
    release_date: '2023-07-19',
    vote_average: 8.1,
    vote_count: 9100,
    genre_ids: [18, 36],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 36, name: 'History' },
    ],
    original_language: 'en',
    popularity: 268.0,
    runtime: 181,
    status: 'Released',
    budget: 100000000,
    revenue: 952000000,
    director: 'Christopher Nolan',
    production_companies: [{ id: 9996, name: 'Syncopy', origin_country: 'GB' }],
    providers: ['prime', 'apple'],
    credits: {
      cast: [
        { id: 2037, name: 'Cillian Murphy', character: 'J. Robert Oppenheimer', profile_path: '/api/artwork/profile/2037.svg' },
        { id: 5081, name: 'Emily Blunt', character: 'Kitty Oppenheimer', profile_path: '/api/artwork/profile/5081.svg' },
        { id: 3223, name: 'Robert Downey Jr.', character: 'Lewis Strauss', profile_path: '/api/artwork/profile/3223.svg' },
      ],
      crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'opp-trailer', key: 'uYPbbksJxIg', name: 'Oppenheimer — New Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 9, provider_name: 'Amazon Prime Video' }], rent: [] },
  },
  {
    id: 335984,
    media_type: 'movie',
    title: 'Blade Runner 2049',
    original_title: 'Blade Runner 2049',
    tagline: 'The key to the future is finally unearthed.',
    overview:
      "Thirty years after the events of the first film, a new blade runner, LAPD Officer K, unearths a long-buried secret that has the potential to plunge what's left of society into chaos.",
    poster_path: '/api/artwork/poster/335984.svg',
    backdrop_path: '/api/artwork/backdrop/335984.svg',
    release_date: '2017-10-04',
    vote_average: 7.6,
    vote_count: 13800,
    genre_ids: [878, 18, 9648],
    genres: [
      { id: 878, name: 'Science Fiction' },
      { id: 18, name: 'Drama' },
      { id: 9648, name: 'Mystery' },
    ],
    original_language: 'en',
    popularity: 224.8,
    runtime: 164,
    status: 'Released',
    budget: 150000000,
    revenue: 259239658,
    director: 'Denis Villeneuve',
    production_companies: [{ id: 1088, name: 'Alcon Entertainment', origin_country: 'US' }],
    providers: ['netflix', 'hulu'],
    credits: {
      cast: [
        { id: 30614, name: 'Ryan Gosling', character: 'K', profile_path: '/api/artwork/profile/30614.svg' },
        { id: 3, name: 'Harrison Ford', character: 'Rick Deckard', profile_path: '/api/artwork/profile/3.svg' },
        { id: 224513, name: 'Ana de Armas', character: 'Joi', profile_path: '/api/artwork/profile/224513.svg' },
      ],
      crew: [{ id: 137427, name: 'Denis Villeneuve', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'br-trailer', key: 'gCcx85zbxz4', name: 'Blade Runner 2049 — Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }], rent: [] },
  },
  {
    id: 569094,
    media_type: 'movie',
    title: 'Spider-Man: Across the Spider-Verse',
    original_title: 'Spider-Man: Across the Spider-Verse',
    tagline: "It's how you wear the mask that matters.",
    overview:
      'After reuniting with Gwen Stacy, Brooklyn’s full-time, friendly neighborhood Spider-Man is catapulted across the Multiverse, where he encounters the Spider Society.',
    poster_path: '/api/artwork/poster/569094.svg',
    backdrop_path: '/api/artwork/backdrop/569094.svg',
    release_date: '2023-05-31',
    vote_average: 8.4,
    vote_count: 6850,
    genre_ids: [16, 28, 12, 878],
    genres: [
      { id: 16, name: 'Animation' },
      { id: 28, name: 'Action' },
      { id: 12, name: 'Adventure' },
      { id: 878, name: 'Science Fiction' },
    ],
    original_language: 'en',
    popularity: 289.4,
    runtime: 140,
    status: 'Released',
    budget: 100000000,
    revenue: 690897910,
    director: 'Joaquim Dos Santos',
    production_companies: [{ id: 2251, name: 'Sony Pictures Animation', origin_country: 'US' }],
    providers: ['disney', 'netflix'],
    credits: {
      cast: [
        { id: 587506, name: 'Shameik Moore', character: 'Miles Morales (voice)', profile_path: '/api/artwork/profile/587506.svg' },
        { id: 130640, name: 'Hailee Steinfeld', character: 'Gwen Stacy (voice)', profile_path: '/api/artwork/profile/130640.svg' },
      ],
      crew: [{ id: 107724, name: 'Joaquim Dos Santos', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'sm-trailer', key: 'cqGjhVJWtEg', name: 'Across the Spider-Verse — Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 337, provider_name: 'Disney+' }], rent: [] },
  },
  {
    id: 129,
    media_type: 'movie',
    title: 'Spirited Away',
    original_title: '千と千尋の神隠し',
    tagline: 'Nothing that happens is ever forgotten.',
    overview:
      'A young girl, Chihiro, becomes trapped in a strange new world of spirits. When her parents undergo a mysterious transformation, she must call upon the courage she never knew she had.',
    poster_path: '/api/artwork/poster/129.svg',
    backdrop_path: '/api/artwork/backdrop/129.svg',
    release_date: '2001-07-20',
    vote_average: 8.5,
    vote_count: 16400,
    genre_ids: [16, 10751, 14],
    genres: [
      { id: 16, name: 'Animation' },
      { id: 10751, name: 'Family' },
      { id: 14, name: 'Fantasy' },
    ],
    original_language: 'ja',
    popularity: 205.5,
    runtime: 125,
    status: 'Released',
    budget: 19000000,
    revenue: 274925095,
    director: 'Hayao Miyazaki',
    production_companies: [{ id: 10342, name: 'Studio Ghibli', origin_country: 'JP' }],
    is_anime: true,
    providers: ['max', 'netflix'],
    credits: {
      cast: [{ id: 19588, name: 'Rumi Hiiragi', character: 'Chihiro Ogino (voice)', profile_path: '/api/artwork/profile/19588.svg' }],
      crew: [{ id: 608, name: 'Hayao Miyazaki', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'sa-trailer', key: 'ByXuk9QqQkk', name: 'Spirited Away — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 1899, provider_name: 'Max' }], rent: [] },
  },
  {
    id: 155,
    media_type: 'movie',
    title: 'The Dark Knight',
    original_title: 'The Dark Knight',
    tagline: 'Why So Serious?',
    overview:
      'Batman raises the stakes in his war on crime. With the help of Lt. Jim Gordon and District Attorney Harvey Dent, Batman sets out to dismantle the remaining criminal organizations.',
    poster_path: '/api/artwork/poster/155.svg',
    backdrop_path: '/api/artwork/backdrop/155.svg',
    release_date: '2008-07-16',
    vote_average: 8.5,
    vote_count: 32900,
    genre_ids: [18, 28, 80, 53],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 28, name: 'Action' },
      { id: 80, name: 'Crime' },
    ],
    original_language: 'en',
    popularity: 254.0,
    runtime: 152,
    status: 'Released',
    budget: 185000000,
    revenue: 1004558444,
    director: 'Christopher Nolan',
    production_companies: [{ id: 9996, name: 'Syncopy', origin_country: 'GB' }],
    providers: ['max', 'prime'],
    credits: {
      cast: [
        { id: 3894, name: 'Christian Bale', character: 'Bruce Wayne', profile_path: '/api/artwork/profile/3894.svg' },
        { id: 1810, name: 'Heath Ledger', character: 'Joker', profile_path: '/api/artwork/profile/1810.svg' },
      ],
      crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'tdk-trailer', key: 'EXeTwQWrcwY', name: 'The Dark Knight — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 1899, provider_name: 'Max' }], rent: [] },
  },
  {
    id: 27205,
    media_type: 'movie',
    title: 'Inception',
    original_title: 'Inception',
    tagline: 'Your mind is the scene of the crime.',
    overview:
      'Cobb, a skilled thief who commits corporate espionage by infiltrating the subconscious of his targets is offered a chance to regain his old life as payment for a task considered to be impossible.',
    poster_path: '/api/artwork/poster/27205.svg',
    backdrop_path: '/api/artwork/backdrop/27205.svg',
    release_date: '2010-07-15',
    vote_average: 8.4,
    vote_count: 36500,
    genre_ids: [28, 878, 12],
    genres: [
      { id: 28, name: 'Action' },
      { id: 878, name: 'Science Fiction' },
      { id: 12, name: 'Adventure' },
    ],
    original_language: 'en',
    popularity: 242.7,
    runtime: 148,
    status: 'Released',
    budget: 160000000,
    revenue: 825532764,
    director: 'Christopher Nolan',
    production_companies: [{ id: 9996, name: 'Syncopy', origin_country: 'GB' }],
    providers: ['netflix', 'apple'],
    credits: {
      cast: [
        { id: 6193, name: 'Leonardo DiCaprio', character: 'Dom Cobb', profile_path: '/api/artwork/profile/6193.svg' },
        { id: 24045, name: 'Joseph Gordon-Levitt', character: 'Arthur', profile_path: '/api/artwork/profile/24045.svg' },
      ],
      crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'inc-trailer', key: 'YoHD9XEInc0', name: 'Inception — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }], rent: [] },
  },
  {
    id: 1022789,
    media_type: 'movie',
    title: 'Inside Out 2',
    original_title: 'Inside Out 2',
    tagline: 'Make room for new emotions.',
    overview:
      "Teenager Riley's mind headquarters is undergoing a sudden demolition to make room for something entirely unexpected: new Emotions!",
    poster_path: '/api/artwork/poster/1022789.svg',
    backdrop_path: '/api/artwork/backdrop/1022789.svg',
    release_date: '2024-06-11',
    vote_average: 7.7,
    vote_count: 4920,
    genre_ids: [16, 10751, 12, 35],
    genres: [
      { id: 16, name: 'Animation' },
      { id: 10751, name: 'Family' },
      { id: 12, name: 'Adventure' },
      { id: 35, name: 'Comedy' },
    ],
    original_language: 'en',
    popularity: 380.1,
    runtime: 97,
    status: 'Released',
    budget: 200000000,
    revenue: 1698000000,
    director: 'Kelsey Mann',
    production_companies: [{ id: 3, name: 'Pixar', origin_country: 'US' }],
    providers: ['disney'],
    credits: {
      cast: [{ id: 56323, name: 'Amy Poehler', character: 'Joy (voice)', profile_path: '/api/artwork/profile/56323.svg' }],
      crew: [{ id: 1859500, name: 'Kelsey Mann', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'io2-trailer', key: 'LEjhY15eCx0', name: 'Inside Out 2 — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 337, provider_name: 'Disney+' }], rent: [] },
  },
  {
    id: 945961,
    media_type: 'movie',
    title: 'Alien: Romulus',
    original_title: 'Alien: Romulus',
    tagline: 'In space, no one can hear you.',
    overview:
      'While scavenging the deep ends of a derelict space station, a group of young space colonizers come face to face with the most terrifying life form in the universe.',
    poster_path: '/api/artwork/poster/945961.svg',
    backdrop_path: '/api/artwork/backdrop/945961.svg',
    release_date: '2026-08-13',
    vote_average: 7.5,
    vote_count: 3400,
    genre_ids: [27, 878, 53],
    genres: [
      { id: 27, name: 'Horror' },
      { id: 878, name: 'Science Fiction' },
      { id: 53, name: 'Thriller' },
    ],
    original_language: 'en',
    popularity: 318.0,
    runtime: 119,
    status: 'Upcoming',
    budget: 80000000,
    revenue: 350000000,
    director: 'Fede Alvarez',
    production_companies: [{ id: 127928, name: '20th Century Studios', origin_country: 'US' }],
    providers: ['hulu', 'disney'],
    credits: {
      cast: [{ id: 1936034, name: 'Cailee Spaeny', character: 'Rain Carradine', profile_path: '/api/artwork/profile/1936034.svg' }],
      crew: [{ id: 1094575, name: 'Fede Alvarez', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'ar-trailer', key: 'OzY2r2JXsDM', name: 'Alien: Romulus — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    watch_providers: { flatrate: [{ provider_id: 15, provider_name: 'Hulu' }], rent: [] },
  },
  // TV SERIES & ANIME
  {
    id: 247718,
    media_type: 'tv',
    title: 'MobLand',
    original_title: 'MobLand',
    tagline: 'Power is inherited. Loyalty is earned.',
    overview:
      'Two rival London crime families clash in a high-stakes turf war that threatens to topple empires and pull everyone around them into the crossfire.',
    poster_path: '/api/artwork/poster/247718.svg',
    backdrop_path: '/api/artwork/backdrop/247718.svg',
    release_date: '2025-03-30',
    last_air_date: '2026-02-15',
    vote_average: 8.3,
    vote_count: 1420,
    genre_ids: [80, 18],
    genres: [
      { id: 80, name: 'Crime' },
      { id: 18, name: 'Drama' },
    ],
    original_language: 'en',
    popularity: 392.4,
    runtime: 52,
    number_of_seasons: 2,
    number_of_episodes: 16,
    status: 'Returning Series',
    creators: ['Ronan Bennett'],
    networks: [{ id: 4330, name: 'Paramount+' }],
    production_companies: [{ id: 170266, name: 'MTV Entertainment Studios', origin_country: 'US' }],
    providers: ['prime', 'apple'],
    credits: {
      cast: [
        { id: 2524, name: 'Tom Hardy', character: 'Harry Da Souza', profile_path: '/api/artwork/profile/2524.svg' },
        { id: 517, name: 'Pierce Brosnan', character: 'Conrad Harrigan', profile_path: '/api/artwork/profile/517.svg' },
        { id: 15735, name: 'Helen Mirren', character: 'Maeve Harrigan', profile_path: '/api/artwork/profile/15735.svg' },
      ],
      crew: [{ id: 1219498, name: 'Ronan Bennett', job: 'Creator', department: 'Writing' }],
    },
    videos: [{ id: 'ml-trailer', key: 'qY1jH1M0n9w', name: 'MobLand — Official Series Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [
      {
        id: 'rev-ml-1',
        author: 'SeriesPulse',
        content: 'Taut British crime drama anchored by powerhouse performances and relentless tension.',
        rating: 8.8,
        created_at: '2025-05-02',
      },
    ],
    seasons: [
      {
        id: 24771801,
        season_number: 1,
        name: 'Season 1',
        overview: 'An escalating underground conflict forces fixers and family patriarchs to choose sides.',
        episode_count: 8,
        air_date: '2025-03-30',
        episodes: makeEpisodes(
          247718,
          1,
          ['Stick or Twist', 'Jigsaw Puzzle', 'Plan B', 'Rat Trap', 'Funeral for a Friend', 'London Calling', 'Crossroads', 'The Reckoning'],
          '2025-03-30'
        ),
      },
      {
        id: 24771802,
        season_number: 2,
        name: 'Season 2',
        overview: 'In the aftermath of the docklands truce, a new syndicate enters London.',
        episode_count: 8,
        air_date: '2026-01-12',
        episodes: makeEpisodes(
          247718,
          2,
          ['I Wanna Be Your Dog', 'Song 2', 'Booze Goes to Bilbury', 'Blank Curtain', 'Hostile Ground', 'The Ledger', 'Paper Crown', 'No Quarter'],
          '2026-01-12'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 9, provider_name: 'Amazon Prime Video' }], rent: [] },
  },
  {
    id: 95396,
    media_type: 'tv',
    title: 'Severance',
    original_title: 'Severance',
    tagline: 'Work-life balance taken to the extreme.',
    overview:
      'Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious colleague appears outside of work, it begins a journey to discover the truth.',
    poster_path: '/api/artwork/poster/95396.svg',
    backdrop_path: '/api/artwork/backdrop/95396.svg',
    release_date: '2022-02-17',
    last_air_date: '2025-03-21',
    vote_average: 8.4,
    vote_count: 2350,
    genre_ids: [18, 9648, 10765],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 9648, name: 'Mystery' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
    ],
    original_language: 'en',
    popularity: 365.9,
    runtime: 50,
    number_of_seasons: 2,
    number_of_episodes: 19,
    status: 'Returning Series',
    creators: ['Dan Erickson'],
    networks: [{ id: 2552, name: 'Apple TV+' }],
    production_companies: [{ id: 103399, name: 'Red Hour Films', origin_country: 'US' }],
    providers: ['apple'],
    credits: {
      cast: [
        { id: 36801, name: 'Adam Scott', character: 'Mark Scout', profile_path: '/api/artwork/profile/36801.svg' },
        { id: 136532, name: 'Britt Lower', character: 'Helly R.', profile_path: '/api/artwork/profile/136532.svg' },
        { id: 3292, name: 'John Turturro', character: 'Irving Bailiff', profile_path: '/api/artwork/profile/3292.svg' },
      ],
      crew: [{ id: 2999855, name: 'Ben Stiller', job: 'Executive Producer', department: 'Production' }],
    },
    videos: [{ id: 'sev-trailer', key: 'xEQP4VVuyrY', name: 'Severance — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 9539601,
        season_number: 1,
        name: 'Season 1',
        overview: 'Inside Lumon Industries, Macrodata Refinement begins questioning the severance procedure.',
        episode_count: 9,
        air_date: '2022-02-17',
        episodes: makeEpisodes(
          95396,
          1,
          ['Good News About Hell', 'Half Loop', 'In Perpetuity', 'The You You Are', 'The Grim Barbarity of Optics and Design', 'Hide and Seek', 'Defiant Jazz', 'What’s for Dinner?', 'The We We Are'],
          '2022-02-17'
        ),
      },
      {
        id: 9539602,
        season_number: 2,
        name: 'Season 2',
        overview: 'Mark and his friends learn the dire consequences of trifling with the severance barrier.',
        episode_count: 10,
        air_date: '2025-01-17',
        episodes: makeEpisodes(
          95396,
          2,
          ['Hello, Ms. Cobel', 'Goodbye, Mrs. Selvig', 'Who Is Alive?', 'Woe’s Hollow', 'Trojan’s Horse', 'Attila', 'Chikhai Bardo', 'Sweet Vitriol', 'The After Hours', 'Cold Harbor'],
          '2025-01-17'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 350, provider_name: 'Apple TV+' }], rent: [] },
  },
  {
    id: 1396,
    media_type: 'tv',
    title: 'Breaking Bad',
    original_title: 'Breaking Bad',
    tagline: 'Change the equation.',
    overview:
      "A chemistry teacher diagnosed with inoperable lung cancer turns to manufacturing and selling methamphetamine with a former student in order to secure his family's future.",
    poster_path: '/api/artwork/poster/1396.svg',
    backdrop_path: '/api/artwork/backdrop/1396.svg',
    release_date: '2008-01-20',
    last_air_date: '2013-09-29',
    vote_average: 8.9,
    vote_count: 14800,
    genre_ids: [18, 80],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 80, name: 'Crime' },
    ],
    original_language: 'en',
    popularity: 344.2,
    runtime: 47,
    number_of_seasons: 5,
    number_of_episodes: 62,
    status: 'Ended',
    creators: ['Vince Gilligan'],
    networks: [{ id: 174, name: 'AMC' }],
    production_companies: [{ id: 11073, name: 'Sony Pictures Television', origin_country: 'US' }],
    providers: ['netflix'],
    credits: {
      cast: [
        { id: 17419, name: 'Bryan Cranston', character: 'Walter White', profile_path: '/api/artwork/profile/17419.svg' },
        { id: 84497, name: 'Aaron Paul', character: 'Jesse Pinkman', profile_path: '/api/artwork/profile/84497.svg' },
      ],
      crew: [{ id: 66633, name: 'Vince Gilligan', job: 'Creator', department: 'Writing' }],
    },
    videos: [{ id: 'bb-trailer', key: 'HhesaQXLuRY', name: 'Breaking Bad — Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 139601,
        season_number: 1,
        name: 'Season 1',
        overview: 'Walter White enters the New Mexico underworld.',
        episode_count: 7,
        air_date: '2008-01-20',
        episodes: makeEpisodes(
          1396,
          1,
          ['Pilot', 'Cat’s in the Bag...', '...And the Bag’s in the River', 'Cancer Man', 'Gray Matter', 'Crazy Handful of Nothin’', 'A No-Rough-Stuff-Type Deal'],
          '2008-01-20'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }], rent: [] },
  },
  {
    id: 100088,
    media_type: 'tv',
    title: 'The Last of Us',
    original_title: 'The Last of Us',
    tagline: 'When you’re lost in the darkness, look for the light.',
    overview:
      'Twenty years after modern civilization has been destroyed, Joel, a hardened survivor, is hired to smuggle Ellie, a 14-year-old girl, out of an oppressive quarantine zone.',
    poster_path: '/api/artwork/poster/100088.svg',
    backdrop_path: '/api/artwork/backdrop/100088.svg',
    release_date: '2023-01-15',
    last_air_date: '2025-05-25',
    vote_average: 8.6,
    vote_count: 5800,
    genre_ids: [18, 10759, 10765],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 10759, name: 'Action & Adventure' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
    ],
    original_language: 'en',
    popularity: 356.7,
    runtime: 55,
    number_of_seasons: 2,
    number_of_episodes: 16,
    status: 'Returning Series',
    creators: ['Craig Mazin', 'Neil Druckmann'],
    networks: [{ id: 49, name: 'HBO' }],
    production_companies: [{ id: 3268, name: 'HBO', origin_country: 'US' }],
    providers: ['max'],
    credits: {
      cast: [
        { id: 1253360, name: 'Pedro Pascal', character: 'Joel Miller', profile_path: '/api/artwork/profile/1253360.svg' },
        { id: 1696016, name: 'Bella Ramsey', character: 'Ellie Williams', profile_path: '/api/artwork/profile/1696016.svg' },
      ],
      crew: [{ id: 35796, name: 'Craig Mazin', job: 'Creator', department: 'Writing' }],
    },
    videos: [{ id: 'tlou-trailer', key: 'uLtkt8BonwM', name: 'The Last of Us — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 10008801,
        season_number: 1,
        name: 'Season 1',
        overview: 'Joel and Ellie traverse a ravaged America.',
        episode_count: 9,
        air_date: '2023-01-15',
        episodes: makeEpisodes(
          100088,
          1,
          ['When You’re Lost in the Darkness', 'Infected', 'Long, Long Time', 'Please Hold to My Hand', 'Endure and Survive', 'Kin', 'Left Behind', 'When We Are in Need', 'Look for the Light'],
          '2023-01-15'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 1899, provider_name: 'Max' }], rent: [] },
  },
  {
    id: 106379,
    media_type: 'tv',
    title: 'Fallout',
    original_title: 'Fallout',
    tagline: 'The end of the world was just the beginning.',
    overview:
      'Based on one of the greatest video game series of all time, Fallout is the story of haves and have-nots in a world in which there’s almost nothing left to have.',
    poster_path: '/api/artwork/poster/106379.svg',
    backdrop_path: '/api/artwork/backdrop/106379.svg',
    release_date: '2024-04-10',
    last_air_date: '2026-01-30',
    vote_average: 8.3,
    vote_count: 2700,
    genre_ids: [10759, 10765, 9648],
    genres: [
      { id: 10759, name: 'Action & Adventure' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
      { id: 9648, name: 'Mystery' },
    ],
    original_language: 'en',
    popularity: 312.5,
    runtime: 58,
    number_of_seasons: 2,
    number_of_episodes: 16,
    status: 'Returning Series',
    creators: ['Geneva Robertson-Dworet', 'Graham Wagner'],
    networks: [{ id: 1024, name: 'Prime Video' }],
    production_companies: [{ id: 20580, name: 'Amazon Studios', origin_country: 'US' }],
    providers: ['prime'],
    credits: {
      cast: [
        { id: 141034, name: 'Ella Purnell', character: 'Lucy MacLean', profile_path: '/api/artwork/profile/141034.svg' },
        { id: 28846, name: 'Walton Goggins', character: 'The Ghoul', profile_path: '/api/artwork/profile/28846.svg' },
      ],
      crew: [{ id: 2219, name: 'Jonathan Nolan', job: 'Executive Producer', department: 'Production' }],
    },
    videos: [{ id: 'fo-trailer', key: 'V-mugKDQDlg', name: 'Fallout — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 10637901,
        season_number: 1,
        name: 'Season 1',
        overview: 'A vault dweller steps out into the irradiated Wasteland of Los Angeles.',
        episode_count: 8,
        air_date: '2024-04-10',
        episodes: makeEpisodes(
          106379,
          1,
          ['The End', 'The Target', 'The Head', 'The Ghouls', 'The Past', 'The Trap', 'The Radio', 'The Beginning'],
          '2024-04-10'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 9, provider_name: 'Amazon Prime Video' }], rent: [] },
  },
  {
    id: 136315,
    media_type: 'tv',
    title: 'The Bear',
    original_title: 'The Bear',
    tagline: 'Every second counts.',
    overview:
      'A young chef from the fine dining world returns to Chicago to run his family sandwich shop after a heartbreaking death in his family.',
    poster_path: '/api/artwork/poster/136315.svg',
    backdrop_path: '/api/artwork/backdrop/136315.svg',
    release_date: '2022-06-23',
    last_air_date: '2025-06-25',
    vote_average: 8.3,
    vote_count: 1550,
    genre_ids: [18, 35],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 35, name: 'Comedy' },
    ],
    original_language: 'en',
    popularity: 274.1,
    runtime: 34,
    number_of_seasons: 4,
    number_of_episodes: 38,
    status: 'Returning Series',
    creators: ['Christopher Storer'],
    networks: [{ id: 453, name: 'Hulu' }],
    production_companies: [{ id: 15990, name: 'FX Productions', origin_country: 'US' }],
    providers: ['hulu', 'disney'],
    credits: {
      cast: [{ id: 206919, name: 'Jeremy Allen White', character: 'Carmy Berzatto', profile_path: '/api/artwork/profile/206919.svg' }],
      crew: [{ id: 2104850, name: 'Christopher Storer', job: 'Creator', department: 'Writing' }],
    },
    videos: [{ id: 'bear-trailer', key: 'y-cqqAJIXhs', name: 'The Bear — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 13631501,
        season_number: 1,
        name: 'Season 1',
        overview: 'Carmy attempts to transform The Original Beef of Chicagoland.',
        episode_count: 8,
        air_date: '2022-06-23',
        episodes: makeEpisodes(
          136315,
          1,
          ['System', 'Hands', 'Brigade', 'Dogs', 'Sheridan', 'Ceres', 'Review', 'Braciole'],
          '2022-06-23'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 15, provider_name: 'Hulu' }], rent: [] },
  },
  {
    id: 94605,
    media_type: 'tv',
    title: 'Arcane',
    original_title: 'Arcane',
    tagline: 'Every legend has a beginning.',
    overview:
      'Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on opposite sides of a war between magic technologies and clashing convictions.',
    poster_path: '/api/artwork/poster/94605.svg',
    backdrop_path: '/api/artwork/backdrop/94605.svg',
    release_date: '2021-11-06',
    last_air_date: '2024-11-23',
    vote_average: 8.8,
    vote_count: 4900,
    genre_ids: [16, 10765, 10759, 18],
    genres: [
      { id: 16, name: 'Animation' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
      { id: 10759, name: 'Action & Adventure' },
      { id: 18, name: 'Drama' },
    ],
    original_language: 'en',
    popularity: 332.8,
    runtime: 41,
    number_of_seasons: 2,
    number_of_episodes: 18,
    status: 'Ended',
    creators: ['Christian Linke', 'Alex Yee'],
    networks: [{ id: 213, name: 'Netflix' }],
    production_companies: [{ id: 104431, name: 'Fortiche Production', origin_country: 'FR' }],
    is_anime: true,
    providers: ['netflix'],
    credits: {
      cast: [
        { id: 130640, name: 'Hailee Steinfeld', character: 'Vi (voice)', profile_path: '/api/artwork/profile/130640.svg' },
        { id: 141034, name: 'Ella Purnell', character: 'Jinx (voice)', profile_path: '/api/artwork/profile/141034.svg' },
      ],
      crew: [{ id: 3294890, name: 'Christian Linke', job: 'Creator', department: 'Writing' }],
    },
    videos: [{ id: 'arc-trailer', key: 'fXmAurh012s', name: 'Arcane — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 9460501,
        season_number: 1,
        name: 'Season 1',
        overview: 'Piltover rises as Zaun fractures from within.',
        episode_count: 9,
        air_date: '2021-11-06',
        episodes: makeEpisodes(
          94605,
          1,
          ['Welcome to the Playground', 'Some Mysteries Are Better Left Unsolved', 'The Base Violence Necessary for Change', 'Happy Progress Day!', 'Everybody Wants to Be My Enemy', 'When These Walls Come Tumbling Down', 'The Boy Savior', 'Oil and Water', 'The Monster You Created'],
          '2021-11-06'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }], rent: [] },
  },
  {
    id: 1429,
    media_type: 'tv',
    title: 'Attack on Titan',
    original_title: '進撃の巨人',
    tagline: 'Fight to survive.',
    overview:
      'Many years ago, the last remnants of humanity were forced to retreat behind the towering walls of a fortified city to escape the massive, man-eating Titans.',
    poster_path: '/api/artwork/poster/1429.svg',
    backdrop_path: '/api/artwork/backdrop/1429.svg',
    release_date: '2013-04-07',
    last_air_date: '2023-11-05',
    vote_average: 8.7,
    vote_count: 6600,
    genre_ids: [16, 10765, 10759],
    genres: [
      { id: 16, name: 'Animation' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
      { id: 10759, name: 'Action & Adventure' },
    ],
    original_language: 'ja',
    popularity: 298.4,
    runtime: 24,
    number_of_seasons: 4,
    number_of_episodes: 89,
    status: 'Ended',
    creators: ['Hajime Isayama'],
    networks: [{ id: 94, name: 'MBS' }],
    production_companies: [{ id: 31058, name: 'Wit Studio', origin_country: 'JP' }],
    is_anime: true,
    providers: ['hulu', 'netflix'],
    credits: {
      cast: [{ id: 110681, name: 'Yuki Kaji', character: 'Eren Yeager (voice)', profile_path: '/api/artwork/profile/110681.svg' }],
      crew: [{ id: 1222480, name: 'Tetsuro Araki', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'aot-trailer', key: 'MGRm4IzK1SQ', name: 'Attack on Titan — Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 142901,
        season_number: 1,
        name: 'Season 1',
        overview: 'After Wall Maria falls, Eren Yeager vows to eradicate every Titan.',
        episode_count: 5,
        air_date: '2013-04-07',
        episodes: makeEpisodes(
          1429,
          1,
          ['To You, in 2000 Years', 'That Day', 'A Dim Light Amid Despair', 'The Night of the Closing Ceremony', 'First Battle'],
          '2013-04-07'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 15, provider_name: 'Hulu' }], rent: [] },
  },
  {
    id: 95479,
    media_type: 'tv',
    title: 'Jujutsu Kaisen',
    original_title: '呪術廻戦',
    tagline: 'Embrace the curse.',
    overview:
      'Idly indulging in baseless paranormal activities with the Occult Club, high schooler Yuji Itadori spends his days at either the clubroom or the hospital, where he visits his bedridden grandfather.',
    poster_path: '/api/artwork/poster/95479.svg',
    backdrop_path: '/api/artwork/backdrop/95479.svg',
    release_date: '2020-10-03',
    last_air_date: '2026-03-10',
    vote_average: 8.6,
    vote_count: 3700,
    genre_ids: [16, 10759, 10765],
    genres: [
      { id: 16, name: 'Animation' },
      { id: 10759, name: 'Action & Adventure' },
      { id: 10765, name: 'Sci-Fi & Fantasy' },
    ],
    original_language: 'ja',
    popularity: 285.9,
    runtime: 24,
    number_of_seasons: 2,
    number_of_episodes: 47,
    status: 'Returning Series',
    creators: ['Gege Akutami'],
    networks: [{ id: 94, name: 'MBS' }],
    production_companies: [{ id: 21444, name: 'MAPPA', origin_country: 'JP' }],
    is_anime: true,
    providers: ['netflix', 'hulu'],
    credits: {
      cast: [{ id: 1497517, name: 'Junya Enoki', character: 'Yuji Itadori (voice)', profile_path: '/api/artwork/profile/1497517.svg' }],
      crew: [{ id: 2450535, name: 'Sunghoo Park', job: 'Director', department: 'Directing' }],
    },
    videos: [{ id: 'jjk-trailer', key: 'pkKu9hLT-t8', name: 'Jujutsu Kaisen — Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 9547901,
        season_number: 1,
        name: 'Season 1',
        overview: 'Yuji enters Tokyo Jujutsu High after swallowing Sukuna’s finger.',
        episode_count: 5,
        air_date: '2020-10-03',
        episodes: makeEpisodes(
          95479,
          1,
          ['Ryomen Sukuna', 'For Myself', 'Girl of Steel', 'Curse Womb Must Die', 'Curse Womb Must Die -II-'],
          '2020-10-03'
        ),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }], rent: [] },
  },
  {
    id: 126308,
    media_type: 'tv',
    title: 'Shogun',
    original_title: 'Shōgun',
    tagline: 'A new era begins.',
    overview:
      'In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the Council of Regents unite against him.',
    poster_path: '/api/artwork/poster/126308.svg',
    backdrop_path: '/api/artwork/backdrop/126308.svg',
    release_date: '2024-02-27',
    last_air_date: '2024-04-23',
    vote_average: 8.5,
    vote_count: 1920,
    genre_ids: [18, 10768],
    genres: [
      { id: 18, name: 'Drama' },
      { id: 10768, name: 'War & Politics' },
    ],
    original_language: 'ja',
    popularity: 266.3,
    runtime: 60,
    number_of_seasons: 1,
    number_of_episodes: 10,
    status: 'Returning Series',
    creators: ['Rachel Kondo', 'Justin Marks'],
    networks: [{ id: 88, name: 'FX' }],
    production_companies: [{ id: 15990, name: 'FX Productions', origin_country: 'US' }],
    providers: ['hulu', 'disney'],
    credits: {
      cast: [{ id: 9195, name: 'Hiroyuki Sanada', character: 'Lord Yoshii Toranaga', profile_path: '/api/artwork/profile/9195.svg' }],
      crew: [{ id: 1236153, name: 'Justin Marks', job: 'Creator', department: 'Writing' }],
    },
    videos: [{ id: 'sho-trailer', key: 'yAN5FX65W1Q', name: 'Shogun — Official Trailer', site: 'YouTube', type: 'Trailer' }],
    reviews: [],
    seasons: [
      {
        id: 12630801,
        season_number: 1,
        name: 'Season 1',
        overview: 'Feudal intrigue collides with European exploration in 1600 Japan.',
        episode_count: 5,
        air_date: '2024-02-27',
        episodes: makeEpisodes(126308, 1, ['Anjin', 'Servants of Two Masters', 'Tomorrow Is Tomorrow', 'The Eightfold Fence', 'Broken to the Fist'], '2024-02-27'),
      },
    ],
    watch_providers: { flatrate: [{ provider_id: 15, provider_name: 'Hulu' }, { provider_id: 337, provider_name: 'Disney+' }], rent: [] },
  },
];

export function renderCatalogArtworkSvg(kind: 'poster' | 'backdrop' | 'profile', id: number): string {
  const item = PREVIEW_CATALOG.find((m) => m.id === id);
  const palettes = [
    ['#0A192F', '#0EA5E9', '#1E293B'],
    ['#18181B', '#F59E0B', '#27272A'],
    ['#0F172A', '#38BDF8', '#111827'],
    ['#1E1B4B', '#818CF8', '#09090B'],
    ['#091E1C', '#14B8A6', '#0B1316'],
    ['#2A0E16', '#F43F5E', '#11090C'],
  ];
  const [bgA, accent, bgB] = palettes[Math.abs(id) % palettes.length];
  const title = item ? item.title : `TMOVIES #${id}`;
  const year = item?.release_date?.slice(0, 4) || '';
  const genre = item?.genres?.[0]?.name || (item?.media_type === 'tv' ? 'Series' : 'Cinema');
  const safeTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  if (kind === 'profile') {
    const initials = `C${Math.abs(id) % 99}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bgA}"/>
          <stop offset="100%" stop-color="${bgB}"/>
        </linearGradient>
      </defs>
      <rect width="300" height="400" fill="url(#g)"/>
      <circle cx="150" cy="145" r="56" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
      <path d="M72 340 C72 260 228 260 228 340" fill="${accent}" fill-opacity="0.16"/>
      <text x="150" y="156" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="28" font-weight="700" fill="#F8FAFC">${initials}</text>
    </svg>`;
  }

  if (kind === 'backdrop') {
    const cx = 780 + ((Math.abs(id) % 5) * 45);
    const cy = 200 + ((Math.abs(id) % 4) * 35);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bgA}"/>
          <stop offset="50%" stop-color="${bgB}"/>
          <stop offset="100%" stop-color="#050607"/>
        </linearGradient>
        <radialGradient id="glow" cx="72%" cy="32%" r="60%">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.46"/>
          <stop offset="55%" stop-color="${accent}" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0.8">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#bg)"/>
      <rect width="1280" height="720" fill="url(#glow)"/>
      <polygon points="480,0 1280,0 1280,460 760,260" fill="url(#beam)"/>
      <circle cx="${cx}" cy="${cy}" r="260" fill="none" stroke="${accent}" stroke-opacity="0.24" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${cy}" r="180" fill="none" stroke="#F8FAFC" stroke-opacity="0.12" stroke-width="1"/>
      <circle cx="${cx}" cy="${cy}" r="96" fill="${accent}" fill-opacity="0.1"/>
      <path d="M0 540 Q380 420 760 510 T1280 440 L1280 720 L0 720 Z" fill="#050607" fill-opacity="0.62"/>
    </svg>`;
  }

  const lines = safeTitle.length > 18 ? [safeTitle.slice(0, 18), safeTitle.slice(18, 36)] : [safeTitle];
  const ringY = 195 + ((Math.abs(id) % 3) * 18);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">
    <defs>
      <linearGradient id="pbg" x1="0" y1="0" x2="0.85" y2="1">
        <stop offset="0%" stop-color="${bgA}"/>
        <stop offset="60%" stop-color="${bgB}"/>
        <stop offset="100%" stop-color="#050607"/>
      </linearGradient>
      <radialGradient id="pglow" cx="50%" cy="32%" r="62%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.42"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="400" height="600" fill="url(#pbg)"/>
    <rect width="400" height="600" fill="url(#pglow)"/>
    <rect x="20" y="20" width="360" height="560" rx="8" fill="none" stroke="#FFFFFF" stroke-opacity="0.1"/>
    <line x1="20" y1="420" x2="380" y2="420" stroke="#FFFFFF" stroke-opacity="0.06"/>
    <circle cx="200" cy="${ringY}" r="102" fill="none" stroke="${accent}" stroke-opacity="0.32" stroke-width="1.5"/>
    <circle cx="200" cy="${ringY}" r="58" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-opacity="0.38" stroke-width="1"/>
    <text x="36" y="468" font-family="DM Sans, sans-serif" font-size="13" letter-spacing="2" fill="${accent}" font-weight="600">${genre.toUpperCase()} ${year ? '· ' + year : ''}</text>
    <text x="36" y="510" font-family="Plus Jakarta Sans, sans-serif" font-size="26" font-weight="800" fill="#F8FAFC">${lines[0]}</text>
    ${lines[1] ? `<text x="36" y="544" font-family="Plus Jakarta Sans, sans-serif" font-size="24" font-weight="700" fill="#CBD5E1">${lines[1]}</text>` : ''}
  </svg>`;
}
