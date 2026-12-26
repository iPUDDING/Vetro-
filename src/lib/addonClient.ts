import { z } from 'zod';
import {
  AddonCatalogResponseSchema,
  AddonManifestSchema,
  AddonMetaResponseSchema,
  AddonStreamResponseSchema,
  AddonSubtitleResponseSchema,
  type AddonManifest,
  type DirectoryAddonEntry,
  type InstalledAddon,
  type MediaItem,
  type MediaType,
  type NuvioPluginManifest,
  type StreamSource,
  type SubtitleTrack,
} from '../types/media';
import { isNuvioManifestObject, parseNuvioManifest } from './nuvioClient';
import {
  detectStreamFormat,
  isSafeHttpOrBlobUrl,
  parseRuntimeMinutes,
  parseYear,
} from './format';

const REQUEST_TIMEOUT_MS = 10000;

export const OFFICIAL_ADDONS_CATALOG_URL =
  'https://v3-cinemeta.strem.io/addon_catalog/all/official.json';
export const COMMUNITY_ADDONS_CATALOG_URL = 'https://api.strem.io/addonscollection.json';

// Safe official addon IDs shown in the "Oficiales" directory tab (excludes local loopback & P2P)
const ALLOWED_OFFICIAL_IDS = new Set([
  'com.linvo.cinemeta',
  'org.stremio.opensubtitlesv3',
  'org.stremio.watchhub',
  'com.linvo.stremiochannels',
]);

/**
 * Normalizes a Stremio-compatible addon URL.
 * Accepts stremio://, https://.../configure, bare https://host, or /manifest.json.
 */
export function normalizeManifestUrl(input: string): string {
  let trimmed = input.trim();
  if (!trimmed) throw new Error('Escribe una dirección válida para el complemento.');
  if (/^stremio:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed.slice('stremio://'.length)}`;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    throw new Error('La dirección debe comenzar por https://, http:// o stremio://');
  } else if (!/^https?:\/\//i.test(trimmed)) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/|$)/i.test(trimmed)) {
      throw new Error('La dirección debe comenzar por https://, http:// o stremio://');
    }
    trimmed = `https://${trimmed}`;
  }
  const url = new URL(trimmed);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('La dirección debe comenzar por https://, http:// o stremio://');
  }
  const cleanPath = url.pathname.replace(/\/+$/, '');
  if (cleanPath.endsWith('/configure')) {
    url.pathname = `${cleanPath.slice(0, -'/configure'.length)}/manifest.json`;
  } else if (!cleanPath.endsWith('/manifest.json')) {
    url.pathname = `${cleanPath}/manifest.json`;
  }
  return url.toString();
}

export function getConfigureUrl(transportUrl: string): string | null {
  try {
    const url = new URL(transportUrl);
    if (!url.pathname.endsWith('/manifest.json')) return null;
    url.pathname = `${url.pathname.slice(0, -'/manifest.json'.length)}/configure`;
    return url.toString();
  } catch {
    return null;
  }
}

function getBaseUrl(transportUrl: string): string {
  return transportUrl.replace(/\/manifest\.json(\?.*)?$/i, '');
}

