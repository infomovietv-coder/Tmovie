import crypto from 'node:crypto';
import { ProviderConfig, StreamRequest, StreamResult, Subtitle, VideoProvider } from '../../types';
import {
    ANIME_UA,
    AnimeMediaInfo,
    AniZipMappings,
    buildAnimeTitles,
    buildTitleSearchQueries,
    decodeHtmlEntities,
    fetchAnimeMediaInfo,
    fetchAniZipMappings,
    getCachedValue,
    normAlphaNum,
    setCachedValue,
    titleIdentityScore
} from './animeUtils';

const KNOWN_ORIGINS = [
    'https://anikototv.bz',
    'https://anikototv.to',
    'https://anikoto.cz'
];
const SPOOF_REFERER = 'https://hianimes.re/';
const ORIGIN_TTL_MS = 6 * 60 * 60 * 1000;

let resolvedOrigin = KNOWN_ORIGINS[0];
let resolvedOriginAt = 0;

interface KaizenEpisodeRow {
    number: number;
    ids: string;
    hasSub: boolean;
    hasDub: boolean;
    malId: number | null;
}

interface KaizenShowMatch {
    slug: string;
    title: string;
    malId: number | null;
    episodes: KaizenEpisodeRow[];
}

function getScriptStrings(script: string): string[] {
    const strings: string[] = [];
    let index = 0;
    let previous = '';

    const decodeStr = (val: string) =>
        val.replace(/\\(x[0-9a-f]{2}|u[0-9a-f]{4}|.)/gi, (m, code: string) => {
            if (code.startsWith('x')) return String.fromCharCode(parseInt(code.slice(1), 16));
            if (code.startsWith('u')) return String.fromCharCode(parseInt(code.slice(1), 16));
            const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"' };
            return map[code] ?? m;
        });

    while (index < script.length) {
        const ch = script[index];
        if (ch === '/' && script[index + 1] === '/') {
            const nl = script.indexOf('\n', index + 2);
            if (nl < 0) break;
            index = nl;
            continue;
        }
        if (ch === '/' && script[index + 1] === '*') {
            const end = script.indexOf('*/', index + 2);
            if (end < 0) break;
            index = end + 2;
            continue;
        }
        if (ch === '/' && /[=(:,[!&|?{};]/.test(previous)) {
            index++;
            let inClass = false;
            while (index < script.length) {
                if (script[index] === '\\') { index += 2; continue; }
                if (script[index] === '[') inClass = true;
                if (script[index] === ']') inClass = false;
                if (script[index] === '/' && !inClass) {
                    index++;
                    while (/[a-z]/i.test(script[index] ?? '')) index++;
                    break;
                }
                index++;
            }
            continue;
        }
        if (ch === "'" || ch === '"') {
            const quote = ch;
            let value = '';
            index++;
            while (index < script.length && script[index] !== quote) {
                if (script[index] === '\\' && index + 1 < script.length) value += script[index++];
                value += script[index++];
            }
            strings.push(decodeStr(value));
            index++;
            continue;
        }
        if (ch === '`') {
            index++;
            while (index < script.length && script[index] !== '`') index += script[index] === '\\' ? 2 : 1;
            index++;
            continue;
        }
        if (!/\s/.test(ch)) previous = ch;
        index++;
    }
    return [...new Set(strings)];
}

export function decryptKaizenAesSource(value: string | undefined, script: string): string | null {
    if (!value) return null;
    const encrypted = Buffer.from(value, 'base64url');
    if (!encrypted.length || encrypted.length % 16 !== 0) return null;

    const values = getScriptStrings(script).filter(
        (item) => Buffer.byteLength(item) > 0 && Buffer.byteLength(item) <= 32
    );
    const ivs = values.filter((item) => Buffer.byteLength(item) === 16);

    for (const keyVal of values) {
        const key = Buffer.alloc(32);
        Buffer.from(keyVal).copy(key);
        for (const ivVal of ivs) {
            try {
                const decipher = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(ivVal));
                const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
                const data = JSON.parse(decrypted.toString('utf8'));
                const source = data?.file ?? data?.url ?? data?.sources?.file ?? data?.sources?.[0]?.file;
                if (typeof source === 'string' && /^https?:\/\//i.test(source)) return source;
            } catch {
                // try next candidate
            }
        }
    }
    return null;
}

function getSourceRoutes(script: string): { legacy: string | null; modern: string | null } {
    const routes = getScriptStrings(script)
        .filter((v) => /^stream\/getSources[\w/-]*$/i.test(v))
        .sort((a, b) => a.length - b.length);
    const legacy = routes[0] ?? null;
    const modern = routes.find((r) => r !== legacy && r.startsWith(legacy)) ?? null;
    return { legacy, modern };
}

function parseSearchAnchors(html: string): Array<{ slug: string; name: string; jp: string }> {
    const cards: Array<{ slug: string; name: string; jp: string }> = [];
    const loose: Array<{ slug: string; name: string; jp: string }> = [];

    for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
        const attrs = match[1];
        const href = attrs.match(/href=["']([^"']+)["']/)?.[1] ?? '';
        const slug = href.match(/\/watch\/([^"/?#]+)/)?.[1];
        if (!slug) continue;
        const jp = decodeHtmlEntities(attrs.match(/data-jp=["']([^"']*)["']/)?.[1] ?? '');
        const inner = decodeHtmlEntities(match[2].replace(/<[^>]*>/g, '').trim());
        const name = inner || jp || decodeHtmlEntities(slug.replace(/-/g, ' '));
        const entry = { slug, name, jp };
        if (/\bd-title\b/.test(attrs)) cards.push(entry);
        else loose.push(entry);
    }

    const source = cards.length ? cards : loose;
    const seen = new Set<string>();
    const out: Array<{ slug: string; name: string; jp: string }> = [];
    for (const c of source) {
        if (seen.has(c.slug)) continue;
        if (!cards.length && /^\d+$/.test(c.name)) continue;
        seen.add(c.slug);
        out.push(c);
    }
    return out;
}

function parseEpisodeRows(html: string): KaizenEpisodeRow[] {
    const rows: KaizenEpisodeRow[] = [];
    const re = /<a\s+[^>]*data-id="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
    for (const match of html.matchAll(re)) {
        const tag = match[0];
        const getAttr = (name: string) => tag.match(new RegExp(`data-${name}="([^"]*)"`))?.[1] ?? '';
        const number = Number.parseInt(getAttr('num'), 10);
        if (!Number.isInteger(number)) continue;
        rows.push({
            number,
            ids: getAttr('ids'),
            hasSub: getAttr('sub') === '1',
            hasDub: getAttr('dub') === '1',
            malId: Number.parseInt(getAttr('mal'), 10) || null
        });
    }
    return rows;
}

const MODIFIERS = ['ova', 'movie', 'special', 'specials', 'tales', 'journal', 'part', 'season', 'kanwa', 'spin-off', 'theatre'];

function legacyCandidateScore(
    cand: { slug: string; name: string; jp: string },
    media: AnimeMediaInfo | null
): number {
    let score = 0;
    const candNameNorm = normAlphaNum(cand.name);
    const candJpNorm = normAlphaNum(cand.jp);
    const candSlugNorm = normAlphaNum(cand.slug);
    const normEn = normAlphaNum(media?.title?.english || '');
    const normRom = normAlphaNum(media?.title?.romaji || '');
    if (normEn && candNameNorm === normEn) score += 1000;
    if (normRom && candNameNorm === normRom) score += 900;
    if (normRom && candJpNorm === normRom) score += 800;

    const targetText = `${media?.title?.english || ''} ${media?.title?.romaji || ''} ${(media?.synonyms || []).join(' ')}`.toLowerCase();
    for (const mod of MODIFIERS) {
        const candHasMod = candNameNorm.includes(mod) || candSlugNorm.includes(mod);
        if (candHasMod && !targetText.includes(mod)) score -= 300;
    }
    score -= Math.abs(candNameNorm.length - (normEn || normRom || '').length) * 2;
    return score;
}

export class KaizenProvider implements VideoProvider {
    key = 'kaizen';
    label = 'Kaizen';
    priority = 14;
    enabled = true;
    timeout = 10500;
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

    private async getOrigin(force = false): Promise<string> {
        if (this.fetchImpl !== fetch) return KNOWN_ORIGINS[0];
        if (!force && resolvedOrigin && Date.now() - resolvedOriginAt < ORIGIN_TTL_MS) {
            return resolvedOrigin;
        }
        for (const host of [...new Set([resolvedOrigin, ...KNOWN_ORIGINS])]) {
            try {
                const res = await this.fetchImpl(`${host}/`, {
                    headers: { 'User-Agent': ANIME_UA, Accept: 'text/html,*/*' },
                    redirect: 'follow',
                    signal: AbortSignal.timeout(4000)
                });
                if (!res.ok) continue;
                const origin = new URL(res.url).origin;
                if (/^https?:$/.test(new URL(origin).protocol)) {
                    resolvedOrigin = origin;
                    resolvedOriginAt = Date.now();
                    return resolvedOrigin;
                }
            } catch {
                // try next origin
            }
        }
        return resolvedOrigin;
    }

    private async searchOrigin(query: string): Promise<Array<{ slug: string; name: string; jp: string }>> {
        let origin = await this.getOrigin();
        let res = await this.fetchImpl(`${origin}/filter?keyword=${encodeURIComponent(query)}`, {
            headers: { 'User-Agent': ANIME_UA, Accept: 'text/html,*/*', Referer: `${origin}/` },
            signal: AbortSignal.timeout(4500)
        });
        if (!res.ok && res.status >= 400) {
            origin = await this.getOrigin(true);
            res = await this.fetchImpl(`${origin}/filter?keyword=${encodeURIComponent(query)}`, {
                headers: { 'User-Agent': ANIME_UA, Accept: 'text/html,*/*', Referer: `${origin}/` },
                signal: AbortSignal.timeout(4500)
            });
        }
        if (!res.ok) return [];
        const html = await res.text();
        const candidates = parseSearchAnchors(html);
        const titled = candidates.filter((c) => c.name && !/^\d+$/.test(c.name));
        return titled.length ? titled : candidates;
    }

    private async inspectCandidate(
        origin: string,
        candidate: { slug: string; name: string; jp: string; titleScore: number; legacyScore: number }
    ) {
        try {
            const watchRes = await this.fetchImpl(`${origin}/watch/${candidate.slug}`, {
                headers: { 'User-Agent': ANIME_UA, Accept: 'text/html,*/*', Referer: `${origin}/` },
                signal: AbortSignal.timeout(4500)
            });
            if (!watchRes.ok) return null;
            const watchHtml = await watchRes.text();
            const showId = watchHtml.match(/data-id="(\d+)"/)?.[1];
            if (!showId) return null;

            const listRes = await this.fetchImpl(`${origin}/ajax/episode/list/${showId}`, {
                headers: {
                    'User-Agent': ANIME_UA,
                    Accept: 'application/json,*/*',
                    'X-Requested-With': 'XMLHttpRequest',
                    Referer: `${origin}/watch/${candidate.slug}`
                },
                signal: AbortSignal.timeout(4500)
            });
            if (!listRes.ok) return null;
            const listJson = await listRes.json().catch(() => null);
            const episodes = parseEpisodeRows(listJson?.result || '');
            return episodes.length ? { ...candidate, showId, episodes } : null;
        } catch {
            return null;
        }
    }

    private async resolveShow(
        anilistId: number,
        request?: StreamRequest
    ): Promise<{ origin: string; show: KaizenShowMatch } | null> {
        const origin = await this.getOrigin();
        const cacheKey = `kaizen:match:${anilistId}`;
        if (this.fetchImpl === fetch) {
            const cached = getCachedValue<KaizenShowMatch>(cacheKey);
            if (cached) return { origin, show: cached };
        }

        const media = await fetchAnimeMediaInfo(anilistId, this.fetchImpl, {
            malId: request?.malId,
            title: request?.title,
            mediaFormat: request?.mediaFormat
        });
        const anizip: AniZipMappings | null = await fetchAniZipMappings(anilistId, this.fetchImpl);
        const titles = buildAnimeTitles(media, anizip);
        if (request?.title && !titles.includes(request.title)) {
            titles.unshift(request.title);
        }
        if (titles.length === 0) return null;

        const keywords = buildTitleSearchQueries(titles, 10);
        const allMap = new Map<string, { slug: string; name: string; jp: string }>();
        for (let i = 0; i < keywords.length; i += 4) {
            const batch = await Promise.all(keywords.slice(i, i + 4).map((kw) => this.searchOrigin(kw).catch(() => [])));
            for (const list of batch) {
                for (const cand of list) allMap.set(cand.slug, cand);
            }
            if (allMap.size >= 8) break;
        }

        const ranked = [...allMap.values()]
            .map((cand) => ({
                ...cand,
                titleScore: titleIdentityScore(titles, [cand.name, cand.jp, cand.slug.replace(/-/g, ' ')]),
                legacyScore: legacyCandidateScore(cand, media)
            }))
            .filter((c) => c.titleScore >= 0.28)
            .sort((a, b) => b.titleScore - a.titleScore || b.legacyScore - a.legacyScore)
            .slice(0, 8);

        if (ranked.length === 0) return null;

        const inspected = (
            await Promise.all(ranked.slice(0, 6).map((c) => this.inspectCandidate(origin, c)))
        ).filter((v): v is NonNullable<typeof v> => v !== null);

        if (inspected.length === 0) return null;

        const expectedMal = Number(media?.idMal || request?.malId) || null;
        if (expectedMal) {
            const exact = inspected.filter((cand) => cand.episodes.some((ep) => ep.malId === expectedMal));
            if (exact.length > 0) {
                const chosen = exact[0];
                const show: KaizenShowMatch = {
                    slug: chosen.slug,
                    title: chosen.name,
                    malId: expectedMal,
                    episodes: chosen.episodes.filter((ep) => ep.malId === expectedMal)
                };
                if (this.fetchImpl === fetch) setCachedValue(cacheKey, show);
                return { origin, show };
            }
        }

        const viable = inspected
            .filter((cand) => {
                const hasProviderMal = cand.episodes.some((ep) => ep.malId);
                return cand.titleScore >= 0.72 && (!expectedMal || !hasProviderMal);
            })
            .sort((a, b) => b.titleScore - a.titleScore || b.legacyScore - a.legacyScore);

        const chosen = viable[0];
        const runnerUp = viable[1];
        if (!chosen || (runnerUp && chosen.titleScore - runnerUp.titleScore < 0.08)) {
            return null;
        }

        const show: KaizenShowMatch = {
            slug: chosen.slug,
            title: chosen.name,
            malId: expectedMal,
            episodes: chosen.episodes
        };
        if (this.fetchImpl === fetch) setCachedValue(cacheKey, show);
        return { origin, show };
    }

    private async extractEmbed(embedUrl: string): Promise<{
        origin: string;
        streamUrls: string[];
        tracks: Array<{ file?: string; label?: string; default?: boolean }>;
    } | null> {
        try {
            const pageUrl = new URL(embedUrl);
            const pageRes = await this.fetchImpl(pageUrl.href, {
                headers: { 'User-Agent': ANIME_UA, Accept: 'text/html,*/*', Referer: SPOOF_REFERER },
                signal: AbortSignal.timeout(4500)
            });
            if (!pageRes.ok) return null;
            const pageHtml = await pageRes.text();
            const fileId = pageHtml.match(/data-id=["']([^"']+)["']/i)?.[1];
            if (!fileId) return null;

            const scriptUrls = [...pageHtml.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(
                (m) => new URL(m[1], pageUrl).href
            );
            const scripts = await Promise.all(
                scriptUrls.map(async (u) => {
                    try {
                        const r = await this.fetchImpl(u, {
                            headers: { 'User-Agent': ANIME_UA, Referer: pageUrl.href },
                            signal: AbortSignal.timeout(4000)
                        });
                        return r.ok ? await r.text() : null;
                    } catch {
                        return null;
                    }
                })
            );

            const clientScript = scripts.find((s): s is string => Boolean(s && /getSources/i.test(s) && /AES-CBC/i.test(s)));
            if (!clientScript) return null;

            const { legacy, modern } = getSourceRoutes(clientScript);
            if (!legacy && !modern) return null;

            const sourceHeaders = {
                'User-Agent': ANIME_UA,
                Accept: 'application/json,*/*',
                Referer: pageUrl.href,
                'X-Requested-With': 'XMLHttpRequest'
            };

            const buildEndpoint = (path: string) => {
                const ep = new URL(path, pageUrl.origin);
                ep.searchParams.append('id', fileId);
                ep.searchParams.append('id', fileId);
                return ep.href;
            };

            const [modernData, legacyData] = await Promise.all([
                modern
                    ? this.fetchImpl(buildEndpoint(modern), { headers: sourceHeaders, signal: AbortSignal.timeout(4000) })
                          .then((r) => (r.ok ? r.json() : null))
                          .catch(() => null)
                    : null,
                legacy
                    ? this.fetchImpl(buildEndpoint(legacy), { headers: sourceHeaders, signal: AbortSignal.timeout(4000) })
                          .then((r) => (r.ok ? r.json() : null))
                          .catch(() => null)
                    : null
            ]);

            const modernUrl = modernData?.sources?.file ?? decryptKaizenAesSource(modernData?.enc, clientScript);
            const legacyUrl = legacyData?.sources?.file ?? decryptKaizenAesSource(legacyData?.enc, clientScript);
            const streamUrls = [modernUrl, legacyUrl].filter(
                (u, i, arr): u is string => Boolean(u && /^https?:\/\//i.test(u) && arr.indexOf(u) === i)
            );
            if (streamUrls.length === 0) return null;

            const metadata = modernData ?? legacyData ?? {};
            return {
                origin: pageUrl.origin,
                streamUrls,
                tracks: Array.isArray(metadata.tracks) ? metadata.tracks : []
            };
        } catch {
            return null;
        }
    }

    async getStream(
        id: string,
        type: 'movie' | 'tv',
        _season?: number,
        episode?: number
    ): Promise<StreamResult> {
        const anilistId = parseInt(id, 10);
        if (!Number.isInteger(anilistId) || anilistId <= 0) {
            return { success: false, source: this.key, error: 'Kaizen requires a numeric anime ID' };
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
            return { success: false, source: this.key, error: 'Kaizen requires AniList ID' };
        }

        const audio = request.audioType === 'dub' ? 'dub' : 'sub';
        const ep = Math.max(1, Number(request.episode || 1));

        try {
            const resolved = await this.resolveShow(anilistId, request);
            if (!resolved) {
                return { success: false, source: this.key, error: 'Title not matched on Kaizen' };
            }

            const epMatches = resolved.show.episodes.filter((row) => row.number === ep);
            const targetEp = epMatches.find((row) => (audio === 'sub' ? row.hasSub : row.hasDub));
            const availableAudioSet = new Set<'sub' | 'dub'>();
            if (epMatches.some((row) => row.hasSub)) availableAudioSet.add('sub');
            if (epMatches.some((row) => row.hasDub)) availableAudioSet.add('dub');

            if (!targetEp?.ids) {
                const availableAudio = Array.from(availableAudioSet);
                return {
                    success: false,
                    source: this.key,
                    ...(availableAudio.length > 0 ? { availableAudio } : {}),
                    error: `Kaizen ${audio} episode ${ep} unavailable`
                };
            }

            const serverRes = await this.fetchImpl(
                `${resolved.origin}/ajax/server/list?servers=${encodeURIComponent(targetEp.ids)}`,
                {
                    headers: {
                        'User-Agent': ANIME_UA,
                        Accept: 'application/json,*/*',
                        'X-Requested-With': 'XMLHttpRequest',
                        Referer: `${resolved.origin}/`
                    },
                    signal: AbortSignal.timeout(4500)
                }
            );
            if (!serverRes.ok) {
                return { success: false, source: this.key, error: `Kaizen server list HTTP ${serverRes.status}` };
            }
            const serverJson = await serverRes.json().catch(() => null);
            const serverHtml = String(serverJson?.result || '');

            const serverItems: Array<{ linkId: string; isHardsub: boolean }> = [];
            const typeRe = /<div class="type" data-type="([^"]+)">([\s\S]*?)<\/ul>\s*<\/div>/g;
            let m: RegExpExecArray | null;
            while ((m = typeRe.exec(serverHtml)) !== null) {
                const typeName = m[1];
                if (typeName === 'sub' || typeName === 'hsub') availableAudioSet.add('sub');
                if (typeName === 'dub') availableAudioSet.add('dub');
                if (typeName !== audio && !(audio === 'sub' && typeName === 'hsub')) continue;
                for (const li of m[2].matchAll(/<li\s+([^>]*data-link-id[^>]*)>([\s\S]*?)<\/li>/g)) {
                    const linkId = li[1].match(/data-link-id="([^"]+)"/)?.[1];
                    const name = li[2].replace(/<[^>]+>/g, '').trim().toLowerCase();
                    if (!linkId || name.includes('download') || name.includes('kiwi')) continue;
                    serverItems.push({ linkId, isHardsub: typeName === 'hsub' });
                }
            }

            const availableAudio = Array.from(availableAudioSet);
            if (serverItems.length === 0) {
                return {
                    success: false,
                    source: this.key,
                    ...(availableAudio.length > 0 ? { availableAudio } : {}),
                    error: `No ${audio} nodes returned on Kaizen`
                };
            }

            const settled = await Promise.allSettled(
                serverItems.slice(0, 4).map(async (item) => {
                    const ajaxRes = await this.fetchImpl(
                        `${resolved.origin}/ajax/server?get=${encodeURIComponent(item.linkId)}`,
                        {
                            headers: {
                                'User-Agent': ANIME_UA,
                                Accept: 'application/json,*/*',
                                'X-Requested-With': 'XMLHttpRequest',
                                Referer: `${resolved.origin}/`
                            },
                            signal: AbortSignal.timeout(4000)
                        }
                    );
                    if (!ajaxRes.ok) return null;
                    const ajaxJson = await ajaxRes.json().catch(() => null);
                    const embedUrl = String(ajaxJson?.result?.url || '').trim();
                    if (!/^https?:\/\//i.test(embedUrl)) return null;
                    const details = await this.extractEmbed(embedUrl);
                    if (!details) return null;
                    return { item, embedUrl, details };
                })
            );

            const sources: NonNullable<StreamResult['sources']> = [];
            const subtitles: Subtitle[] = [];
            const seenUrls = new Set<string>();
            const seenSubs = new Set<string>();
            let nodeIdx = 0;

            for (const resItem of settled) {
                if (resItem.status !== 'fulfilled' || !resItem.value) continue;
                const { item, embedUrl, details } = resItem.value;
                const referer = details.origin ? `${details.origin}/` : `${new URL(embedUrl).origin}/`;
                const origin = details.origin || new URL(embedUrl).origin;

                for (const streamUrl of details.streamUrls) {
                    if (seenUrls.has(streamUrl)) continue;
                    seenUrls.add(streamUrl);
                    nodeIdx++;

                    const suffix = item.isHardsub
                        ? `Hardsub${nodeIdx > 1 ? ` ${nodeIdx}` : ''}`
                        : nodeIdx === 1
                        ? 'Prime'
                        : `Mirror${nodeIdx > 2 ? ` ${nodeIdx - 1}` : ''}`;

                    const proxiedUrl = `/api/proxy?url=${encodeURIComponent(streamUrl)}&referer=${encodeURIComponent(referer)}&origin=${encodeURIComponent(origin)}&ts=1`;
                    sources.push({
                        name: `${this.label} · ${suffix}`,
                        url: proxiedUrl,
                        quality: '1080p Auto',
                        type: 'hls'
                    });
                }

                for (const t of details.tracks) {
                    const subUrl = String(t?.file || '').trim();
                    if (!/^https?:\/\//i.test(subUrl) || seenSubs.has(subUrl)) continue;
                    seenSubs.add(subUrl);
                    const label = String(t.label || 'English').trim();
                    const langKey = label.toLowerCase().split(/\s+/)[0] || 'en';
                    const langMap: Record<string, string> = {
                        english: 'en', japanese: 'ja', french: 'fr', german: 'de',
                        spanish: 'es', portuguese: 'pt', italian: 'it', serbian: 'sr'
                    };
                    subtitles.push({
                        label,
                        file: `/api/subtitle-proxy?url=${encodeURIComponent(subUrl)}&referer=${encodeURIComponent(referer)}`,
                        type: subUrl.toLowerCase().includes('.srt') ? 'srt' : 'vtt',
                        language: langMap[langKey] || langKey.slice(0, 2) || 'en'
                    });
                }
            }

            if (sources.length === 0) {
                return { success: false, source: this.key, error: 'Kaizen found no playable streams' };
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
                error: err?.message || 'Kaizen stream resolution failed'
            };
        }
    }
}
