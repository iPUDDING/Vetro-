/**
 * Single source of truth for app identity so renaming is a one-line edit.
 */
export const APP_CONFIG = {
  name: 'Vetro+',
  slug: 'vetro-plus',
  tagline: 'Tu centro multimedia privado',
  version: '0.3.0',
  userAgent: 'VetroPlusDesktop/0.3.0',
  // Kept for backwards compatibility so existing profiles/library are never lost.
  storageKey: 'vela_media_state_v1',
  defaultWatchedThreshold: 90,
} as const;
