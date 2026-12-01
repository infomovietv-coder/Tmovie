export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export async function fetchJson<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json() as Promise<T>;
}

let runtimeTmdbApiKey = '';

export function setRuntimeTmdbApiKey(key?: string): void {
  const clean = (key || '').trim();
  runtimeTmdbApiKey = clean && !clean.startsWith('MY_') ? clean : '';
}

export function getTmdbApiKey(): string {
  const envKey = typeof process !== 'undefined' && process.env ? (process.env.TMDB_API_KEY || '').trim() : '';
  const key = envKey && !envKey.startsWith('MY_') ? envKey : runtimeTmdbApiKey;
  return key && !key.startsWith('MY_') ? key : '';
}

export async function fetchTmdbJson<T = any>(endpointPath: string, timeoutMs = 4000): Promise<T | null> {
  const apiKey = getTmdbApiKey();
  if (!apiKey) return null;
  const isBearer = apiKey.length > 40 || apiKey.startsWith('eyJ');
  const sep = endpointPath.includes('?') ? '&' : '?';
  const url = isBearer
    ? `https://api.themoviedb.org/3${endpointPath}`
    : `https://api.themoviedb.org/3${endpointPath}${sep}api_key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...(isBearer ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