async function fetchJsonWithTimeout(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`El servidor respondió con error HTTP ${res.status}.`);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Tiempo de espera agotado al conectar con el complemento.');
    }
    if (err instanceof TypeError) {
      throw new Error(
        'No se pudo conectar (posible bloqueo de red, HTTPS/HTTP mixto o CORS del servidor).',
      );
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function getResourceNames(manifest: AddonManifest): string[] {
  return manifest.resources.map((r) => (typeof r === 'string' ? r : r.name));
}

export function addonSupportsResource(
  manifest: AddonManifest,
  resourceName: string,
  type?: string,
  itemId?: string,
): boolean {
  for (const res of manifest.resources) {
    const name = typeof res === 'string' ? res : res.name;
    if (name !== resourceName) continue;

    const types = typeof res === 'string' ? manifest.types : (res.types ?? manifest.types);
    const prefixes =
      typeof res === 'string' ? manifest.idPrefixes : (res.idPrefixes ?? manifest.idPrefixes);

    if (type && types.length > 0 && !types.includes(type)) continue;
    if (itemId && prefixes && prefixes.length > 0) {
      if (!prefixes.some((prefix) => itemId.startsWith(prefix))) continue;
    }
    return true;
  }
  return false;
}

export async function fetchAddonManifest(inputUrl: string): Promise<{
  transportUrl: string;
  manifest: AddonManifest;
}> {
  const transportUrl = normalizeManifestUrl(inputUrl);
  const raw = await fetchJsonWithTimeout(transportUrl);
  // Some proxies/directories wrap the manifest inside { manifest: { ... } }
  const candidate =
    raw && typeof raw === 'object' && !Array.isArray(raw) && 'manifest' in raw && !('id' in raw)
      ? (raw as { manifest: unknown }).manifest
      : raw;

  if (Array.isArray(candidate)) {
    throw new Error(
      'Esta URL devuelve una lista de complementos en lugar de un manifest.json individual.',
    );
  }

  // Explicitly detect Nuvio-style JS scraper repository manifests (not HTTP Stremio addons).
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    const obj = candidate as Record<string, unknown>;
    const looksLikeScraperRepo =
      (Array.isArray(obj.scrapers) || Array.isArray(obj.providers)) &&
      !Array.isArray(obj.resources) &&
      !Array.isArray(obj.catalogs);
    if (looksLikeScraperRepo) {
      throw new Error(
        'Este manifest.json es un repositorio de plugins de Nuvio (scrapers JS). Instálalo desde la pestaña "Plugins Nuvio".',
      );
    }

    // If it clearly is a Stremio HTTP manifest missing only "id", derive a safe stable ID from its URL.
    if (
      !('id' in obj && obj.id) &&
      typeof obj.name === 'string' &&
      obj.name.trim().length > 0 &&
      (Array.isArray(obj.resources) || Array.isArray(obj.catalogs))
    ) {
      const parsedUrl = new URL(transportUrl);
      const slug = `${parsedUrl.hostname}${parsedUrl.pathname}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 64);
      obj.id = slug ? `addon.${slug}` : 'addon.custom';
    }
  }

  const parsed = AddonManifestSchema.safeParse(candidate);
  if (!parsed.success) {
    const fields = Array.from(
      new Set(parsed.error.issues.map((i) => (i.path.length > 0 ? i.path.join('.') : 'raíz'))),
    ).slice(0, 4);
    throw new Error(
      `El manifest.json no cumple el formato HTTP compatible con Stremio (campos: ${fields.join(', ')}).`,
    );
  }
  return { transportUrl, manifest: parsed.data };
}

export type AutoManifestResult =
  | {
      kind: 'stremio';
      transportUrl: string;
      manifest: AddonManifest;
    }
  | {
      kind: 'nuvio';
      id: string;
      manifestUrl: string;
      baseUrl: string;
      manifest: NuvioPluginManifest;
    };

/**
 * Fetches a manifest.json URL and automatically detects whether it is a
 * Stremio HTTP addon manifest or a Nuvio JS scraper repository manifest.
 */
export async function fetchManifestAuto(inputUrl: string): Promise<AutoManifestResult> {
  const transportUrl = normalizeManifestUrl(inputUrl);
  const raw = await fetchJsonWithTimeout(transportUrl);
  const candidate =
    raw && typeof raw === 'object' && !Array.isArray(raw) && 'manifest' in raw && !('id' in raw)
      ? (raw as { manifest: unknown }).manifest
      : raw;

  if (Array.isArray(candidate)) {
    throw new Error(
      'Esta URL devuelve una lista de complementos en lugar de un manifest.json individual.',
    );
  }

  if (isNuvioManifestObject(candidate)) {
    const repo = parseNuvioManifest(transportUrl, candidate);
    return { kind: 'nuvio', ...repo };
  }

  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    const obj = candidate as Record<string, unknown>;
    if (
      !('id' in obj && obj.id) &&
      typeof obj.name === 'string' &&
      obj.name.trim().length > 0 &&
      (Array.isArray(obj.resources) || Array.isArray(obj.catalogs))
    ) {
      const parsedUrl = new URL(transportUrl);
      const slug = `${parsedUrl.hostname}${parsedUrl.pathname}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 64);
      obj.id = slug ? `addon.${slug}` : 'addon.custom';
    }
  }

  const parsed = AddonManifestSchema.safeParse(candidate);
  if (!parsed.success) {
    const fields = Array.from(
      new Set(parsed.error.issues.map((i) => (i.path.length > 0 ? i.path.join('.') : 'raíz'))),
    ).slice(0, 4);
    throw new Error(
      `El manifest.json no coincide con el formato de Stremio ni con el de plugins Nuvio (campos: ${fields.join(', ')}).`,
    );
  }
  return { kind: 'stremio', transportUrl, manifest: parsed.data };
}

