import type { EmbedServerConfig } from '../types/stream';
import { isAllowedEmbedUrl, resolveEmbedUrl } from '../utils/streamUtils';

export { isAllowedEmbedUrl, resolveEmbedUrl };

export interface DefaultServerPreferences {
  movieServerId: string;
  tvServerId: string;
  movieDirectProvider: string;
  tvDirectProvider: string;
  animeDirectProvider: string;
}

export const DIRECT_PROVIDER_OPTIONS = [
  { id: 'cinejoy', name: 'Aether (Default)', badge: '4K / 1080p' },
  { id: 'cinesrc', name: 'Vortex', badge: '4K / 1080p' },
  { id: 'vidrock', name: 'Krypton', badge: '1080p' },
  { id: 'vidup', name: 'Cobalt', badge: '4K / 1440p' },
  { id: 'hexa', name: 'Helios', badge: '1440p / 720p' },
  { id: 'boxmovie', name: 'Vertex', badge: '1080p / 720p' },
  { id: 'meowtv', name: 'Flux', badge: '1080p' },
  { id: 'vidapi', name: 'Sigma', badge: '1080p' },
  { id: 'eclipse', name: 'Spectra', badge: '1080p' },
  { id: 'vidrift', name: 'Nimbus', badge: '1080p' },
  { id: 'vidlink', name: 'Quantum', badge: '1080p' },
  { id: 'lmscript', name: 'Onyx', badge: '1080p' },
] as const;

export const ANIME_DIRECT_PROVIDER_OPTIONS = [
  { id: 'solari', name: 'Solari (Default)', badge: '1080p · Multi-Audio' },
  { id: 'kaizen', name: 'Kaizen', badge: '1080p · Sub/Dub' },
  { id: 'zyra', name: 'Zyra', badge: '1080p · Fast Mirror' },
] as const;

export const DEFAULT_SERVER_PREFERENCES: DefaultServerPreferences = {
  movieServerId: 'server_1_direct',
  tvServerId: 'server_1_direct',
  movieDirectProvider: 'cinejoy',
  tvDirectProvider: 'cinejoy',
  animeDirectProvider: 'solari',
};

export const DEFAULT_SERVERS: EmbedServerConfig[] = [
  {
    id: 'server_1_direct',
    name: 'Aether · Direct Stream',
    type: 'direct',
    badge: '4K / 1080p',
    dotColor: '#34D399',
    enabled: true,
    order: 1,
    isCustom: false,
  },
  {
    id: 'server_2_movietvapi',
    name: 'Mirage · Mirror',
    type: 'embed',
    badge: '1080p',
    dotColor: '#38BDF8',
    enabled: true,
    order: 2,
    movieUrlTemplate: 'https://movietvapi.stream/embed/movie/{id}',
    tvUrlTemplate: 'https://movietvapi.stream/embed/tv/{id}/{season}/{episode}',
    isCustom: false,
  },
  {
    id: 'server_3_vidsrc',
    name: 'Vesper · Mirror',
    type: 'embed',
    badge: '1080p',
    dotColor: '#FBBF24',
    enabled: true,
    order: 3,
    movieUrlTemplate: 'https://vidsrc.sh/embed/movie/{id}',
    tvUrlTemplate: 'https://vidsrc.sh/embed/tv/{id}/{season}/{episode}',
    isCustom: false,
  },
  {
    id: 'server_4_fmov',
    name: 'Solstice · Mirror',
    type: 'embed',
    badge: '4K / 1080p',
    dotColor: '#F5C400',
    enabled: true,
    order: 4,
    movieUrlTemplate: 'https://fmov.my/embed/movie/{id}?color=38BDF8',
    tvUrlTemplate: 'https://fmov.my/embed/series/{id}/{season}/{episode}?color=38BDF8',
    isCustom: false,
  },
  {
    id: 'server_5_vidora',
    name: 'Vidora · Mirror',
    type: 'embed',
    badge: '4K / 1080p',
    dotColor: '#F5C400',
    enabled: true,
    order: 5,
    movieUrlTemplate:
      'https://vidora.ac/movie/{id}?primaryColor=f5c400&secondaryColor=1f242d&iconColor=f8fafc&title=true&poster=true&autoplay=false',
    tvUrlTemplate:
      'https://vidora.ac/tv/{id}/{season}/{episode}?primaryColor=f5c400&secondaryColor=1f242d&iconColor=f8fafc&title=true&poster=true&autoplay=false&nextbutton=true',
    isCustom: false,
  },
];

const LOCAL_SERVERS_KEY = 'tmovies_configured_embed_servers_v1';
const LOCAL_DEFAULT_PREFS_KEY = 'tmovies_default_server_prefs_v1';

export function getEmbedServers(): EmbedServerConfig[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LOCAL_SERVERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return [...DEFAULT_SERVERS];
}

export function getDefaultServerPreferences(): DefaultServerPreferences {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LOCAL_DEFAULT_PREFS_KEY);
      if (raw) {
        return { ...DEFAULT_SERVER_PREFERENCES, ...JSON.parse(raw) };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SERVER_PREFERENCES };
}

export function saveDefaultServerPreferences(prefs: Partial<DefaultServerPreferences>): DefaultServerPreferences {
  const merged = { ...getDefaultServerPreferences(), ...prefs };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_DEFAULT_PREFS_KEY, JSON.stringify(merged));
    }
  } catch {
    // ignore
  }
  return merged;
}
