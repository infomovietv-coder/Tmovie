import { webcrypto as crypto } from 'node:crypto';
import { ProviderConfig, StreamRequest, StreamResult, Subtitle, VideoProvider } from '../../types';
import {
    ANIME_UA,
    buildAnimeTitles,
    buildTitleSearchQueries,
    fetchAnimeMediaInfo,
    fetchAniZipMappings,
    getCachedValue,
    setCachedValue,
    toB64UrlKey
} from './animeUtils';

const REANIME_BASE = 'https://reanime.to';
const FLIX_BASE = 'https://flixcloud.cc';

const BASE_HEADERS = {
    'User-Agent': ANIME_UA,
    Accept: 'application/json, */*'
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface SolariSeriesMatch {
    animeId: string;
    title: string;
    anilistId: number;
    malId: number | null;
    subbed: number | null;
    dubbed: number | null;
}

async function sha256Hex(value: string): Promise<string> {
    const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
    return Array.from(new Uint8Array(bytes))
        .map((item) => item.toString(16).padStart(2, '0'))
        .join('');
}

function b64ToU8(value: string): Uint8Array {
    return new Uint8Array(Buffer.from(value, 'base64'));
}

function readLeb(bytes: Uint8Array, position: number): [number, number] {
    let value = 0;
    let shift = 0;
    let next: number;
    do {
        next = bytes[position++];
        value |= (next & 127) << shift;
        shift += 7;
    } while (next & 128);
    return [value, position];
}

export function extractPlaylistKeyFromWasm(wasmBytes: Uint8Array): string | null {
    let position = 8;
    while (position < wasmBytes.length) {
        const section = wasmBytes[position++];
        const [size, nextPosition] = readLeb(wasmBytes, position);
        position = nextPosition;
        if (section === 11) {
            const end = position + size;
            let dataPosition = position;
            const [count, countPosition] = readLeb(wasmBytes, dataPosition);
            dataPosition = countPosition;
            for (let i = 0; i < count && dataPosition < end; i++) {
                const [, flagsPosition] = readLeb(wasmBytes, dataPosition);
                dataPosition = flagsPosition;
                if (wasmBytes[dataPosition] !== 65) break;
                dataPosition++;
                const [, offsetPosition] = readLeb(wasmBytes, dataPosition);
                dataPosition = offsetPosition;
                if (wasmBytes[dataPosition] === 11) dataPosition++;
                const [dataLength, lengthPosition] = readLeb(wasmBytes, dataPosition);
                dataPosition = lengthPosition;
                const segment = wasmBytes.slice(dataPosition, dataPosition + dataLength);
                dataPosition += dataLength;
                if (segment.length >= 64) {
                    const out = new Uint8Array(32);
                    for (let j = 0; j < 32; j++) out[j] = segment[j] ^ segment[j + 32];
                    return Buffer.from(out).toString('base64');
                }
            }
        }
        position += size;
    }
    return null;
}

async function deriveFields(seed: string) {
    let first = seed;
    for (let i = 0; i < 3; i++) first = await sha256Hex(first + i);
    let second = first;
    for (let i = 0; i < 3; i++) second = await sha256Hex(second + i);
    return {
        keyField: 'kf_' + first.substring(8, 16),
        ivField: 'ivf_' + first.substring(16, 24),
        containerName: 'cd_' + first.substring(24, 32),
        arrayName: 'ad_' + first.substring(32, 40),
        objectName: 'od_' + first.substring(40, 48),
        tokenField: first.substring(48, 64) + '_' + first.substring(56, 64),
        keyFrag2Field: second.substring(0, 16) + '_' + second.substring(16, 24)
    };
}

function extractSsrObj(html: string): string {
    const match = html.match(/\{type:"data",data:(\{)/);
    if (!match || match.index === undefined) throw new Error('Solari embed payload not found');
    let depth = 0;
    const start = html.indexOf('{', match.index + match[0].length - 1);
    for (let i = start; i < html.length; i++) {
        if (html[i] === '{') depth++;
        else if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
    }
    throw new Error('Solari embed payload incomplete');
}

function parseJsLiteral(source: string): any {
    let index = 0;
    const whitespace = () => {
        while (index < source.length && /\s/.test(source[index])) index++;
    };
    const doubleString = () => {
        let out = '';
        index++;
        while (index < source.length && source[index] !== '"') {
            if (source[index] === '\\') {
                index++;
                const escMap: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' };
                out += escMap[source[index]] ?? source[index];
                index++;
            } else {
                out += source[index++];
            }
        }
        index++;
        return out;
    };
    const singleString = () => {
        let out = '';
        index++;
        while (index < source.length && source[index] !== "'") {
            if (source[index] === '\\') {
                index++;
                const escMap: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\' };
                out += source[index] === "'" ? "'" : escMap[source[index]] ?? source[index];
                index++;
            } else {
                out += source[index++];
            }
        }
        index++;
        return out;
    };
    const key = () => {
        whitespace();
        if (source[index] === '"') return doubleString();
        if (source[index] === "'") return singleString();
        const m = source.slice(index).match(/^[a-zA-Z_$][a-zA-Z0-9_$]*/);
        if (!m) throw new Error(`Invalid literal key at ${index}`);
        index += m[0].length;
        return m[0];
    };
    const object = () => {
        const out: Record<string, any> = {};
        index++;
        whitespace();
        while (index < source.length && source[index] !== '}') {
            if (source[index] === ',') {
                index++;
                whitespace();
                continue;
            }
            const prop = key();
            whitespace();
            index++;
            out[prop] = value();
            whitespace();
        }
        index++;
        return out;
    };
    const array = () => {
        const out: any[] = [];
        index++;
        whitespace();
        while (index < source.length && source[index] !== ']') {
            if (source[index] === ',') {
                index++;
                whitespace();
                continue;
            }
            out.push(value());
            whitespace();
        }
        index++;
        return out;
    };
    const value = (): any => {
        whitespace();
        if (source[index] === '{') return object();
        if (source[index] === '[') return array();
        if (source[index] === '"') return doubleString();
        if (source[index] === "'") return singleString();
        if (source.startsWith('true', index)) { index += 4; return true; }
        if (source.startsWith('false', index)) { index += 5; return false; }
        if (source.startsWith('null', index)) { index += 4; return null; }
        if (source.startsWith('undefined', index)) { index += 9; return null; }
        if (source.startsWith('!0', index)) { index += 2; return true; }
        if (source.startsWith('!1', index)) { index += 2; return false; }
        const m = source.slice(index).match(/^-?[\d.]+([eE][+-]?\d+)?/);
        if (m) {
            index += m[0].length;
            return parseFloat(m[0]);
        }
        throw new Error(`Invalid literal value at ${index}`);
    };
    return value();
}

function parseWasmDecrypt(bytes: Uint8Array) {
    let position = 8;
    while (position < bytes.length) {
        const section = bytes[position++];
        const [size, nextPos] = readLeb(bytes, position);
        position = nextPos;
        if (section === 10) {
            position++;
            const [bodySize, bodyPos] = readLeb(bytes, position);
            position = bodyPos + bodySize;
            break;
        }
        position += size;
    }

    const [functionSize, fnPos] = readLeb(bytes, position);
    position = fnPos;
    const body = bytes.slice(position, position + functionSize);

    const xorEnd = [32, 2, 32, 5, 106, 45, 0, 0, 115, 33, 6];
    let transformStart = -1;
    outer: for (let i = 0; i < body.length - xorEnd.length; i++) {
        for (let j = 0; j < xorEnd.length; j++) {
            if (body[i + j] !== xorEnd[j]) continue outer;
        }
        transformStart = i + xorEnd.length;
        break;
    }
    if (transformStart < 0) throw new Error('Solari transform start missing');

    let transformEnd = -1;
    let step = 36;
    for (let i = transformStart; i < body.length - 4; i++) {
        if (body[i] === 32 && body[i + 1] === 5 && body[i + 2] === 65) {
            const [value, nextIndex] = readLeb(body, i + 3);
            if (body[nextIndex] === 108) {
                transformEnd = i;
                step = value;
                break;
            }
        }
    }
    if (transformEnd < 0) throw new Error('Solari keystream missing');

    const code = body.slice(transformStart, transformEnd);
    const transform = (inputByte: number): number => {
        let local = inputByte & 255;
        const stack: number[] = [];
        let idx = 0;
        while (idx < code.length) {
            const op = code[idx++];
            if (op === 32) {
                const [localIdx, nextIdx] = readLeb(code, idx);
                idx = nextIdx;
                stack.push(localIdx === 6 ? local : 0);
            } else if (op === 33) {
                const [localIdx, nextIdx] = readLeb(code, idx);
                idx = nextIdx;
                const val = stack.pop() ?? 0;
                if (localIdx === 6) local = val & 255;
            } else if (op === 65) {
                const [val, nextIdx] = readLeb(code, idx);
                idx = nextIdx;
                stack.push(val);
            } else if (op === 106) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l + r) & 255);
            } else if (op === 107) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l - r + 256) & 255);
            } else if (op === 113) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l & r) & 255);
            } else if (op === 114) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l | r) & 255);
            } else if (op === 115) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l ^ r) & 255);
            } else if (op === 116) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l << (r & 7)) & 255);
            } else if (op === 118) {
                const r = stack.pop() ?? 0;
                const l = stack.pop() ?? 0;
                stack.push((l >>> (r & 7)) & 255);
            }
        }
        return local;
    };
    return { step, transform };
}

