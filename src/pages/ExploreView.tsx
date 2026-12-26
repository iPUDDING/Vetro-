import { Loader2, RefreshCw, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MediaCard } from '../components/MediaCard';
import { fetchAddonCatalog } from '../lib/addonClient';
import { progressKey } from '../lib/format';
import { isFamilyProfileEnabled, isItemAllowedForFamily } from '../lib/homePrefs';
import { useApp } from '../state/store';
import type { InstalledAddon, MediaItem } from '../types/media';

interface ExploreViewProps {
  onSelectItem: (item: MediaItem) => void;
  onQuickPlay: (item: MediaItem) => void;
}

type TypeFilter = 'all' | 'movie' | 'series' | 'local' | 'addon';

interface CatalogOption {
  key: string;
  label: string;
  addon: InstalledAddon;
  type: string;
  id: string;
}

export function ExploreView({ onSelectItem, onQuickPlay }: ExploreViewProps) {
  const {
    state,
    activeProfile,
    allItems,
    addonLoading,
    addonSyncError,
    refreshAddonCatalogs,
    setAddonItems,
    addRecentSearch,
    removeRecentSearch,
  } = useApp();

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sortMode, setSortMode] = useState<'default' | 'rating' | 'year' | 'title'>('default');
  const [selectedCatalogKey, setSelectedCatalogKey] = useState<string>('all');
  const [catalogItems, setCatalogItems] = useState<MediaItem[] | null>(null);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const catalogOptions = useMemo<CatalogOption[]>(() => {
    const out: CatalogOption[] = [];
    for (const addon of state.installedAddons) {
      if (activeProfile.disabledAddonIds.includes(addon.id)) continue;
      for (const cat of addon.manifest.catalogs) {
        if (cat.extra?.some((e) => e.isRequired) || cat.extraRequired?.length) continue;
        const typeLabel = cat.type === 'movie' ? 'Películas' : cat.type === 'series' ? 'Series' : cat.type;
        out.push({
          key: `${addon.id}:${cat.type}:${cat.id}`,
          label: `${addon.manifest.name} · ${cat.name || cat.id} (${typeLabel})`,
          addon,
          type: cat.type,
          id: cat.id,
        });
      }
    }
    return out.slice(0, 8);
  }, [state.installedAddons, activeProfile.disabledAddonIds]);

  const familyMode = isFamilyProfileEnabled(activeProfile.id);

  const activeSourceItems = useMemo(() => {
    const base =
      selectedCatalogKey !== 'all' && catalogItems !== null ? catalogItems : allItems;
    return familyMode ? base.filter(isItemAllowedForFamily) : base;
  }, [selectedCatalogKey, catalogItems, allItems, familyMode]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    for (const item of activeSourceItems) {
      for (const g of item.genres) set.add(g);
    }
    return ['all', ...Array.from(set).sort()];
  }, [activeSourceItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = activeSourceItems.filter((item) => {
      if (selectedCatalogKey === 'all') {
        if (typeFilter === 'local' && item.source !== 'local') return false;
        if (typeFilter === 'addon' && item.source !== 'addon') return false;
        if ((typeFilter === 'movie' || typeFilter === 'series') && item.type !== typeFilter)
          return false;
      }
      if (genreFilter !== 'all' && !item.genres.includes(genreFilter)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.overview.toLowerCase().includes(q) ||
        item.genres.some((g) => g.toLowerCase().includes(q)) ||
        (item.cast ?? []).some((c) => c.toLowerCase().includes(q))
      );
    });
    if (sortMode === 'default') return list;
    return [...list].sort((a, b) => {
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'year') return (b.year ?? 0) - (a.year ?? 0);
      if (sortMode === 'rating') return (b.rating ?? 0) - (a.rating ?? 0);
      return 0;
    });
  }, [activeSourceItems, selectedCatalogKey, typeFilter, genreFilter, query, sortMode]);

  const handleSelectCatalog = async (option: CatalogOption | null) => {
    setLocalError(null);
    if (!option) {
      setSelectedCatalogKey('all');
      setCatalogItems(null);
      return;
    }
    setSelectedCatalogKey(option.key);
    setGenreFilter('all');
    setLoadingLocal(true);
    try {
      const items = await fetchAddonCatalog(option.addon, option.type, option.id);
      setCatalogItems(items.slice(0, 48));
    } catch (err) {
      setCatalogItems([]);
      setLocalError(
        `${option.addon.manifest.name}: ${err instanceof Error ? err.message : 'no se pudo cargar el catálogo.'}`,
      );
    } finally {
      setLoadingLocal(false);
    }
  };

  const handleSearchAddons = async (searchText: string) => {
    const activeAddons = state.installedAddons.filter(
      (a) => !activeProfile.disabledAddonIds.includes(a.id) && a.manifest.catalogs.length > 0,
    );
    if (activeAddons.length === 0) return;

    setLoadingLocal(true);
    setLocalError(null);
    const collected: MediaItem[] = [];
    const seen = new Set<string>();
    const errors: string[] = [];

    const tasks: Promise<void>[] = [];
    for (const addon of activeAddons) {
      const searchable = addon.manifest.catalogs
        .filter(
          (cat) =>
            cat.extra?.some((e) => e.name === 'search') ||
            cat.extraSupported?.includes('search'),
        )
        .slice(0, 2);

      for (const cat of searchable) {
        tasks.push(
          fetchAddonCatalog(addon, cat.type, cat.id, { search: searchText })
            .then((items) => {
              for (const item of items.slice(0, 24)) {
                const k = `${item.addonId}-${item.type}-${item.id}`;
                if (!seen.has(k)) {
                  seen.add(k);
                  collected.push(item);
                }
              }
            })
            .catch((err) => {
              errors.push(
                `${addon.manifest.name}: ${err instanceof Error ? err.message : 'error al buscar'}`,
              );
            }),
        );
      }
    }

    await Promise.all(tasks);
    if (collected.length > 0) setAddonItems(collected);
    if (errors.length > 0) setLocalError(errors.join(' · '));
    setLoadingLocal(false);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      refreshAddonCatalogs();
      return;
    }
    addRecentSearch(trimmed);
    setSelectedCatalogKey('all');
    setCatalogItems(null);
    if (state.installedAddons.length > 0) handleSearchAddons(trimmed);
  };

  const isBusy = addonLoading || loadingLocal;
  const errorMessage = localError ?? addonSyncError;

  return (
    <div className="flex flex-col gap-6 pb-28 md:pb-14">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-normal tracking-tight text-white">
              Explorar
            </h1>
            {familyMode && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                Modo familiar activo
              </span>
            )}
          </div>
          <p className="text-sm text-white/55">
            Busca en tu catálogo local, muestras abiertas y catálogos en vivo de tus complementos.
          </p>
        </div>

        {catalogOptions.length > 0 && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setSelectedCatalogKey('all');
              setCatalogItems(null);
              refreshAddonCatalogs(true);
            }}
            className="glass-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs text-white/90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            Recargar catálogos
          </button>
        )}
      </div>

      {/* Search bar */}
      <form onSubmit={handleSearchSubmit} className="flex gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-white/45 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar películas, series, géneros o reparto…"
            aria-label="Buscar contenido"
            className="w-full rounded-full bg-white/[0.06] backdrop-blur-xl border border-white/[0.12] pl-11 pr-4 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="px-6 py-2.5 rounded-full bg-white hover:bg-white/90 text-[#0F1116] font-semibold text-sm transition-colors"
        >
          Buscar
        </button>
      </form>

      {/* Recent searches */}
      {activeProfile.recentSearches.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-white/45">Recientes:</span>
          {activeProfile.recentSearches.map((term) => (
            <span
              key={term}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.1] text-xs text-white/80"
            >
              <button type="button" onClick={() => setQuery(term)} className="hover:text-white">
                {term}
              </button>
              <button
                type="button"
                onClick={() => removeRecentSearch(term)}
                aria-label={`Eliminar búsqueda ${term}`}
                className="text-white/40 hover:text-rose-300"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Addon Catalog Switcher pills */}
      {catalogOptions.length > 0 && (
        <div className="flex gap-2 overflow-x-auto shelf-scroll pb-1">
          <button
            type="button"
            onClick={() => handleSelectCatalog(null)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
              selectedCatalogKey === 'all'
                ? 'bg-white text-[#0F1116] border-white font-semibold'
                : 'bg-white/[0.05] text-white/70 border-white/[0.1] hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            Todos los orígenes
          </button>
          {catalogOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => handleSelectCatalog(opt)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
                selectedCatalogKey === opt.key
                  ? 'bg-white text-[#0F1116] border-white font-semibold'
                  : 'bg-white/[0.05] text-white/70 border-white/[0.1] hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Type & Genre filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        {selectedCatalogKey === 'all' &&
          (
            [
              ['all', 'Todo'],
              ['movie', 'Películas'],
              ['series', 'Series'],
              ['local', 'Locales'],
              ['addon', 'Complementos'],
            ] as [TypeFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTypeFilter(id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                typeFilter === id
                  ? 'bg-white/90 text-[#0F1116] border-white font-semibold'
                  : 'bg-white/[0.04] text-white/70 border-white/[0.1] hover:bg-white/[0.08]'
              }`}
            >
              {label}
            </button>
          ))}

        <div className="ml-auto flex items-center gap-2">
          <select
            aria-label="Filtrar por género"
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value)}
            className="rounded-full bg-white/[0.06] backdrop-blur-xl border border-white/[0.12] px-4 py-1.5 text-xs text-white/90 focus:border-white/50 focus:outline-none"
          >
            {genres.map((g) => (
              <option key={g} value={g} className="bg-[#141821] text-white">
                {g === 'all' ? 'Todos los géneros' : g}
              </option>
            ))}
          </select>

          <select
            aria-label="Ordenar resultados"
            value={sortMode}
            onChange={(e) =>
              setSortMode(e.target.value as 'default' | 'rating' | 'year' | 'title')
            }
            className="rounded-full bg-white/[0.06] backdrop-blur-xl border border-white/[0.12] px-4 py-1.5 text-xs text-white/90 focus:border-white/50 focus:outline-none"
          >
            <option value="default" className="bg-[#141821] text-white">Relevancia</option>
            <option value="rating" className="bg-[#141821] text-white">Mejor valoradas</option>
            <option value="year" className="bg-[#141821] text-white">Más recientes</option>
            <option value="title" className="bg-[#141821] text-white">Título A–Z</option>
          </select>
        </div>
      </div>

      {isBusy && (
        <div className="inline-flex items-center gap-2 text-xs text-white/60">
          <Loader2 className="w-4 h-4 animate-spin text-white" />
          Consultando catálogos de tus complementos…
        </div>
      )}

      {errorMessage && (
        <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-2.5">
          {errorMessage}
        </p>
      )}

      {/* Results grid */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
          {filtered.map((item) => (
            <MediaCard
              key={`${item.source}-${item.addonId ?? 'local'}-${item.type}-${item.id}`}
              item={item}
              variant="poster"
              progress={activeProfile.progress[progressKey(item.id)]}
              onSelect={onSelectItem}
              onQuickPlay={item.streams?.length ? onQuickPlay : undefined}
            />
          ))}
        </div>
      ) : (
        <div className="glass-panel rounded-[20px] p-10 text-center">
          <p className="text-sm text-white/55">No encontramos resultados con esos filtros.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setTypeFilter('all');
              setGenreFilter('all');
              setSelectedCatalogKey('all');
              setCatalogItems(null);
            }}
            className="mt-4 px-5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-medium text-white transition-colors"
          >
            Limpiar filtros
          </button>
        </div>
      )}
    </div>
  );
}