const RawDirectoryEntrySchema = z.object({
  transportUrl: z.string().min(1),
  manifest: z.unknown(),
});

function parseDirectoryEntries(
  rawList: unknown[],
  source: 'official' | 'community',
): DirectoryAddonEntry[] {
  const entries: DirectoryAddonEntry[] = [];
  const seen = new Set<string>();

  for (const row of rawList) {
    const rowParsed = RawDirectoryEntrySchema.safeParse(row);
    if (!rowParsed.success) continue;
    const rawUrl = rowParsed.data.transportUrl;
    if (!rawUrl.startsWith('http')) continue;
    if (rawUrl.includes('127.0.0.1') || rawUrl.includes('localhost')) continue;
    if (!rawUrl.includes('/manifest.json')) continue;

    const manifestParsed = AddonManifestSchema.safeParse(rowParsed.data.manifest);
    if (!manifestParsed.success) continue;
    const manifest = manifestParsed.data;

    if (source === 'official' && !ALLOWED_OFFICIAL_IDS.has(manifest.id)) continue;
    if (manifest.behaviorHints?.adult) continue;
    if (seen.has(manifest.id)) continue;
    seen.add(manifest.id);

    entries.push({ transportUrl: rawUrl, manifest, source });
  }

  return entries;
}

export async function fetchOfficialAddonsDirectory(): Promise<DirectoryAddonEntry[]> {
  const raw = await fetchJsonWithTimeout(OFFICIAL_ADDONS_CATALOG_URL);
  const obj = z.object({ addons: z.array(z.unknown()) }).safeParse(raw);
  if (!obj.success) {
    throw new Error('No se pudo leer el directorio oficial de complementos.');
  }
  return parseDirectoryEntries(obj.data.addons, 'official');
}

export async function fetchCommunityAddonsDirectory(): Promise<DirectoryAddonEntry[]> {
  const raw = await fetchJsonWithTimeout(COMMUNITY_ADDONS_CATALOG_URL);
  const list = z.array(z.unknown()).safeParse(raw);
  if (!list.success) {
    throw new Error('No se pudo leer el directorio de la comunidad.');
  }
  return parseDirectoryEntries(list.data, 'community');
}

const CATALOG_CACHE_PREFIX = 'vela_cat_cache_v1:';
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;

function readCatalogCache(key: string): MediaItem[] | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(CATALOG_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; items: MediaItem[] };
    if (!parsed || !Array.isArray(parsed.items)) return null;
    if (Date.now() - parsed.savedAt > CATALOG_CACHE_TTL_MS) {
      sessionStorage.removeItem(CATALOG_CACHE_PREFIX + key);
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCatalogCache(key: string, items: MediaItem[]): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(
      CATALOG_CACHE_PREFIX + key,
      JSON.stringify({ savedAt: Date.now(), items }),
    );
  } catch {
    // Ignore sessionStorage quota limits
  }
}

export function clearAddonCatalogCache(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const toDelete: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(CATALOG_CACHE_PREFIX)) toDelete.push(k);
    }
    for (const k of toDelete) sessionStorage.removeItem(k);
  } catch {
    // Ignore
  }
}

