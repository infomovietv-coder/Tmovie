import { getCachedTmdbMappingForAnime, resolveTmdbIdForAnime } from '../server/stream/animeMapping';
import {
  getActiveProviders,
  getProviderHealthRecords,
  getProviderLatencyMs,
  providers as providerRegistry,
  recordProviderLatency,
  recordProviderPlaybackOutcome,
} from '../server/stream/providers';
import { StreamRequest, VideoProvider } from '../server/stream/types';
import { setRuntimeTmdbApiKey, USER_AGENT } from '../server/stream/utils/helpers';
import {
  decodeProbeManifestText,
  enrichSourcesWithRealQuality,
  normalizeConcreteQuality,
  parseM3u8ResolutionLabel,
  qualityRankScore,
  unwrapSourceRequest,
} from '../server/stream/utils/qualityProbeCore';
import { errorResponse, getClientIp, jsonResponse, readJsonBody, type Env } from './env';

const EMBED_ORIGIN = 'https://nextgencloudfabric.com';
const MAX_MANIFEST_SIZE = 5 * 1024 * 1024;
const MAX_SEGMENT_UNWRAP_SIZE = 32 * 1024 * 1024;
const MAX_SUBTITLE_SIZE = 5 * 1024 * 1024;
const DEFAULT_PROVIDER_TIMEOUT_MS = 12000;
const STREAM_CACHE_TTL_MS = 90_000;
const MAX_STREAM_CACHE_ENTRIES = 250;
const ANISKIP_CACHE_TTL_MS = 30 * 60 * 1000;
const ANISKIP_MAX_CACHE_ENTRIES = 300;
const OUTCOME_RATE_LIMIT_MAX = 25;
const OUTCOME_RATE_LIMIT_WINDOW_MS = 60_000;

const FLIX_IMAGE_XOR_KEY = Uint8Array.from([
  157, 42, 241, 71, 179, 142, 92, 112,
  166, 25, 228, 59, 216, 98, 15, 197,
]);

const SUB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export class WorkerProxySecurityError extends Error {
  statusCode = 403;
  constructor(message: string) {
    super(message);
    this.name = 'WorkerProxySecurityError';
  }
}

function isPrivateOrLocalIpLiteral(host: string): boolean {
  const clean = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) {
    const octets = clean.split('.').map((n) => parseInt(n, 10));
    if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && c === 0) return true;
    if (a === 192 && b === 0 && c === 2) return true;
    if (a === 192 && b === 88 && c === 99) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }

  if (clean.includes(':')) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80') || clean.startsWith('::ffff:')) {
      return true;
    }
    if (clean.startsWith('2001:db8:') || clean.startsWith('2002:') || clean.startsWith('3fff:')) {
      return true;
    }
  }
  return false;
}

export function validateWorkerUpstreamUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WorkerProxySecurityError('Invalid upstream URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WorkerProxySecurityError('Only HTTP and HTTPS are allowed');
  }
  if (url.username || url.password) {
    throw new WorkerProxySecurityError('URL credentials are not allowed');
  }
  const expectedPort = url.protocol === 'https:' ? '443' : '80';
  const effectivePort = url.port || expectedPort;
  if (effectivePort !== expectedPort) {
    throw new WorkerProxySecurityError('Non-standard upstream ports are blocked');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  const blockedSuffixes = ['.localhost', '.local', '.internal', '.home.arpa', '.test', '.invalid', '.example', '.lan', '.home'];
  if (
    !hostname ||
    !hostname.includes('.') ||
    hostname === 'localhost' ||
    blockedSuffixes.some((s) => hostname.endsWith(s)) ||
    isPrivateOrLocalIpLiteral(hostname)
  ) {
    throw new WorkerProxySecurityError('Private or local hostnames are blocked');
  }
  url.hash = '';
  return url;
}

async function safeWorkerFetch(
  rawUrl: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
  method: 'GET' | 'HEAD' = 'GET'
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = validateWorkerUpstreamUrl(rawUrl);
  const MAX_REDIRECTS = 5;
  const redirectStatuses = new Set([301, 302, 303, 307, 308]);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method,
      headers,
      redirect: 'manual',
      signal,
    });
    if (redirectStatuses.has(res.status)) {
      const loc = res.headers.get('location');
      res.body?.cancel().catch(() => {});
      if (!loc) break;
      if (hop >= MAX_REDIRECTS) {
        throw new WorkerProxySecurityError('Too many upstream redirects');
      }
      let nextUrl: URL;
      try {
        nextUrl = new URL(loc, currentUrl);
      } catch {
        throw new WorkerProxySecurityError('Invalid redirect URL');
      }
      if (currentUrl.protocol === 'https:' && nextUrl.protocol !== 'https:') {
        throw new WorkerProxySecurityError('HTTPS downgrade redirect blocked');
      }
      currentUrl = validateWorkerUpstreamUrl(nextUrl.toString());
      continue;
    }
    return { response: res, finalUrl: currentUrl.toString() };
  }
  throw new WorkerProxySecurityError('Unable to complete upstream request');
}

async function readBoundedUint8Array(res: Response, maxBytes: number, label: string): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`${label} exceeds maximum size`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function safeHeaderUrl(raw: string | undefined, originOnly = false): string | undefined {
  if (!raw || raw.length > 2048) return undefined;
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      return undefined;
    }
    return originOnly ? parsed.origin : parsed.href;
  } catch {
    return undefined;
  }
}

