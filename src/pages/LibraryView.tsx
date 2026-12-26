import { Check, CheckCircle2, Download, FolderPlus, ListChecks, Plus, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MediaCard } from '../components/MediaCard';
import { progressKey } from '../lib/format';
import { useApp } from '../state/store';
import type { LibraryStatus, MediaItem } from '../types/media';

function escapeCsvCell(value: string | number | boolean): string {
  let str = String(value);
  // Mitigate CSV formula injection in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

interface LibraryViewProps {
  onSelectItem: (item: MediaItem) => void;
  onQuickPlay: (item: MediaItem) => void;
  onOpenAddLocal: () => void;
}

type FilterTab = 'all' | LibraryStatus | 'local';
type SortMode = 'recent' | 'title' | 'year' | 'rating';

export function LibraryView({ onSelectItem, onQuickPlay, onOpenAddLocal }: LibraryViewProps) {
  const {
    activeProfile,
    allItems,
    state,
    createCollection,
    deleteCollection,
    markWatched,
    toggleItemInCollection,
  } = useApp();
  const [tab, setTab] = useState<FilterTab>('all');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [sort, setSort] = useState<SortMode>('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [newColName, setNewColName] = useState('');
  const [showNewCol, setShowNewCol] = useState(false);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const clearSelection = () => {
    setSelectedIds([]);
    setSelectMode(false);
  };

  const selectedCollection = activeProfile.collections.find((c) => c.id === selectedCollectionId);

  const availableGenres = useMemo(() => {
    const ids = new Set([
      ...activeProfile.library.map((e) => e.itemId),
      ...state.customItems.map((i) => i.id),
    ]);
    const set = new Set<string>();
    for (const item of allItems) {
      if (!ids.has(item.id)) continue;
      for (const g of item.genres ?? []) {
        if (g.trim()) set.add(g.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeProfile.library, state.customItems, allItems]);

  const items = useMemo(() => {
    const libraryMap = new Map(activeProfile.library.map((e) => [e.itemId, e]));
    let list: MediaItem[] = [];

    if (selectedCollection) {
      const idSet = new Set(selectedCollection.itemIds);
      list = allItems.filter((i) => idSet.has(i.id));
    } else if (tab === 'local') {
      list = state.customItems;
    } else if (tab === 'all') {
      const ids = new Set([
        ...activeProfile.library.map((e) => e.itemId),
        ...state.customItems.map((i) => i.id),
      ]);
      list = allItems.filter((i) => ids.has(i.id));
    } else {
      list = allItems.filter((i) => libraryMap.get(i.id)?.status === tab);
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = list.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (
        genreFilter !== 'all' &&
        !(item.genres ?? []).some((g) => g.toLowerCase() === genreFilter.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.title,
        item.year ? String(item.year) : '',
        ...(item.genres ?? []),
        item.overview ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'year') return (b.year ?? 0) - (a.year ?? 0);
      if (sort === 'rating') return (b.rating ?? 0) - (a.rating ?? 0);
      const aDate = libraryMap.get(a.id)?.updatedAt ?? a.createdAt;
      const bDate = libraryMap.get(b.id)?.updatedAt ?? b.createdAt;
      return aDate < bDate ? 1 : -1;
    });
  }, [
    activeProfile.library,
    allItems,
    state.customItems,
    tab,
    sort,
    selectedCollection,
    searchQuery,
    typeFilter,
    genreFilter,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || typeFilter !== 'all' || genreFilter !== 'all';

  const stats = useMemo(() => {
    const progressEntries = Object.values(activeProfile.progress);
    const totalSeconds = progressEntries.reduce(
      (sum, e) => sum + (e.watched ? e.durationSec : e.currentTimeSec),
      0,
    );
    const watchedCount = progressEntries.filter((e) => e.watched).length;
    const watchingCount = progressEntries.filter(
      (e) => !e.watched && e.currentTimeSec > 5,
    ).length;
    const totalUnique = new Set([
      ...activeProfile.library.map((e) => e.itemId),
      ...state.customItems.map((i) => i.id),
    ]).size;
    return {
      totalUnique,
      watchedCount,
      watchingCount,
      hoursWatched: (totalSeconds / 3600).toFixed(1),
    };
  }, [activeProfile.progress, activeProfile.library, state.customItems]);

  const handleExportCsv = () => {
    const itemMap = new Map(allItems.map((i) => [i.id, i]));
    const rows: string[] = [
      ['Titulo', 'Tipo', 'Ano', 'Estado', 'Progreso (%)', 'Visto', 'Actualizado'].join(','),
    ];
    for (const entry of Object.values(activeProfile.progress)) {
      const item = itemMap.get(entry.itemId);
      const libStatus =
        activeProfile.library.find((l) => l.itemId === entry.itemId)?.status ?? '';
      const pct =
        entry.durationSec > 0
          ? Math.min(100, Math.round((entry.currentTimeSec / entry.durationSec) * 100))
          : 0;
      rows.push(
        [
          escapeCsvCell(item?.title ?? entry.itemId),
          escapeCsvCell(item?.type ?? ''),
          escapeCsvCell(item?.year ?? ''),
          escapeCsvCell(libStatus),
          escapeCsvCell(pct),
          escapeCsvCell(entry.watched ? 'Si' : 'No'),
          escapeCsvCell(entry.updatedAt),
        ].join(','),
      );
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vetro-plus-historial-${activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateCollection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    createCollection(newColName);
    setNewColName('');
    setShowNewCol(false);
  };

  return (
    <div className="flex flex-col gap-6 pb-24 md:pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal tracking-tight text-white">Biblioteca</h1>
          <p className="text-sm text-slate-400">
            Colección personal de <strong className="text-slate-200">{activeProfile.name}</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (selectMode ? clearSelection() : setSelectMode(true))}
            disabled={items.length === 0 && !selectMode}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border transition-colors disabled:opacity-40 ${
              selectMode
                ? 'bg-white text-[#0F1116] border-white font-semibold'
                : 'glass-btn text-white/85 border-white/10'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            {selectMode ? 'Listo' : 'Seleccionar'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={Object.keys(activeProfile.progress).length === 0}
            className="glass-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs text-white/85 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => setShowNewCol((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-100 text-xs font-semibold transition-colors"
          >
            <FolderPlus className="w-4 h-4 text-teal-300" />
            Nueva colección
          </button>
          <button
            type="button"
            onClick={onOpenAddLocal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-white/90 text-[#0F1116] text-sm font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            Agregar video
          </button>
        </div>
      </div>

      {/* Watch stats summary bar (inspired by Kodi / Plex library stats) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['En biblioteca', String(stats.totalUnique)],
          ['Vistos', String(stats.watchedCount)],
          ['En curso', String(stats.watchingCount)],
          ['Horas vistas', `${stats.hoursWatched} h`],
        ].map(([label, value]) => (
          <div
            key={label}
            className="glass-panel rounded-2xl px-4 py-3 flex flex-col gap-0.5"
          >
            <span className="text-[11px] uppercase tracking-wider text-white/45">{label}</span>
            <span className="text-xl font-semibold text-white font-mono">{value}</span>
          </div>
        ))}
      </div>

      {/* Create collection form */}
      {showNewCol && (
        <form
          onSubmit={handleCreateCollection}
          className="rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 p-3 flex flex-col sm:flex-row gap-2 max-w-md"
        >
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Ej. Noche de cine, Animación…"
            maxLength={50}
            className="flex-1 rounded-lg bg-black/35 border border-white/10 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
          />
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0F1116] text-xs font-semibold"
          >
            Crear
          </button>
        </form>
      )}

      {/* Custom collections strip */}
      {activeProfile.collections.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Colecciones:</span>
          {activeProfile.collections.map((col) => {
            const active = selectedCollectionId === col.id;
            return (
              <span
                key={col.id}
                className={`inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full text-xs border transition-colors ${
                  active
                    ? 'bg-teal-400/20 border-teal-400/45 text-teal-200 font-semibold'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/[0.08]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedCollectionId(active ? null : col.id)}
                >
                  {col.name} ({col.itemIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedCollectionId === col.id) setSelectedCollectionId(null);
                    deleteCollection(col.id);
                  }}
                  aria-label={`Eliminar colección ${col.name}`}
                  className="p-1 rounded-full text-slate-500 hover:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['all', 'Todos'],
              ['watching', 'Viendo'],
              ['plan', 'Pendientes'],
              ['completed', 'Vistos'],
              ['local', 'Locales'],
            ] as [FilterTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSelectedCollectionId(null);
                setTab(id);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                !selectedCollection && tab === id
                  ? 'bg-white text-[#0F1116] border-white font-semibold'
                  : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar en tu biblioteca…"
              aria-label="Buscar en tu biblioteca"
              className="w-52 sm:w-60 rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filtrar por tipo"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'movie' | 'series')}
            className="rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 px-3 py-1.5 text-xs text-slate-200 focus:border-white focus:outline-none"
          >
            <option value="all">Todo tipo</option>
            <option value="movie">Películas</option>
            <option value="series">Series</option>
          </select>

          {availableGenres.length > 0 && (
            <select
              aria-label="Filtrar por género"
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value)}
              className="rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 px-3 py-1.5 text-xs text-slate-200 focus:border-white focus:outline-none max-w-[140px]"
            >
              <option value="all">Todos los géneros</option>
              {availableGenres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Ordenar biblioteca"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            className="rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 px-3 py-1.5 text-xs text-slate-200 focus:border-white focus:outline-none"
          >
            <option value="recent">Más recientes</option>
            <option value="title">A–Z</option>
            <option value="year">Año</option>
            <option value="rating">Valoración</option>
          </select>
        </div>
      </div>

      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-white/55 -mt-3">
          <span>
            {items.length} {items.length === 1 ? 'resultado' : 'resultados'}
            {searchQuery.trim() ? ` para “${searchQuery.trim()}”` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setTypeFilter('all');
              setGenreFilter('all');
            }}
            className="text-white/80 hover:text-white underline underline-offset-2"
          >
            Limpiar filtros
          </button>
        </div>
      )}

      {selectMode && (
        <div className="glass-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/85">
            <span className="font-semibold">{selectedIds.length} seleccionados</span>
            <button
              type="button"
              onClick={() => setSelectedIds(items.map((i) => i.id))}
              className="text-white/70 hover:text-white underline underline-offset-2"
            >
              Seleccionar visibles ({items.length})
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-white/55 hover:text-white"
              >
                Ninguno
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => {
                for (const id of selectedIds) markWatched(id, true);
                clearSelection();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-xs font-medium disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Marcar vistos
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => {
                for (const id of selectedIds) markWatched(id, false);
                clearSelection();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white/85 text-xs font-medium disabled:opacity-40"
            >
              No vistos
            </button>
            {activeProfile.collections.length > 0 && (
              <select
                aria-label="Añadir selección a colección"
                defaultValue=""
                disabled={selectedIds.length === 0}
                onChange={(e) => {
                  const colId = e.target.value;
                  if (!colId) return;
                  const col = activeProfile.collections.find((c) => c.id === colId);
                  if (col) {
                    for (const id of selectedIds) {
                      if (!col.itemIds.includes(id)) toggleItemInCollection(colId, id);
                    }
                  }
                  e.target.value = '';
                  clearSelection();
                }}
                className="rounded-full bg-white/10 border border-white/15 px-3 py-1.5 text-xs text-white disabled:opacity-40 focus:outline-none"
              >
                <option value="">+ Añadir a colección…</option>
                {activeProfile.collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {items.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {items.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <div key={item.id} className="relative">
                <MediaCard
                  item={item}
                  progress={activeProfile.progress[progressKey(item.id)]}
                  onSelect={(it) => (selectMode ? toggleSelected(it.id) : onSelectItem(it))}
                  onQuickPlay={!selectMode && item.streams?.length ? onQuickPlay : undefined}
                />
                {selectMode && (
                  <button
                    type="button"
                    onClick={() => toggleSelected(item.id)}
                    aria-label={isSelected ? `Deseleccionar ${item.title}` : `Seleccionar ${item.title}`}
                    className={`absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-full flex items-center justify-center border transition-all ${
                      isSelected
                        ? 'bg-white text-[#0F1116] border-white shadow-lg'
                        : 'bg-black/55 backdrop-blur-md text-transparent border-white/40 hover:border-white'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-10 text-center flex flex-col items-center gap-3">
          <p className="text-sm text-slate-400">
            {selectedCollection
              ? `La colección "${selectedCollection.name}" no tiene títulos aún. Agrégalos desde la ficha de cualquier película o serie.`
              : 'Esta sección de tu biblioteca está vacía.'}
          </p>
          {!selectedCollection && (
            <button
              type="button"
              onClick={onOpenAddLocal}
              className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-slate-100"
            >
              Agregar video local o enlace
            </button>
          )}
        </div>
      )}
    </div>
  );
}
