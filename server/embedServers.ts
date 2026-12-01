export interface EmbedServerRow {
  id: string;
  name: string;
  badge: string;
  dot_color: string;
  movie_url_template: string;
  tv_url_template: string;
  is_enabled: number;
  sort_order: number;
  created_at?: number;
  updated_at?: number;
}

export interface PublicEmbedServer {
  id: string;
  name: string;
  type: 'embed';
  badge: string;
  dotColor: string;
  enabled: boolean;
  order: number;
  movieUrlTemplate: string;
  tvUrlTemplate: string;
  isCustom: boolean;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) {
    // Blocks single-label hosts like 'localhost', 'internal', 'redis', and bare IPv6 '::1'
    return true;
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    host === '0.0.0.0'
  ) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172) {
    const second = parseInt(m172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return true;
  }
  return false;
}

export function validateEmbedUrlTemplate(
  rawTemplate: unknown
): { ok: true; value: string; hostname: string } | { ok: false; error: string } {
  const trimmed = typeof rawTemplate === 'string' ? rawTemplate.trim() : '';
  if (!trimmed) {
    return { ok: true, value: '', hostname: '' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'Embed URL template must be 500 characters or fewer.' };
  }

  // Substitute supported placeholders before parsing with URL()
  const sample = trimmed
    .replace(/{id}/g, '550')
    .replace(/{tmdbId}/g, '550')
    .replace(/{tmdb_id}/g, '550')
    .replace(/{season}/g, '1')
    .replace(/{episode}/g, '1');

  try {
    const parsed = new URL(sample);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Embed server URLs must use https://.' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: 'Embed server URLs cannot contain embedded credentials.' };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (isPrivateOrLocalHostname(hostname)) {
      return { ok: false, error: 'Embed server host cannot be localhost or a private network address.' };
    }
    return { ok: true, value: trimmed, hostname };
  } catch {
    return { ok: false, error: 'Embed URL template is not a valid HTTPS URL.' };
  }
}

export function validateDotColor(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  return HEX_COLOR_RE.test(val) ? val : '#38BDF8';
}

export interface ValidatedEmbedServerInput {
  name: string;
  badge: string;
  dotColor: string;
  movieUrlTemplate: string;
  tvUrlTemplate: string;
  isEnabled: number;
  sortOrder: number;
}

export function validateEmbedServerInput(
  body: Record<string, unknown> | null | undefined,
  existing?: EmbedServerRow
): { ok: true; data: ValidatedEmbedServerInput } | { ok: false; error: string } {
  const src = body && typeof body === 'object' ? body : {};

  const rawName = src.name !== undefined ? String(src.name).trim() : existing?.name || '';
  if (rawName.length < 2 || rawName.length > 60) {
    return { ok: false, error: 'Server name must be between 2 and 60 characters.' };
  }

  const rawBadge = src.badge !== undefined ? String(src.badge).trim() : existing?.badge || '1080p';
  const badge = (rawBadge || '1080p').slice(0, 24);

  const dotColor =
    src.dotColor !== undefined || src.dot_color !== undefined
      ? validateDotColor(src.dotColor ?? src.dot_color)
      : existing?.dot_color || '#38BDF8';

  const rawMovie =
    src.movieUrlTemplate !== undefined || src.movie_url_template !== undefined
      ? src.movieUrlTemplate ?? src.movie_url_template
      : existing?.movie_url_template || '';

  const rawTv =
    src.tvUrlTemplate !== undefined || src.tv_url_template !== undefined
      ? src.tvUrlTemplate ?? src.tv_url_template
      : existing?.tv_url_template || '';

  const movieCheck = validateEmbedUrlTemplate(rawMovie);
  if (!movieCheck.ok) {
    return { ok: false, error: `Movie URL: ${movieCheck.error}` };
  }

  const tvCheck = validateEmbedUrlTemplate(rawTv);
  if (!tvCheck.ok) {
    return { ok: false, error: `TV URL: ${tvCheck.error}` };
  }

  if (!movieCheck.value && !tvCheck.value) {
    return { ok: false, error: 'Provide at least a Movie URL template or a TV URL template.' };
  }

  const rawEnabled =
    src.enabled !== undefined
      ? src.enabled
      : src.is_enabled !== undefined
      ? src.is_enabled
      : existing
      ? Boolean(existing.is_enabled)
      : true;
  const isEnabled = rawEnabled === true || rawEnabled === 1 || rawEnabled === '1' || rawEnabled === 'true' ? 1 : 0;

  const rawOrder = src.order ?? src.sort_order ?? existing?.sort_order ?? 10;
  const parsedOrder = Number(rawOrder);
  const sortOrder = Number.isFinite(parsedOrder) ? Math.max(0, Math.min(9999, Math.trunc(parsedOrder))) : 10;

  return {
    ok: true,
    data: {
      name: rawName,
      badge,
      dotColor,
      movieUrlTemplate: movieCheck.value,
      tvUrlTemplate: tvCheck.value,
      isEnabled,
      sortOrder,
    },
  };
}

export function mapEmbedServerRow(row: EmbedServerRow): PublicEmbedServer {
  return {
    id: row.id,
    name: row.name,
    type: 'embed',
    badge: row.badge || '1080p',
    dotColor: row.dot_color || '#38BDF8',
    enabled: Boolean(row.is_enabled),
    order: Number(row.sort_order || 0),
    movieUrlTemplate: row.movie_url_template || '',
    tvUrlTemplate: row.tv_url_template || '',
    isCustom: true,
  };
}
