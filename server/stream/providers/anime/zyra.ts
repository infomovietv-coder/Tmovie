import { ProviderConfig, StreamRequest, StreamResult, VideoProvider } from '../../types';
import {
    ANIME_UA,
    AnimeMediaInfo,
    AniZipMappings,
    buildAnimeTitles,
    buildTitleSearchQueries,
    expectedEpisodeCount,
    fetchAnimeMediaInfo,
    fetchAniZipMappings,
    getCachedValue,
    setCachedValue,
    titleIdentityScore
} from './animeUtils';

const KAA_BASE = 'https://kaa.lt';
const HLS_MANIFEST_BASE = 'https://hls.krussdomi.com/manifest';
const KAA_REFERER = 'https://krussdomi.com/';
const KAA_ORIGIN = 'https://krussdomi.com';

const JSON_HEADERS = {
    'User-Agent': ANIME_UA,
    Accept: 'application/json'
};

interface ZyraSeriesMatch {
    slug: string;
    title: string;
    locales: string[];
    score: number;
}

interface ZyraEpisodeItem {
    number: number;
    fullSlug: string;
    title?: string;
}

function buildSearchTerms(titles: string[]): string[] {
    const queries = new Set<string>();
    for (const title of titles.slice(0, 4)) {
        if (/[\u3000-\u9fff\u4e00-\u9faf]/.test(title)) continue;
        const clean = title.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!clean || clean.length < 3) continue;
        const words = clean.split(' ').filter(Boolean);
        if (words.length <= 3) {
            queries.add(clean);
        } else {
            queries.add(words.slice(0, 2).join(' '));
            queries.add(words.slice(0, 3).join(' '));
        }
    }
    return [...queries];
}

function scoreCandidate(
    candidate: any,
    titles: string[],
    seasonYear?: number | null,
    anilistFormat?: string | null
): number {
    const base = titleIdentityScore(titles, [
        candidate?.title_en || '',
        candidate?.title || '',
        candidate?.slug || ''
    ]);

    let yearMult = 1.0;
    const kaaYear = Number(candidate?.year);
    if (seasonYear && kaaYear) {
        const diff = Math.abs(Number(seasonYear) - kaaYear);
        if (diff === 0) yearMult = 1.2;
        else if (diff === 1) yearMult = 0.8;
        else yearMult = 0.5;
    }

    let typeMult = 1.0;
    const af = String(anilistFormat || '').toUpperCase();
    const kType = String(candidate?.type || '').toLowerCase();
    if (af === 'MOVIE' && kType !== 'movie') typeMult = 0.25;
    else if (af !== 'MOVIE' && kType === 'movie') typeMult = 0.25;
    else if ((af === 'OVA' || af === 'ONA' || af === 'SPECIAL') && kType === 'tv') typeMult = 0.5;
    else if (af === 'TV' && (kType === 'ova' || kType === 'special')) typeMult = 0.5;

    return Math.min(1, base * yearMult) * typeMult;
}

