import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { SAMPLE_CATALOG } from '../data/sampleCatalog';
import { fetchAddonCatalog, clearAddonCatalogCache } from '../lib/addonClient';
import { makeId, progressKey } from '../lib/format';
import {
  AVATAR_COLORS,
  createDefaultProfile,
  createDefaultState,
  loadState,
  saveState,
} from '../lib/storage';
import type {
  AddonManifest,
  AppState,
  InstalledAddon,
  InstalledNuvioRepo,
  LibraryStatus,
  MediaItem,
  SubtitlePreferences,
  UserProfile,
} from '../types/media';

interface AppContextValue {
  state: AppState;
  activeProfile: UserProfile;
  allItems: MediaItem[];
  addonItems: MediaItem[];
  addonLoading: boolean;
  addonSyncError: string | null;
  storageWarning: string | null;
  privateMode: boolean;
  togglePrivateMode: () => void;
  setAddonItems: (items: MediaItem[]) => void;
  refreshAddonCatalogs: (bypassCache?: boolean) => Promise<void>;
  selectProfile: (profileId: string) => void;
  createProfile: (name: string, color?: string, lock?: { hash: string; salt: string }) => void;
  renameProfile: (profileId: string, name: string) => void;
  setProfileLock: (profileId: string, lock: { hash: string; salt: string } | null) => void;
  deleteProfile: (profileId: string) => void;
  updateThreshold: (pct: number) => void;
  updateSubtitlePrefs: (prefs: Partial<SubtitlePreferences>) => void;
  toggleLibraryItem: (itemId: string, status?: LibraryStatus) => void;
  removeLibraryItem: (itemId: string) => void;
  getLibraryStatus: (itemId: string) => LibraryStatus | null;
  createCollection: (name: string) => void;
  deleteCollection: (collectionId: string) => void;
  toggleItemInCollection: (collectionId: string, itemId: string) => void;
  recordProgress: (
    itemId: string,
    currentTimeSec: number,
    durationSec: number,
    episodeId?: string,
  ) => void;
  markWatched: (itemId: string, watched: boolean, episodeId?: string) => void;
  clearProgress: (itemId: string, episodeId?: string) => void;
  installAddon: (transportUrl: string, manifest: AddonManifest) => InstalledAddon;
  removeAddon: (addonId: string) => void;
  toggleAddonForProfile: (addonId: string) => void;
  toggleAddonTrust: (addonId: string) => void;
  installNuvioRepo: (repo: InstalledNuvioRepo) => InstalledNuvioRepo;
  removeNuvioRepo: (repoId: string) => void;
  toggleNuvioScraper: (repoId: string, scraperId: string) => void;
  addCustomItem: (item: MediaItem) => void;
  removeCustomItem: (itemId: string) => void;
  addRecentSearch: (query: string) => void;
  removeRecentSearch: (query: string) => void;
  replaceState: (next: AppState) => void;
  resetAllData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState());
  const [addonItems, setAddonItems] = useState<MediaItem[]>([]);
  const [addonLoading, setAddonLoading] = useState(false);
  const [addonSyncError, setAddonSyncError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [privateMode, setPrivateMode] = useState(false);

  const togglePrivateMode = useCallback(() => {
    setPrivateMode((prev) => !prev);
  }, []);

  useEffect(() => {
    const res = saveState(state);
    setStorageWarning(res.ok ? null : (res.error ?? 'Error al guardar cambios.'));
  }, [state]);

  const activeProfile = useMemo(() => {
    return state.profiles.find((p) => p.id === state.activeProfileId) ?? state.profiles[0];
  }, [state.profiles, state.activeProfileId]);

  const enabledCatalogAddonsKey = useMemo(() => {
    return state.installedAddons
      .filter(
        (a) => !activeProfile.disabledAddonIds.includes(a.id) && a.manifest.catalogs.length > 0,
      )
      .map((a) => a.id)
      .sort()
      .join(',');
  }, [state.installedAddons, activeProfile.disabledAddonIds]);

  const refreshAddonCatalogs = useCallback(async (bypassCache = false) => {
    if (bypassCache) clearAddonCatalogCache();
    const activeAddons = state.installedAddons.filter(
      (a) => !activeProfile.disabledAddonIds.includes(a.id) && a.manifest.catalogs.length > 0,
    );
    if (activeAddons.length === 0) {
      setAddonItems([]);
      setAddonSyncError(null);
      return;
    }
    setAddonLoading(true);
    setAddonSyncError(null);
    const collected: MediaItem[] = [];
    const seen = new Set<string>();
    const errors: string[] = [];

    const tasks: Promise<void>[] = [];
    for (const addon of activeAddons) {
      const catalogs = addon.manifest.catalogs
        .filter((cat) => !cat.extra?.some((e) => e.isRequired) && !cat.extraRequired?.length)
        .slice(0, 2);

      for (const cat of catalogs) {
        tasks.push(
          fetchAddonCatalog(addon, cat.type, cat.id, undefined, bypassCache)
            .then((items) => {
              for (const item of items.slice(0, 24)) {
                const key = `${item.addonId}-${item.type}-${item.id}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  collected.push(item);
                }
              }
            })
            .catch((err) => {
              errors.push(
                `${addon.manifest.name}: ${err instanceof Error ? err.message : 'error al cargar'}`,
              );
            }),
        );
      }
    }

    await Promise.all(tasks);
    setAddonItems(collected);
    if (errors.length > 0) setAddonSyncError(errors.join(' · '));
    setAddonLoading(false);
  }, [state.installedAddons, activeProfile.disabledAddonIds]);

  // Automatically hydrate addon catalogs whenever enabled addons change (populates Home & Explore immediately)
  useEffect(() => {
    refreshAddonCatalogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledCatalogAddonsKey]);

  const allItems = useMemo(() => {
    const merged = new Map<string, MediaItem>();
    for (const item of SAMPLE_CATALOG) merged.set(item.id, item);
    for (const item of state.customItems) merged.set(item.id, item);
    for (const item of addonItems) {
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
    return Array.from(merged.values());
  }, [state.customItems, addonItems]);

  const updateActiveProfile = useCallback((updater: (profile: UserProfile) => UserProfile) => {
    setState((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === prev.activeProfileId ? updater(p) : p)),
    }));
  }, []);

  const selectProfile = useCallback((profileId: string) => {
    setState((prev) =>
      prev.profiles.some((p) => p.id === profileId) ? { ...prev, activeProfileId: profileId } : prev,
    );
  }, []);

  const createProfile = useCallback(
    (name: string, color?: string, lock?: { hash: string; salt: string }) => {
      const trimmed = name.trim().slice(0, 40);
      if (!trimmed) return;
      setState((prev) => {
        const nextColor = color ?? AVATAR_COLORS[prev.profiles.length % AVATAR_COLORS.length];
        const profile = createDefaultProfile(trimmed, nextColor);
        profile.library = [];
        profile.collections = [];
        profile.progress = {};
        if (lock) {
          profile.pinHash = lock.hash;
          profile.pinSalt = lock.salt;
        }
        return {
          ...prev,
          activeProfileId: profile.id,
          profiles: [...prev.profiles, profile],
        };
      });
    },
    [],
  );

  const renameProfile = useCallback((profileId: string, name: string) => {
    const trimmed = name.trim().slice(0, 40);
    if (!trimmed) return;
    setState((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === profileId ? { ...p, name: trimmed } : p)),
    }));
  }, []);

  const setProfileLock = useCallback(
    (profileId: string, lock: { hash: string; salt: string } | null) => {
      setState((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.id === profileId
            ? {
                ...p,
                pinHash: lock ? lock.hash : undefined,
                pinSalt: lock ? lock.salt : undefined,
              }
            : p,
        ),
      }));
    },
    [],
  );

  const deleteProfile = useCallback((profileId: string) => {
    setState((prev) => {
      if (prev.profiles.length <= 1) return prev;
      const remaining = prev.profiles.filter((p) => p.id !== profileId);
      const nextActive =
        prev.activeProfileId === profileId ? remaining[0].id : prev.activeProfileId;
      return { ...prev, profiles: remaining, activeProfileId: nextActive };
    });
  }, []);

  const updateThreshold = useCallback(
    (pct: number) => {
      const clamped = Math.min(100, Math.max(80, Math.round(pct)));
      updateActiveProfile((p) => ({ ...p, watchedThresholdPct: clamped }));
    },
    [updateActiveProfile],
  );

  const updateSubtitlePrefs = useCallback(
    (prefs: Partial<SubtitlePreferences>) => {
      updateActiveProfile((p) => ({
        ...p,
        subtitlePrefs: { ...p.subtitlePrefs, ...prefs },
      }));
    },
    [updateActiveProfile],
  );

  const toggleLibraryItem = useCallback(
    (itemId: string, status: LibraryStatus = 'plan') => {
      const now = new Date().toISOString();
      updateActiveProfile((p) => {
        const existing = p.library.find((e) => e.itemId === itemId);
        if (existing) {
          return {
            ...p,
            library: p.library.map((e) =>
              e.itemId === itemId ? { ...e, status, updatedAt: now } : e,
            ),
          };
        }
        return {
          ...p,
          library: [{ itemId, status, addedAt: now, updatedAt: now }, ...p.library],
        };
      });
    },
    [updateActiveProfile],
  );

  const removeLibraryItem = useCallback(
    (itemId: string) => {
      updateActiveProfile((p) => ({
        ...p,
        library: p.library.filter((e) => e.itemId !== itemId),
      }));
    },
    [updateActiveProfile],
  );

  const getLibraryStatus = useCallback(
    (itemId: string): LibraryStatus | null => {
      return activeProfile.library.find((e) => e.itemId === itemId)?.status ?? null;
    },
    [activeProfile.library],
  );

  const createCollection = useCallback(
    (name: string) => {
      const clean = name.trim().slice(0, 50);
      if (!clean) return;
      const now = new Date().toISOString();
      updateActiveProfile((p) => ({
        ...p,
        collections: [
          { id: makeId('col'), name: clean, itemIds: [], createdAt: now, updatedAt: now },
          ...p.collections,
        ],
      }));
    },
    [updateActiveProfile],
  );

  const deleteCollection = useCallback(
    (collectionId: string) => {
      updateActiveProfile((p) => ({
        ...p,
        collections: p.collections.filter((c) => c.id !== collectionId),
      }));
    },
    [updateActiveProfile],
  );

  const toggleItemInCollection = useCallback(
    (collectionId: string, itemId: string) => {
      const now = new Date().toISOString();
      updateActiveProfile((p) => ({
        ...p,
        collections: p.collections.map((c) => {
          if (c.id !== collectionId) return c;
          const exists = c.itemIds.includes(itemId);
          return {
            ...c,
            itemIds: exists ? c.itemIds.filter((id) => id !== itemId) : [...c.itemIds, itemId],
            updatedAt: now,
          };
        }),
      }));
    },
    [updateActiveProfile],
  );

  const recordProgress = useCallback(
    (itemId: string, currentTimeSec: number, durationSec: number, episodeId?: string) => {
      if (privateMode) return;
      if (!Number.isFinite(currentTimeSec) || !Number.isFinite(durationSec) || durationSec <= 0) {
        return;
      }
      const key = progressKey(itemId, episodeId);
      const pct = (currentTimeSec / durationSec) * 100;
      const now = new Date().toISOString();

      updateActiveProfile((p) => {
        const watched = pct >= p.watchedThresholdPct;
        const nextProgress = {
          ...p.progress,
          [key]: {
            itemId,
            episodeId,
            currentTimeSec: watched ? durationSec : Math.max(0, currentTimeSec),
            durationSec,
            updatedAt: now,
            watched,
          },
        };

        const existingLib = p.library.find((e) => e.itemId === itemId);
        let nextLibrary = p.library;
        if (watched && (!existingLib || existingLib.status === 'watching' || existingLib.status === 'plan')) {
          nextLibrary = existingLib
            ? p.library.map((e) =>
                e.itemId === itemId ? { ...e, status: 'completed', updatedAt: now } : e,
              )
            : [{ itemId, status: 'completed', addedAt: now, updatedAt: now }, ...p.library];
        } else if (!watched && currentTimeSec > 10 && (!existingLib || existingLib.status === 'plan')) {
          nextLibrary = existingLib
            ? p.library.map((e) =>
                e.itemId === itemId ? { ...e, status: 'watching', updatedAt: now } : e,
              )
            : [{ itemId, status: 'watching', addedAt: now, updatedAt: now }, ...p.library];
        }

        return { ...p, progress: nextProgress, library: nextLibrary };
      });
    },
    [updateActiveProfile],
  );

  const markWatched = useCallback(
    (itemId: string, watched: boolean, episodeId?: string) => {
      const key = progressKey(itemId, episodeId);
      const now = new Date().toISOString();
      updateActiveProfile((p) => {
        const prevEntry = p.progress[key];
        const nextProgress = { ...p.progress };
        if (watched) {
          nextProgress[key] = {
            itemId,
            episodeId,
            currentTimeSec: prevEntry?.durationSec || 600,
            durationSec: prevEntry?.durationSec || 600,
            updatedAt: now,
            watched: true,
          };
        } else {
          delete nextProgress[key];
        }

        const existingLib = p.library.find((e) => e.itemId === itemId);
        let nextLibrary = p.library;
        if (watched) {
          nextLibrary = existingLib
            ? p.library.map((e) =>
                e.itemId === itemId ? { ...e, status: 'completed', updatedAt: now } : e,
              )
            : [{ itemId, status: 'completed', addedAt: now, updatedAt: now }, ...p.library];
        } else if (existingLib && existingLib.status === 'completed') {
          nextLibrary = p.library.map((e) =>
            e.itemId === itemId ? { ...e, status: 'plan', updatedAt: now } : e,
          );
        }

        return { ...p, progress: nextProgress, library: nextLibrary };
      });
    },
    [updateActiveProfile],
  );

  const clearProgress = useCallback(
    (itemId: string, episodeId?: string) => {
      const key = progressKey(itemId, episodeId);
      updateActiveProfile((p) => {
        const nextProgress = { ...p.progress };
        delete nextProgress[key];
        return { ...p, progress: nextProgress };
      });
    },
    [updateActiveProfile],
  );

  const installAddon = useCallback((transportUrl: string, manifest: AddonManifest) => {
    const installed: InstalledAddon = {
      id: manifest.id || makeId('addon'),
      transportUrl,
      manifest,
      installedAt: new Date().toISOString(),
      trustedForEvents: false,
    };
    setState((prev) => ({
      ...prev,
      installedAddons: [
        installed,
        ...prev.installedAddons.filter((a) => a.id !== installed.id && a.transportUrl !== transportUrl),
      ],
    }));
    return installed;
  }, []);

  const removeAddon = useCallback((addonId: string) => {
    setState((prev) => ({
      ...prev,
      installedAddons: prev.installedAddons.filter((a) => a.id !== addonId),
      profiles: prev.profiles.map((p) => ({
        ...p,
        disabledAddonIds: p.disabledAddonIds.filter((id) => id !== addonId),
      })),
    }));
    setAddonItems((prev) => prev.filter((item) => item.addonId !== addonId));
  }, []);

  const toggleAddonForProfile = useCallback(
    (addonId: string) => {
      updateActiveProfile((p) => {
        const disabled = p.disabledAddonIds.includes(addonId);
        return {
          ...p,
          disabledAddonIds: disabled
            ? p.disabledAddonIds.filter((id) => id !== addonId)
            : [...p.disabledAddonIds, addonId],
        };
      });
    },
    [updateActiveProfile],
  );

  const toggleAddonTrust = useCallback((addonId: string) => {
    setState((prev) => ({
      ...prev,
      installedAddons: prev.installedAddons.map((a) =>
        a.id === addonId ? { ...a, trustedForEvents: !a.trustedForEvents } : a,
      ),
    }));
  }, []);

  const installNuvioRepo = useCallback((repo: InstalledNuvioRepo) => {
    setState((prev) => ({
      ...prev,
      installedNuvioRepos: [
        repo,
        ...prev.installedNuvioRepos.filter(
          (r) => r.id !== repo.id && r.manifestUrl !== repo.manifestUrl,
        ),
      ],
    }));
    return repo;
  }, []);

  const removeNuvioRepo = useCallback((repoId: string) => {
    setState((prev) => ({
      ...prev,
      installedNuvioRepos: prev.installedNuvioRepos.filter((r) => r.id !== repoId),
    }));
  }, []);

  const toggleNuvioScraper = useCallback((repoId: string, scraperId: string) => {
    setState((prev) => ({
      ...prev,
      installedNuvioRepos: prev.installedNuvioRepos.map((repo) => {
        if (repo.id !== repoId) return repo;
        const disabled = repo.disabledScraperIds.includes(scraperId);
        return {
          ...repo,
          disabledScraperIds: disabled
            ? repo.disabledScraperIds.filter((id) => id !== scraperId)
            : [...repo.disabledScraperIds, scraperId],
        };
      }),
    }));
  }, []);

  const addCustomItem = useCallback((item: MediaItem) => {
    setState((prev) => ({
      ...prev,
      customItems: [item, ...prev.customItems.filter((i) => i.id !== item.id)],
    }));
  }, []);

  const removeCustomItem = useCallback((itemId: string) => {
    setState((prev) => ({
      ...prev,
      customItems: prev.customItems.filter((i) => i.id !== itemId),
      profiles: prev.profiles.map((p) => {
        const nextProgress = { ...p.progress };
        for (const key of Object.keys(nextProgress)) {
          if (key === itemId || key.startsWith(`${itemId}::`)) delete nextProgress[key];
        }
        return {
          ...p,
          library: p.library.filter((e) => e.itemId !== itemId),
          collections: p.collections.map((c) => ({
            ...c,
            itemIds: c.itemIds.filter((id) => id !== itemId),
          })),
          progress: nextProgress,
        };
      }),
    }));
  }, []);

  const addRecentSearch = useCallback(
    (query: string) => {
      const clean = query.trim();
      if (clean.length < 2) return;
      updateActiveProfile((p) => ({
        ...p,
        recentSearches: [clean, ...p.recentSearches.filter((q) => q !== clean)].slice(0, 8),
      }));
    },
    [updateActiveProfile],
  );

  const removeRecentSearch = useCallback(
    (query: string) => {
      updateActiveProfile((p) => ({
        ...p,
        recentSearches: p.recentSearches.filter((q) => q !== query),
      }));
    },
    [updateActiveProfile],
  );

  const replaceState = useCallback((next: AppState) => {
    setState(next);
  }, []);

  const resetAllData = useCallback(() => {
    setAddonItems([]);
    setState(createDefaultState());
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      activeProfile,
      allItems,
      addonItems,
      addonLoading,
      addonSyncError,
      storageWarning,
      privateMode,
      togglePrivateMode,
      setAddonItems,
      refreshAddonCatalogs,
      selectProfile,
      createProfile,
      renameProfile,
      setProfileLock,
      deleteProfile,
      updateThreshold,
      updateSubtitlePrefs,
      toggleLibraryItem,
      removeLibraryItem,
      getLibraryStatus,
      createCollection,
      deleteCollection,
      toggleItemInCollection,
      recordProgress,
      markWatched,
      clearProgress,
      installAddon,
      removeAddon,
      toggleAddonForProfile,
      toggleAddonTrust,
      installNuvioRepo,
      removeNuvioRepo,
      toggleNuvioScraper,
      addCustomItem,
      removeCustomItem,
      addRecentSearch,
      removeRecentSearch,
      replaceState,
      resetAllData,
    }),
    [
      state,
      activeProfile,
      allItems,
      addonItems,
      addonLoading,
      addonSyncError,
      storageWarning,
      privateMode,
      togglePrivateMode,
      refreshAddonCatalogs,
      selectProfile,
      createProfile,
      renameProfile,
      setProfileLock,
      deleteProfile,
      updateThreshold,
      updateSubtitlePrefs,
      toggleLibraryItem,
      removeLibraryItem,
      getLibraryStatus,
      createCollection,
      deleteCollection,
      toggleItemInCollection,
      recordProgress,
      markWatched,
      clearProgress,
      installAddon,
      removeAddon,
      toggleAddonForProfile,
      toggleAddonTrust,
      installNuvioRepo,
      removeNuvioRepo,
      toggleNuvioScraper,
      addCustomItem,
      removeCustomItem,
      addRecentSearch,
      removeRecentSearch,
      replaceState,
      resetAllData,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