export async function fetchAddonCatalog(
  addon: InstalledAddon,
  type: string,
  catalogId: string,
  extra?: { search?: string; genre?: string; skip?: number },
  bypassCache = false,
): Promise<MediaItem[]> {
  const base = getBaseUrl(addon.transportUrl);
  const params: string[] = [];
  if (extra?.search) params.push(`search=${encodeURIComponent(extra.search)}`);
  if (extra?.genre) params.push(`genre=${encodeURIComponent(extra.genre)}`);
  if (extra?.skip && extra.skip > 0) params.push(`skip=${extra.skip}`);

  const suffix = params.length > 0 ? `/${params.join('&')}` : '';
  const url = `${base}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}${suffix}.json`;

  if (!bypassCache && !extra?.search) {
    const cached = readCatalogCache(url);
    if (cached) return cached;
  }

  const raw = await fetchJsonWithTimeout(url);
  const parsed = AddonCatalogResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('La respuesta del catálogo no es válida.');
  }

  const out: MediaItem[] = [];
  for (const meta of parsed.data.metas) {
    const resolvedId = meta.id ?? meta.imdb_id;
    if (!resolvedId) continue;
    const normalizedType: MediaType =
      meta.type === 'series'
        ? 'series'
        : meta.type === 'channel' || meta.type === 'tv'
          ? 'channel'
          : 'movie';
    const releaseStr =
      meta.releaseInfo !== undefined && meta.releaseInfo !== null
        ? String(meta.releaseInfo)
        : (meta.year !== undefined && meta.year !== null ? String(meta.year) : (meta.released ?? undefined));
    const runtimeStr =
      meta.runtime !== undefined && meta.runtime !== null ? String(meta.runtime) : undefined;
    const ratingVal =
      meta.imdbRating !== undefined && meta.imdbRating !== null
        ? Number(meta.imdbRating)
        : NaN;

    out.push({
      id: resolvedId,
      imdbId: meta.imdb_id ?? (resolvedId.startsWith('tt') ? resolvedId : undefined),
      type: normalizedType,
      title: meta.name,
      year: parseYear(releaseStr),
      rating: Number.isFinite(ratingVal) ? ratingVal : undefined,
      runtimeMin: parseRuntimeMinutes(runtimeStr),
      genres: meta.genres ?? meta.genre ?? [],
      overview: meta.description ?? 'Sin descripción disponible.',
      poster: meta.poster && isSafeHttpOrBlobUrl(meta.poster) ? meta.poster : undefined,
      backdrop:
        meta.background && isSafeHttpOrBlobUrl(meta.background) ? meta.background : undefined,
      source: 'addon',
      addonId: addon.id,
      createdAt: new Date().toISOString(),
    });
  }

  if (!extra?.search && out.length > 0) {
    writeCatalogCache(url, out);
  }

  return out;
}

export async function fetchAddonMeta(
  addon: InstalledAddon,
  type: string,
  itemId: string,
): Promise<Partial<MediaItem> | null> {
  const base = getBaseUrl(addon.transportUrl);
  const url = `${base}/meta/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}.json`;
  const raw = await fetchJsonWithTimeout(url);
  const parsed = AddonMetaResponseSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.meta) return null;

  const meta = parsed.data.meta;
  const releaseStr =
    meta.releaseInfo !== undefined && meta.releaseInfo !== null
      ? String(meta.releaseInfo)
      : (meta.year !== undefined && meta.year !== null ? String(meta.year) : (meta.released ?? undefined));
  const runtimeStr =
    meta.runtime !== undefined && meta.runtime !== null ? String(meta.runtime) : undefined;
  const ratingVal =
    meta.imdbRating !== undefined && meta.imdbRating !== null
      ? Number(meta.imdbRating)
      : NaN;

  const castList = meta.cast?.length
    ? meta.cast
    : meta.director?.length
      ? meta.director.map((d) => `${d} (Dir.)`)
      : undefined;

  return {
    imdbId: meta.imdb_id ?? (itemId.startsWith('tt') ? itemId : undefined),
    title: meta.name,
    year: parseYear(releaseStr),
    rating: Number.isFinite(ratingVal) ? ratingVal : undefined,
    runtimeMin: parseRuntimeMinutes(runtimeStr),
    genres: meta.genres ?? meta.genre ?? [],
    overview: meta.description ?? '',
    poster: meta.poster && isSafeHttpOrBlobUrl(meta.poster) ? meta.poster : undefined,
    backdrop:
      meta.background && isSafeHttpOrBlobUrl(meta.background) ? meta.background : undefined,
    cast: castList,
    episodes: meta.videos?.map((v, idx) => ({
      id: v.id,
      season: v.season ?? 1,
      episode: v.episode ?? v.number ?? idx + 1,
      title: v.title ?? v.name ?? `Episodio ${v.episode ?? v.number ?? idx + 1}`,
      overview: v.overview ?? v.description ?? undefined,
      released: v.released ?? undefined,
      thumbnail: v.thumbnail && isSafeHttpOrBlobUrl(v.thumbnail) ? v.thumbnail : undefined,
    })),
  };
}

