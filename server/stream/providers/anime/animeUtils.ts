import { USER_AGENT } from '../../utils/helpers';

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const ANILIST_WEB_URL = 'https://anilist.co';
const ARM_API_URL = 'https://arm.haglund.dev/api/v2/ids';
const ANIZIP_API_URL = 'https://api.ani.zip/mappings';

export const ANIME_UA = USER_AGENT;

export interface AnimeMediaInfo {
    id: number;
    idMal: number | null;
    title: {
        english: string | null;
        romaji: string | null;
        native: string | null;
    };
    status: 'RELEASING' | 'FINISHED' | 'NOT_YET_RELEASED' | 'HIATUS';
    format: string | null;
    episodes: number | null;
    seasonYear: number | null;
    startDate: { year?: number | null } | null;
    genres: string[];
    synonyms: string[];
}

export interface AniZipMappings {
    episodes?: Record<string, { episodeNumber?: number; absoluteEpisodeNumber?: number; title?: Record<string, string>; runtime?: number; overview?: string }>;
    episodeCount?: number;
}

const mediaCache = new Map<number, { data: AnimeMediaInfo; expiresAt: number }>();
const mediaInflight = new Map<number, Promise<AnimeMediaInfo | null>>();
const anizipCache = new Map<number, { data: AniZipMappings | null; expiresAt: number }>();
const seriesMatchCache = new Map<string, { data: any; expiresAt: number }>();

const MEDIA_TTL_MS = 30 * 60 * 1000;
const ANIZIP_TTL_MS = 30 * 60 * 1000;
export const SERIES_MATCH_TTL_MS = 6 * 60 * 60 * 1000;

export function getCachedValue<T>(key: string): T | null {
    const entry = seriesMatchCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
        seriesMatchCache.delete(key);
        return null;
    }
    return entry.data as T;
}

export function setCachedValue<T>(key: string, data: T, ttlMs = SERIES_MATCH_TTL_MS): void {
    if (seriesMatchCache.size > 600) {
        const oldest = seriesMatchCache.keys().next().value;
        if (oldest) seriesMatchCache.delete(oldest);
    }
    seriesMatchCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export function clearAnimeProviderCaches(): void {
    mediaCache.clear();
    mediaInflight.clear();
    anizipCache.clear();
    seriesMatchCache.clear();
}

const AL_STATUS_MAP: Record<string, AnimeMediaInfo['status']> = {
    RELEASING: 'RELEASING',
    FINISHED: 'FINISHED',
    NOT_YET_RELEASED: 'NOT_YET_RELEASED',
    CANCELLED: 'FINISHED',
    HIATUS: 'HIATUS'
};

async function fetchMediaFromAniListGraphql(id: number, fetchImpl: typeof fetch): Promise<any | null> {
    const query = `query($id:Int){Media(id:$id,type:ANIME){id idMal title{english romaji native} status format episodes seasonYear startDate{year} genres synonyms}}`;
    const body = JSON.stringify({ query, variables: { id } });

    try {
        const res = await fetchImpl(ANILIST_GRAPHQL_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'User-Agent': ANIME_UA
            },
            body,
            signal: AbortSignal.timeout(5500)
        });
        if (res.ok) {
            const json = await res.json();
            if (json?.data?.Media) return json.data.Media;
        }
    } catch {
        // Fall through to web CSRF fallback
    }

    try {
        const home = await fetchImpl(`${ANILIST_WEB_URL}/`, {
            headers: {
                'User-Agent': ANIME_UA,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            },
            signal: AbortSignal.timeout(4500)
        });
        if (!home.ok) return null;
        const html = await home.text();
        const token = html.match(/window\.al_token\s*=\s*"([^"]+)"/)?.[1];
        const rawCookies =
            typeof (home.headers as any).getSetCookie === 'function'
                ? (home.headers as any).getSetCookie()
                : [home.headers.get('set-cookie')].filter(Boolean);
        const cookie = rawCookies.map((v: string) => String(v).split(';')[0]).join('; ');
        if (!token || !cookie) return null;

        const webRes = await fetchImpl(`${ANILIST_WEB_URL}/graphql`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'User-Agent': ANIME_UA,
                Referer: `${ANILIST_WEB_URL}/home`,
                'x-csrf-token': token,
                schema: 'default',
                Cookie: cookie
            },
            body,
            signal: AbortSignal.timeout(5000)
        });
        if (!webRes.ok) return null;
        const json = await webRes.json();
        return json?.data?.Media ?? null;
    } catch {
        return null;
    }
}

