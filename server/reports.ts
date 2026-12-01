export interface ValidatedStreamReport {
  mediaId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  seasonNumber: number;
  episodeNumber: number;
  reason: string;
  notes: string | null;
  serverId: string | null;
  providerKey: string | null;
}

export type StreamReportStatus = 'open' | 'resolved';

export function isValidReportStatus(value: unknown): value is StreamReportStatus {
  return value === 'open' || value === 'resolved';
}

export function validateStreamReportInput(
  body: unknown
): { ok: true; data: ValidatedStreamReport } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid report payload.' };
  }

  const raw = body as Record<string, unknown>;
  const mediaId = Number(raw.mediaId);
  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    return { ok: false, error: 'A valid positive mediaId is required.' };
  }

  const mediaType = raw.mediaType === 'tv' ? 'tv' : raw.mediaType === 'movie' ? 'movie' : null;
  if (!mediaType) {
    return { ok: false, error: 'mediaType must be movie or tv.' };
  }

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '';
  if (!title) {
    return { ok: false, error: 'Title is required.' };
  }

  const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 120) : '';
  if (!reason) {
    return { ok: false, error: 'Issue type is required.' };
  }

  const rawSeason = Number(raw.seasonNumber ?? 0);
  const rawEpisode = Number(raw.episodeNumber ?? 0);
  const seasonNumber = Number.isInteger(rawSeason) && rawSeason >= 0 ? rawSeason : 0;
  const episodeNumber = Number.isInteger(rawEpisode) && rawEpisode >= 0 ? rawEpisode : 0;

  const notesRaw = typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 1000) : '';
  const serverIdRaw = typeof raw.serverId === 'string' ? raw.serverId.trim().slice(0, 80) : '';
  const providerKeyRaw = typeof raw.providerKey === 'string' ? raw.providerKey.trim().slice(0, 80) : '';

  return {
    ok: true,
    data: {
      mediaId,
      mediaType,
      title,
      seasonNumber: mediaType === 'tv' ? seasonNumber : 0,
      episodeNumber: mediaType === 'tv' ? episodeNumber : 0,
      reason,
      notes: notesRaw || null,
      serverId: serverIdRaw || null,
      providerKey: providerKeyRaw || null,
    },
  };
}
