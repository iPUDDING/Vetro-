import {
  NuvioPluginManifestSchema,
  NuvioStreamItemSchema,
  type InstalledNuvioRepo,
  type MediaItem,
  type NuvioPluginManifest,
  type NuvioScraper,
  type StreamSource,
} from '../types/media';
import { detectStreamFormat, isSafeHttpOrBlobUrl } from './format';

const REQUEST_TIMEOUT_MS = 10000;
const SCRAPER_EXEC_TIMEOUT_MS = 12000;
const MAX_SCRAPER_CODE_BYTES = 256 * 1024; // 256 KB limit per JS plugin

const scraperCodeCache = new Map<string, { code: string; fetchedAt: number }>();
const SCRAPER_CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * Normalizes a Nuvio plugin repository manifest URL.
 * Accepts direct https://.../manifest.json or base directory https://.../
 */
export function normalizeNuvioManifestUrl(input: string): string {
  let trimmed = input.trim();
  if (!trimmed) throw new Error('Escribe una dirección válida para el repositorio.');
  if (!/^https?:\/\//i.test(trimmed)) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/|$)/i.test(trimmed)) {
      throw new Error('La dirección debe comenzar por https:// o http://');
    }
    trimmed = `https://${trimmed}`;
  }
  const url = new URL(trimmed);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('La dirección debe comenzar por https:// o http://');
  }
  const cleanPath = url.pathname.replace(/\/+$/, '');
  if (!cleanPath.endsWith('/manifest.json')) {
    url.pathname = `${cleanPath}/manifest.json`;
  }
  return url.toString();
}

export function getNuvioBaseUrl(manifestUrl: string): string {
  const url = new URL(manifestUrl);
  const parts = url.pathname.split('/');
  parts.pop(); // remove manifest.json
  url.pathname = parts.join('/') || '/';
  return url.toString().replace(/\/+$/, '');
}