export async function fetchAnimeMediaInfo(
    anilistId: number,
    fetchImpl: typeof fetch = fetch,
    hints?: { malId?: number; title?: string; mediaFormat?: string }
): Promise<AnimeMediaInfo | null> {
    const id = Number(anilistId);
    if (!Number.isInteger(id) || id <= 0) return null;

    const cached = mediaCache.get(id);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
    }

    const existing = mediaInflight.get(id);
    if (existing) return existing;

    const promise = (async (): Promise<AnimeMediaInfo | null> => {
        const [armResult, alResult] = await Promise.all([
            fetchImpl(`${ARM_API_URL}?source=anilist&id=${id}`, {
                headers: { 'User-Agent': ANIME_UA, Accept: 'application/json' },
                signal: AbortSignal.timeout(3500)
            })
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null),
            fetchMediaFromAniListGraphql(id, fetchImpl)
        ]);

        if (alResult) {
            const info: AnimeMediaInfo = {
                id,
                idMal: alResult.idMal ?? armResult?.myanimelist ?? hints?.malId ?? null,
                title: {
                    english: alResult.title?.english ?? hints?.title ?? null,
                    romaji: alResult.title?.romaji ?? null,
                    native: alResult.title?.native ?? null
                },
                status: AL_STATUS_MAP[alResult.status] ?? 'RELEASING',
                format: alResult.format ?? hints?.mediaFormat ?? null,
                episodes: alResult.episodes ?? null,
                seasonYear: alResult.seasonYear ?? null,
                startDate: alResult.startDate ?? null,
                genres: Array.isArray(alResult.genres) ? alResult.genres : [],
                synonyms: Array.isArray(alResult.synonyms) ? alResult.synonyms : []
            };
            mediaCache.set(id, { data: info, expiresAt: Date.now() + MEDIA_TTL_MS });
            return info;
        }

        if (hints?.title) {
            return {
                id,
                idMal: armResult?.myanimelist ?? hints.malId ?? null,
                title: {
                    english: hints.title,
                    romaji: hints.title,
                    native: null
                },
                status: 'FINISHED',
                format: hints.mediaFormat ?? null,
                episodes: null,
                seasonYear: null,
                startDate: null,
                genres: [],
                synonyms: []
            };
        }

        return null;
    })().finally(() => {
        mediaInflight.delete(id);
    });

    mediaInflight.set(id, promise);
    return promise;
}

export async function fetchAniZipMappings(
    anilistId: number,
    fetchImpl: typeof fetch = fetch
): Promise<AniZipMappings | null> {
    const id = Number(anilistId);
    if (!Number.isInteger(id) || id <= 0) return null;

    const cached = anizipCache.get(id);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
    }

    try {
        const res = await fetchImpl(`${ANIZIP_API_URL}?anilist_id=${id}`, {
            headers: { 'User-Agent': ANIME_UA, Accept: 'application/json' },
            signal: AbortSignal.timeout(4000)
        });
        if (!res.ok) return null;
        const data = (await res.json()) as AniZipMappings;
        anizipCache.set(id, { data, expiresAt: Date.now() + ANIZIP_TTL_MS });
        return data;
    } catch {
        return null;
    }
}

export function decodeHtmlEntities(s = ''): string {
    return String(s || '')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
}