function safePkParam(raw: string | undefined): string | undefined {
  if (!raw || !/^[A-Za-z0-9_-]{16,128}$/.test(raw)) return undefined;
  return raw;
}

function decryptXorManifest(bodyText: string, pkB64Url: string): string | null {
  const trimmed = String(bodyText || '').trim();
  if (!trimmed) return null;
  if (trimmed.includes('#EXTM3U')) return trimmed;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(pkB64Url)) return null;
  try {
    const key = Buffer.from(pkB64Url, 'base64url');
    const payload = Buffer.from(trimmed, 'base64');
    if (!key.length || !payload.length) return null;
    const out = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i++) {
      out[i] = payload[i] ^ key[i % key.length];
    }
    const decoded = out.toString('utf8').trim();
    return decoded.includes('#EXTM3U') ? decoded : null;
  } catch {
    return null;
  }
}

function unwrapImageSegment(bodyBuffer: Uint8Array): { body: Uint8Array; unwrapped: boolean } {
  let offset = 0;
  let needsXor = false;
  const isWebp =
    bodyBuffer.length > 12 &&
    bodyBuffer[0] === 0x52 &&
    bodyBuffer[1] === 0x49 &&
    bodyBuffer[2] === 0x46 &&
    bodyBuffer[3] === 0x46 &&
    bodyBuffer[8] === 0x57 &&
    bodyBuffer[9] === 0x45 &&
    bodyBuffer[10] === 0x42 &&
    bodyBuffer[11] === 0x50;
  const isPng =
    bodyBuffer.length > 8 &&
    bodyBuffer[0] === 0x89 &&
    bodyBuffer[1] === 0x50 &&
    bodyBuffer[2] === 0x4e &&
    bodyBuffer[3] === 0x47 &&
    bodyBuffer[4] === 0x0d &&
    bodyBuffer[5] === 0x0a &&
    bodyBuffer[6] === 0x1a &&
    bodyBuffer[7] === 0x0a;

  if (isWebp) {
    offset = 12;
    needsXor = bodyBuffer[offset] !== 0x47;
  } else if (isPng) {
    offset = 8;
    needsXor = bodyBuffer[offset] !== 0x47;
  }
  if (!offset) return { body: bodyBuffer, unwrapped: false };

  const out = new Uint8Array(bodyBuffer.subarray(offset));
  if (needsXor) {
    for (let i = 0; i < out.length; i++) {
      out[i] ^= FLIX_IMAGE_XOR_KEY[i % FLIX_IMAGE_XOR_KEY.length];
    }
  }
  return { body: out, unwrapped: true };
}

function rewriteM3u8(body: string, originalUrl: string, extraParams = ''): string {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      lines[i] = line.replace(/(URI=["'])([^"']+)(["'])/g, (match, before, uri, after) => {
        try {
          const absoluteUrl = new URL(uri, originalUrl).href;
          return `${before}/api/proxy?url=${encodeURIComponent(absoluteUrl)}${extraParams}${after}`;
        } catch {
          return match;
        }
      });
    } else {
      try {
        const absoluteUrl = new URL(line, originalUrl).href;
        lines[i] = `/api/proxy?url=${encodeURIComponent(absoluteUrl)}${extraParams}`;
      } catch {
        // ignore malformed lines
      }
    }
  }
  return lines.join('\n');
}

