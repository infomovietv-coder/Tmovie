import type {
  ActiveSkipSegment,
  AdjacentEpisodeResult,
  EpisodeNavTarget,
  EpisodeSkipTimings,
  NormalizedAudioTrack,
  ParsedCue,
  QualityInfo,
  SubtitleTrack,
} from '../types/stream';

// ============================================================================
// Subtitle Language Normalization & Parsing
// ============================================================================

const LANGUAGE_MAP: Record<string, { code: string; label: string }> = {
  sr: { code: 'sr', label: 'Serbian' },
  srp: { code: 'sr', label: 'Serbian' },
  scc: { code: 'sr', label: 'Serbian' },
  serbian: { code: 'sr', label: 'Serbian' },
  srpski: { code: 'sr', label: 'Serbian' },
  'sr-latn': { code: 'sr', label: 'Serbian (Latin)' },
  'sr-cyrl': { code: 'sr', label: 'Serbian (Cyrillic)' },
  hr: { code: 'hr', label: 'Croatian' },
  hrv: { code: 'hr', label: 'Croatian' },
  scr: { code: 'hr', label: 'Croatian' },
  croatian: { code: 'hr', label: 'Croatian' },
  hrvatski: { code: 'hr', label: 'Croatian' },
  bs: { code: 'bs', label: 'Bosnian' },
  bos: { code: 'bs', label: 'Bosnian' },
  bosnian: { code: 'bs', label: 'Bosnian' },
  bosanski: { code: 'bs', label: 'Bosnian' },
  hbs: { code: 'sr', label: 'Serbo-Croatian' },
  sh: { code: 'sr', label: 'Serbo-Croatian' },
  en: { code: 'en', label: 'English' },
  eng: { code: 'en', label: 'English' },
  english: { code: 'en', label: 'English' },
  es: { code: 'es', label: 'Spanish' },
  spa: { code: 'es', label: 'Spanish' },
  spanish: { code: 'es', label: 'Spanish' },
  de: { code: 'de', label: 'German' },
  deu: { code: 'de', label: 'German' },
  ger: { code: 'de', label: 'German' },
  german: { code: 'de', label: 'German' },
  fr: { code: 'fr', label: 'French' },
  fra: { code: 'fr', label: 'French' },
  fre: { code: 'fr', label: 'French' },
  french: { code: 'fr', label: 'French' },
  it: { code: 'it', label: 'Italian' },
  ita: { code: 'it', label: 'Italian' },
  italian: { code: 'it', label: 'Italian' },
  pt: { code: 'pt', label: 'Portuguese' },
  por: { code: 'pt', label: 'Portuguese' },
  pob: { code: 'pt', label: 'Portuguese (BR)' },
  portuguese: { code: 'pt', label: 'Portuguese' },
  ru: { code: 'ru', label: 'Russian' },
  rus: { code: 'ru', label: 'Russian' },
  russian: { code: 'ru', label: 'Russian' },
  tr: { code: 'tr', label: 'Turkish' },
  tur: { code: 'tr', label: 'Turkish' },
  turkish: { code: 'tr', label: 'Turkish' },
  sl: { code: 'sl', label: 'Slovenian' },
  slv: { code: 'sl', label: 'Slovenian' },
  slovenian: { code: 'sl', label: 'Slovenian' },
  mk: { code: 'mk', label: 'Macedonian' },
  mkd: { code: 'mk', label: 'Macedonian' },
  macedonian: { code: 'mk', label: 'Macedonian' },
  sq: { code: 'sq', label: 'Albanian' },
  alb: { code: 'sq', label: 'Albanian' },
  sqi: { code: 'sq', label: 'Albanian' },
  albanian: { code: 'sq', label: 'Albanian' },
  ar: { code: 'ar', label: 'Arabic' },
  ara: { code: 'ar', label: 'Arabic' },
  arabic: { code: 'ar', label: 'Arabic' },
  hi: { code: 'hi', label: 'Hindi' },
  hin: { code: 'hi', label: 'Hindi' },
  hindi: { code: 'hi', label: 'Hindi' },
  id: { code: 'id', label: 'Indonesian' },
  ind: { code: 'id', label: 'Indonesian' },
  indonesian: { code: 'id', label: 'Indonesian' },
  ms: { code: 'ms', label: 'Malay' },
  may: { code: 'ms', label: 'Malay' },
  msa: { code: 'ms', label: 'Malay' },
  malay: { code: 'ms', label: 'Malay' },
  nl: { code: 'nl', label: 'Dutch' },
  dut: { code: 'nl', label: 'Dutch' },
  nld: { code: 'nl', label: 'Dutch' },
  dutch: { code: 'nl', label: 'Dutch' },
  pl: { code: 'pl', label: 'Polish' },
  pol: { code: 'pl', label: 'Polish' },
  polish: { code: 'pl', label: 'Polish' },
  cs: { code: 'cs', label: 'Czech' },
  ces: { code: 'cs', label: 'Czech' },
  cze: { code: 'cs', label: 'Czech' },
  czech: { code: 'cs', label: 'Czech' },
  hu: { code: 'hu', label: 'Hungarian' },
  hun: { code: 'hu', label: 'Hungarian' },
  hungarian: { code: 'hu', label: 'Hungarian' },
  ro: { code: 'ro', label: 'Romanian' },
  ron: { code: 'ro', label: 'Romanian' },
  rum: { code: 'ro', label: 'Romanian' },
  romanian: { code: 'ro', label: 'Romanian' },
  bg: { code: 'bg', label: 'Bulgarian' },
  bul: { code: 'bg', label: 'Bulgarian' },
  bulgarian: { code: 'bg', label: 'Bulgarian' },
  el: { code: 'el', label: 'Greek' },
  ell: { code: 'el', label: 'Greek' },
  gre: { code: 'el', label: 'Greek' },
  greek: { code: 'el', label: 'Greek' },
  sv: { code: 'sv', label: 'Swedish' },
  swe: { code: 'sv', label: 'Swedish' },
  swedish: { code: 'sv', label: 'Swedish' },
  no: { code: 'no', label: 'Norwegian' },
  nor: { code: 'no', label: 'Norwegian' },
  norwegian: { code: 'no', label: 'Norwegian' },
  da: { code: 'da', label: 'Danish' },
  dan: { code: 'da', label: 'Danish' },
  danish: { code: 'da', label: 'Danish' },
  fi: { code: 'fi', label: 'Finnish' },
  fin: { code: 'fi', label: 'Finnish' },
  finnish: { code: 'fi', label: 'Finnish' },
  he: { code: 'he', label: 'Hebrew' },
  heb: { code: 'he', label: 'Hebrew' },
  hebrew: { code: 'he', label: 'Hebrew' },
  ko: { code: 'ko', label: 'Korean' },
  kor: { code: 'ko', label: 'Korean' },
  korean: { code: 'ko', label: 'Korean' },
  zh: { code: 'zh', label: 'Chinese' },
  chi: { code: 'zh', label: 'Chinese' },
  zho: { code: 'zh', label: 'Chinese' },
  chinese: { code: 'zh', label: 'Chinese' },
  ja: { code: 'ja', label: 'Japanese' },
  jpn: { code: 'ja', label: 'Japanese' },
  japanese: { code: 'ja', label: 'Japanese' },
  vi: { code: 'vi', label: 'Vietnamese' },
  vie: { code: 'vi', label: 'Vietnamese' },
  vietnamese: { code: 'vi', label: 'Vietnamese' },
  th: { code: 'th', label: 'Thai' },
  tha: { code: 'th', label: 'Thai' },
  thai: { code: 'th', label: 'Thai' },
  et: { code: 'et', label: 'Estonian' },
  est: { code: 'et', label: 'Estonian' },
  estonian: { code: 'et', label: 'Estonian' },
  be: { code: 'be', label: 'Belarusian' },
  bel: { code: 'be', label: 'Belarusian' },
  belarusian: { code: 'be', label: 'Belarusian' },
  ca: { code: 'ca', label: 'Catalan' },
  cat: { code: 'ca', label: 'Catalan' },
  catalan: { code: 'ca', label: 'Catalan' },
  mac: { code: 'mk', label: 'Macedonian' },
  fa: { code: 'fa', label: 'Persian' },
  per: { code: 'fa', label: 'Persian' },
  fas: { code: 'fa', label: 'Persian' },
  persian: { code: 'fa', label: 'Persian' },
  uk: { code: 'uk', label: 'Ukrainian' },
  ukr: { code: 'uk', label: 'Ukrainian' },
  ukrainian: { code: 'uk', label: 'Ukrainian' },
  lt: { code: 'lt', label: 'Lithuanian' },
  lit: { code: 'lt', label: 'Lithuanian' },
  lithuanian: { code: 'lt', label: 'Lithuanian' },
  lv: { code: 'lv', label: 'Latvian' },
  lav: { code: 'lv', label: 'Latvian' },
  latvian: { code: 'lv', label: 'Latvian' },
  is: { code: 'is', label: 'Icelandic' },
  ice: { code: 'is', label: 'Icelandic' },
  isl: { code: 'is', label: 'Icelandic' },
  icelandic: { code: 'is', label: 'Icelandic' },
  spl: { code: 'es', label: 'Spanish (LA)' },
  'es-la': { code: 'es', label: 'Spanish (LA)' },
  'es-419': { code: 'es', label: 'Spanish (LA)' },
};

