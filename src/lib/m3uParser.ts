import type { MediaItem } from '../types/media';

export interface M3uChannel {
  id: string;
  title: string;
  url: string;
  group: string;
  logo?: string;
}

const MAX_M3U_ITEMS = 100;

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function readAttr(line: string, name: string): string | undefined {
  const re = new RegExp(`${name}="([^"]*)"`, 'i');
  const match = line.match(re);
  return match?.[1]?.trim() || undefined;
}

function stableChannelId(url: string): string {
  let hash = 2166136261;
  for (let i = 0; i < url.length; i += 1) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `m3u-${(hash >>> 0).toString(16)}`;
}

/**
 * Parses standard #EXTM3U / #EXTINF playlists safely.
 * Strictly allows http(s) media and logo URLs only; deduplicates URLs and caps at 100 channels.
 */
export function parseM3uPlaylist(text: string): M3uChannel[] {
  const lines = text.split(/\r?\n/);
  const seenUrls = new Set<string>();
  const channels: M3uChannel[] = [];

  let pendingTitle: string | null = null;
  let pendingGroup = 'Canales M3U';
  let pendingLogo: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.toUpperCase().startsWith('#EXTINF')) {
      const commaIdx = line.indexOf(',');
      const parsedTitle = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
      pendingTitle = parsedTitle || readAttr(line, 'tvg-name') || 'Canal sin título';
      pendingGroup = readAttr(line, 'group-title') || 'Canales M3U';
      const logoCandidate = readAttr(line, 'tvg-logo');
      pendingLogo = logoCandidate && isSafeHttpUrl(logoCandidate) ? logoCandidate : undefined;
      continue;
    }

    if (line.startsWith('#')) continue;

    if (isSafeHttpUrl(line) && !seenUrls.has(line)) {
      seenUrls.add(line);
      const fallbackName = line.split('/').pop()?.split('?')[0] || 'Canal';
      channels.push({
        id: stableChannelId(line),
        title: pendingTitle || fallbackName,
        url: line,
        group: pendingGroup,
        logo: pendingLogo,
      });
      if (channels.length >= MAX_M3U_ITEMS) break;
    }

    pendingTitle = null;
    pendingGroup = 'Canales M3U';
    pendingLogo = undefined;
  }

  return channels;
}

export function m3uChannelsToMediaItems(channels: M3uChannel[]): MediaItem[] {
  const now = new Date().toISOString();
  return channels.map((ch) => {
    const isHls = /\.m3u8(\?|$)/i.test(ch.url);
    return {
      id: ch.id,
      type: 'movie',
      title: ch.title,
      overview: `Canal o lista M3U importada (${ch.group}).`,
      genres: [ch.group, 'M3U'],
      poster: ch.logo,
      backdrop: ch.logo,
      source: 'local',
      streams: [
        {
          id: `${ch.id}-stream`,
          title: isHls ? 'Flujo HLS (M3U)' : 'Flujo directo (M3U)',
          url: ch.url,
          format: isHls ? 'hls' : 'mp4',
          addonId: 'm3u-playlist',
          addonName: 'Lista M3U',
        },
      ],
      createdAt: now,
    };
  });
}

export async function fetchM3uFromUrl(rawUrl: string): Promise<M3uChannel[]> {
  if (!isSafeHttpUrl(rawUrl)) {
    throw new Error('La URL de la lista debe comenzar con https:// o http://.');
  }
  const resp = await fetch(rawUrl.trim(), { method: 'GET' });
  if (!resp.ok) {
    throw new Error(`No se pudo descargar la lista (HTTP ${resp.status}).`);
  }
  const text = await resp.text();
  const parsed = parseM3uPlaylist(text);
  if (parsed.length === 0) {
    throw new Error('No se encontraron canales http/https válidos dentro del archivo M3U.');
  }
  return parsed;
}
