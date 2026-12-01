import express from 'express';
import type * as http from 'node:http';
import { StreamRequest, VideoProvider } from './types';
import { USER_AGENT } from './utils/helpers';
import { safeFetchStream, ProxySecurityError } from './utils/safeProxyFetch';
import {
  providers as providerRegistry,
  getActiveProviders,
  getProviderLatencyMs,
  recordProviderLatency,
  recordProviderPlaybackOutcome,
  getProviderHealthRecords,
} from './providers';
import { enrichSourcesWithRealQuality, normalizeConcreteQuality, qualityRankScore } from './utils/qualityProbe';
import { getCachedTmdbMappingForAnime, resolveTmdbIdForAnime } from './animeMapping';
import { registerNodeSafeFetchStream } from './utils/validator';

registerNodeSafeFetchStream(safeFetchStream);

// ============================================================================
// 1. /api/proxy — SSRF-safe Stream & HLS Manifest Proxy
// ============================================================================
const EMBED_ORIGIN = 'https://nextgencloudfabric.com';
const MAX_MANIFEST_SIZE = 5 * 1024 * 1024;
const MAX_SEGMENT_UNWRAP_SIZE = 32 * 1024 * 1024;
const FLIX_IMAGE_XOR_KEY = Uint8Array.from([
  157, 42, 241, 71, 179, 142, 92, 112,
  166, 25, 228, 59, 216, 98, 15, 197,
]);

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

export function decryptXorManifest(bodyText: string, pkB64Url: string): string | null {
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

export function unwrapImageSegment(bodyBuffer: Buffer): { body: Buffer; unwrapped: boolean } {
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

  const out = Buffer.from(bodyBuffer.subarray(offset));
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
        // Keep malformed lines unchanged
      }
    }
  }
  return lines.join('\n');
}

function responseHeader(response: http.IncomingMessage, name: string): string | undefined {
  const value = response.headers[name.toLowerCase()];
  return Array.isArray(value) ? value.join(', ') : value;
}

async function readBoundedBuffer(
  response: http.IncomingMessage,
  maxBytes: number,
  label: string
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) {
      response.destroy();
      throw new Error(`${label} exceeds maximum size`);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function attachRequestAbortSignal(req: express.Request, res: express.Response, timeoutMs?: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  req.on('close', onClose);
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs && timeoutMs > 0) {
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      req.off('close', onClose);
      if (timer) clearTimeout(timer);
    },
  };
}

export const proxyRouter = express.Router();

proxyRouter.options('*', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges');
  res.status(204).end();
});