export async function handleProxyRequest(request: Request): Promise<Response> {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders,
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, Content-Type',
      },
    });
  }

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { ...corsHeaders, 'Content-Type': 'text/plain' } });
  }

  const url = new URL(request.url);
  const rawUrl = url.searchParams.get('url') || '';
  if (!rawUrl) {
    return jsonResponse({ error: 'Missing url' }, 400, corsHeaders);
  }

  const queryReferer = url.searchParams.get('referer') || undefined;
  const queryOrigin = url.searchParams.get('origin') || undefined;
  const queryPk = safePkParam(url.searchParams.get('pk') || undefined);
  const forceTs = url.searchParams.get('ts') === '1';

  let referer = safeHeaderUrl(queryReferer) || `${EMBED_ORIGIN}/`;
  let origin = safeHeaderUrl(queryOrigin, true) || EMBED_ORIGIN;

  try {
    const target = new URL(rawUrl);
    const host = target.hostname.toLowerCase();
    if (host.includes('videodownloader.site')) {
      referer = 'https://videodownloader.site/';
      origin = 'https://videodownloader.site';
    } else if (!queryReferer && (host === 'vidrock.net' || host.endsWith('.vidrock.net'))) {
      referer = 'https://vidrock.net/';
      origin = 'https://vidrock.net';
    } else if (!queryReferer && (host === 'meowtv.ru' || host.endsWith('.meowtv.ru'))) {
      referer = 'https://meowtv.ru/';
      origin = 'https://meowtv.ru';
    } else if (!queryReferer && (host === 'vidlink.pro' || host.endsWith('.vidlink.pro'))) {
      referer = 'https://vidlink.pro/';
      origin = 'https://vidlink.pro';
    } else if (!queryReferer && (host === 'vidrift.in' || host.endsWith('.vidrift.in'))) {
      referer = 'https://embed.vidrift.in/';
      origin = 'https://embed.vidrift.in';
    } else if (!queryReferer && (host === 'cinesrc.st' || host.endsWith('.cinesrc.st'))) {
      referer = 'https://cinesrc.st/';
      origin = 'https://cinesrc.st';
    } else if (!queryReferer && (host === 'hexa.su' || host.endsWith('.hexa.su'))) {
      referer = 'https://hexa.su/';
      origin = 'https://hexa.su';
    } else if (!queryReferer && (host === 'vidup.to' || host.endsWith('.vidup.to'))) {
      referer = 'https://vidup.to/';
      origin = 'https://vidup.to';
    } else if (!queryReferer && (host === 'flixcloud.cc' || host.endsWith('.flixcloud.cc'))) {
      referer = 'https://flixcloud.cc/';
      origin = 'https://flixcloud.cc';
    } else if (!queryReferer && (host === 'krussdomi.com' || host.endsWith('.krussdomi.com'))) {
      referer = 'https://krussdomi.com/';
      origin = 'https://krussdomi.com';
    } else if (
      !queryReferer &&
      (host === 'cinejoy.pk' ||
        host.endsWith('.cinejoy.pk') ||
        host === 'wing.st' ||
        host.endsWith('.wing.st') ||
        host === 'lightspeed.st' ||
        host.endsWith('.lightspeed.st') ||
        host === 'ferb.st' ||
        host.endsWith('.ferb.st'))
    ) {
      referer = 'https://cinejoy.pk/';
      origin = 'https://cinejoy.pk';
    }
  } catch {
    return jsonResponse({ error: 'Invalid upstream URL' }, 400, corsHeaders);
  }

  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    'Accept-Encoding': 'identity',
    Referer: referer,
    Origin: origin,
  };

  const range = request.headers.get('range');
  if (range && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(range)) {
    headers.Range = range;
  }

  let extraParams = '';
  if (queryReferer && safeHeaderUrl(queryReferer)) extraParams += `&referer=${encodeURIComponent(referer)}`;
  if (queryOrigin && safeHeaderUrl(queryOrigin, true)) extraParams += `&origin=${encodeURIComponent(origin)}`;
  if (queryPk) extraParams += `&pk=${encodeURIComponent(queryPk)}`;
  if (forceTs) extraParams += '&ts=1';
  if (url.searchParams.get('va')) extraParams += '&va=1';

  try {
    const { response, finalUrl } = await safeWorkerFetch(rawUrl, headers, AbortSignal.timeout(30000), method);
    if (response.status < 200 || response.status >= 300) {
      response.body?.cancel().catch(() => {});
      return new Response('Upstream error', { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'text/plain' } });
    }

    const outHeaders = new Headers(corsHeaders);
    const contentRange = response.headers.get('content-range');
    const acceptRanges = response.headers.get('accept-ranges');
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentRange) outHeaders.set('Content-Range', contentRange);
    if (acceptRanges) outHeaders.set('Accept-Ranges', acceptRanges);

    if (method === 'HEAD') {
      const type = response.headers.get('content-type');
      const length = response.headers.get('content-length');
      if (type) outHeaders.set('Content-Type', type);
      if (length) outHeaders.set('Content-Length', length);
      response.body?.cancel().catch(() => {});
      return new Response(null, { status: response.status, headers: outHeaders });
    }

    const isM3u8 =
      finalUrl.toLowerCase().includes('.m3u8') ||
      finalUrl.toLowerCase().includes('/api/playlist/') ||
      contentType.includes('mpegurl') ||
      contentType.includes('x-mpegurl');

    if (isM3u8) {
      const bytes = await readBoundedUint8Array(response, MAX_MANIFEST_SIZE, 'HLS manifest');
      const rawText = new TextDecoder('utf-8').decode(bytes);
      const resolvedManifest = !rawText.includes('#EXTM3U') && queryPk ? decryptXorManifest(rawText, queryPk) : rawText;

      if (resolvedManifest && resolvedManifest.includes('#EXTM3U')) {
        outHeaders.set('Content-Type', 'application/vnd.apple.mpegurl');
        outHeaders.set('Cache-Control', 'no-cache');
        return new Response(rewriteM3u8(resolvedManifest, finalUrl, extraParams), { status: response.status, headers: outHeaders });
      }
      outHeaders.set('Content-Type', 'video/mp2t');
      outHeaders.set('Cache-Control', 'public, max-age=86400');
      return new Response(rawText, { status: response.status, headers: outHeaders });
    }

    const isImageMaskedSeg = Boolean(queryPk) && /\.(?:png|webp)(?:$|[?#])/i.test(finalUrl);
    if (isImageMaskedSeg) {
      const rawSeg = await readBoundedUint8Array(response, MAX_SEGMENT_UNWRAP_SIZE, 'Segment payload');
      const { body: segOut } = unwrapImageSegment(rawSeg);
      const segBuffer = segOut.byteOffset === 0 && segOut.byteLength === segOut.buffer.byteLength
        ? (segOut.buffer as ArrayBuffer)
        : segOut.slice().buffer;
      outHeaders.set('Content-Length', String(segOut.byteLength));
      outHeaders.set('Content-Type', 'video/mp2t');
      outHeaders.set('Cache-Control', 'public, max-age=86400');
      return new Response(segBuffer, { status: response.status, headers: outHeaders });
    }

    const contentLength = response.headers.get('content-length');
    if (contentLength) outHeaders.set('Content-Length', contentLength);

    const isTs =
      forceTs ||
      /\.ts(?:$|[?#])/i.test(finalUrl) ||
      finalUrl.includes('/content/') ||
      finalUrl.includes('page-');

    const safeContentType = isTs
      ? 'video/mp2t'
      : !contentType || contentType.includes('text/html')
      ? 'video/mp4'
      : contentType;

    outHeaders.set('Content-Type', safeContentType);
    outHeaders.set('Cache-Control', 'public, max-age=86400');
    return new Response(response.body, { status: response.status, headers: outHeaders });
  } catch (error) {
    if (error instanceof WorkerProxySecurityError) {
      return jsonResponse({ error: 'Upstream destination blocked by security policy' }, 403, corsHeaders);
    }
    return jsonResponse({ error: 'Stream temporarily unavailable or offline' }, 502, corsHeaders);
  }
}

export async function handleSubtitleProxyRequest(request: Request): Promise<Response> {
  const corsHeaders = { 'Access-Control-Allow-Origin': '*' };
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders,
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*',
      },
    });
  }

  const url = new URL(request.url);
  const targetUrl = url.searchParams.get('url') || '';
  if (!targetUrl) {
    return new Response('Missing url parameter', { status: 400, headers: { ...corsHeaders, 'Content-Type': 'text/plain' } });
  }

  const headers: Record<string, string> = {
    'User-Agent': SUB_USER_AGENT,
    Accept: 'text/vtt,text/plain,*/*',
  };

  const queryReferer = url.searchParams.get('referer') || undefined;
  if (queryReferer && queryReferer.length <= 2048) {
    try {
      const refParsed = new URL(queryReferer);
      if (['http:', 'https:'].includes(refParsed.protocol) && !refParsed.username && !refParsed.password) {
        headers.Referer = refParsed.href;
        headers.Origin = refParsed.origin;
      }
    } catch {
      // ignore
    }
  } else if (targetUrl.includes('vdrk.site')) {
    headers.Referer = 'https://sub.vdrk.site/';
    headers.Origin = 'https://sub.vdrk.site';
  } else if (targetUrl.includes('mysubsplay.com')) {
    headers.Referer = 'https://megaplay.buzz/';
    headers.Origin = 'https://megaplay.buzz';
  } else {
    try {
      const subHost = new URL(targetUrl).hostname.toLowerCase();
      if (
        subHost === 'cinejoy.pk' ||
        subHost.endsWith('.cinejoy.pk') ||
        subHost === 'lightspeed.st' ||
        subHost.endsWith('.lightspeed.st') ||
        subHost === 'wing.st' ||
        subHost.endsWith('.wing.st') ||
        subHost === 'ferb.st' ||
        subHost.endsWith('.ferb.st')
      ) {
        headers.Referer = 'https://cinejoy.pk/';
        headers.Origin = 'https://cinejoy.pk';
      } else if (subHost === 'cinesrc.st' || subHost.endsWith('.cinesrc.st')) {
        headers.Referer = 'https://cinesrc.st/';
        headers.Origin = 'https://cinesrc.st';
      } else if (subHost === 'vidrock.net' || subHost.endsWith('.vidrock.net')) {
        headers.Referer = 'https://vidrock.net/';
        headers.Origin = 'https://vidrock.net';
      }
    } catch {
      // ignore
    }
  }

  try {
    const { response } = await safeWorkerFetch(targetUrl, headers, AbortSignal.timeout(10000), 'GET');
    if (response.status < 200 || response.status >= 300) {
      response.body?.cancel().catch(() => {});
      const status = response.status >= 400 && response.status <= 599 ? response.status : 502;
      return new Response(`Upstream returned ${response.status}`, { status, headers: { ...corsHeaders, 'Content-Type': 'text/plain' } });
    }

    const buffer = await readBoundedUint8Array(response, MAX_SUBTITLE_SIZE, 'Subtitle file');
    let decodedText: string;
    try {
      decodedText = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      try {
        decodedText = new TextDecoder('windows-1250').decode(buffer);
      } catch {
        decodedText = new TextDecoder('utf-8').decode(buffer);
      }
    }

    return new Response(decodedText, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/vtt; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch (err) {
    if (err instanceof WorkerProxySecurityError) {
      return new Response('Upstream destination blocked by security policy', {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'text/plain' },
      });
    }
    const msg = err instanceof Error ? err.message : 'Upstream unavailable';
    return new Response(`Subtitle fetch failed: ${msg}`, {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'text/plain' },
    });
  }
}

