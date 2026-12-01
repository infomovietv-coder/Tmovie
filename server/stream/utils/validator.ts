import { USER_AGENT } from './helpers';

export type NodeSafeFetchResult = {
    response: {
        statusCode?: number;
        headers: Record<string, string | string[] | undefined>;
        destroy: () => void;
    };
};

export type NodeSafeFetchFn = (
    rawUrl: string,
    headers: Record<string, string>,
    signal: AbortSignal,
    method?: 'GET' | 'HEAD'
) => Promise<NodeSafeFetchResult>;

let nodeSafeFetchImpl: NodeSafeFetchFn | null = null;

export function registerNodeSafeFetchStream(fn: NodeSafeFetchFn): void {
    nodeSafeFetchImpl = fn;
}

function isPrivateOrLocalLiteral(host: string): boolean {
    const clean = host.toLowerCase().replace(/^\[|\]$/g, '');
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) {
        const octets = clean.split('.').map((n) => parseInt(n, 10));
        if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
        const [a, b, c] = octets;
        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;
        if (a === 169 && b === 254) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
        if (a === 192 && b === 88 && c === 99) return true;
        if (a === 192 && b === 168) return true;
        if (a === 198 && (b === 18 || b === 19)) return true;
        if ((a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return true;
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

function isAllowedUpstreamUrl(raw: string): URL | null {
    let parsed: URL;
    try {
        parsed = new URL(raw);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const expectedPort = parsed.protocol === 'https:' ? '443' : '80';
    const effectivePort = parsed.port || expectedPort;
    if (effectivePort !== expectedPort) return null;

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
    const blockedSuffixes = ['.localhost', '.local', '.internal', '.home.arpa', '.test', '.invalid', '.example', '.lan', '.home'];
    if (
        !hostname ||
        !hostname.includes('.') ||
        hostname === 'localhost' ||
        blockedSuffixes.some((s) => hostname.endsWith(s)) ||
        isPrivateOrLocalLiteral(hostname)
    ) {
        return null;
    }
    return parsed;
}

async function fetchWithSafeRedirects(
    fetchFn: typeof fetch,
    rawUrl: string,
    headers: Record<string, string>,
    signal: AbortSignal
): Promise<Response> {
    let current = isAllowedUpstreamUrl(rawUrl);
    if (!current) throw new Error('Blocked upstream URL');
    const redirectStatuses = new Set([301, 302, 303, 307, 308]);
    for (let hop = 0; hop <= 5; hop++) {
        const res = await fetchFn(current.toString(), {
            method: 'GET',
            headers,
            redirect: 'manual',
            signal,
        });
        if (redirectStatuses.has(res.status)) {
            const loc = res.headers.get('location');
            res.body?.cancel?.().catch(() => {});
            if (!loc) return res;
            if (hop >= 5) throw new Error('Too many redirects');
            const next = new URL(loc, current);
            if (current.protocol === 'https:' && next.protocol !== 'https:') {
                throw new Error('Blocked HTTPS downgrade');
            }
            const validated = isAllowedUpstreamUrl(next.toString());
            if (!validated) throw new Error('Blocked redirect URL');
            current = validated;
            continue;
        }
        return res;
    }
    throw new Error('Too many redirects');
}

export async function validateSourceUrl(
    url: string,
    headers: Record<string, string> = {},
    fetchImpl?: typeof fetch
): Promise<boolean> {
    if (!url || typeof url !== 'string' || url.trim() === '') return false;

    const parsed = isAllowedUpstreamUrl(url);
    if (!parsed) return false;

    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('error') && !lowerUrl.includes('m3u8')) return false;

    const requestHeaders: Record<string, string> = {
        ...headers,
        'User-Agent': headers['User-Agent'] || USER_AGENT,
        'Range': 'bytes=0-1024'
    };

    if (fetchImpl || !nodeSafeFetchImpl) {
        const activeFetch = fetchImpl || fetch;
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 3500);
            let res = await fetchWithSafeRedirects(activeFetch, url, requestHeaders, controller.signal);
            clearTimeout(timeout);

            if ((res.status === 503 || res.status === 416) && requestHeaders['Range']) {
                res.body?.cancel?.().catch(() => {});
                const retryController = new AbortController();
                const retryTimeout = setTimeout(() => retryController.abort(), 2500);
                const retryHeaders = { ...requestHeaders };
                delete retryHeaders['Range'];
                try {
                    res = await fetchWithSafeRedirects(activeFetch, url, retryHeaders, retryController.signal);
                } catch {}
                clearTimeout(retryTimeout);
            }

            const ok = res.ok || res.status === 206 || res.status === 302;
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            res.body?.cancel?.().catch(() => {});
            if (!ok) return false;
            if (ct.includes('text/html')) return false;
            return true;
        } catch {
            return false;
        }
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        let result = await nodeSafeFetchImpl(url, requestHeaders, controller.signal, 'GET');
        clearTimeout(timeout);

        let status = result.response.statusCode || 502;
        if ((status === 503 || status === 416) && requestHeaders['Range']) {
            result.response.destroy();
            const retryController = new AbortController();
            const retryTimeout = setTimeout(() => retryController.abort(), 2500);
            const retryHeaders = { ...requestHeaders };
            delete retryHeaders['Range'];
            try {
                result = await nodeSafeFetchImpl(url, retryHeaders, retryController.signal, 'GET');
                status = result.response.statusCode || 502;
            } finally {
                clearTimeout(retryTimeout);
            }
        }

        const ct = String(result.response.headers['content-type'] || '').toLowerCase();
        result.response.destroy();

        if ((status < 200 || status >= 300) && status !== 302) return false;
        if (ct.includes('text/html')) return false;
        return true;
    } catch {
        return false;
    }
}