proxyRouter.all('*', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges');

  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return res.status(405).type('text/plain').send('Method not allowed');
  }

  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  if (!rawUrl) {
    return res.status(400).json({ error: 'Missing url' });
  }

  const queryReferer = typeof req.query.referer === 'string' ? req.query.referer : undefined;
  const queryOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
  const queryPk = safePkParam(typeof req.query.pk === 'string' ? req.query.pk : undefined);
  const forceTs = req.query.ts === '1';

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
    return res.status(400).json({ error: 'Invalid upstream URL' });
  }

  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    'Accept-Encoding': 'identity',
    Referer: referer,
    Origin: origin,
  };

  const range = typeof req.headers.range === 'string' ? req.headers.range : undefined;
  if (range && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(range)) {
    headers.Range = range;
  }

  let extraParams = '';
  if (queryReferer && safeHeaderUrl(queryReferer)) {
    extraParams += `&referer=${encodeURIComponent(referer)}`;
  }
  if (queryOrigin && safeHeaderUrl(queryOrigin, true)) {
    extraParams += `&origin=${encodeURIComponent(origin)}`;
  }
  if (queryPk) {
    extraParams += `&pk=${encodeURIComponent(queryPk)}`;
  }
  if (forceTs) {
    extraParams += '&ts=1';
  }
  if (req.query.va) {
    extraParams += '&va=1';
  }

  const { signal, cleanup } = attachRequestAbortSignal(req, res, 30000);

  try {
    const result = await safeFetchStream(rawUrl, headers, signal, method as 'GET' | 'HEAD');
    const response = result.response;
    const status = response.statusCode || 502;

    if (!response.complete && response.destroyed) {
      cleanup();
      return res.status(502).type('text/plain').send('Upstream connection failed');
    }

    if (status < 200 || status >= 300) {
      response.destroy();
      cleanup();
      return res.status(status).type('text/plain').send('Upstream error');
    }

    const contentRange = responseHeader(response, 'content-range');
    const acceptRanges = responseHeader(response, 'accept-ranges');
    const contentType = (responseHeader(response, 'content-type') || '').toLowerCase();

    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

    if (method === 'HEAD') {
      const type = responseHeader(response, 'content-type');
      const length = responseHeader(response, 'content-length');
      if (type) res.setHeader('Content-Type', type);
      if (length) res.setHeader('Content-Length', length);
      response.destroy();
      cleanup();
      return res.status(status).end();
    }

    const isM3u8 =
      result.finalUrl.toLowerCase().includes('.m3u8') ||
      result.finalUrl.toLowerCase().includes('/api/playlist/') ||
      contentType.includes('mpegurl') ||
      contentType.includes('x-mpegurl');

    if (isM3u8) {
      const buf = await readBoundedBuffer(response, MAX_MANIFEST_SIZE, 'HLS manifest');
      const rawText = buf.toString('utf8');
      const resolvedManifest =
        !rawText.includes('#EXTM3U') && queryPk ? decryptXorManifest(rawText, queryPk) : rawText;

      cleanup();
      if (resolvedManifest && resolvedManifest.includes('#EXTM3U')) {
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-cache');
        return res.status(status).send(rewriteM3u8(resolvedManifest, result.finalUrl, extraParams));
      }
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(status).send(rawText);
    }

    const isImageMaskedSeg =
      Boolean(queryPk) && /\.(?:png|webp)(?:$|[?#])/i.test(result.finalUrl);
    if (isImageMaskedSeg) {
      const rawSeg = await readBoundedBuffer(response, MAX_SEGMENT_UNWRAP_SIZE, 'Segment payload');
      const { body: segOut } = unwrapImageSegment(rawSeg);
      cleanup();
      res.setHeader('Content-Length', String(segOut.length));
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(status).send(segOut);
    }

    const contentLength = responseHeader(response, 'content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    const isTs =
      forceTs ||
      /\.ts(?:$|[?#])/i.test(result.finalUrl) ||
      result.finalUrl.includes('/content/') ||
      result.finalUrl.includes('page-');

    const safeContentType = isTs
      ? 'video/mp2t'
      : !contentType || contentType.includes('text/html')
      ? 'video/mp4'
      : contentType;

    res.status(status);
    res.setHeader('Content-Type', safeContentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');

    res.on('close', () => {
      cleanup();
      if (!response.destroyed) response.destroy();
    });
    response.on('end', cleanup);
    response.on('error', () => {
      cleanup();
      if (!res.headersSent) res.status(502).end();
      else res.end();
    });
    response.pipe(res);
  } catch (error: any) {
    cleanup();
    if (error instanceof ProxySecurityError) {
      return res.status(403).json({ error: 'Upstream destination blocked by security policy' });
    }
    return res.status(502).json({ error: 'Stream temporarily unavailable or offline' });
  }
});

// ============================================================================
// 2. /api/subtitle-proxy — Multi-encoding Ex-Yu + UTF-8 Subtitle Proxy
// ============================================================================
const MAX_SUBTITLE_SIZE = 5 * 1024 * 1024;
const SUB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export const subtitleProxyRouter = express.Router();

subtitleProxyRouter.options('*', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.status(204).end();
});

subtitleProxyRouter.get('*', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
  if (!targetUrl) {
    return res.status(400).type('text/plain').send('Missing url parameter');
  }

  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return res.status(400).type('text/plain').send('Invalid url protocol');
    }
  } catch {
    return res.status(400).type('text/plain').send('Invalid subtitle URL');
  }

  const headers: Record<string, string> = {
    'User-Agent': SUB_USER_AGENT,
    Accept: 'text/vtt,text/plain,*/*',
  };

  const queryReferer = typeof req.query.referer === 'string' ? req.query.referer : undefined;
  if (queryReferer && queryReferer.length <= 2048) {
    try {
      const refParsed = new URL(queryReferer);
      if (['http:', 'https:'].includes(refParsed.protocol) && !refParsed.username && !refParsed.password) {
        headers['Referer'] = refParsed.href;
        headers['Origin'] = refParsed.origin;
      }
    } catch {
      // ignore invalid referer
    }
  } else if (targetUrl.includes('vdrk.site')) {
    headers['Referer'] = 'https://sub.vdrk.site/';
    headers['Origin'] = 'https://sub.vdrk.site';
  } else if (targetUrl.includes('mysubsplay.com')) {
    headers['Referer'] = 'https://megaplay.buzz/';
    headers['Origin'] = 'https://megaplay.buzz';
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
        headers['Referer'] = 'https://cinejoy.pk/';
        headers['Origin'] = 'https://cinejoy.pk';
      } else if (subHost === 'cinesrc.st' || subHost.endsWith('.cinesrc.st')) {
        headers['Referer'] = 'https://cinesrc.st/';
        headers['Origin'] = 'https://cinesrc.st';
      } else if (subHost === 'vidrock.net' || subHost.endsWith('.vidrock.net')) {
        headers['Referer'] = 'https://vidrock.net/';
        headers['Origin'] = 'https://vidrock.net';
      }
    } catch {
      // ignore
    }
  }

  const { signal, cleanup } = attachRequestAbortSignal(req, res, 10000);

  try {
    const { response } = await safeFetchStream(targetUrl, headers, signal, 'GET');
    const status = response.statusCode || 502;
    if (status < 200 || status >= 300) {
      response.destroy();
      cleanup();
      return res.status(status >= 400 && status <= 599 ? status : 502).type('text/plain').send(`Upstream returned ${status}`);
    }

    const buffer = await readBoundedBuffer(response, MAX_SUBTITLE_SIZE, 'Subtitle file');
    cleanup();

    // Multi-encoding detector: Try UTF-8 strictly first, fallback to Windows-1250 (Latin-2) for Ex-Yu diacritics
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

    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(decodedText);
  } catch (err: any) {
    cleanup();
    if (err instanceof ProxySecurityError) {
      return res.status(403).type('text/plain').send('Upstream destination blocked by security policy');
    }
    if (err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('timeout')) {
      return res.status(504).type('text/plain').send('Subtitle upstream timed out');
    }
    return res.status(502).type('text/plain').send(`Subtitle fetch failed: ${err?.message || 'Upstream unavailable'}`);
  }
});