interface AniSkipInterval {
  skipType: 'op' | 'ed' | 'recap' | 'mixed-op' | 'mixed-ed';
  startTime: number;
  endTime: number;
  skipId?: string;
  episodeLength?: number;
}

const aniskipCache = new Map<string, { expiresAt: number; found: boolean; intervals: AniSkipInterval[] }>();

export async function handleAniSkipRequest(request: Request, malIdStr: string, episodeStr: string): Promise<Response> {
  if (!/^\d+$/.test(malIdStr) || !/^\d+$/.test(episodeStr)) {
    return jsonResponse({ success: false, error: 'Invalid malId or episode parameter.' }, 400);
  }
  const malId = parseInt(malIdStr, 10);
  const episode = parseInt(episodeStr, 10);
  if (malId <= 0 || episode <= 0) {
    return jsonResponse({ success: false, error: 'malId and episode must be positive integers.' }, 400);
  }

  const url = new URL(request.url);
  const rawLength = url.searchParams.get('episodeLength') || '';
  const episodeLength = /^\d+(\.\d+)?$/.test(rawLength) ? rawLength : '0';
  const cacheKey = `${malId}:${episode}`;

  const cached = aniskipCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return jsonResponse(
      { success: true, found: cached.found, malId, episode, intervals: cached.intervals, cached: true },
      200,
      { 'Cache-Control': 'public, max-age=1800' }
    );
  }

  const endpoint = `https://api.aniskip.com/v2/skip-times/${malId}/${episode}?types=op&types=ed&types=recap&types=mixed-op&types=mixed-ed&episodeLength=${episodeLength}`;
  try {
    const upRes = await fetch(endpoint, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TMOVIES/1.0 (+https://tmovies.online)',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (upRes.status === 404) {
      if (aniskipCache.size >= ANISKIP_MAX_CACHE_ENTRIES) {
        const oldest = aniskipCache.keys().next().value;
        if (oldest) aniskipCache.delete(oldest);
      }
      aniskipCache.set(cacheKey, { expiresAt: Date.now() + ANISKIP_CACHE_TTL_MS, found: false, intervals: [] });
      return jsonResponse({ success: true, found: false, malId, episode, intervals: [] }, 200, {
        'Cache-Control': 'public, max-age=1800',
      });
    }

    if (!upRes.ok) {
      return jsonResponse({ success: true, found: false, malId, episode, intervals: [], upstreamStatus: upRes.status });
    }

    const data = (await upRes.json().catch(() => null)) as { results?: Array<Record<string, unknown>> } | null;
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    const intervals: AniSkipInterval[] = [];
    for (const item of rawResults) {
      const interval = item?.interval as { startTime?: unknown; endTime?: unknown } | undefined;
      const start = Number(interval?.startTime);
      const end = Number(interval?.endTime);
      const skipType = String(item?.skipType || '');
      if (
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        start >= 0 &&
        end > start &&
        (skipType === 'op' || skipType === 'ed' || skipType === 'recap' || skipType === 'mixed-op' || skipType === 'mixed-ed')
      ) {
        intervals.push({
          skipType,
          startTime: start,
          endTime: end,
          skipId: item?.skipId ? String(item.skipId) : undefined,
          episodeLength: Number.isFinite(Number(item?.episodeLength)) ? Number(item.episodeLength) : undefined,
        });
      }
    }

    if (aniskipCache.size >= ANISKIP_MAX_CACHE_ENTRIES) {
      const oldest = aniskipCache.keys().next().value;
      if (oldest) aniskipCache.delete(oldest);
    }
    aniskipCache.set(cacheKey, { expiresAt: Date.now() + ANISKIP_CACHE_TTL_MS, found: intervals.length > 0, intervals });
    return jsonResponse({ success: true, found: intervals.length > 0, malId, episode, intervals }, 200, {
      'Cache-Control': 'public, max-age=1800',
    });
  } catch {
    return jsonResponse({ success: true, found: false, malId, episode, intervals: [] });
  }
}

