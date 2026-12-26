/**
 * Zero-dependency runtime bridge for the Tauri 2 Windows 10 desktop shell.
 * Falls back gracefully when running in a standard web browser.
 */

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

interface TauriEventApi {
  listen: <T = unknown>(
    event: string,
    handler: (payload: { payload: T }) => void,
  ) => Promise<() => void>;
}

function getInternals(): TauriInternals | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return w.__TAURI_INTERNALS__ ?? null;
}

export function isTauriDesktop(): boolean {
  return getInternals() !== null;
}

export interface LanMediaHandle {
  url: string;
  ip: string;
  port: number;
  token: string;
}

export async function startLanMedia(filePath: string): Promise<LanMediaHandle> {
  const internals = getInternals();
  if (!internals) {
    throw new Error('La transmisión LAN de archivos locales solo está disponible en la app de escritorio (Tauri 2).');
  }
  return internals.invoke<LanMediaHandle>('start_lan_media', { path: filePath });
}

export async function revokeLanMedia(token: string): Promise<void> {
  const internals = getInternals();
  if (!internals) return;
  await internals.invoke('revoke_lan_media', { token });
}

export async function openExternalPlayer(player: 'vlc' | 'mpv', url: string): Promise<void> {
  const internals = getInternals();
  if (!internals) {
    throw new Error('Abrir en VLC o mpv requiere la app de escritorio Windows 10 (Tauri 2).');
  }
  await internals.invoke('open_external_player', { player, url });
}

export async function listenDeepLinks(onUrls: (urls: string[]) => void): Promise<() => void> {
  if (typeof window === 'undefined') return () => {};
  const w = window as unknown as { __TAURI__?: { event?: TauriEventApi } };
  const listen = w.__TAURI__?.event?.listen;
  if (!listen) return () => {};
  return listen<string[]>('vela-deep-link', (event) => {
    if (Array.isArray(event.payload) && event.payload.length > 0) {
      onUrls(event.payload);
    }
  });
}

export interface NuvioProviderSummary {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  supportedTypes: Array<'movie' | 'tv'>;
  filename: string;
  enabled: boolean;
  contentLanguage: string[];
}

export interface NuvioManifestSummary {
  name: string;
  version: string;
  providers: NuvioProviderSummary[];
}

/**
 * Validates repository metadata in the native backend.
 * This does not download or execute provider JavaScript.
 */
export async function validateNuvioRepositoryManifest(
  manifestJson: string,
): Promise<NuvioManifestSummary> {
  const internals = getInternals();
  if (!internals) {
    throw new Error('La validación de manifiestos Nuvio requiere la app de escritorio (Tauri 2).');
  }
  return internals.invoke<NuvioManifestSummary>(
    'validate_nuvio_repository_manifest',
    { manifestJson },
  );
}

export interface NuvioStreamResult {
  name: string;
  title: string;
  url: string;
  quality?: string;
  size?: string;
  headers?: Record<string, string>;
}

/**
 * Runs a Nuvio CommonJS provider in the isolated native QuickJS runtime.
 * This initial runtime has no HTTP/fetch bridge yet; network-dependent providers
 * will return a descriptive execution error until that capability is added.
 */
export async function executeNuvioProvider(
  source: string,
  tmdbId: string,
  mediaType: 'movie' | 'tv',
  season?: number,
  episode?: number,
): Promise<NuvioStreamResult[]> {
  const internals = getInternals();
  if (!internals) {
    throw new Error('La ejecución de proveedores Nuvio requiere la app de escritorio (Tauri 2).');
  }
  return internals.invoke<NuvioStreamResult[]>('execute_nuvio_provider', {
    source,
    tmdbId,
    mediaType,
    season: season ?? null,
    episode: episode ?? null,
  });
}
