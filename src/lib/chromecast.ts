/**
 * Real Google Cast Sender integration (Default Media Receiver CC1AD845)
 * with graceful fallback to the browser's Remote Playback API.
 *
 * Important constraints:
 * - Chromecast hardware fetches media directly over HTTP/HTTPS, so ephemeral
 *   local `blob:` URLs cannot be cast without a local LAN HTTP server.
 * - Full Google Cast SDK requires a Chromium-based browser (Chrome/Edge/WebView2).
 */

const CAST_SDK_URL =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const DEFAULT_MEDIA_RECEIVER_APP_ID = 'CC1AD845';

interface CastMediaInfo {
  contentId: string;
  contentType: string;
  metadata?: unknown;
  streamType?: string;
}

interface CastLoadRequest {
  mediaInfo: CastMediaInfo;
  autoplay?: boolean;
  currentTime?: number;
}

interface CastSession {
  getCastDevice: () => { friendlyName?: string };
  loadMedia: (request: CastLoadRequest) => Promise<void>;
  endSession: (stopCasting: boolean) => void;
  getMediaSession: () => {
    playerState?: string;
    getEstimatedTime?: () => number;
    pause?: (req: unknown, ok?: () => void, err?: () => void) => void;
    play?: (req: unknown, ok?: () => void, err?: () => void) => void;
    seek?: (req: { currentTime: number }, ok?: () => void, err?: () => void) => void;
  } | null;
}

interface CastContext {
  setOptions: (opts: { receiverApplicationId: string; autoJoinPolicy?: string }) => void;
  requestSession: () => Promise<void>;
  getCurrentSession: () => CastSession | null;
  getCastState: () => string;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

interface ChromeCastGlobals {
  cast?: {
    framework?: {
      CastContext: { getInstance: () => CastContext };
      CastContextEventType: { SESSION_STATE_CHANGED: string; CAST_STATE_CHANGED: string };
    };
  };
  chrome?: {
    cast?: {
      AutoJoinPolicy: { ORIGIN_SCOPED: string };
      media: {
        MediaInfo: new (contentId: string, contentType: string) => CastMediaInfo;
        LoadRequest: new (mediaInfo: CastMediaInfo) => CastLoadRequest;
        GenericMediaMetadata: new () => {
          title?: string;
          subtitle?: string;
          images?: { url: string }[];
        };
        StreamType: { BUFFERED: string; LIVE: string };
        PauseRequest: new () => unknown;
        PlayRequest: new () => unknown;
        SeekRequest: new () => { currentTime: number };
      };
    };
  };
  __onGCastApiAvailable?: (isAvailable: boolean) => void;
}

export interface CastPayload {
  url: string;
  title: string;
  subtitle?: string;
  posterUrl?: string;
  format?: 'mp4' | 'hls' | 'webm' | 'mkv' | 'unknown';
  currentTimeSec?: number;
}

export interface CastStartResult {
  mode: 'google-cast' | 'remote-playback';
  deviceName: string;
}

let sdkLoadPromise: Promise<boolean> | null = null;

function getGlobals(): ChromeCastGlobals {
  return window as unknown as ChromeCastGlobals;
}

export function isUrlCastable(url: string): { ok: boolean; reason?: string } {
  if (!url) return { ok: false, reason: 'No hay ninguna fuente activa para transmitir.' };
  if (url.startsWith('blob:')) {
    return {
      ok: false,
      reason:
        'Los archivos locales de esta sesión (blob:) no tienen dirección de red y Chromecast no puede leerlos directamente. Usa un enlace HTTP/HTTPS (por ejemplo MP4 o HLS) o espera el servidor LAN de la versión Windows 10.',
    };
  }
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : undefined;
    const parsed = base ? new URL(url, base) : new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, reason: 'Solo se pueden transmitir enlaces HTTP o HTTPS.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'La dirección de la fuente no es válida.' };
  }
}

export function guessCastContentType(url: string, format?: CastPayload['format']): string {
  const clean = url.split('?')[0].toLowerCase();
  if (format === 'hls' || clean.endsWith('.m3u8')) return 'application/x-mpegurl';
  if (format === 'webm' || clean.endsWith('.webm')) return 'video/webm';
  if (format === 'mkv' || clean.endsWith('.mkv')) return 'video/x-matroska';
  return 'video/mp4';
}

export function resolvePosterAbsoluteUrl(posterUrl?: string): string | undefined {
  if (!posterUrl) return undefined;
  try {
    return new URL(posterUrl, window.location.origin).toString();
  } catch {
    return undefined;
  }
}

/**
 * Loads the official Google Cast Sender SDK once on demand.
 */