export async function fetchAddonStreams(
  addon: InstalledAddon,
  type: string,
  videoId: string,
): Promise<StreamSource[]> {
  const base = getBaseUrl(addon.transportUrl);
  const url = `${base}/stream/${encodeURIComponent(type)}/${encodeURIComponent(videoId)}.json`;
  const raw = await fetchJsonWithTimeout(url);
  const parsed = AddonStreamResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('La lista de fuentes del complemento no es válida.');
  }

  const results: StreamSource[] = [];
  for (let index = 0; index < parsed.data.streams.length; index++) {
    const s = parsed.data.streams[index];
    if (s.url && isSafeHttpOrBlobUrl(s.url)) {
      results.push({
        id: `${addon.id}-${videoId}-${index}`,
        addonId: addon.id,
        addonName: addon.manifest.name,
        title: s.title || s.description || s.name || `Fuente ${index + 1}`,
        url: s.url,
        quality: s.name || undefined,
        format: detectStreamFormat(s.url),
        external: Boolean(s.behaviorHints?.notWebReady),
      });
    } else if (s.externalUrl && isSafeHttpOrBlobUrl(s.externalUrl)) {
      results.push({
        id: `${addon.id}-${videoId}-${index}`,
        addonId: addon.id,
        addonName: addon.manifest.name,
        title: s.title || s.description || s.name || 'Abrir enlace externo',
        url: s.externalUrl,
        quality: s.name || 'Externo',
        format: 'unknown',
        external: true,
      });
    } else if (s.ytId && /^[A-Za-z0-9_-]{6,20}$/.test(s.ytId)) {
      results.push({
        id: `${addon.id}-${videoId}-${index}`,
        addonId: addon.id,
        addonName: addon.manifest.name,
        title: s.title || s.name || 'Ver en YouTube',
        url: `https://www.youtube.com/watch?v=${s.ytId}`,
        quality: 'YouTube',
        format: 'unknown',
        external: true,
      });
    }
  }

  return results;
}

export async function fetchAddonSubtitles(
  addon: InstalledAddon,
  type: string,
  videoId: string,
): Promise<SubtitleTrack[]> {
  const base = getBaseUrl(addon.transportUrl);
  const url = `${base}/subtitles/${encodeURIComponent(type)}/${encodeURIComponent(videoId)}.json`;
  const raw = await fetchJsonWithTimeout(url);
  const parsed = AddonSubtitleResponseSchema.safeParse(raw);
  if (!parsed.success) return [];

  return parsed.data.subtitles
    .filter((s) => isSafeHttpOrBlobUrl(s.url))
    .slice(0, 40)
    .map((s, idx) => ({
      id: String(s.id ?? `${addon.id}-sub-${idx}`),
      label: `${s.lang.toUpperCase()} · ${addon.manifest.name}`,
      lang: s.lang,
      url: s.url,
      source: addon.manifest.name,
    }));
}

export async function testAddonConnection(addon: InstalledAddon): Promise<{
  ok: boolean;
  latencyMs: number;
  summary: string;
}> {
  const start = performance.now();
  await fetchAddonManifest(addon.transportUrl);

  if (addon.manifest.catalogs.length > 0) {
    const cat = addon.manifest.catalogs[0];
    const items = await fetchAddonCatalog(addon, cat.type, cat.id);
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: true,
      latencyMs,
      summary: `Catálogo "${cat.name ?? cat.id}" respondió con ${items.length} títulos (${latencyMs} ms).`,
    };
  }

  if (addonSupportsResource(addon.manifest, 'subtitles', 'movie', 'tt1254207')) {
    const subs = await fetchAddonSubtitles(addon, 'movie', 'tt1254207');
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: true,
      latencyMs,
      summary: `Subtítulos funcionando: ${subs.length} pistas encontradas para prueba (${latencyMs} ms).`,
    };
  }

  if (addonSupportsResource(addon.manifest, 'stream', 'movie', 'tt1254207')) {
    const streams = await fetchAddonStreams(addon, 'movie', 'tt1254207');
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: true,
      latencyMs,
      summary: `Fuentes funcionando: ${streams.length} opciones devueltas (${latencyMs} ms).`,
    };
  }

  const latencyMs = Math.round(performance.now() - start);
  return {
    ok: true,
    latencyMs,
    summary: `manifest.json accesible y válido (${latencyMs} ms).`,
  };
}