// ============================================================================
// 3. /api/aniskip — AniSkip OP / ED / Recap Timings Proxy
// ============================================================================
export interface AniSkipInterval {
  skipType: 'op' | 'ed' | 'recap' | 'mixed-op' | 'mixed-ed';
  startTime: number;
  endTime: number;
  skipId?: string;
  episodeLength?: number;
}

const ANISKIP_CACHE_TTL_MS = 30 * 60 * 1000;
const ANISKIP_MAX_CACHE_ENTRIES = 300;
const ANISKIP_TIMEOUT_MS = 5000;
const aniskipCache = new Map<string, { expiresAt: number; found: boolean; intervals: AniSkipInterval[] }>();

export const aniSkipRouter = express.Router();

aniSkipRouter.get('/skip-times/:malId/:episode', async (req, res) => {
  const rawMalId = req.params.malId;
  const rawEpisode = req.params.episode;
  if (!/^\d+$/.test(rawMalId) || !/^\d+$/.test(rawEpisode)) {
    return res.status(400).json({ success: false, error: 'Invalid malId or episode parameter.' });
  }
  const malId = parseInt(rawMalId, 10);
  const episode = parseInt(rawEpisode, 10);
  if (malId <= 0 || episode <= 0) {
    return res.status(400).json({ success: false, error: 'malId and episode must be positive integers.' });
  }

  const rawLength = typeof req.query.episodeLength === 'string' ? req.query.episodeLength : '';
  const episodeLength = /^\d+(\.\d+)?$/.test(rawLength) ? rawLength : '0';
  const cacheKey = `${malId}:${episode}`;

  const cached = aniskipCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.json({
      success: true,
      found: cached.found,
      malId,
      episode,
      intervals: cached.intervals,
      cached: true,
    });
  }

  const endpoint = `https://api.aniskip.com/v2/skip-times/${malId}/${episode}?types=op&types=ed&types=recap&types=mixed-op&types=mixed-ed&episodeLength=${episodeLength}`;
  try {
    const upRes = await fetch(endpoint, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TMOVIES/1.0 (+https://tmovies.online)',
      },
      signal: AbortSignal.timeout(ANISKIP_TIMEOUT_MS),
    });

    if (upRes.status === 404) {
      if (aniskipCache.size >= ANISKIP_MAX_CACHE_ENTRIES) {
        const oldest = aniskipCache.keys().next().value;
        if (oldest) aniskipCache.delete(oldest);
      }
      aniskipCache.set(cacheKey, {
        expiresAt: Date.now() + ANISKIP_CACHE_TTL_MS,
        found: false,
        intervals: [],
      });
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.json({ success: true, found: false, malId, episode, intervals: [] });
    }

    if (!upRes.ok) {
      return res.json({
        success: true,
        found: false,
        malId,
        episode,
        intervals: [],
        upstreamStatus: upRes.status,
      });
    }

    const data = (await upRes.json().catch(() => null)) as any;
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    const intervals: AniSkipInterval[] = [];
    for (const item of rawResults) {
      const start = Number(item?.interval?.startTime);
      const end = Number(item?.interval?.endTime);
      const skipType = String(item?.skipType || '');
      if (
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        start >= 0 &&
        end > start &&
        (skipType === 'op' ||
          skipType === 'ed' ||
          skipType === 'recap' ||
          skipType === 'mixed-op' ||
          skipType === 'mixed-ed')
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
    aniskipCache.set(cacheKey, {
      expiresAt: Date.now() + ANISKIP_CACHE_TTL_MS,
      found: intervals.length > 0,
      intervals,
    });
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.json({
      success: true,
      found: intervals.length > 0,
      malId,
      episode,
      intervals,
    });
  } catch {
    return res.json({ success: true, found: false, malId, episode, intervals: [] });
  }
});

