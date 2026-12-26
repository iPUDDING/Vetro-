import { APP_CONFIG } from '../config/app';
import { AppStateSchema, type AppState, type UserProfile } from '../types/media';
import { makeId } from './format';

export const AVATAR_COLORS = ['#F5B942', '#2DD4BF', '#60A5FA', '#F472B6', '#A78BFA', '#FB923C'];

export function createDefaultProfile(name = 'Principal', color = AVATAR_COLORS[0]): UserProfile {
  return {
    id: makeId('profile'),
    name,
    avatarColor: color,
    watchedThresholdPct: APP_CONFIG.defaultWatchedThreshold,
    subtitlePrefs: {
      sizePx: 18,
      color: '#FFFFFF',
      bgOpacity: 0.72,
      defaultOffsetMs: 0,
    },
    library: [
      {
        itemId: 'cc-sintel',
        status: 'plan',
        addedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    collections: [
      {
        id: 'col-favoritos',
        name: 'Favoritas',
        itemIds: ['cc-big-buck-bunny', 'cc-sintel'],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    progress: {
      'cc-big-buck-bunny': {
        itemId: 'cc-big-buck-bunny',
        currentTimeSec: 125,
        durationSec: 634,
        updatedAt: new Date().toISOString(),
        watched: false,
      },
    },
    disabledAddonIds: [],
    recentSearches: [],
    createdAt: new Date().toISOString(),
  };
}

export function createDefaultState(): AppState {
  const defaultProfile = createDefaultProfile('Principal', AVATAR_COLORS[0]);
  return {
    version: 1,
    activeProfileId: defaultProfile.id,
    profiles: [defaultProfile],
    installedAddons: [],
    installedNuvioRepos: [],
    customItems: [],
  };
}

export function loadState(): AppState {
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storageKey);
    if (!raw) return createDefaultState();
    const parsedJson: unknown = JSON.parse(raw);
    const parsed = AppStateSchema.safeParse(parsedJson);
    if (!parsed.success) return createDefaultState();
    const state = parsed.data as AppState;
    if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
      state.activeProfileId = state.profiles[0].id;
    }
    return state;
  } catch {
    // Corrupted or unavailable localStorage falls back cleanly to defaults.
    return createDefaultState();
  }
}

export function saveState(state: AppState): { ok: boolean; error?: string } {
  try {
    // Local blob: URLs are temporary per session, so avoid persisting ephemeral local object URLs
    const serializable: AppState = {
      ...state,
      customItems: state.customItems.filter((item) => !item.streams?.some((s) => s.url.startsWith('blob:'))),
    };
    window.localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(serializable));
    return { ok: true };
  } catch {
    return { ok: false, error: 'No se pudo guardar en el navegador (almacenamiento lleno o bloqueado).' };
  }
}

export function exportStateJson(state: AppState): string {
  const serializable: AppState = {
    ...state,
    customItems: state.customItems.filter((item) => !item.streams?.some((s) => s.url.startsWith('blob:'))),
  };
  return JSON.stringify(serializable, null, 2);
}

export function parseImportedState(rawText: string): AppState {
  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  const parsed = AppStateSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error('El archivo de respaldo no tiene el formato de Vetro+.');
  }
  return parsed.data as AppState;
}
