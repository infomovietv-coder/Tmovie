import { safeFetchStream } from './safeProxyFetch';
import {
    decodeProbeManifestText,
    enrichSourcesWithRealQuality as enrichCore,
    normalizeConcreteQuality,
    parseM3u8ResolutionLabel,
    qualityRankScore,
    type StreamSourceItem,
    unwrapSourceRequest,
} from './qualityProbeCore';

export { normalizeConcreteQuality, parseM3u8ResolutionLabel, qualityRankScore, type StreamSourceItem };

export async function probeHlsManifestQuality(sourceUrl: string, timeoutMs = 1100): Promise<string | null> {
    const reqInfo = unwrapSourceRequest(sourceUrl);
    if (!reqInfo) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await safeFetchStream(reqInfo.targetUrl, reqInfo.headers, controller.signal, 'GET');
        const upstream = res.response;
        const status = upstream.statusCode || 502;
        if (status < 200 || status >= 300) {
            upstream.destroy();
            return null;
        }

        const chunks: Buffer[] = [];
        let bytes = 0;
        const MAX_PROBE_BYTES = 32 * 1024;
        for await (const chunk of upstream) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bytes += buf.length;
            chunks.push(buf);
            if (bytes >= MAX_PROBE_BYTES) {
                upstream.destroy();
                break;
            }
        }
        const text = decodeProbeManifestText(Buffer.concat(chunks).toString('utf8'), reqInfo.pk);
        return parseM3u8ResolutionLabel(text);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function enrichSourcesWithRealQuality(
    sources: StreamSourceItem[],
    options: { maxProbe?: number; timeoutMs?: number; probeFn?: (url: string, timeoutMs: number) => Promise<string | null> } = {}
): Promise<StreamSourceItem[]> {
    return enrichCore(sources, {
        ...options,
        probeFn: options.probeFn || probeHlsManifestQuality,
    });
}
