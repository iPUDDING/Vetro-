export type HomeShelfId =
  | 'continueWatching'
  | 'openCatalog'
  | 'localLibrary'
  | 'addonCatalogs';

export const DEFAULT_SHELF_ORDER: HomeShelfId[] = [
  'continueWatching',
  'openCatalog',
  'localLibrary',
  'addonCatalogs',
];

export interface HomePreferences {
  showHero: boolean;
  showContinueWatching: boolean;
  showOpenCatalog: boolean;
  showLocalLibrary: boolean;
  showAddonCatalogs: boolean;
  shelfOrder: HomeShelfId[];
}

export const DEFAULT_HOME_PREFS: HomePreferences = {
  showHero: true,
  showContinueWatching: true,
  showOpenCatalog: true,
  showLocalLibrary: true,
  showAddonCatalogs: true,
  shelfOrder: [...DEFAULT_SHELF_ORDER],
};

const HOME_PREFS_KEY = 'vela_home_prefs_v1';
const SUB_LANG_KEY = 'vela_preferred_sub_lang';
const PARENTAL_KEY = 'vela_parental_profiles_v1';
const RATINGS_KEY = 'vela_user_ratings_v1';

const VALID_SHELVES = new Set<HomeShelfId>(DEFAULT_SHELF_ORDER);

function normalizeShelfOrder(raw: unknown): HomeShelfId[] {
  const out: HomeShelfId[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id === 'string' && VALID_SHELVES.has(id as HomeShelfId)) {
        const shelfId = id as HomeShelfId;
        if (!out.includes(shelfId)) out.push(shelfId);
      }
    }
  }
  for (const fallback of DEFAULT_SHELF_ORDER) {
    if (!out.includes(fallback)) out.push(fallback);
  }
  return out;
}

export function loadHomePrefs(): HomePreferences {
  try {
    const raw = localStorage.getItem(HOME_PREFS_KEY);
    if (!raw) return { ...DEFAULT_HOME_PREFS, shelfOrder: [...DEFAULT_SHELF_ORDER] };
    const parsed = JSON.parse(raw) as Partial<HomePreferences>;
    return {
      showHero: parsed.showHero ?? true,
      showContinueWatching: parsed.showContinueWatching ?? true,
      showOpenCatalog: parsed.showOpenCatalog ?? true,
      showLocalLibrary: parsed.showLocalLibrary ?? true,
      showAddonCatalogs: parsed.showAddonCatalogs ?? true,
      shelfOrder: normalizeShelfOrder(parsed.shelfOrder),
    };
  } catch {
    return { ...DEFAULT_HOME_PREFS, shelfOrder: [...DEFAULT_SHELF_ORDER] };
  }
}

export function saveHomePrefs(prefs: HomePreferences): void {
  try {
    localStorage.setItem(HOME_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPreferredSubLang(): string {
  try {
    return localStorage.getItem(SUB_LANG_KEY) || 'es';
  } catch {
    return 'es';
  }
}

export function savePreferredSubLang(lang: string): void {
  try {
    localStorage.setItem(SUB_LANG_KEY, lang);
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Matches OpenSubtitles / ISO-639-1 / ISO-639-2 / label codes against a preferred language.
 */
export function trackMatchesLanguage(
  track: { lang?: string; label?: string },
  preferred: string,
): boolean {
  if (!preferred || preferred === 'all') return true;
  const hay = `${track.lang ?? ''} ${track.label ?? ''}`.toLowerCase();
  const aliases: Record<string, string[]> = {
    es: ['es', 'spa', 'spanish', 'español', 'espanol', 'castellano', 'latino'],
    en: ['en', 'eng', 'english', 'inglés', 'ingles'],
    pt: ['pt', 'por', 'pob', 'portuguese', 'português', 'portugues', 'brasil'],
    fr: ['fr', 'fre', 'fra', 'french', 'francés', 'frances'],
  };
  const keys = aliases[preferred] ?? [preferred.toLowerCase()];
  return keys.some((k) => new RegExp(`(^|[^a-z])${k}([^a-z]|$)`, 'i').test(hay));
}

export function loadParentalProfiles(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PARENTAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'boolean') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveParentalProfiles(map: Record<string, boolean>): void {
  try {
    const clean: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(map)) {
      if (typeof v === 'boolean') clean[k] = v;
    }
    localStorage.setItem(PARENTAL_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function isFamilyProfileEnabled(profileId: string): boolean {
  return Boolean(loadParentalProfiles()[profileId]);
}

export function setFamilyProfileEnabled(profileId: string, enabled: boolean): void {
  const map = loadParentalProfiles();
  map[profileId] = enabled;
  saveParentalProfiles(map);
}

const MATURE_TERMS = [
  'adult',
  'erotic',
  'erótico',
  'xxx',
  'nc-17',
  '18+',
  'horror',
  'terror',
  'gore',
  'slasher',
  'porn',
];

/**
 * Basic client-side family filter based on available genres and metadata text.
 */
export function isItemAllowedForFamily(item: {
  genres?: string[];
  title?: string;
  overview?: string;
}): boolean {
  const hay = [
    ...(item.genres ?? []),
    item.title ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return !MATURE_TERMS.some((term) => new RegExp(`(^|[^a-z0-9])${term.replace('+', '\\+')}([^a-z0-9]|$)`, 'i').test(hay));
}

export function loadAllUserRatings(): Record<string, Record<string, number>> {
  try {
    const raw = localStorage.getItem(RATINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, Record<string, number>> = {};
    for (const [profileId, entries] of Object.entries(parsed)) {
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
      const clean: Record<string, number> = {};
      for (const [itemId, score] of Object.entries(entries)) {
        if (typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 5) {
          clean[itemId] = score;
        }
      }
      out[profileId] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveAllUserRatings(map: Record<string, Record<string, number>>): void {
  try {
    const clean: Record<string, Record<string, number>> = {};
    for (const [profileId, entries] of Object.entries(map)) {
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
      const inner: Record<string, number> = {};
      for (const [itemId, score] of Object.entries(entries)) {
        if (typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 5) {
          inner[itemId] = score;
        }
      }
      clean[profileId] = inner;
    }
    localStorage.setItem(RATINGS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function getUserRating(profileId: string, itemId: string): number {
  return loadAllUserRatings()[profileId]?.[itemId] ?? 0;
}

export function setUserRating(profileId: string, itemId: string, score: number): void {
  const all = loadAllUserRatings();
  const nextProfile = { ...(all[profileId] ?? {}) };
  if (score >= 1 && score <= 5) nextProfile[itemId] = Math.round(score);
  else delete nextProfile[itemId];
  all[profileId] = nextProfile;
  saveAllUserRatings(all);
}