export function loadCastSdk(): Promise<boolean> {
  const g = getGlobals();
  if (g.cast?.framework?.CastContext) return Promise.resolve(true);
  if (sdkLoadPromise) return sdkLoadPromise;

  sdkLoadPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const timer = window.setTimeout(() => finish(false), 7000);
    g.__onGCastApiAvailable = (isAvailable: boolean) => {
      window.clearTimeout(timer);
      if (isAvailable && g.cast?.framework?.CastContext && g.chrome?.cast) {
        try {
          g.cast.framework.CastContext.getInstance().setOptions({
            receiverApplicationId: DEFAULT_MEDIA_RECEIVER_APP_ID,
            autoJoinPolicy: g.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
          });
          finish(true);
        } catch {
          finish(false);
        }
      } else {
        finish(false);
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CAST_SDK_URL}"]`);
    if (existing) return;

    const script = document.createElement('script');
    script.src = CAST_SDK_URL;
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timer);
      finish(false);
    };
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

/**
 * Starts casting using Google Cast SDK if available; otherwise tries native Remote Playback API.
 */
export async function startCastSession(
  payload: CastPayload,
  videoElement?: HTMLVideoElement | null,
): Promise<CastStartResult> {
  const check = isUrlCastable(payload.url);
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const sdkReady = await loadCastSdk();
  const g = getGlobals();

  if (sdkReady && g.cast?.framework?.CastContext && g.chrome?.cast) {
    const context = g.cast.framework.CastContext.getInstance();
    let session = context.getCurrentSession();
    if (!session) {
      await context.requestSession();
      session = context.getCurrentSession();
    }
    if (!session) {
      throw new Error('No se seleccionó ningún dispositivo Chromecast.');
    }

    const contentType = guessCastContentType(payload.url, payload.format);
    const mediaInfo = new g.chrome.cast.media.MediaInfo(payload.url, contentType);
    mediaInfo.streamType = g.chrome.cast.media.StreamType.BUFFERED;

    const metadata = new g.chrome.cast.media.GenericMediaMetadata();
    metadata.title = payload.title;
    if (payload.subtitle) metadata.subtitle = payload.subtitle;
    const absPoster = resolvePosterAbsoluteUrl(payload.posterUrl);
    if (absPoster && absPoster.startsWith('http')) {
      metadata.images = [{ url: absPoster }];
    }
    mediaInfo.metadata = metadata;

    const request = new g.chrome.cast.media.LoadRequest(mediaInfo);
    request.autoplay = true;
    if (payload.currentTimeSec && payload.currentTimeSec > 2) {
      request.currentTime = payload.currentTimeSec;
    }

    await session.loadMedia(request);
    return {
      mode: 'google-cast',
      deviceName: session.getCastDevice().friendlyName || 'Chromecast',
    };
  }

  // Fallback to W3C Remote Playback API (built into Chrome/Edge/WebView2)
  const remoteApi = (
    videoElement as (HTMLVideoElement & { remote?: { prompt: () => Promise<void> } }) | null
  )?.remote;

  if (remoteApi && typeof remoteApi.prompt === 'function') {
    await remoteApi.prompt();
    return {
      mode: 'remote-playback',
      deviceName: 'Dispositivo remoto',
    };
  }

  throw new Error(
    'Tu navegador no permite iniciar Chromecast desde esta vista. Abre la app en Google Chrome o Microsoft Edge (o como app de escritorio en Windows 10) en la misma red Wi-Fi que tu TV.',
  );
}

export function stopActiveCastSession(): void {
  const g = getGlobals();
  const session = g.cast?.framework?.CastContext?.getInstance()?.getCurrentSession();
  if (session) {
    session.endSession(true);
  }
}

export function toggleActiveCastPlayback(pause: boolean): void {
  const g = getGlobals();
  const media = g.cast?.framework?.CastContext?.getInstance()?.getCurrentSession()?.getMediaSession();
  if (!media || !g.chrome?.cast) return;
  if (pause && media.pause) {
    media.pause(new g.chrome.cast.media.PauseRequest());
  } else if (!pause && media.play) {
    media.play(new g.chrome.cast.media.PlayRequest());
  }
}

export function seekActiveCast(seconds: number): void {
  const g = getGlobals();
  const media = g.cast?.framework?.CastContext?.getInstance()?.getCurrentSession()?.getMediaSession();
  if (!media || !media.seek || !g.chrome?.cast) return;
  const req = new g.chrome.cast.media.SeekRequest();
  req.currentTime = Math.max(0, seconds);
  media.seek(req);
}

export function getActiveCastDeviceName(): string | null {
  const g = getGlobals();
  try {
    const session = g.cast?.framework?.CastContext?.getInstance()?.getCurrentSession();
    return session ? (session.getCastDevice().friendlyName || 'Chromecast') : null;
  } catch {
    return null;
  }
}