export function normAlphaNum(s = ''): string {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function diceCoefficient(a: string, b: string): number {
    const na = normAlphaNum(a);
    const nb = normAlphaNum(b);
    if (na === nb) return na ? 1 : 0;
    if (na.length < 2 || nb.length < 2) return 0;
    const bigrams = new Map<string, number>();
    for (let i = 0; i < na.length - 1; i++) {
        const bg = na.slice(i, i + 2);
        bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
    }
    let hits = 0;
    for (let i = 0; i < nb.length - 1; i++) {
        const bg = nb.slice(i, i + 2);
        const count = bigrams.get(bg) ?? 0;
        if (count > 0) {
            hits++;
            bigrams.set(bg, count - 1);
        }
    }
    return (2 * hits) / (na.length + nb.length - 2);
}

const TITLE_STOP_WORDS = new Set([
    'a', 'an', 'and', 'of', 'the', 'to', 'in', 'on', 'for', 'no', 'wa',
    'season', 'part', 'stage', 'cour', 'chapter', 'chapters', 'episode',
    'episodes', 'movie', 'film', 'tv', 'ova', 'ona', 'special', 'specials',
    'final', 'finale', 'arc'
]);

function titleText(value: unknown): string {
    return String(value ?? '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function titleWords(value: unknown): Set<string> {
    return new Set(
        titleText(value)
            .split(/\s+/)
            .filter((word) => word.length > 1 && !TITLE_STOP_WORDS.has(word) && !/^\d+(?:st|nd|rd|th)?$/.test(word))
    );
}

function markerValues(value: unknown): Map<string, Set<string>> {
    const normalized = titleText(value);
    const text = normalized.replace(/\s+/g, '');
    const markers = new Map<string, Set<string>>();

    for (const marker of ['season', 'part', 'stage', 'cour']) {
        const values = new Set<string>();
        for (const match of text.matchAll(new RegExp(`${marker}(\\d+)`, 'g'))) values.add(match[1]);
        for (const match of text.matchAll(new RegExp(`(\\d+)(?:st|nd|rd|th)${marker}`, 'g'))) values.add(match[1]);
        for (const match of text.matchAll(new RegExp(`((?:\\d+(?:st|nd|rd|th))+?)${marker}`, 'g'))) {
            for (const ord of match[1].matchAll(/(\d+)(?:st|nd|rd|th)/g)) values.add(ord[1]);
        }
        const words: Record<string, string> = {
            one: '1', two: '2', three: '3', four: '4', five: '5',
            six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
            first: '1', second: '2', third: '3', fourth: '4', fifth: '5'
        };
        for (const [word, num] of Object.entries(words)) {
            if (text.includes(`${marker}${word}`) || text.includes(`${word}${marker}`)) values.add(num);
        }
        if (values.size) markers.set(marker, values);
    }

    const finalMarkers = new Set<string>();
    for (const match of text.matchAll(/final(season|chapters?|part|arc)/g)) {
        finalMarkers.add(match[1].startsWith('chapter') ? 'chapters' : match[1]);
    }
    if (finalMarkers.size) markers.set('final', finalMarkers);
    if (/movie|film|gekijouban/.test(text)) markers.set('format', new Set(['movie']));
    const typeMarker = normalized.match(/\b(ova|ona|special)\b/)?.[1];
    if (typeMarker) markers.set('format', new Set([typeMarker]));

    const ending = normalized.split(/\s+/).at(-1) || '';
    const number = ending.match(/^(\d{1,2})(?:st|nd|rd|th)?$/)?.[1] ?? text.match(/([a-z])(\d{1,2})$/)?.[2];
    const romanMap: Record<string, string> = {
        ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10'
    };
    const endingValue = number || romanMap[ending];
    const alreadyMarked =
        endingValue &&
        ['season', 'part', 'stage', 'cour'].some((m) => markers.get(m)?.has(endingValue));
    if (endingValue && !alreadyMarked) markers.set('numbered', new Set([endingValue]));

    for (const match of text.matchAll(/(?:movie|film)(\d+)/g)) {
        if (!markers.has('numbered')) markers.set('numbered', new Set());
        markers.get('numbered')!.add(match[1]);
    }
    return markers;
}

function unicodeDice(a: string, b: string): number {
    const left = titleText(a).replace(/\s+/g, '');
    const right = titleText(b).replace(/\s+/g, '');
    if (left === right) return left ? 1 : 0;
    if (left.length < 2 || right.length < 2) return 0;
    const bigrams = new Map<string, number>();
    for (let i = 0; i < left.length - 1; i++) {
        const pair = left.slice(i, i + 2);
        bigrams.set(pair, (bigrams.get(pair) ?? 0) + 1);
    }
    let hits = 0;
    for (let i = 0; i < right.length - 1; i++) {
        const pair = right.slice(i, i + 2);
        const count = bigrams.get(pair) ?? 0;
        if (count > 0) {
            hits++;
            bigrams.set(pair, count - 1);
        }
    }
    return (2 * hits) / (left.length + right.length - 2);
}

export function titleIdentityScore(titles: string[], candidates: string[]): number {
    const targetTitles = (titles ?? []).filter(Boolean);
    const candidateTitles = (candidates ?? []).filter(Boolean);
    const targetMarkers = new Map<string, Set<string>>();

    for (const title of targetTitles.slice(0, 3)) {
        for (const [marker, values] of markerValues(title)) {
            if (!targetMarkers.has(marker)) targetMarkers.set(marker, new Set());
            for (const v of values) targetMarkers.get(marker)!.add(v);
        }
    }

    let best = 0;
    for (const title of targetTitles) {
        const queryWords = titleWords(title);
        for (const candidate of candidateTitles) {
            const candidateWords = titleWords(candidate);
            const coreTitle = [...queryWords].join(' ') || title;
            const coreCandidate = [...candidateWords].join(' ') || candidate;
            const lexical = unicodeDice(coreTitle, coreCandidate);

            if (!queryWords.size || !candidateWords.size) {
                if (lexical < 0.86) continue;
            }

            const candidateMarkers = markerValues(candidate);
            let markerConflict = false;
            let markerPenalty = 0;

            for (const [marker, queryValues] of targetMarkers) {
                const candidateValues = candidateMarkers.get(marker);
                if (candidateValues && ![...queryValues].some((v) => candidateValues.has(v))) {
                    markerConflict = true;
                    break;
                }
                if (!candidateValues && !(marker === 'season' && candidateMarkers.has('final'))) {
                    markerPenalty += ['season', 'part', 'stage', 'cour'].includes(marker) ? 0.22 : 0.16;
                }
            }
            if (markerConflict) continue;

            for (const marker of candidateMarkers.keys()) {
                if (!targetMarkers.has(marker)) {
                    markerPenalty += ['season', 'part', 'stage', 'cour'].includes(marker) ? 0.18 : 0.12;
                }
            }
            markerPenalty = Math.min(0.48, markerPenalty);

            let shared = 0;
            for (const word of queryWords) if (candidateWords.has(word)) shared++;
            const coverage =
                queryWords.size && candidateWords.size
                    ? Math.min(shared / queryWords.size, shared / candidateWords.size)
                    : lexical;

            if (Math.min(queryWords.size, candidateWords.size) < 3) {
                if (lexical < 0.76) continue;
            } else if (coverage < 0.5) {
                continue;
            }

            best = Math.max(best, Math.max(0, lexical * 0.7 + coverage * 0.3 - markerPenalty));
        }
    }
    return best;
}

export function buildAnimeTitles(media: AnimeMediaInfo | null, anizip?: AniZipMappings | null): string[] {
    const out: string[] = [];
    if (media?.title?.english) out.push(media.title.english);
    if (media?.title?.romaji) out.push(media.title.romaji);
    if (media?.title?.native) out.push(media.title.native);
    if (Array.isArray(media?.synonyms)) {
        for (const s of media.synonyms) {
            if (s && typeof s === 'string') out.push(s);
        }
    }
    const ep1Title = anizip?.episodes?.['1']?.title?.en;
    if (ep1Title && out.length === 0) out.push(ep1Title);
    return [...new Set(out.map((t) => String(t).trim()).filter(Boolean))];
}

function buildShortQueries(title: string): string[] {
    const queries = new Set<string>([title]);
    const words = title.trim().split(/\s+/);
    if (words.length > 4) queries.add(words.slice(0, 4).join(' '));
    if (words.length > 3) queries.add(words.slice(0, 3).join(' '));
    const stripped = title
        .replace(/\bseason\s*\d+\b/gi, '')
        .replace(/\bpart\s*\d+\b/gi, '')
        .replace(/\b\d+(?:st|nd|rd|th)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (stripped && stripped !== title) queries.add(stripped);
    return [...queries].filter((q) => q.length >= 3);
}

export function buildTitleSearchQueries(titles: string[], limit = 16): string[] {
    const queries = new Map<string, string>();
    const add = (value: string) => {
        const query = String(value ?? '').replace(/\s+/g, ' ').trim();
        if (query.length >= 3) queries.set(query.toLowerCase(), query);
    };

    const uniqueTitles = [...new Set(titles.filter(Boolean).map((t) => String(t).trim()).filter(Boolean))].slice(0, 10);
    for (const title of uniqueTitles.slice(0, 6)) add(title);
    for (const title of uniqueTitles.slice(0, 4)) {
        add(String(title).replace(/[^\p{L}\p{N}]+/gu, ' '));
        for (const q of buildShortQueries(title)) add(q);
        const segments = String(title).split(/[:\u2013\u2014|]/).map((p) => p.trim());
        for (const seg of segments) if (seg.length >= 4) add(seg);
        const broad = String(title)
            .replace(/\b(?:season|part|cour|stage|chapter|episode)\s*(?:\d+|one|two|three|four|five|final)?\b/gi, ' ')
            .replace(/\b(?:\d+)(?:st|nd|rd|th)\b/gi, ' ')
            .replace(/\bthe\s+final\s+chapters?\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        add(broad);
    }
    for (const title of uniqueTitles.slice(6)) add(title);
    return [...queries.values()].slice(0, limit);
}

export function expectedEpisodeCount(media: AnimeMediaInfo | null, anizip?: AniZipMappings | null): number | null {
    const mCount = Number(media?.episodes);
    if (Number.isInteger(mCount) && mCount > 0) return mCount;
    const aCount = Number(anizip?.episodeCount);
    if (Number.isInteger(aCount) && aCount > 0) return aCount;
    return null;
}

export function toB64UrlKey(b64Standard: string): string {
    return Buffer.from(b64Standard, 'base64').toString('base64url');
}