export function deriveNuvioRepoId(manifestUrl: string): string {
  try {
    const parsedUrl = new URL(manifestUrl);
    const slug = `${parsedUrl.hostname}${parsedUrl.pathname}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 64);
    return slug ? `nuvio.${slug}` : 'nuvio.repo';
  } catch {
    return 'nuvio.repo';
  }
}

export function isNuvioManifestObject(candidate: unknown): boolean {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const obj = candidate as Record<string, unknown>;
  return (
    Array.isArray(obj.scrapers) &&
    !Array.isArray(obj.resources) &&
    !Array.isArray(obj.catalogs)
  );
}

/**
 * Safely resolves a scraper filename relative to the repository baseUrl.
 * Rejects path traversal ("..") and unsafe protocols.
 */
export function resolveScraperUrl(baseUrl: string, filename: string): string {
  const clean = filename.trim();
  if (!clean) throw new Error('Nombre de archivo del scraper vacío.');
  if (/^https?:\/\//i.test(clean)) {
    if (!isSafeHttpOrBlobUrl(clean)) {
      throw new Error('URL de scraper no permitida.');
    }
    return clean;
  }
  const normalized = clean.replace(/^\/+/, '');
  if (normalized.split('/').some((seg) => seg === '..')) {
    throw new Error('Ruta de scraper no permitida (path traversal).');
  }
  const base = baseUrl.replace(/\/+$/, '');
  const resolved = `${base}/${normalized}`;
  if (!isSafeHttpOrBlobUrl(resolved)) {
    throw new Error('URL resuelta del scraper no es válida.');
  }
  return resolved;
}

async function fetchWithTimeout(url: string, accept: string): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: accept },
    });
    if (!res.ok) {
      throw new Error(`El servidor respondió con error HTTP ${res.status}.`);
    }
    return res;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Tiempo de espera agotado al conectar con el repositorio.');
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

export async function fetchNuvioManifest(inputUrl: string): Promise<{
  id: string;
  manifestUrl: string;
  baseUrl: string;
  manifest: NuvioPluginManifest;
}> {
  const manifestUrl = normalizeNuvioManifestUrl(inputUrl);
  const res = await fetchWithTimeout(manifestUrl, 'application/json');
  const raw: unknown = await res.json();
  return parseNuvioManifest(manifestUrl, raw);
}

export function parseNuvioManifest(
  manifestUrl: string,
  raw: unknown,
): {
  id: string;
  manifestUrl: string;
  baseUrl: string;
  manifest: NuvioPluginManifest;
} {
  const parsed = NuvioPluginManifestSchema.safeParse(raw);
  if (!parsed.success) {
    const fields = Array.from(
      new Set(parsed.error.issues.map((i) => (i.path.length > 0 ? i.path.join('.') : 'raíz'))),
    ).slice(0, 4);
    throw new Error(
      `El manifest.json de plugins Nuvio no es válido (campos: ${fields.join(', ')}). Se requiere name, version y una lista scrapers no vacía.`,
    );
  }
  return {
    id: deriveNuvioRepoId(manifestUrl),
    manifestUrl,
    baseUrl: getNuvioBaseUrl(manifestUrl),
    manifest: parsed.data,
  };
}

export async function fetchScraperCode(baseUrl: string, filename: string): Promise<string> {
  // Support built-in demo plugin without network fetch
  if (baseUrl === DEMO_NUVIO_BASE_URL && filename === DEMO_SCRAPER_FILENAME) {
    return DEMO_SCRAPER_CODE;
  }

  const url = resolveScraperUrl(baseUrl, filename);
  const cached = scraperCodeCache.get(url);
  if (cached && Date.now() - cached.fetchedAt < SCRAPER_CACHE_TTL_MS) {
    return cached.code;
  }

  const res = await fetchWithTimeout(url, 'text/javascript, application/javascript, text/plain, */*');
  const code = await res.text();
  if (code.length > MAX_SCRAPER_CODE_BYTES) {
    throw new Error('El archivo JS del scraper supera el tamaño máximo permitido (256 KB).');
  }
  if (!code.trim()) {
    throw new Error('El archivo JS del scraper está vacío.');
  }
  scraperCodeCache.set(url, { code, fetchedAt: Date.now() });
  return code;
}

export function clearNuvioScraperCache(): void {
  scraperCodeCache.clear();
}

export interface NuvioScraperArgs {
  tmdbId: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
}

/**
 * Converts a Vetro+ MediaItem / videoId into arguments expected by Nuvio scrapers:
 * getStreams(tmdbId, mediaType, season, episode)
 */
export function buildNuvioArgs(
  item: MediaItem,
  videoId?: string,
  episodeSeason?: number,
  episodeNumber?: number,
): NuvioScraperArgs {
  const mediaType: 'movie' | 'tv' = item.type === 'series' ? 'tv' : 'movie';

  // Extract season/episode from ID format like tt1234567:1:3 or tmdb:12345:1:3
  let season = episodeSeason;
  let episode = episodeNumber;
  let baseId = item.tmdbId;

  if (!baseId) {
    if (item.id.startsWith('tmdb:')) {
      const parts = item.id.split(':');
      baseId = parts[1];
      if (season === undefined && parts[2]) season = Number(parts[2]) || undefined;
      if (episode === undefined && parts[3]) episode = Number(parts[3]) || undefined;
    } else if (/^\d+$/.test(item.id)) {
      baseId = item.id;
    } else {
      baseId = item.imdbId ?? item.id;
    }
  }

  if (videoId && (season === undefined || episode === undefined)) {
    const colonParts = videoId.split(':');
    if (colonParts.length >= 3) {
      const s = Number(colonParts[colonParts.length - 2]);
      const e = Number(colonParts[colonParts.length - 1]);
      if (Number.isFinite(s) && s > 0) season = s;
      if (Number.isFinite(e) && e > 0) episode = e;
    }
  }

  return {
    tmdbId: baseId,
    mediaType,
    season: mediaType === 'tv' ? season : undefined,
    episode: mediaType === 'tv' ? episode : undefined,
  };
}

export function scraperSupportsType(scraper: NuvioScraper, mediaType: 'movie' | 'tv'): boolean {
  if (!scraper.supportedTypes || scraper.supportedTypes.length === 0) return true;
  return scraper.supportedTypes.some((t) => {
    const lower = t.toLowerCase();
    if (mediaType === 'movie') return lower === 'movie' || lower === 'film' || lower === 'all';
    return lower === 'tv' || lower === 'series' || lower === 'show' || lower === 'all';
  });
}

/**
 * Executes a Nuvio JS scraper inside an isolated Web Worker sandbox.
 * Provides CommonJS `module` / `exports` and blocks `importScripts` and arbitrary `require`.
 * Terminates the worker after completion or timeout.
 */
export function runNuvioScraperInSandbox(
  code: string,
  args: NuvioScraperArgs,
  timeoutMs = SCRAPER_EXEC_TIMEOUT_MS,
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
      reject(new Error('Tu entorno no soporta Web Workers para ejecutar plugins de forma aislada.'));
      return;
    }

    // Worker harness: isolates plugin code from DOM/localStorage/app state
    const workerSource = `
      "use strict";
      self.importScripts = undefined;
      self.onmessage = async function (event) {
        const { code, args } = event.data;
        try {
          const module = { exports: {} };
          const exports = module.exports;
          const requireShim = function (name) {
            throw new Error('require("' + name + '") no está disponible en el entorno aislado de Vetro+.');
          };
          const fn = new Function('module', 'exports', 'require', code + '\\n;return module.exports;');
          const exported = fn(module, exports, requireShim);
          const getStreams =
            (exported && typeof exported.getStreams === 'function' && exported.getStreams) ||
            (typeof module.exports.getStreams === 'function' && module.exports.getStreams);
          if (!getStreams) {
            throw new Error('El plugin no exporta una función getStreams(tmdbId, mediaType, season, episode).');
          }
          const result = await getStreams(args.tmdbId, args.mediaType, args.season, args.episode);
          if (Array.isArray(result)) {
            self.postMessage({ ok: true, streams: result });
          } else if (result && Array.isArray(result.streams)) {
            self.postMessage({ ok: true, streams: result.streams });
          } else {
            self.postMessage({ ok: true, streams: [] });
          }
        } catch (err) {
          self.postMessage({
            ok: false,
            error: err && err.message ? String(err.message) : String(err),
          });
        }
      };
    `;

    const blob = new Blob([workerSource], { type: 'application/javascript' });
    const workerUrl = URL.createObjectURL(blob);
    const worker = new Worker(workerUrl);

    let settled = false;
    const cleanup = () => {
      globalThis.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(workerUrl);
    };

    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`El plugin superó el tiempo máximo de ejecución (${timeoutMs / 1000} s).`));
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent<{ ok: boolean; streams?: unknown[]; error?: string }>) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (event.data?.ok) {
        resolve(Array.isArray(event.data.streams) ? event.data.streams : []);
      } else {
        reject(new Error(event.data?.error || 'Error al ejecutar el plugin.'));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(err.message || 'Fallo inesperado en el entorno aislado del plugin.'));
    };

    worker.postMessage({ code, args });
  });
}

function normalizeNuvioStreams(
  rawStreams: unknown[],
  repoId: string,
  scraper: NuvioScraper,
  videoKey: string,
): StreamSource[] {
  const results: StreamSource[] = [];
  for (let i = 0; i < rawStreams.length; i++) {
    const parsed = NuvioStreamItemSchema.safeParse(rawStreams[i]);
    if (!parsed.success) continue;
    const s = parsed.data;
    if (s.url && isSafeHttpOrBlobUrl(s.url)) {
      results.push({
        id: `${repoId}-${scraper.id}-${videoKey}-${i}`,
        addonId: `${repoId}:${scraper.id}`,
        addonName: `${scraper.name} (Plugin)`,
        title: s.title || s.name || `Fuente ${i + 1}`,
        url: s.url,
        quality: s.quality || s.name || undefined,
        format: detectStreamFormat(s.url),
        external: false,
      });
    } else if (s.externalUrl && isSafeHttpOrBlobUrl(s.externalUrl)) {
      results.push({
        id: `${repoId}-${scraper.id}-${videoKey}-${i}`,
        addonId: `${repoId}:${scraper.id}`,
        addonName: `${scraper.name} (Plugin)`,
        title: s.title || s.name || 'Abrir enlace externo',
        url: s.externalUrl,
        quality: s.quality || 'Externo',
        format: 'unknown',
        external: true,
      });
    }
  }
  return results;
}

export async function fetchNuvioScraperStreams(
  repo: InstalledNuvioRepo,
  scraper: NuvioScraper,
  args: NuvioScraperArgs,
): Promise<StreamSource[]> {
  const code = await fetchScraperCode(repo.baseUrl, scraper.filename);
  const rawStreams = await runNuvioScraperInSandbox(code, args);
  const videoKey = `${args.mediaType}-${args.tmdbId}-${args.season ?? 0}-${args.episode ?? 0}`;
  return normalizeNuvioStreams(rawStreams, repo.id, scraper, videoKey);
}

export async function testNuvioScraper(
  repo: InstalledNuvioRepo,
  scraper: NuvioScraper,
): Promise<{ ok: boolean; latencyMs: number; summary: string }> {
  const start = performance.now();
  const mediaType: 'movie' | 'tv' = scraperSupportsType(scraper, 'movie') ? 'movie' : 'tv';
  const args: NuvioScraperArgs =
    mediaType === 'movie'
      ? { tmdbId: '10378', mediaType: 'movie' } // Big Buck Bunny TMDB ID
      : { tmdbId: '1396', mediaType: 'tv', season: 1, episode: 1 };
  const streams = await fetchNuvioScraperStreams(repo, scraper, args);
  const latencyMs = Math.round(performance.now() - start);
  return {
    ok: true,
    latencyMs,
    summary: `Plugin "${scraper.name}" ejecutado correctamente: ${streams.length} ${streams.length === 1 ? 'fuente' : 'fuentes'} (${latencyMs} ms).`,
  };
}

// Built-in Demo Nuvio Plugin Repository for safe local verification
export const DEMO_NUVIO_MANIFEST_URL = 'https://demo.vetro.local/nuvio/manifest.json';
export const DEMO_NUVIO_BASE_URL = 'https://demo.vetro.local/nuvio';
export const DEMO_SCRAPER_FILENAME = 'providers/demo.js';

export const DEMO_SCRAPER_CODE = `
async function getStreams(tmdbId, mediaType, season, episode) {
  const label = mediaType === 'tv' && season && episode
    ? 'Demo · T' + season + 'E' + episode
    : 'Demo · 1080p (Libre)';
  return [
    {
      name: 'Demo',
      title: label,
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
      quality: '1080p'
    }
  ];
}
module.exports = { getStreams };
`;

export function createDemoNuvioRepo(): InstalledNuvioRepo {
  return {
    id: 'nuvio.demo.vetro.local',
    manifestUrl: DEMO_NUVIO_MANIFEST_URL,
    baseUrl: DEMO_NUVIO_BASE_URL,
    installedAt: new Date().toISOString(),
    disabledScraperIds: [],
    manifest: {
      name: 'Repositorio Demo (Nuvio)',
      version: '1.0.0',
      description: 'Ejemplo mínimo local de plugin JS ejecutado en Web Worker aislado.',
      scrapers: [
        {
          id: 'demo',
          name: 'Demo',
          version: '1.0.0',
          filename: DEMO_SCRAPER_FILENAME,
          supportedTypes: ['movie', 'tv'],
          enabled: true,
          description: 'Devuelve un corto libre de prueba (Big Buck Bunny 1080p).',
        },
      ],
    },
  };
}