function runDecrypt(
    wasmBytes: Uint8Array,
    fragment: Uint8Array,
    keyFragment: Uint8Array,
    token: Uint8Array,
    seed: number
): Uint8Array {
    const { step, transform } = parseWasmDecrypt(wasmBytes);
    const out = new Uint8Array(fragment.length);
    for (let i = 0; i < fragment.length; i++) {
        const value = fragment[i] ^ keyFragment[i] ^ (token[i] & 255);
        out[i] = transform(value) ^ ((i * step + seed) & 255);
    }
    return out;
}

async function extractSolariEmbed(
    embedHtml: string,
    fetchImpl: typeof fetch
): Promise<{
    url: string;
    playlistKey: string | null;
    subtitles: Array<{ url: string; label?: string; lang?: string; language?: string }>;
}> {
    const data = parseJsLiteral(extractSsrObj(embedHtml));
    const seed = String(data?.obfuscation_seed || '');
    if (!seed) throw new Error('Solari seed missing');

    const fields = await deriveFields(seed);
    const cryptoData = data.obfuscated_crypto_data;
    const container = cryptoData?.[fields.containerName];
    const array = container?.[fields.arrayName];
    const object = array?.[0]?.[fields.objectName];
    if (!object) throw new Error('Solari crypto object missing');

    const fragment = b64ToU8(object[fields.keyField]);
    const iv = b64ToU8(object[fields.ivField]);
    const keyFragment = b64ToU8(data[fields.keyFrag2Field]);
    const token = String(data[fields.tokenField] || '');
    if (!token || !keyFragment.length) throw new Error('Solari token missing');

    const tokenRes = await fetchImpl(`${FLIX_BASE}/api/m3u8/${token}`, {
        headers: { ...BASE_HEADERS, Referer: `${REANIME_BASE}/` },
        signal: AbortSignal.timeout(5000)
    });
    if (!tokenRes.ok) throw new Error(`Solari token HTTP ${tokenRes.status}`);
    const tokenData = await tokenRes.json();

    const videoKey = (await sha256Hex(token + 'vid')).substring(0, 10);
    const tokenKey = (await sha256Hex(token + 'key')).substring(0, 10);
    const videoBytes = b64ToU8(tokenData[videoKey]);
    const tokenBytes = b64ToU8(tokenData[tokenKey]);
    if (!videoBytes.length || !tokenBytes.length) throw new Error('Solari token payload empty');

    const seedNumber = parseInt(seed.substring(0, 8), 16);
    const wasmPayload = b64ToU8(data.w_payload ?? '');
    if (!wasmPayload.length) throw new Error('Solari wasm payload missing');

    const playlistKey = extractPlaylistKeyFromWasm(wasmPayload);
    const wasmOut = runDecrypt(wasmPayload, fragment, keyFragment, tokenBytes, seedNumber);

    const material = await crypto.subtle.importKey('raw', wasmOut, { name: 'PBKDF2' }, false, ['deriveBits']);
    const derived = new Uint8Array(
        await crypto.subtle.deriveBits(
            { name: 'PBKDF2', salt: encoder.encode(seed), iterations: 1000, hash: 'SHA-256' },
            material,
            256
        )
    );
    for (let i = 0; i < 32; i++) derived[i] ^= seed.charCodeAt(i % seed.length);

    const aesKeyBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', derived));
    const aesKey = await crypto.subtle.importKey('raw', aesKeyBytes, { name: 'AES-CBC' }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, aesKey, videoBytes);

    const url = decoder.decode(plain).trim().replace(/\0+$/, '');
    if (!/^https?:\/\//i.test(url)) throw new Error('Solari decrypted URL invalid');

    return {
        url,
        playlistKey,
        subtitles: Array.isArray(data.subtitles) ? data.subtitles : []
    };
}

function extractAnilistIdFromCover(coverImage: any): number | null {
    const urls = [coverImage?.extra_large, coverImage?.large, coverImage?.medium].filter(Boolean);
    for (const url of urls) {
        const m = String(url).match(/anilist\.co\/.*\/bx(\d+)-/);
        if (m) return Number(m[1]);
    }
    return null;
}

function reportsNoEpisodes(candidate: any): boolean {
    const counts = [candidate?.subbed, candidate?.dubbed, candidate?.episodes].filter(Number.isFinite);
    return counts.length > 0 && counts.every((c: number) => c <= 0);
}

export class SolariProvider implements VideoProvider {
    key = 'solari';
    label = 'Solari';
    priority = 13;
    enabled = true;
    timeout = 9500;
    supportedTypes: Array<'movie' | 'tv' | 'anime'> = ['anime'];
    capabilities = {
        movies: false,
        tv: false,
        animeSeries: true,
        animeMovies: true,
        verifiedAudio: true,
        supportsDirectAnimeIds: true
    };
    private fetchImpl: typeof fetch;

    constructor(config?: ProviderConfig & { fetchImpl?: typeof fetch }) {
        if (config?.label !== undefined) this.label = config.label;
        if (config?.priority !== undefined) this.priority = config.priority;
        if (config?.enabled !== undefined) this.enabled = config.enabled;
        if (config?.timeout !== undefined) this.timeout = config.timeout;
        this.fetchImpl = config?.fetchImpl || fetch;
    }

    private async searchCatalog(query: string, genre?: string): Promise<any[]> {
        const params = new URLSearchParams({ q: query, limit: '10' });
        if (genre) params.set('genre', genre);
        const res = await this.fetchImpl(`${REANIME_BASE}/api/v1/search?${params.toString()}`, {
            headers: BASE_HEADERS,
            signal: AbortSignal.timeout(4500)
        });
        if (!res.ok) return [];
        const data = await res.json().catch(() => null);
        return Array.isArray(data?.results) ? data.results : [];
    }

    private async resolveSeries(
        anilistId: number,
        request?: StreamRequest
    ): Promise<SolariSeriesMatch | null> {
        const cacheKey = `solari:match:${anilistId}`;
        if (this.fetchImpl === fetch) {
            const cached = getCachedValue<SolariSeriesMatch>(cacheKey);
            if (cached) return cached;
        }

        const media = await fetchAnimeMediaInfo(anilistId, this.fetchImpl, {
            malId: request?.malId,
            title: request?.title,
            mediaFormat: request?.mediaFormat
        });
        const anizip = await fetchAniZipMappings(anilistId, this.fetchImpl);
        const titles = buildAnimeTitles(media, anizip);
        if (request?.title && !titles.includes(request.title)) {
            titles.unshift(request.title);
        }
        if (titles.length === 0) return null;

        const queries = buildTitleSearchQueries(titles, 12);
        const searchPromises = queries.map((q) => this.searchCatalog(q).catch(() => []));
        if (media?.genres?.includes('Hentai')) {
            searchPromises.push(...queries.map((q) => this.searchCatalog(q, 'Hentai').catch(() => [])));
        }

        const candidates = new Map<string, any>();
        const lists = await Promise.all(searchPromises);
        for (const list of lists) {
            for (const item of list) {
                if (item?.anime_id && !candidates.has(item.anime_id)) {
                    candidates.set(item.anime_id, item);
                }
            }
        }

        // Fast pass via AniList CDN cover image ID match
        for (const [id, r] of candidates) {
            const coverId = extractAnilistIdFromCover(r.cover_image);
            if (coverId && coverId === Number(anilistId) && !reportsNoEpisodes(r)) {
                const match: SolariSeriesMatch = {
                    animeId: id,
                    title: r.title?.english || r.title?.romaji || id,
                    anilistId: Number(anilistId),
                    malId: null,
                    subbed: Number.isFinite(r.subbed) ? r.subbed : null,
                    dubbed: Number.isFinite(r.dubbed) ? r.dubbed : null
                };
                if (this.fetchImpl === fetch) setCachedValue(cacheKey, match);
                return match;
            }
        }

        // Fallback: inspect detail endpoints for exact anilist_id match
        const needsDetail = [...candidates.keys()]
            .filter((id) => extractAnilistIdFromCover(candidates.get(id)?.cover_image) === null)
            .slice(0, 8);

        const details = await Promise.all(
            needsDetail.map(async (id) => {
                try {
                    const res = await this.fetchImpl(`${REANIME_BASE}/api/v1/anime/${id}`, {
                        headers: BASE_HEADERS,
                        signal: AbortSignal.timeout(4500)
                    });
                    if (!res.ok) return { id, detail: null };
                    return { id, detail: await res.json().catch(() => null) };
                } catch {
                    return { id, detail: null };
                }
            })
        );

        for (const { id, detail } of details) {
            if (
                detail?.anilist_id &&
                Number(detail.anilist_id) === Number(anilistId) &&
                !reportsNoEpisodes(candidates.get(id))
            ) {
                const match: SolariSeriesMatch = {
                    animeId: id,
                    title: detail.title?.english || detail.title?.romaji || id,
                    anilistId: Number(anilistId),
                    malId: detail.mal_id || null,
                    subbed: Number.isFinite(detail.subbed) ? detail.subbed : null,
                    dubbed: Number.isFinite(detail.dubbed) ? detail.dubbed : null
                };
                if (this.fetchImpl === fetch) setCachedValue(cacheKey, match);
                return match;
            }
        }

        return null;
    }

    async getStream(
        id: string,
        type: 'movie' | 'tv',
        _season?: number,
        episode?: number
    ): Promise<StreamResult> {
        const anilistId = parseInt(id, 10);
        if (!Number.isInteger(anilistId) || anilistId <= 0) {
            return { success: false, source: this.key, error: 'Solari requires a numeric anime ID' };
        }
        return this.resolveStream({
            mediaType: 'anime',
            anilistId,
            episode: type === 'movie' ? 1 : episode ?? 1,
            mediaFormat: type === 'movie' ? 'MOVIE' : 'TV',
            audioType: 'sub'
        });
    }

    async resolveStream(request: StreamRequest): Promise<StreamResult> {
        const anilistId = request.anilistId;
        if (!anilistId || !Number.isInteger(anilistId) || anilistId <= 0) {
            return { success: false, source: this.key, error: 'Solari requires AniList ID' };
        }

        const audio = request.audioType === 'dub' ? 'dub' : 'sub';
        const ep = Math.max(1, Number(request.episode || 1));

        try {
            const series = await this.resolveSeries(anilistId, request);
            if (!series) {
                return { success: false, source: this.key, error: 'Title not matched on Solari' };
            }

            const [watchRes, flixRes] = await Promise.allSettled([
                this.fetchImpl(`${REANIME_BASE}/api/watch/${series.animeId}/${ep}`, {
                    headers: BASE_HEADERS,
                    signal: AbortSignal.timeout(5000)
                }).then((r) => (r.ok ? r.json() : null)),
                this.fetchImpl(`${REANIME_BASE}/api/flix/${anilistId}/${ep}`, {
                    headers: BASE_HEADERS,
                    signal: AbortSignal.timeout(5000)
                }).then((r) => (r.ok ? r.json() : null))
            ]);

            const watchData = watchRes.status === 'fulfilled' ? watchRes.value : null;
            const flixData = flixRes.status === 'fulfilled' ? flixRes.value : null;

            const links: any[] = Array.isArray(watchData?.episode_links) ? [...watchData.episode_links] : [];
            if (flixData?.success && Array.isArray(flixData.servers)) {
                const seenIds = new Set(links.map((s) => s?.['$id']).filter(Boolean));
                for (const s of flixData.servers) {
                    if (!s?.['$id'] || !seenIds.has(s['$id'])) links.push(s);
                }
            }

            const hasSub = links.some((s) => s && ['sub', 's-sub'].includes(String(s.dataType || '')));
            const hasDub = links.some((s) => s && ['dub', 's-dub'].includes(String(s.dataType || '')));
            const availableAudio: Array<'sub' | 'dub'> = [
                ...(hasSub ? ['sub' as const] : []),
                ...(hasDub ? ['dub' as const] : [])
            ];

            const audioTypes = audio === 'sub' ? ['sub', 's-sub'] : ['dub', 's-dub'];
            const prioOrder: Record<string, number> = { 'HD-2': 0, 'HD-1': 1 };
            const candidates = links
                .filter((s) => s && audioTypes.includes(String(s.dataType || '')))
                .sort((a, b) => (prioOrder[a.serverName] ?? 9) - (prioOrder[b.serverName] ?? 9));

            const seenEmbedKeys = new Set<string>();
            const uniqueCandidates = candidates.filter((s) => {
                const k = `${s.serverName}:${s.dataType}:${s.dataLink}`;
                if (!s.dataLink || seenEmbedKeys.has(k)) return false;
                seenEmbedKeys.add(k);
                return true;
            });

            if (uniqueCandidates.length === 0) {
                return {
                    success: false,
                    source: this.key,
                    ...(availableAudio.length > 0 ? { availableAudio } : {}),
                    error: `No ${audio} stream on Solari for episode ${ep}`
                };
            }

            const extractedList = await Promise.all(
                uniqueCandidates.slice(0, 4).map(async (srv, idx) => {
                    try {
                        const embedRes = await this.fetchImpl(srv.dataLink, {
                            headers: { ...BASE_HEADERS, Referer: `${REANIME_BASE}/` },
                            signal: AbortSignal.timeout(5000)
                        });
                        if (!embedRes.ok) return null;
                        const html = await embedRes.text();
                        const stream = await extractSolariEmbed(html, this.fetchImpl);
                        return { srv, stream, idx };
                    } catch {
                        return null;
                    }
                })
            );

            const sources: NonNullable<StreamResult['sources']> = [];
            const subtitles: Subtitle[] = [];
            const seenUrls = new Set<string>();
            const seenSubs = new Set<string>();
            let nodeCounter = 0;

            for (const entry of extractedList) {
                if (!entry?.stream?.url || seenUrls.has(entry.stream.url)) continue;
                seenUrls.add(entry.stream.url);
                nodeCounter++;

                const nodeName =
                    nodeCounter === 1
                        ? `${this.label} · Prime`
                        : `${this.label} · Mirror${nodeCounter > 2 ? ` ${nodeCounter - 1}` : ''}`;

                const pkParam = entry.stream.playlistKey
                    ? `&pk=${encodeURIComponent(toB64UrlKey(entry.stream.playlistKey))}`
                    : '';
                const proxiedUrl = `/api/proxy?url=${encodeURIComponent(entry.stream.url)}&referer=${encodeURIComponent(`${FLIX_BASE}/`)}&origin=${encodeURIComponent(FLIX_BASE)}${pkParam}`;

                sources.push({
                    name: nodeName,
                    url: proxiedUrl,
                    quality: '1080p Auto',
                    type: 'hls'
                });

                for (const sub of entry.stream.subtitles || []) {
                    const subUrl = String(sub?.url || '').trim();
                    if (!/^https?:\/\//i.test(subUrl) || seenSubs.has(subUrl)) continue;
                    seenSubs.add(subUrl);
                    const subType = subUrl.toLowerCase().includes('.srt') ? 'srt' : 'vtt';
                    subtitles.push({
                        label: String(sub.label || sub.lang || sub.language || 'Subtitle').trim(),
                        file: subUrl,
                        type: subType,
                        language: String(sub.lang || sub.language || 'en').slice(0, 8).toLowerCase()
                    });
                }
            }

            if (sources.length === 0) {
                return { success: false, source: this.key, error: 'Solari failed to extract playable stream' };
            }

            return {
                success: true,
                source: this.key,
                audioType: audio,
                availableAudio: availableAudio.length > 0 ? availableAudio : [audio],
                url: sources[0].url,
                type: 'hls',
                sources,
                ...(subtitles.length > 0 ? { subtitles } : {})
            };
        } catch (err: any) {
            return {
                success: false,
                source: this.key,
                error: err?.message || 'Solari stream resolution failed'
            };
        }
    }
}