// ============================================================================
// 4. /api/stream — Multi-Provider Streaming Orchestrator
// ============================================================================
const DEFAULT_PROVIDER_TIMEOUT_MS = 12000;
const STREAM_CACHE_TTL_MS = 90_000;
const MAX_STREAM_CACHE_ENTRIES = 250;
const OUTCOME_RATE_LIMIT_MAX = 25;
const OUTCOME_RATE_LIMIT_WINDOW_MS = 60_000;

interface CachedStreamResponse {
  expiresAt: number;
  payload: Record<string, any>;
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

export const streamRouter = express.Router();

streamRouter.get('/providers', (req, res) => {
  const mediaTypeFilter = String(req.query.mediaType || '').trim().toLowerCase();
  const formatFilter = String(req.query.format || '').trim().toUpperCase();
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

  return res.json({
    success: true,
    fastest: list[0] || null,
    providers: list,
  });
});

streamRouter.get('/health', (_req, res) => {
  const records = getProviderHealthRecords();
  return res.json({
    success: true,
    updatedAt: new Date().toISOString(),
    providers: records,
  });
});

streamRouter.post('/health/outcome', (req, res) => {
  const clientIp = req.ip || 'anon';
  const now = Date.now();
  const windowCutoff = now - OUTCOME_RATE_LIMIT_WINDOW_MS;
  const hits = (outcomeRateStore.get(clientIp) || []).filter((t) => t > windowCutoff);

  if (hits.length >= OUTCOME_RATE_LIMIT_MAX) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((hits[0] + OUTCOME_RATE_LIMIT_WINDOW_MS - now) / 1000))));
    return res.status(429).json({ success: false, error: 'Too many health outcome reports.' });
  }
  hits.push(now);
  outcomeRateStore.set(clientIp, hits);
  if (outcomeRateStore.size > 1000) {
    const oldest = outcomeRateStore.keys().next().value;
    if (oldest) outcomeRateStore.delete(oldest);
  }

  const body = req.body as {
    provider?: unknown;
    succeeded?: unknown;
    reason?: unknown;
    responseTimeMs?: unknown;
  } | null;

  if (!body || typeof body !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid JSON payload.' });
  }

  const key = String(body.provider || '').trim().toLowerCase();
  const registeredKeys = new Set([
    ...Object.keys(providerRegistry),
    ...getActiveProviders().map((p) => p.key.toLowerCase()),
  ]);

  if (!key || !registeredKeys.has(key)) {
    return res.status(400).json({ success: false, error: 'Unknown or unregistered provider key.' });
  }
  if (typeof body.succeeded !== 'boolean') {
    return res.status(400).json({ success: false, error: 'Field "succeeded" must be a boolean.' });
  }
  if (
    body.responseTimeMs !== undefined &&
    (typeof body.responseTimeMs !== 'number' ||
      !Number.isFinite(body.responseTimeMs) ||
      body.responseTimeMs < 0 ||
      body.responseTimeMs > 60_000)
  ) {
    return res.status(400).json({ success: false, error: 'Field "responseTimeMs" must be between 0 and 60000.' });
  }

  const cleanReason =
    typeof body.reason === 'string'
      ? body.reason.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120)
      : undefined;

  recordProviderPlaybackOutcome(key, body.succeeded, cleanReason);
  return res.json({ success: true, provider: key, recorded: true });
});