async function probeHlsManifestQualityWorker(sourceUrl: string, timeoutMs = 1100): Promise<string | null> {
  const reqInfo = unwrapSourceRequest(sourceUrl);
  if (!reqInfo) return null;
  try {
    const { response } = await safeWorkerFetch(reqInfo.targetUrl, reqInfo.headers, AbortSignal.timeout(timeoutMs), 'GET');
    if (response.status < 200 || response.status >= 300) {
      response.body?.cancel().catch(() => {});
      return null;
    }
    const bytes = await readBoundedUint8Array(response, 32 * 1024, 'HLS probe');
    const text = decodeProbeManifestText(new TextDecoder('utf-8').decode(bytes), reqInfo.pk);
    return parseM3u8ResolutionLabel(text);
  } catch {
    return null;
  }
}

interface CachedStreamResponse {
  expiresAt: number;
  payload: Record<string, unknown>;
}

const streamResponseCache = new Map<string, CachedStreamResponse>();
const outcomeRateStore = new Map<string, number[]>();

function isProviderCompatible(
  provider: VideoProvider,
  mediaType: 'movie' | 'tv' | 'anime',
  isAnimeMovie: boolean
): boolean {
  if (provider.capabilities) {
    if (mediaType === 'movie') return provider.capabilities.movies;
    if (mediaType === 'tv') return provider.capabilities.tv;
    return isAnimeMovie ? provider.capabilities.animeMovies : provider.capabilities.animeSeries;
  }
  if (Array.isArray(provider.supportedTypes)) {
    if (mediaType === 'anime') {
      return provider.supportedTypes.includes('anime') || provider.supportedTypes.includes(isAnimeMovie ? 'movie' : 'tv');
    }
    return provider.supportedTypes.includes(mediaType);
  }
  return true;
}

