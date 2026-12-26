import { z } from 'zod';
import type { MediaItem } from '../types/media';

const JellyfinSystemInfoSchema = z.object({
  ServerName: z.string().nullish(),
  Version: z.string().nullish(),
  Id: z.string().nullish(),
});

const JellyfinItemSchema = z.object({
  Id: z.string().min(1),
  Name: z.string().min(1),
  Type: z.string().nullish(),
  Overview: z.string().nullish(),
  ProductionYear: z.number().nullish(),
  CommunityRating: z.number().nullish(),
  RunTimeTicks: z.number().nullish(),
  Genres: z.array(z.string()).nullish(),
  ProviderIds: z.record(z.string(), z.string().nullish()).nullish(),
  ImageTags: z.object({ Primary: z.string().nullish() }).passthrough().nullish(),
  BackdropImageTags: z.array(z.string()).nullish(),
});

const JellyfinItemsResponseSchema = z.object({
  Items: z.array(JellyfinItemSchema),
  TotalRecordCount: z.number().nullish(),
});

export interface JellyfinConfig {
  serverUrl: string;
  apiKey: string;
}

export function normalizeServerUrl(input: string): string {
  let trimmed = input.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('Escribe la dirección de tu servidor Jellyfin o Emby.');
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('La dirección debe comenzar por https:// o http://');
  }
  const url = new URL(trimmed);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Protocolo no permitido. Usa https:// o http://');
  }
  return url.toString().replace(/\/+$/, '');
}

export async function testJellyfinServer(serverUrlInput: string): Promise<{
  serverUrl: string;
  serverName: string;
  version: string;
}> {
  const serverUrl = normalizeServerUrl(serverUrlInput);
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`${serverUrl}/System/Info/Public`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`El servidor respondió HTTP ${res.status}.`);
    }
    const raw = await res.json();
    const parsed = JellyfinSystemInfoSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('La respuesta no corresponde a un servidor Jellyfin/Emby válido.');
    }
    return {
      serverUrl,
      serverName: parsed.data.ServerName ?? 'Servidor multimedia',
      version: parsed.data.Version ?? 'desconocida',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('El servidor tardó demasiado en responder (tiempo agotado).');
    }
    if (err instanceof TypeError) {
      throw new Error(
        'No se pudo conectar (revisa la dirección, red local, HTTPS o CORS del servidor).',
      );
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function fetchJellyfinItems(config: JellyfinConfig, limit = 40): Promise<MediaItem[]> {
  const base = normalizeServerUrl(config.serverUrl);
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new Error('Ingresa la clave API de tu servidor Jellyfin/Emby (Panel → Claves de API).');
  }

  const query = new URLSearchParams({
    IncludeItemTypes: 'Movie,Series',
    Recursive: 'true',
    Limit: String(Math.min(Math.max(1, limit), 100)),
    SortBy: 'DateCreated',
    SortOrder: 'Descending',
    Fields: 'Overview,Genres,CommunityRating,RunTimeTicks,ProductionYear,ProviderIds',
  });

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${base}/Items?${query.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-Emby-Token': apiKey,
      },
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('Clave API rechazada por el servidor. Verifica que esté activa.');
    }
    if (!res.ok) {
      throw new Error(`Error al leer biblioteca (HTTP ${res.status}).`);
    }
    const raw = await res.json();
    const parsed = JellyfinItemsResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Formato de biblioteca Jellyfin/Emby inesperado.');
    }

    const encodedKey = encodeURIComponent(apiKey);
    return parsed.data.Items.map((entry) => {
      const isSeries = entry.Type === 'Series';
      const imdbRaw = entry.ProviderIds?.Imdb ?? entry.ProviderIds?.imdb;
      const runtimeMin =
        entry.RunTimeTicks && entry.RunTimeTicks > 0
          ? Math.round(entry.RunTimeTicks / 600_000_000)
          : undefined;
      const poster = entry.ImageTags?.Primary
        ? `${base}/Items/${encodeURIComponent(entry.Id)}/Images/Primary?fillHeight=720&quality=88&api_key=${encodedKey}`
        : undefined;
      const backdrop = entry.BackdropImageTags?.length
        ? `${base}/Items/${encodeURIComponent(entry.Id)}/Images/Backdrop?maxWidth=1280&quality=85&api_key=${encodedKey}`
        : undefined;

      const streamUrl = isSeries
        ? undefined
        : `${base}/Videos/${encodeURIComponent(entry.Id)}/stream?static=true&api_key=${encodedKey}`;

      return {
        id: `jf-${entry.Id}`,
        imdbId: imdbRaw ?? undefined,
        type: isSeries ? 'series' : 'movie',
        title: entry.Name,
        year: entry.ProductionYear ?? undefined,
        rating:
          typeof entry.CommunityRating === 'number'
            ? Math.round(entry.CommunityRating * 10) / 10
            : undefined,
        runtimeMin,
        genres: entry.Genres ?? [],
        overview: entry.Overview ?? 'Importado desde tu servidor personal Jellyfin/Emby.',
        poster,
        backdrop,
        source: 'local',
        streams: streamUrl
          ? [
              {
                id: `jf-stream-${entry.Id}`,
                addonId: 'jellyfin-server',
                addonName: 'Servidor Jellyfin/Emby',
                title: 'Reproducción directa desde tu servidor',
                url: streamUrl,
                format: 'mp4',
                quality: 'Directo',
              },
            ]
          : undefined,
        createdAt: new Date().toISOString(),
      } satisfies MediaItem;
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}