streamRouter.get('/:type/:id', async (req, res) => {
  const rawType = req.params.type;
  if (rawType !== 'movie' && rawType !== 'tv' && rawType !== 'anime') {
    return res.status(400).json({ success: false, error: 'Invalid media type. Expected "movie", "tv", or "anime".' });
  }
  const type: 'movie' | 'tv' | 'anime' = rawType;
  const id = req.params.id;
  if (!id || !/^\d+$/.test(id) || parseInt(id, 10) <= 0) {
    return res.status(400).json({ success: false, error: 'Invalid or missing numeric media ID.' });
  }

  const rawSeason = typeof req.query.season === 'string' ? req.query.season : undefined;
  const rawEpisode = typeof req.query.episode === 'string' ? req.query.episode : undefined;
  const rawTmdbId = typeof req.query.tmdbId === 'string' ? req.query.tmdbId.trim() : '';
  const rawMalId = typeof req.query.malId === 'string' ? req.query.malId.trim() : '';
  const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toUpperCase() : '';
  const rawYearNum = parseInt(typeof req.query.year === 'string' ? req.query.year : '', 10);
  const animeYear = Number.isInteger(rawYearNum) && rawYearNum > 1900 ? rawYearNum : undefined;
  const isAnimeMovie = type === 'anime' && (rawFormat === 'MOVIE' || rawFormat === 'ANIME_MOVIE');
  const rawAudioType = req.query.audio === 'dub' ? 'dub' : 'sub';
  const preferredProvider =
    typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() || undefined : undefined;
  const singleMode = req.query.single === '1' || req.query.only === '1';
  const bypassCache = req.query.refresh === '1';
  const excludeParam = typeof req.query.exclude === 'string' ? req.query.exclude.trim().toLowerCase() : '';
  const excludedProviders = new Set(
    excludeParam ? excludeParam.split(',').map((s) => s.trim()).filter(Boolean) : []
  );

  let season: number | undefined;
  let episode: number | undefined;

  if (rawSeason !== undefined) {
    if (!/^\d+$/.test(rawSeason) || parseInt(rawSeason, 10) < 1) {
      return res.status(400).json({ success: false, error: 'Invalid season parameter.' });
    }
    season = parseInt(rawSeason, 10);
  }
  if (rawEpisode !== undefined) {
    if (!/^\d+$/.test(rawEpisode) || parseInt(rawEpisode, 10) < 1) {
      return res.status(400).json({ success: false, error: 'Invalid episode parameter.' });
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
      return res.json({ ...cached.payload, cached: true });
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
    return res.status(422).json({
      success: false,
      code: 'ANIME_TMDB_UNMAPPED',
      error: 'Anime title could not be mapped to a verified TMDB movie or TV entry.',
    });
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
            if (isAnimeMovie) {
              return provider.getStream(effectiveTmdbId, 'movie');
            }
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
            rawSources.length > 0 ? await enrichSourcesWithRealQuality(rawSources).catch(() => rawSources) : [];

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
      } catch (err: any) {
        const responseTimeMs = Math.max(0, Date.now() - startedAt);
        const msg = String(err?.message || 'Upstream failure');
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
      return res.status(503).json({
        success: false,
        error: 'Upstream stream providers are temporarily unavailable or timed out.',
      });
    }
    return res.status(404).json({
      success: false,
      error: 'No active server returned a working stream for this title.',
    });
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

  return res.json(responsePayload);
});