export interface SubtitleLanguageOption {
  code: string;
  label: string;
}

export const SUBTITLE_LANGUAGE_OPTIONS: SubtitleLanguageOption[] = (() => {
  const byCode = new Map<string, string>();
  for (const entry of Object.values(LANGUAGE_MAP)) {
    if (!byCode.has(entry.code)) {
      byCode.set(entry.code, entry.label);
    }
  }
  return Array.from(byCode.entries())
    .map(([code, label]) => ({ code, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
})();

export function normalizeLanguageCode(code: string): { normalizedCode: string; label: string } {
  const rawClean = (code || '').toLowerCase().trim();
  const clean = rawClean.replace(/\d+$/, '').trim() || rawClean;
  if (LANGUAGE_MAP[rawClean]) {
    return { normalizedCode: LANGUAGE_MAP[rawClean].code, label: LANGUAGE_MAP[rawClean].label };
  }
  if (LANGUAGE_MAP[clean]) {
    return { normalizedCode: LANGUAGE_MAP[clean].code, label: LANGUAGE_MAP[clean].label };
  }
  if (clean.includes('serbian') || clean.includes('srpski')) {
    return { normalizedCode: 'sr', label: 'Serbian' };
  }
  if (clean.includes('croatian') || clean.includes('hrvatski')) {
    return { normalizedCode: 'hr', label: 'Croatian' };
  }
  if (clean.includes('bosnian') || clean.includes('bosanski')) {
    return { normalizedCode: 'bs', label: 'Bosnian' };
  }
  if (clean.includes('english')) {
    return { normalizedCode: 'en', label: 'English' };
  }
  const base = clean.split(/[-_\s]/)[0].replace(/\d+$/, '');
  if (LANGUAGE_MAP[base]) {
    return { normalizedCode: LANGUAGE_MAP[base].code, label: LANGUAGE_MAP[base].label };
  }
  return {
    normalizedCode: clean.slice(0, 2) || 'en',
    label: clean ? clean.toUpperCase() : 'Subtitles',
  };
}

export function sortSubtitleTracks(tracks: SubtitleTrack[]): SubtitleTrack[] {
  const priority = ['sr', 'hr', 'bs', 'en', 'de', 'es', 'fr', 'it', 'pt', 'ru', 'tr'];
  const sourceScore = (s?: string) =>
    s === 'custom' ? -1 : s === 'opensubtitles_v3' ? 0 : s === 'vdrk_v2' ? 1 : s === 'vdrk_v1' ? 2 : 3;

  return [...tracks].sort((a, b) => {
    const indexA = priority.indexOf(a.languageCode);
    const indexB = priority.indexOf(b.languageCode);
    if (indexA !== -1 && indexB !== -1) {
      if (indexA !== indexB) return indexA - indexB;
      return sourceScore(a.source) - sourceScore(b.source);
    }
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.language.localeCompare(b.language) || a.label.localeCompare(b.label);
  });
}

export function parseSubtitleCues(raw: string): ParsedCue[] {
  const list: ParsedCue[] = [];
  const clean = String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const lines = clean.split('\n');
  const timeRegex = /(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{3})/;
  const parseTimestamp = (h?: string, m?: string, s?: string, ms?: string) => {
    const hours = parseInt(h || '0', 10);
    const mins = parseInt(m || '0', 10);
    const secs = parseInt(s || '0', 10);
    const millis = parseInt(ms || '0', 10);
    return hours * 3600 + mins * 60 + secs + millis / 1000;
  };

  let currentCue: { start: number; end: number; textLines: string[] } | null = null;
  const commitCue = () => {
    if (currentCue && currentCue.textLines.length) {
      const text = currentCue.textLines.join('\n').trim();
      if (text && currentCue.end > currentCue.start) {
        list.push({ start: currentCue.start, end: currentCue.end, text });
      }
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (
      line.startsWith('WEBVTT') ||
      line.startsWith('NOTE') ||
      line.startsWith('STYLE') ||
      line.startsWith('REGION')
    ) {
      continue;
    }
    const match = line.match(timeRegex);
    if (match) {
      commitCue();
      const start = parseTimestamp(match[1], match[2], match[3], match[4]);
      const end = parseTimestamp(match[5], match[6], match[7], match[8]);
      currentCue = { start, end, textLines: [] };
    } else if (currentCue) {
      if (/^\d+$/.test(line)) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && lines[j].includes('-->')) {
          continue;
        }
      }
      const cleanLine = line.replace(/<[^>]+>/g, '').trim();
      if (cleanLine) {
        currentCue.textLines.push(cleanLine);
      }
    }
  }
  commitCue();
  return list;
}

export function getActiveSubtitleText(cues: ParsedCue[], currentTime: number, delaySeconds = 0): string {
  if (!cues.length) return '';
  const adjustedTime = currentTime - delaySeconds;
  const matching = cues.filter((c) => adjustedTime >= c.start && adjustedTime <= c.end);
  return matching.map((c) => c.text).join('\n');
}

// ============================================================================
// Quality & Server Display Helpers
// ============================================================================

export function formatQualityBadge(rawQuality?: string, streamType?: string): string {
  const q = String(rawQuality || '').trim();
  const lower = q.toLowerCase();
  if (lower.includes('4k') || lower.includes('2160')) {
    if (lower.includes('1080')) return '4K / 1080p';
    if (lower.includes('1440')) return '4K / 1440p';
    return '4K';
  }
  if (lower.includes('1440')) return '1440p';
  if (lower.includes('1080')) return '1080p';
  if (lower.includes('720')) return '720p';
  if (lower.includes('480')) return '480p';
  if (lower.includes('360')) return '360p';
  if (lower === 'auto' || lower === 'hls' || streamType === 'hls') return 'Auto';
  return 'Unknown';
}

export function stripQualityFromName(name: string): string {
  return String(name || '')
    .replace(/\s*·\s*(4K|2160p|1440p|1080p|720p|480p|360p)\s*$/i, '')
    .replace(/\s*\((4K|2160p|1440p|1080p|720p|480p|360p|Auto(?:\s+HLS)?)\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getQualityPillClasses(badge?: string): string {
  const b = String(badge || '').toLowerCase();
  if (b.includes('4k') || b.includes('2160')) {
    return 'border-amber-400/60 bg-amber-400/15 text-amber-300';
  }
  if (b.includes('1440')) {
    return 'border-cyan-400/50 bg-cyan-500/15 text-cyan-300';
  }
  if (b.includes('1080')) {
    return 'border-sky-400/50 bg-sky-500/15 text-sky-300';
  }
  if (b.includes('720')) {
    return 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300';
  }
  if (b.includes('480') || b.includes('360')) {
    return 'border-amber-400/50 bg-amber-500/15 text-amber-300';
  }
  return 'border-white/20 bg-white/10 text-zinc-200';
}

export function cleanServerDisplay(name: string): string {
  if (!name) return 'Aether';
  let s = name;
  if (/^(Aether|Vortex|Krypton|Cobalt|Helios|Vertex|Flux|Sigma|Spectra|Nimbus|Quantum|Onyx|Solari|Kaizen|Zyra)\b/i.test(s)) {
    return s.replace(/\s+/g, ' ').trim();
  }
  if (s.includes('·')) {
    const parts = s.split('·');
    const prefix = parts[0].trim();
    const rest = parts.slice(1).join('·').trim();
    if (/^(cluster|route|server|primary|backup|node|source|direct|ultra|quantum|master|stream|\d+p|4k)\b/i.test(rest)) {
      s = `${prefix} · ${rest}`;
    } else {
      s = prefix;
    }
  }
  if (s.includes(' - ')) {
    const parts = s.split(' - ');
    const prefix = parts[0].trim();
    const rest = parts.slice(1).join(' - ').trim();
    if (/s\d+e\d+|season|episode|\d{3,4}p|web|bluray|mkv|mp4/i.test(rest) || rest.length > 10) {
      s = prefix;
    }
  }
  s = s.replace(/\s*[-–·]\s*S\d+\s*E\d+.*$/i, '');
  s = s.replace(/\s*[-–·]\s*Season\s*\d+.*$/i, '');
  s = s.replace(/\[\s*\]/g, '').replace(/\s+/g, ' ').trim();
  return s;
}

export function unknownQualityInfo(): QualityInfo {
  return {
    tag: 'Unknown',
    label: 'Auto',
    fullLabel: 'Auto / Unverified',
    resolution: 'Pending stream check',
    badgeClass: 'border-white/20 text-zinc-300 bg-black/50',
    is4K: false,
    is1080p: false,
    is720p: false,
    isCam: false,
    verified: false,
  };
}

export function buildVerifiedQualityInfo(width: number, height: number): QualityInfo {
  if (width <= 0 && height <= 0) {
    return unknownQualityInfo();
  }
  const resStr = width > 0 && height > 0 ? `${width} × ${height}` : `${height}p`;
  if (height >= 2000 || width >= 3600) {
    return {
      tag: '4K',
      label: '4K UHD',
      fullLabel: '4K Ultra HD (2160p)',
      resolution: resStr,
      badgeClass: 'border-amber-400/70 text-amber-300 bg-amber-400/10 font-black',
      is4K: true,
      is1080p: false,
      is720p: false,
      isCam: false,
      verified: true,
    };
  }
  if (height >= 1400 || width >= 2500) {
    return {
      tag: '1440p',
      label: '1440p QHD',
      fullLabel: '1440p Quad HD',
      resolution: resStr,
      badgeClass: 'border-cyan-400/60 text-cyan-300 bg-cyan-950/50 font-bold',
      is4K: false,
      is1080p: false,
      is720p: false,
      isCam: false,
      verified: true,
    };
  }
  if (height >= 900 || width >= 1600) {
    return {
      tag: '1080p',
      label: '1080p',
      fullLabel: '1080p Full HD',
      resolution: resStr,
      badgeClass: 'border-sky-400/50 text-sky-300 bg-sky-950/40 font-bold',
      is4K: false,
      is1080p: true,
      is720p: false,
      isCam: false,
      verified: true,
    };
  }
  if (height >= 600 || width >= 1000) {
    return {
      tag: '720p',
      label: '720p',
      fullLabel: '720p HD',
      resolution: resStr,
      badgeClass: 'border-emerald-400/50 text-emerald-300 bg-emerald-950/40 font-semibold',
      is4K: false,
      is1080p: false,
      is720p: true,
      isCam: false,
      verified: true,
    };
  }
  if (height >= 420) {
    return {
      tag: '480p',
      label: '480p',
      fullLabel: '480p SD',
      resolution: resStr,
      badgeClass: 'border-amber-400/50 text-amber-300 bg-amber-950/40 font-semibold',
      is4K: false,
      is1080p: false,
      is720p: false,
      isCam: false,
      verified: true,
    };
  }
  return {
    tag: '360p',
    label: `${height || 360}p`,
    fullLabel: `${height || 360}p SD`,
    resolution: resStr,
    badgeClass: 'border-zinc-500/50 text-zinc-300 bg-zinc-900/60 font-semibold',
    is4K: false,
    is1080p: false,
    is720p: false,
    isCam: false,
    verified: true,
  };
}

export function parseQualityFromLabel(label?: string | null): QualityInfo | null {
  const s = String(label || '').trim().toLowerCase();
  if (!s || s === 'auto' || s === 'hls' || s === 'unknown') return null;
  if (s.includes('4k') || s.includes('2160')) return buildVerifiedQualityInfo(3840, 2160);
  if (s.includes('1440')) return buildVerifiedQualityInfo(2560, 1440);
  if (s.includes('1080')) return buildVerifiedQualityInfo(1920, 1080);
  if (s.includes('720')) return buildVerifiedQualityInfo(1280, 720);
  if (s.includes('480')) return buildVerifiedQualityInfo(854, 480);
  if (s.includes('360')) return buildVerifiedQualityInfo(640, 360);
  return null;
}

// ============================================================================
// Embed URL Allowlisting
// ============================================================================

const DEFAULT_ALLOWED_EMBED_HOSTS = ['fmov.my', 'movietvapi.stream', 'vidsrc.sh', 'vidora.ac'];

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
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

export function isAllowedEmbedUrl(url: string, extraAllowedHosts: string[] = []): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const hostname = parsed.hostname.toLowerCase();
    if (isPrivateOrLocalHostname(hostname)) return false;
    const allowedHosts = Array.from(
      new Set([
        ...DEFAULT_ALLOWED_EMBED_HOSTS,
        ...extraAllowedHosts.map((h) => String(h || '').trim().toLowerCase()).filter(Boolean),
      ])
    );
    return allowedHosts.some((allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

export function resolveEmbedUrl(
  template: string,
  params: { id: string | number; season?: number; episode?: number }
): string {
  if (!template) return '';
  const idStr = String(params.id);
  const sStr = String(params.season || 1);
  const epStr = String(params.episode || 1);
  return template
    .replace(/{id}/g, idStr)
    .replace(/{tmdbId}/g, idStr)
    .replace(/{tmdb_id}/g, idStr)
    .replace(/{season}/g, sStr)
    .replace(/{episode}/g, epStr);
}

// ============================================================================
// Audio Track Normalization & Episode Navigation
// ============================================================================

const ISO_AUDIO_MAP: Record<string, { code: string; name: string }> = {
  ja: { code: 'ja', name: 'Japanese' },
  jpn: { code: 'ja', name: 'Japanese' },
  japanese: { code: 'ja', name: 'Japanese' },
  en: { code: 'en', name: 'English' },
  eng: { code: 'en', name: 'English' },
  english: { code: 'en', name: 'English' },
  de: { code: 'de', name: 'German' },
  deu: { code: 'de', name: 'German' },
  ger: { code: 'de', name: 'German' },
  german: { code: 'de', name: 'German' },
  fr: { code: 'fr', name: 'French' },
  fra: { code: 'fr', name: 'French' },
  fre: { code: 'fr', name: 'French' },
  french: { code: 'fr', name: 'French' },
  es: { code: 'es', name: 'Spanish' },
  spa: { code: 'es', name: 'Spanish' },
  spanish: { code: 'es', name: 'Spanish' },
  pt: { code: 'pt', name: 'Portuguese' },
  por: { code: 'pt', name: 'Portuguese' },
  portuguese: { code: 'pt', name: 'Portuguese' },
  it: { code: 'it', name: 'Italian' },
  ita: { code: 'it', name: 'Italian' },
  italian: { code: 'it', name: 'Italian' },
  ru: { code: 'ru', name: 'Russian' },
  rus: { code: 'ru', name: 'Russian' },
  russian: { code: 'ru', name: 'Russian' },
  sr: { code: 'sr', name: 'Serbian' },
  srp: { code: 'sr', name: 'Serbian' },
  hr: { code: 'hr', name: 'Croatian' },
  hrv: { code: 'hr', name: 'Croatian' },
  bs: { code: 'bs', name: 'Bosnian' },
  bos: { code: 'bs', name: 'Bosnian' },
  ko: { code: 'ko', name: 'Korean' },
  kor: { code: 'ko', name: 'Korean' },
  zh: { code: 'zh', name: 'Chinese' },
  zho: { code: 'zh', name: 'Chinese' },
  ar: { code: 'ar', name: 'Arabic' },
  ara: { code: 'ar', name: 'Arabic' },
  hi: { code: 'hi', name: 'Hindi' },
  hin: { code: 'hi', name: 'Hindi' },
  tr: { code: 'tr', name: 'Turkish' },
  tur: { code: 'tr', name: 'Turkish' },
};

export function normalizeIsoAudioCode(
  rawLang?: string | null,
  rawName?: string | null
): { code: string; languageName: string } {
  const candidates = [String(rawLang || '').trim().toLowerCase(), String(rawName || '').trim().toLowerCase()];
  for (const cand of candidates) {
    if (!cand) continue;
    const base = cand.split(/[-_\s]/)[0];
    if (ISO_AUDIO_MAP[base]) {
      return { code: ISO_AUDIO_MAP[base].code, languageName: ISO_AUDIO_MAP[base].name };
    }
    for (const [k, v] of Object.entries(ISO_AUDIO_MAP)) {
      if (k.length >= 4 && cand.includes(k)) {
        return { code: v.code, languageName: v.name };
      }
    }
  }
  const fallbackName = String(rawName || rawLang || '').trim();
  const fallbackCode = String(rawLang || 'und').trim().toLowerCase().slice(0, 3) || 'und';
  return {
    code: fallbackCode,
    languageName: fallbackName || 'Original Audio',
  };
}

export function normalizeHlsAudioTracks(
  rawTracks: Array<{ id?: number; lang?: string; name?: string; default?: boolean }>
): NormalizedAudioTrack[] {
  return rawTracks.map((t, idx) => {
    const id = typeof t.id === 'number' ? t.id : idx;
    const { code, languageName } = normalizeIsoAudioCode(t.lang, t.name);
    const trackTitle =
      t.name && t.name.toLowerCase() !== languageName.toLowerCase() && t.name.toLowerCase() !== code
        ? `${languageName} · ${t.name}`
        : t.default
        ? `${languageName} — Original`
        : languageName;
    return {
      id,
      code,
      languageName,
      displayName: trackTitle,
      isDefault: Boolean(t.default || idx === 0),
    };
  });
}

export interface SimpleEpisodeRef {
  episode_number?: number;
  episodeNumber?: number;
  name?: string;
}

export interface SimpleSeasonRef {
  season_number?: number;
  seasonNumber?: number;
  episode_count?: number;
  episodeCount?: number;
  episodes?: SimpleEpisodeRef[];
}

function getEpNum(e: SimpleEpisodeRef): number {
  return Number(e.episode_number ?? e.episodeNumber ?? 0);
}

function getSeasonNum(s: SimpleSeasonRef): number {
  return Number(s.season_number ?? s.seasonNumber ?? 0);
}

export function resolveAdjacentEpisodes(params: {
  isMovie: boolean;
  currentSeason: number;
  currentEpisode: number;
  seasonsList?: SimpleSeasonRef[];
  loadedSeasonsMap?: Record<number, SimpleEpisodeRef[]>;
}): AdjacentEpisodeResult {
  if (params.isMovie) {
    return { hasNext: false, hasPrev: false, next: null, prev: null };
  }
  const { currentSeason, currentEpisode, seasonsList, loadedSeasonsMap } = params;

  const getEpNumbers = (sNum: number): number[] => {
    const loaded = loadedSeasonsMap?.[sNum];
    if (loaded && loaded.length > 0) {
      return loaded.map(getEpNum).filter((n) => n > 0).sort((a, b) => a - b);
    }
    const seasonObj = seasonsList?.find((s) => getSeasonNum(s) === sNum);
    if (seasonObj?.episodes && seasonObj.episodes.length > 0) {
      return seasonObj.episodes.map(getEpNum).filter((n) => n > 0).sort((a, b) => a - b);
    }
    const count = Number(seasonObj?.episode_count ?? seasonObj?.episodeCount ?? 0);
    if (count > 0) {
      return Array.from({ length: count }, (_, idx) => idx + 1);
    }
    return [];
  };

  const findTitle = (sNum: number, eNum: number): string | undefined => {
    const loaded = loadedSeasonsMap?.[sNum]?.find((e) => getEpNum(e) === eNum);
    if (loaded?.name) return loaded.name;
    const seasonObj = seasonsList?.find((s) => getSeasonNum(s) === sNum);
    return seasonObj?.episodes?.find((e) => getEpNum(e) === eNum)?.name;
  };

  const regularSeasons = (seasonsList || [])
    .filter((s) => {
      const sNum = getSeasonNum(s);
      const count = Number(s.episode_count ?? s.episodeCount ?? 0);
      return sNum > 0 && (count > 0 || (s.episodes?.length ?? 0) > 0 || (loadedSeasonsMap?.[sNum]?.length ?? 0) > 0);
    })
    .map(getSeasonNum)
    .sort((a, b) => a - b);

  if (currentSeason > 0 && !regularSeasons.includes(currentSeason)) {
    const currentLoaded = loadedSeasonsMap?.[currentSeason];
    if (currentLoaded && currentLoaded.length > 0) {
      regularSeasons.push(currentSeason);
      regularSeasons.sort((a, b) => a - b);
    }
  }

  const currentSeasonEpNums = getEpNumbers(currentSeason);
  const idxInSeason = currentSeasonEpNums.indexOf(currentEpisode);

  let next: EpisodeNavTarget | null = null;
  if (idxInSeason >= 0 && idxInSeason + 1 < currentSeasonEpNums.length) {
    const nextEp = currentSeasonEpNums[idxInSeason + 1];
    next = {
      season: currentSeason,
      episode: nextEp,
      episodeName: findTitle(currentSeason, nextEp),
      isSeasonTransition: false,
    };
  } else if (currentSeasonEpNums.length > 0 && currentEpisode < currentSeasonEpNums[currentSeasonEpNums.length - 1]) {
    const higher = currentSeasonEpNums.find((n) => n > currentEpisode);
    if (higher !== undefined) {
      next = {
        season: currentSeason,
        episode: higher,
        episodeName: findTitle(currentSeason, higher),
        isSeasonTransition: false,
      };
    }
  }

  if (!next && currentSeason > 0) {
    const nextSeasonNum = regularSeasons.find((s) => s > currentSeason);
    if (nextSeasonNum !== undefined) {
      const nextSeasonEps = getEpNumbers(nextSeasonNum);
      const firstEp = nextSeasonEps[0] ?? 1;
      next = {
        season: nextSeasonNum,
        episode: firstEp,
        episodeName: findTitle(nextSeasonNum, firstEp),
        isSeasonTransition: true,
      };
    }
  }

  let prev: EpisodeNavTarget | null = null;
  if (idxInSeason > 0) {
    const prevEp = currentSeasonEpNums[idxInSeason - 1];
    prev = {
      season: currentSeason,
      episode: prevEp,
      episodeName: findTitle(currentSeason, prevEp),
      isSeasonTransition: false,
    };
  } else if (currentEpisode > (currentSeasonEpNums[0] ?? 1)) {
    const lower = [...currentSeasonEpNums].reverse().find((n) => n < currentEpisode);
    if (lower !== undefined) {
      prev = {
        season: currentSeason,
        episode: lower,
        episodeName: findTitle(currentSeason, lower),
        isSeasonTransition: false,
      };
    }
  } else if (currentSeason > 1) {
    const prevSeasonNum = [...regularSeasons].reverse().find((s) => s < currentSeason && s > 0);
    if (prevSeasonNum !== undefined) {
      const prevSeasonEps = getEpNumbers(prevSeasonNum);
      const lastEp = prevSeasonEps[prevSeasonEps.length - 1];
      if (lastEp !== undefined) {
        prev = {
          season: prevSeasonNum,
          episode: lastEp,
          episodeName: findTitle(prevSeasonNum, lastEp),
          isSeasonTransition: true,
        };
      }
    }
  }

  return { hasNext: next !== null, hasPrev: prev !== null, next, prev };
}

// ============================================================================
// Intro / Recap / Credits Skip Segment Detection
// ============================================================================

export function isValidSkipInterval(start?: number, end?: number): boolean {
  return (
    typeof start === 'number' &&
    typeof end === 'number' &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    end > start + 2
  );
}

export function findActiveSkipSegment(
  timings: EpisodeSkipTimings | null | undefined,
  currentTimeSeconds: number,
  durationSeconds?: number
): ActiveSkipSegment | null {
  if (!timings || !Number.isFinite(currentTimeSeconds) || currentTimeSeconds < 0) {
    return null;
  }
  if (
    isValidSkipInterval(timings.recapStart, timings.recapEnd) &&
    currentTimeSeconds >= timings.recapStart! &&
    currentTimeSeconds < timings.recapEnd! - 0.5
  ) {
    return {
      kind: 'recap',
      label: 'Skip Recap',
      start: timings.recapStart!,
      end: timings.recapEnd!,
    };
  }
  if (
    isValidSkipInterval(timings.introStart, timings.introEnd) &&
    currentTimeSeconds >= timings.introStart! &&
    currentTimeSeconds < timings.introEnd! - 0.5
  ) {
    return {
      kind: 'intro',
      label: 'Skip Intro',
      start: timings.introStart!,
      end: timings.introEnd!,
    };
  }
  const effectiveCreditsEnd =
    timings.creditsEnd ??
    (durationSeconds && timings.creditsStart && durationSeconds > timings.creditsStart
      ? durationSeconds
      : undefined);
  if (
    typeof timings.creditsStart === 'number' &&
    effectiveCreditsEnd &&
    effectiveCreditsEnd > timings.creditsStart + 2 &&
    currentTimeSeconds >= timings.creditsStart &&
    currentTimeSeconds < effectiveCreditsEnd - 0.5
  ) {
    return {
      kind: 'credits',
      label: 'Skip Credits',
      start: timings.creditsStart,
      end: effectiveCreditsEnd,
    };
  }
  return null;
}