function titleOrdinal(value?: string | null): number {
    const m = String(value || '')
        .toLowerCase()
        .match(/\b(?:part|special|chapter)\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
    if (!m) return 0;
    const words: Record<string, number> = {
        one: 1, two: 2, three: 3, four: 4, five: 5,
        six: 6, seven: 7, eight: 8, nine: 9, ten: 10
    };
    return Number(m[1]) || words[m[1]] || 0;
}

function alignEpisodes(episodes: ZyraEpisodeItem[], media: AnimeMediaInfo | null, expected: number | null): ZyraEpisodeItem[] {
    if (!expected || episodes.length <= expected) return episodes;
    const titles = [media?.title?.english, media?.title?.romaji, media?.title?.native].filter(Boolean);
    const targetOrd = Math.max(0, ...titles.map((t) => titleOrdinal(t)));
    if (targetOrd < 2) return episodes;
    const start = episodes.findIndex((ep) => titleOrdinal(ep.title) === targetOrd);
    if (start < 0 || episodes.length - start < expected) return episodes;
    return episodes.slice(start, start + expected).map((ep, idx) => ({
        ...ep,
        number: idx + 1
    }));
}

export class ZyraProvider implements VideoProvider {
    key = 'zyra';
    label = 'Zyra';
    priority = 15;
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

    private async searchCatalog(query: string): Promise<any[]> {
        const res = await this.fetchImpl(`${KAA_BASE}/api/fsearch`, {
            method: 'POST',
            headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
            body: JSON.stringify({ page: 1, query }),
            signal: AbortSignal.timeout(4500)
        });
        if (!res.ok) return [];
        const data = await res.json().catch(() => null);
        return Array.isArray(data?.result) ? data.result : [];
    }

    private async fetchShowInfo(slug: string): Promise<any | null> {
        const res = await this.fetchImpl(`${KAA_BASE}/api/show/${slug}`, {
            headers: JSON_HEADERS,
            signal: AbortSignal.timeout(4500)
        });
        if (!res.ok) return null;
        return res.json().catch(() => null);
    }

    private async fetchEpisodePage(slug: string, ep: number): Promise<any | null> {
        const res = await this.fetchImpl(`${KAA_BASE}/api/show/${slug}/episodes?ep=${ep}&lang=ja-JP`, {
            headers: JSON_HEADERS,
            signal: AbortSignal.timeout(4500)
        });
        if (!res.ok) return null;
        return res.json().catch(() => null);
    }

    private async fetchEpisodeMap(slug: string, showInfo: any): Promise<ZyraEpisodeItem[]> {
        if (String(showInfo?.type || '').toLowerCase() === 'movie') {
            const m = String(showInfo?.watch_uri || '').match(/\/(ep-(\d+)-([a-f0-9]+))$/i);
            return m ? [{ number: 1, fullSlug: m[1] }] : [];
        }

        const first = await this.fetchEpisodePage(slug, 1);
        const pages = Array.isArray(first?.pages) ? first.pages : [];
        const all: any[] = Array.isArray(first?.result) ? [...first.result] : [];

        if (pages.length > 1) {
            const rest = await Promise.all(
                pages.slice(1).map(async (pg: any) => {
                    const startEp = pg?.eps?.[0];
                    if (!startEp) return [];
                    const d = await this.fetchEpisodePage(slug, startEp).catch(() => null);
                    return Array.isArray(d?.result) ? d.result : [];
                })
            );
            for (const batch of rest) all.push(...batch);
        }

        return all.map((e) => ({
            number: Number(e.episode_number),
            fullSlug: `ep-${e.episode_number}-${e.slug}`,
            title: e.title
        }));
    }

    private async resolveSeries(
        anilistId: number,
        request?: StreamRequest
    ): Promise<{ media: AnimeMediaInfo | null; anizip: AniZipMappings | null; match: ZyraSeriesMatch } | null> {
        const media = await fetchAnimeMediaInfo(anilistId, this.fetchImpl, {
            malId: request?.malId,
            title: request?.title,
            mediaFormat: request?.mediaFormat
        });
        const anizip = await fetchAniZipMappings(anilistId, this.fetchImpl);

        const cacheKey = `zyra:match:${anilistId}`;
        if (this.fetchImpl === fetch) {
            const cached = getCachedValue<ZyraSeriesMatch>(cacheKey);
            if (cached) return { media, anizip, match: cached };
        }

        const titles = buildAnimeTitles(media, anizip);
        if (request?.title && !titles.includes(request.title)) titles.unshift(request.title);
        const queries = [...new Set([...buildSearchTerms(titles), ...buildTitleSearchQueries(titles, 10)])].slice(0, 14);
        if (queries.length === 0) return null;

        const allCandidates = new Map<string, any>();
        await Promise.all(
            queries.map(async (q) => {
                const list = await this.searchCatalog(q).catch(() => []);
                for (const cand of list) {
                    if (cand?.slug && !allCandidates.has(cand.slug)) allCandidates.set(cand.slug, cand);
                }
            })
        );

        const scored: ZyraSeriesMatch[] = [];
        for (const cand of allCandidates.values()) {
            const score = scoreCandidate(cand, titles, media?.seasonYear, media?.format || request?.mediaFormat);
            if (score >= 0.5) {
                scored.push({
                    slug: cand.slug,
                    title: cand.title_en || cand.title || cand.slug,
                    locales: Array.isArray(cand.locales) ? cand.locales : [],
                    score
                });
            }
        }
        scored.sort((a, b) => b.score - a.score);
        const best = scored[0];
        if (!best || best.score < 0.6) return null;

        if (this.fetchImpl === fetch) setCachedValue(cacheKey, best);
        return { media, anizip, match: best };
    }

    private async verifyPlayableManifest(masterUrl: string): Promise<boolean> {
        try {
            const res = await this.fetchImpl(masterUrl, {
                headers: {
                    'User-Agent': ANIME_UA,
                    Referer: KAA_REFERER,
                    Origin: KAA_ORIGIN,
                    Accept: '*/*'
                },
                signal: AbortSignal.timeout(3500)
            });
            if (!res.ok) return false;
            const text = await res.text();
            return text.includes('#EXTM3U');
        } catch {
            return false;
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
            return { success: false, source: this.key, error: 'Zyra requires a numeric anime ID' };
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
            return { success: false, source: this.key, error: 'Zyra requires AniList ID' };
        }

        const audio = request.audioType === 'dub' ? 'dub' : 'sub';
        const epNum = Math.max(1, Number(request.episode || 1));

        try {
            const resolved = await this.resolveSeries(anilistId, request);
            if (!resolved) {
                return { success: false, source: this.key, error: 'Title not matched on Zyra' };
            }

            const showInfo = await this.fetchShowInfo(resolved.match.slug);
            const locales = Array.isArray(showInfo?.locales) ? showInfo.locales : resolved.match.locales;
            const hasSub = locales.length === 0 || locales.includes('ja-JP');
            const hasDub = locales.includes('en-US');
            const availableAudio: Array<'sub' | 'dub'> = [
                ...(hasSub ? ['sub' as const] : []),
                ...(hasDub ? ['dub' as const] : [])
            ];

            if (audio === 'dub' && !hasDub) {
                return {
                    success: false,
                    source: this.key,
                    ...(availableAudio.length > 0 ? { availableAudio } : {}),
                    error: 'English dub unavailable on Zyra'
                };
            }

            const epMap = alignEpisodes(
                await this.fetchEpisodeMap(resolved.match.slug, showInfo),
                resolved.media,
                expectedEpisodeCount(resolved.media, resolved.anizip)
            );
            const targetEp = epMap.find((e) => e.number === epNum);
            if (!targetEp) {
                return { success: false, source: this.key, error: `Episode ${epNum} unavailable on Zyra` };
            }

            const srvRes = await this.fetchImpl(`${KAA_BASE}/api/show/${resolved.match.slug}/episode/${targetEp.fullSlug}`, {
                headers: JSON_HEADERS,
                signal: AbortSignal.timeout(4500)
            });
            if (!srvRes.ok) {
                return { success: false, source: this.key, error: `Zyra episode lookup HTTP ${srvRes.status}` };
            }
            const srvJson = await srvRes.json().catch(() => null);
            const servers = Array.isArray(srvJson?.servers) ? srvJson.servers : [];

            const rawUrls: string[] = [];
            for (const s of servers) {
                const m = String(s?.src || '').match(/[?&]id=([^&]+)/);
                if (m?.[1]) {
                    const manifestUrl = `${HLS_MANIFEST_BASE}/${m[1]}/master.m3u8`;
                    if (!rawUrls.includes(manifestUrl)) rawUrls.push(manifestUrl);
                }
            }
            if (rawUrls.length === 0) {
                return { success: false, source: this.key, error: 'No streams returned on Zyra' };
            }

            // Probe manifests in parallel to drop dead 502 mirrors cleanly
            const verified = await Promise.all(
                rawUrls.map(async (url) => ({
                    url,
                    ok: await this.verifyPlayableManifest(url)
                }))
            );
            const workingUrls = verified.filter((v) => v.ok).map((v) => v.url);
            if (workingUrls.length === 0) {
                return { success: false, source: this.key, error: 'Zyra mirrors offline or unreachable' };
            }

            const sources: NonNullable<StreamResult['sources']> = workingUrls.map((rawUrl, idx) => ({
                name: idx === 0 ? `${this.label} · Prime` : `${this.label} · Mirror${idx > 1 ? ` ${idx}` : ''}`,
                url: `/api/proxy?url=${encodeURIComponent(rawUrl)}&referer=${encodeURIComponent(KAA_REFERER)}&origin=${encodeURIComponent(KAA_ORIGIN)}&ts=1`,
                quality: '1080p Auto',
                type: 'hls'
            }));

            return {
                success: true,
                source: this.key,
                audioType: audio,
                availableAudio: availableAudio.length > 0 ? availableAudio : [audio],
                url: sources[0].url,
                type: 'hls',
                sources
            };
        } catch (err: any) {
            return {
                success: false,
                source: this.key,
                error: err?.message || 'Zyra stream resolution failed'
            };
        }
    }
}
