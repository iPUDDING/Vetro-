export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatMinutes(minutes?: number): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

export function detectStreamFormat(url: string): 'mp4' | 'hls' | 'webm' | 'mkv' | 'unknown' {
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.m3u8')) return 'hls';
  if (clean.endsWith('.mp4') || clean.endsWith('.m4v')) return 'mp4';
  if (clean.endsWith('.webm')) return 'webm';
  if (clean.endsWith('.mkv')) return 'mkv';
  return 'unknown';
}

/**
 * Only allow safe playable/displayable URL protocols. Blocks javascript:, vbscript:, etc.
 */
export function isSafeHttpOrBlobUrl(raw: string): boolean {
  if (!raw) return false;
  if (raw.startsWith('/')) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

export function parseYear(releaseInfo?: string): number | undefined {
  if (!releaseInfo) return undefined;
  const match = releaseInfo.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : undefined;
}

export function parseRuntimeMinutes(runtime?: string): number | undefined {
  if (!runtime) return undefined;
  const match = runtime.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

export function makeId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function progressKey(itemId: string, episodeId?: string): string {
  return episodeId ? `${itemId}::${episodeId}` : itemId;
}