export async function handleStreamRoutes(request: Request, env: Env, subpath: string): Promise<Response> {
  setRuntimeTmdbApiKey(env.TMDB_API_KEY);
  const url = new URL(request.url);

  if (request.method === 'GET' && subpath === '/providers') {
    const mediaTypeFilter = (url.searchParams.get('mediaType') || '').trim().toLowerCase();
    const formatFilter = (url.searchParams.get('format') || '').trim().toUpperCase();
    const isAnimeMovieFilter = formatFilter === 'MOVIE' || formatFilter === 'ANIME_MOVIE';
    const healthRecords = getProviderHealthRecords();
    const healthMap = new Map(healthRecords.map((h) => [h.key, h]));

    let rawList = getActiveProviders();
    if (mediaTypeFilter === 'movie' || mediaTypeFilter === 'tv' || mediaTypeFilter === 'anime') {
      rawList = rawList.filter((p) => isProviderCompatible(p, mediaTypeFilter, isAnimeMovieFilter));
    }

    const list = rawList.map((p, index) => {
      const h = healthMap.get(p.key);
      return {
        key: p.key,
        label: p.label,
        priority: p.priority,
        rank: index + 1,
        estimatedResponseTimeMs: getProviderLatencyMs(p.key),
        healthScore: h?.healthScore ?? 90,
        successRate: h?.successRate ?? 1,
        enabled: p.enabled !== false,
        ...(p.capabilities ? { capabilities: p.capabilities } : {}),
      };
    });

    return jsonResponse({ success: true, fastest: list[0] || null, providers: list });
  }

  if (request.method === 'GET' && subpath === '/health') {
    return jsonResponse({
      success: true,
      updatedAt: new Date().toISOString(),
      providers: getProviderHealthRecords(),
    });
  }

  if (request.method === 'POST' && subpath === '/health/outcome') {
    const clientIp = getClientIp(request);
    const now = Date.now();
    const windowCutoff = now - OUTCOME_RATE_LIMIT_WINDOW_MS;
    const hits = (outcomeRateStore.get(clientIp) || []).filter((t) => t > windowCutoff);

    if (hits.length >= OUTCOME_RATE_LIMIT_MAX) {
      return jsonResponse(
        { success: false, error: 'Too many health outcome reports.' },
        429,
        { 'Retry-After': String(Math.max(1, Math.ceil((hits[0] + OUTCOME_RATE_LIMIT_WINDOW_MS - now) / 1000))) }
      );
    }
    hits.push(now);
    outcomeRateStore.set(clientIp, hits);
    if (outcomeRateStore.size > 1000) {
      const oldest = outcomeRateStore.keys().next().value;
      if (oldest) outcomeRateStore.delete(oldest);
    }

    const body = await readJsonBody<{
      provider?: unknown;
      succeeded?: unknown;
      reason?: unknown;
      responseTimeMs?: unknown;
    }>(request);

    if (!body) {
      return jsonResponse({ success: false, error: 'Invalid JSON payload.' }, 400);
    }

    const key = String(body.provider || '').trim().toLowerCase();
    const registeredKeys = new Set([
      ...Object.keys(providerRegistry),
      ...getActiveProviders().map((p) => p.key.toLowerCase()),
    ]);

    if (!key || !registeredKeys.has(key)) {
      return jsonResponse({ success: false, error: 'Unknown or unregistered provider key.' }, 400);
    }
    if (typeof body.succeeded !== 'boolean') {
      return jsonResponse({ success: false, error: 'Field "succeeded" must be a boolean.' }, 400);
    }
    if (
      body.responseTimeMs !== undefined &&
      (typeof body.responseTimeMs !== 'number' ||
        !Number.isFinite(body.responseTimeMs) ||
        body.responseTimeMs < 0 ||
        body.responseTimeMs > 60_000)
    ) {
      return jsonResponse({ success: false, error: 'Field "responseTimeMs" must be between 0 and 60000.' }, 400);
    }

    const cleanReason =
      typeof body.reason === 'string'
        ? body.reason.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120)
        : undefined;

    recordProviderPlaybackOutcome(key, body.succeeded, cleanReason);
    return jsonResponse({ success: true, provider: key, recorded: true });
  }

  const match = subpath.match(/^\/(movie|tv|anime)\/(\d+)$/);
  if (request.method === 'GET' && match) {
    const type = match[1] as 'movie' | 'tv' | 'anime';
    const id = match[2];
    if (parseInt(id, 10) <= 0) {
      return jsonResponse({ success: false, error: 'Invalid or missing numeric media ID.' }, 400);
    }

    const rawSeason = url.searchParams.get('season') ?? undefined;
    const rawEpisode = url.searchParams.get('episode') ?? undefined;
    const rawTmdbId = (url.searchParams.get('tmdbId') || '').trim();
    const rawMalId = (url.searchParams.get('malId') || '').trim();
    const rawTitle = (url.searchParams.get('title') || '').trim();
    const rawFormat = (url.searchParams.get('format') || '').trim().toUpperCase();
    const rawYearNum = parseInt(url.searchParams.get('year') || '', 10);
    const animeYear = Number.isInteger(rawYearNum) && rawYearNum > 1900 ? rawYearNum : undefined;
    const isAnimeMovie = type === 'anime' && (rawFormat === 'MOVIE' || rawFormat === 'ANIME_MOVIE');
    const rawAudioType = url.searchParams.get('audio') === 'dub' ? 'dub' : 'sub';
    const preferredProvider = (url.searchParams.get('provider') || '').trim().toLowerCase() || undefined;
    const singleMode = url.searchParams.get('single') === '1' || url.searchParams.get('only') === '1';
    const bypassCache = url.searchParams.get('refresh') === '1';
    const excludeParam = (url.searchParams.get('exclude') || '').trim().toLowerCase();
    const excludedProviders = new Set(
      excludeParam ? excludeParam.split(',').map((s) => s.trim()).filter(Boolean) : []
    );

    let season: number | undefined;
    let episode: number | undefined;

    if (rawSeason !== undefined) {
      if (!/^\d+$/.test(rawSeason) || parseInt(rawSeason, 10) < 1) {
        return jsonResponse({ success: false, error: 'Invalid season parameter.' }, 400);
      }
      season = parseInt(rawSeason, 10);
    }
    if (rawEpisode !== undefined) {
      if (!/^\d+$/.test(rawEpisode) || parseInt(rawEpisode, 10) < 1) {
        return jsonResponse({ success: false, error: 'Invalid episode parameter.' }, 400);
      }
      episode = parseInt(rawEpisode, 10);
    }

    const expectedAnimeKind: 'movie' | 'tv' = isAnimeMovie ? 'movie' : 'tv';
    let effectiveTmdbId = type === 'anime' ? (/^\d+$/.test(rawTmdbId) ? rawTmdbId : undefined) : id;

    if (type === 'anime' && !effectiveTmdbId) {
      const anilistNum = parseInt(id, 10);
      const cachedMapping = getCachedTmdbMappingForAnime(anilistNum);
      if (cachedMapping?.tmdbId && (!rawFormat || cachedMapping.mediaKind === expectedAnimeKind)) {
        effectiveTmdbId = String(cachedMapping.tmdbId);
      } else if (rawTitle) {
        const resolved = await resolveTmdbIdForAnime({
          anilistId: anilistNum,
          malId: /^\d+$/.test(rawMalId) ? parseInt(rawMalId, 10) : undefined,
          title: rawTitle,
          year: animeYear,
          format: rawFormat || undefined,
        }).catch(() => null);
        if (resolved?.tmdbId) {
          effectiveTmdbId = String(resolved.tmdbId);
        }
      }
    }

    const effectiveEpisode = type === 'movie' || isAnimeMovie ? undefined : episode ?? 1;
    const effectiveSeason = type === 'movie' || isAnimeMovie ? undefined : season ?? 1;

    const streamRequest: StreamRequest = {
      mediaType: type,
      tmdbId: effectiveTmdbId,
      anilistId: type === 'anime' ? parseInt(id, 10) : undefined,
      malId: /^\d+$/.test(rawMalId) ? parseInt(rawMalId, 10) : undefined,
      mediaFormat: rawFormat || undefined,
      title: rawTitle || undefined,
      season: effectiveSeason,
      episode: effectiveEpisode,
      audioType: rawAudioType,
    };

    const cacheKey = `${type}:${rawFormat}:${id}:${effectiveTmdbId || ''}:${effectiveSeason ?? ''}:${effectiveEpisode ?? ''}:${rawAudioType}:${preferredProvider || ''}:${singleMode ? 1 : 0}:${excludeParam}`;
    if (!bypassCache) {
      const cached = streamResponseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return jsonResponse({ ...cached.payload, cached: true });
      }
    }

    let activeList = getActiveProviders().filter((p) => isProviderCompatible(p, type, isAnimeMovie));
    if (excludedProviders.size > 0) {
      activeList = activeList.filter((p) => !excludedProviders.has(p.key.toLowerCase()));
    }
    if (singleMode && preferredProvider && preferredProvider !== 'all') {
      const matched = activeList.filter((p) => p.key.toLowerCase() === preferredProvider);
      if (matched.length > 0) {
        activeList = matched;
      }
    }

    if (
      type === 'anime' &&
      !effectiveTmdbId &&
      activeList.length > 0 &&
      activeList.every((p) => typeof p.resolveStream !== 'function' && p.capabilities?.supportsDirectAnimeIds !== true)
    ) {
      return jsonResponse(
        {
          success: false,
          code: 'ANIME_TMDB_UNMAPPED',
          error: 'Anime title could not be mapped to a verified TMDB movie or TV entry.',
        },
        422
      );
    }

    const directAnimeKeys = new Set(
      activeList.filter((p) => p.capabilities?.supportsDirectAnimeIds === true).map((p) => p.key.toLowerCase())
    );

    const results: Array<{
      key: string;
      label: string;
      priority: number;
      responseTimeMs: number;
      quality?: string;
      url: string;
      type: 'hls' | 'mp4' | 'dash';
      sources: NonNullable<Awaited<ReturnType<VideoProvider['getStream']>>['sources']>;
      subtitles?: Array<{ label: string; url: string; file: string; type: 'vtt' | 'srt'; language?: string }>;
      audioType?: 'sub' | 'dub';
      availableAudio?: Array<'sub' | 'dub'>;
    }> = [];

    const discoveredAudioSet = new Set<'sub' | 'dub'>();
    let failedProviders = 0;

    await Promise.allSettled(
      activeList.map(async (provider) => {
        const startedAt = Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const invokeProvider = async () => {
            if (typeof provider.resolveStream === 'function') {
              return provider.resolveStream(streamRequest);
            }
            if (type === 'anime') {
              if (!effectiveTmdbId) {
                return {
                  success: false,
                  source: provider.key,
                  error: 'Anime title requires TMDB mapping for this provider',
                };
              }
              if (isAnimeMovie) return provider.getStream(effectiveTmdbId, 'movie');
              return provider.getStream(effectiveTmdbId, 'tv', season ?? 1, episode ?? 1);
            }
            return provider.getStream(id, type, season, episode);
          };

          const resStream = await Promise.race([
            invokeProvider(),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error('Provider timeout')), DEFAULT_PROVIDER_TIMEOUT_MS);
            }),
          ]);

          const responseTimeMs = Math.max(0, Date.now() - startedAt);
          const succeeded = Boolean(resStream.success && resStream.url);
          recordProviderLatency(provider.key, responseTimeMs, succeeded, {
            error: succeeded ? undefined : resStream.error || 'No stream returned',
          });

          if (Array.isArray(resStream.availableAudio)) {
            for (const mode of resStream.availableAudio) {
              if (mode === 'sub' || mode === 'dub') discoveredAudioSet.add(mode);
            }
          }

          if (succeeded && resStream.url) {
            const rawSources = Array.isArray(resStream.sources) ? resStream.sources : [];
            const enrichedSources =
              rawSources.length > 0
                ? await enrichSourcesWithRealQuality(rawSources, {
                    probeFn: probeHlsManifestQualityWorker,
                  }).catch(() => rawSources)
                : [];

            let bestQuality: string | undefined;
            let bestScore = -1;
            for (const src of enrichedSources) {
              const concrete = normalizeConcreteQuality(src.quality) || src.quality;
              const score = qualityRankScore(concrete);
              if (concrete && score > bestScore) {
                bestScore = score;
                bestQuality = concrete;
              }
            }

            const normalizedSubtitles = Array.isArray(resStream.subtitles)
              ? resStream.subtitles
                  .filter((sub) => sub && typeof sub.file === 'string' && sub.file.trim().length > 0)
                  .map((sub) => ({
                    label: sub.label || sub.language || 'Subtitles',
                    url: sub.file,
                    file: sub.file,
                    type: sub.type || ('vtt' as const),
                    ...(sub.language ? { language: sub.language } : {}),
                  }))
              : [];

            results.push({
              key: provider.key,
              label: provider.label,
              priority: provider.priority,
              responseTimeMs,
              ...(bestQuality ? { quality: bestQuality } : {}),
              url: enrichedSources[0]?.url || resStream.url,
              type: (enrichedSources[0]?.type as 'hls' | 'mp4' | 'dash') || resStream.type || 'hls',
              sources: enrichedSources,
              ...(normalizedSubtitles.length > 0 ? { subtitles: normalizedSubtitles } : {}),
              ...(resStream.audioType ? { audioType: resStream.audioType } : {}),
              ...(Array.isArray(resStream.availableAudio) && resStream.availableAudio.length > 0
                ? { availableAudio: resStream.availableAudio }
                : {}),
            });
          }
        } catch (err) {
          const responseTimeMs = Math.max(0, Date.now() - startedAt);
          const msg = err instanceof Error ? err.message : 'Upstream failure';
          recordProviderLatency(provider.key, responseTimeMs, false, {
            timedOut: /timeout/i.test(msg),
            error: msg,
          });
          failedProviders++;
        } finally {
          if (timer) clearTimeout(timer);
        }
      })
    );

    const primaryKey =
      preferredProvider && preferredProvider !== 'all'
        ? preferredProvider
        : type === 'anime'
        ? 'solari'
        : 'cinejoy';

    results.sort((a, b) => {
      const aPref = a.key.toLowerCase() === primaryKey ? 0 : 1;
      const bPref = b.key.toLowerCase() === primaryKey ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;

      if (type === 'anime') {
        const aDirect = directAnimeKeys.has(a.key.toLowerCase()) ? 0 : 1;
        const bDirect = directAnimeKeys.has(b.key.toLowerCase()) ? 0 : 1;
        if (aDirect !== bDirect) return aDirect - bDirect;
      }

      if (a.responseTimeMs !== b.responseTimeMs) {
        return a.responseTimeMs - b.responseTimeMs;
      }
      return a.priority - b.priority;
    });

    if (results.length === 0) {
      if (activeList.length > 0 && failedProviders === activeList.length) {
        return jsonResponse(
          { success: false, error: 'Upstream stream providers are temporarily unavailable or timed out.' },
          503
        );
      }
      return jsonResponse({ success: false, error: 'No active server returned a working stream for this title.' }, 404);
    }

    const primary = results[0];
    const availableAudioUnion = Array.from(discoveredAudioSet);
    const responsePayload = {
      success: true,
      source: primary.key,
      primaryServer: primary.label,
      requestedAudio: rawAudioType,
      ...(primary.audioType ? { audioType: primary.audioType } : {}),
      ...(availableAudioUnion.length > 0 ? { availableAudio: availableAudioUnion } : {}),
      ...(primary.quality ? { quality: primary.quality } : {}),
      responseTimeMs: primary.responseTimeMs,
      url: primary.url,
      type: primary.type,
      servers: results,
    };

    if (streamResponseCache.size >= MAX_STREAM_CACHE_ENTRIES) {
      const oldestKey = streamResponseCache.keys().next().value;
      if (oldestKey) streamResponseCache.delete(oldestKey);
    }
    streamResponseCache.set(cacheKey, {
      expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
      payload: responsePayload,
    });

    return jsonResponse(responsePayload);
  }

  return errorResponse('Stream endpoint not found', 404);
}
