import { Check, ChevronLeft, ChevronRight, Info, Loader2, Play, Plus, RefreshCw, Shuffle, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MediaCard } from '../components/MediaCard';
import { formatDuration, formatMinutes, progressKey } from '../lib/format';
import {
  isFamilyProfileEnabled,
  isItemAllowedForFamily,
  loadHomePrefs,
  type HomeShelfId,
} from '../lib/homePrefs';
import { useApp } from '../state/store';
import type { MediaItem } from '../types/media';

interface HomeViewProps {
  onSelectItem: (item: MediaItem) => void;
  onQuickPlay: (item: MediaItem) => void;
  onOpenAddLocal: () => void;
}

export function HomeView({ onSelectItem, onQuickPlay, onOpenAddLocal }: HomeViewProps) {
  const {
    allItems,
    addonItems,
    addonLoading,
    addonSyncError,
    refreshAddonCatalogs,
    state,
    activeProfile,
    getLibraryStatus,
    toggleLibraryItem,
    removeLibraryItem,
    clearProgress,
  } = useApp();

  const homePrefs = useMemo(() => loadHomePrefs(), []);
  const familyMode = isFamilyProfileEnabled(activeProfile.id);

  const visibleItems = useMemo(
    () => (familyMode ? allItems.filter(isItemAllowedForFamily) : allItems),
    [allItems, familyMode],
  );
  const visibleAddonItems = useMemo(
    () => (familyMode ? addonItems.filter(isItemAllowedForFamily) : addonItems),
    [addonItems, familyMode],
  );

  // Up to 5 featured titles for the editorial rotating hero carousel
  const heroSlides = useMemo(() => {
    const withArt = visibleItems.filter((i) => i.backdrop || i.poster);
    const ordered = [
      ...withArt.filter((i) => i.source === 'builtin').slice(0, 3),
      ...withArt.filter((i) => i.source === 'local').slice(0, 1),
      ...withArt.filter((i) => i.source === 'addon' && i.backdrop).slice(0, 2),
    ];
    const unique: MediaItem[] = [];
    const seen = new Set<string>();
    for (const item of ordered) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        unique.push(item);
      }
    }
    return unique.length > 0 ? unique.slice(0, 5) : visibleItems.slice(0, 1);
  }, [visibleItems]);

  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const safeHeroIndex = heroSlides.length > 0 ? heroIndex % heroSlides.length : 0;
  const heroItem = heroSlides[safeHeroIndex];
  const heroProgress = heroItem ? activeProfile.progress[progressKey(heroItem.id)] : undefined;
  const heroInLibrary = heroItem ? Boolean(getLibraryStatus(heroItem.id)) : false;

  useEffect(() => {
    if (heroSlides.length <= 1 || heroPaused) return;
    const timer = window.setInterval(() => {
      setHeroIndex((idx) => (idx + 1) % heroSlides.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [heroSlides.length, heroPaused]);

  const continueWatching = useMemo(() => {
    const entries = Object.values(activeProfile.progress)
      .filter((entry) => !entry.watched && entry.currentTimeSec > 5 && entry.durationSec > 0)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

    const results: { item: MediaItem; progress: (typeof entries)[number] }[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      if (seen.has(entry.itemId)) continue;
      const item = visibleItems.find((i) => i.id === entry.itemId);
      if (item) {
        seen.add(item.id);
        results.push({ item, progress: entry });
      }
    }
    return results;
  }, [activeProfile.progress, visibleItems]);

  const localItems = useMemo(
    () => (familyMode ? state.customItems.filter(isItemAllowedForFamily) : state.customItems),
    [state.customItems, familyMode],
  );
  const builtinItems = useMemo(
    () => visibleItems.filter((i) => i.source === 'builtin'),
    [visibleItems],
  );

  const shelves: Record<HomeShelfId, ReactNode> = {
    continueWatching:
      homePrefs.showContinueWatching && continueWatching.length > 0 ? (
        <section key="continueWatching" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
              Continuar viendo
            </h2>
            <span className="text-xs text-white/45">{continueWatching.length} en curso</span>
          </div>
          <div className="flex gap-5 overflow-x-auto shelf-scroll pb-3">
            {continueWatching.map(({ item, progress }) => {
              const pct = Math.min(
                100,
                Math.round((progress.currentTimeSec / progress.durationSec) * 100),
              );
              const remainingMin = Math.max(
                1,
                Math.round((progress.durationSec - progress.currentTimeSec) / 60),
              );
              return (
                <div
                  key={item.id}
                  className="group relative w-72 sm:w-80 shrink-0 flex flex-col gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onQuickPlay(item)}
                    className="block w-full text-left"
                  >
                    <div className="relative aspect-[16/9] w-full rounded-[18px] overflow-hidden bg-[#171B24] border border-white/[0.1] group-hover:border-white/30 transition-all duration-300 shadow-[0_14px_34px_rgba(0,0,0,0.4)]">
                      {item.backdrop || item.poster ? (
                        <img
                          src={item.backdrop ?? item.poster}
                          alt={item.title}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                        />
                      ) : null}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                      <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <span className="w-12 h-12 rounded-full bg-white text-[#0F1116] flex items-center justify-center shadow-2xl">
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </span>
                      </span>
                      <div className="absolute bottom-3 inset-x-3 h-[3px] rounded-full bg-white/30 overflow-hidden">
                        <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="pt-2.5 px-0.5">
                      <h3 className="text-[13.5px] font-medium text-white truncate">{item.title}</h3>
                      <p className="text-xs text-white/50 mt-0.5 flex items-center justify-between">
                        <span>{pct}% visto</span>
                        <span>Quedan {remainingMin} min</span>
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => clearProgress(item.id, progress.episodeId)}
                    aria-label={`Quitar ${item.title} de continuar viendo`}
                    className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-black/55 backdrop-blur-md text-white/75 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null,

    openCatalog: homePrefs.showOpenCatalog ? (
      <section key="openCatalog" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
              Selección abierta
            </h2>
            <p className="text-xs text-white/50 mt-0.5">
              Obras Creative Commons y señales de prueba listas para reproducir o transmitir.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
          {builtinItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              variant="wide"
              progress={activeProfile.progress[progressKey(item.id)]}
              onSelect={onSelectItem}
              onQuickPlay={onQuickPlay}
            />
          ))}
        </div>
      </section>
    ) : null,

    localLibrary: homePrefs.showLocalLibrary ? (
      <section key="localLibrary" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
              Tu biblioteca local
            </h2>
            <p className="text-xs text-white/50 mt-0.5">
              Videos de tu disco (MP4/WebM), subtítulos SRT/VTT, listas HLS o archivos .strm.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddLocal}
            className="glass-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-white text-xs font-medium shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Agregar video
          </button>
        </div>

        {localItems.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
            {localItems.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                variant="wide"
                progress={activeProfile.progress[progressKey(item.id)]}
                onSelect={onSelectItem}
                onQuickPlay={onQuickPlay}
              />
            ))}
          </div>
        ) : (
          <div className="glass-panel rounded-[20px] p-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <p className="text-sm text-white/60 max-w-xl">
              Todavía no agregaste videos propios. Elige un archivo de tu equipo o importa una
              ficha Kodi <code className="text-white/85">.nfo</code> para completar sus datos.
            </p>
            <button
              type="button"
              onClick={onOpenAddLocal}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-white/90 text-[#0F1116] text-xs font-semibold transition-colors shrink-0"
            >
              Elegir primer video
            </button>
          </div>
        )}
      </section>
    ) : null,

    addonCatalogs:
      homePrefs.showAddonCatalogs && (addonLoading || visibleAddonItems.length > 0 || addonSyncError) ? (
        <section key="addonCatalogs" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-semibold text-white tracking-tight flex items-center gap-2.5">
                Desde tus complementos
                {addonLoading && <Loader2 className="w-4 h-4 animate-spin text-white/60" />}
              </h2>
              <p className="text-xs text-white/50 mt-0.5">
                Catálogos en vivo sincronizados automáticamente desde tus complementos activos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => refreshAddonCatalogs(true)}
              disabled={addonLoading}
              className="glass-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs text-white/85 disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${addonLoading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
          {addonSyncError && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-2.5">
              {addonSyncError}
            </p>
          )}
          {visibleAddonItems.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {visibleAddonItems.slice(0, 20).map((item) => (
                <MediaCard
                  key={`${item.addonId}-${item.type}-${item.id}`}
                  item={item}
                  variant="poster"
                  progress={activeProfile.progress[progressKey(item.id)]}
                  onSelect={onSelectItem}
                />
              ))}
            </div>
          )}
        </section>
      ) : null,
  };

  return (
    <div className="flex flex-col pb-28 md:pb-16">
      {/* Full-bleed Edge-to-Edge Editorial Hero Carousel (Apple TV+ style) */}
      {homePrefs.showHero && heroItem && (
        <section
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          className="group relative w-full min-h-[68vh] sm:min-h-[76vh] max-h-[780px] flex items-end overflow-hidden bg-[#0F1116]"
        >
          {(heroItem.backdrop ?? heroItem.poster) && (
            <img
              key={heroItem.id}
              src={heroItem.backdrop ?? heroItem.poster}
              alt=""
              className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01] transition-opacity duration-700"
            />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-[#0F1116] via-[#0F1116]/35 to-[#0F1116]/45" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F1116]/85 via-[#0F1116]/25 to-transparent" />

          {heroSlides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setHeroIndex((idx) => (idx - 1 + heroSlides.length) % heroSlides.length)
                }
                aria-label="Destacado anterior"
                className="hidden sm:flex glass-btn absolute left-6 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setHeroIndex((idx) => (idx + 1) % heroSlides.length)}
                aria-label="Siguiente destacado"
                className="hidden sm:flex glass-btn absolute right-6 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div className="relative z-10 w-full max-w-[1440px] mx-auto px-5 sm:px-10 pb-12 sm:pb-16 pt-32 flex items-end justify-between gap-6">
            <div className="max-w-xl flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] uppercase tracking-[0.22em] text-white/70 font-medium">
                  {[
                    heroItem.genres[0] ?? 'Selección destacada',
                    heroItem.year,
                    heroItem.runtimeMin ? formatMinutes(heroItem.runtimeMin) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {familyMode && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
                    Familiar
                  </span>
                )}
              </div>

              <h1 className="font-editorial text-4xl sm:text-6xl font-normal leading-[1.06] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)]">
                {heroItem.title}
              </h1>

              <p className="text-sm sm:text-[15px] text-white/75 leading-relaxed line-clamp-2 max-w-lg">
                {heroItem.overview}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => onQuickPlay(heroItem)}
                  className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-white hover:bg-white/90 text-[#0F1116] font-semibold text-sm shadow-[0_8px_28px_rgba(0,0,0,0.35)] transition-all hover:scale-[1.02]"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {heroProgress && !heroProgress.watched && heroProgress.currentTimeSec > 5
                    ? `Reanudar · ${formatDuration(heroProgress.currentTimeSec)}`
                    : 'Reproducir'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    heroInLibrary
                      ? removeLibraryItem(heroItem.id)
                      : toggleLibraryItem(heroItem.id, 'plan')
                  }
                  title={heroInLibrary ? 'Quitar de mi biblioteca' : 'Agregar a mi biblioteca'}
                  aria-label={heroInLibrary ? 'En tu biblioteca' : 'Agregar a mi biblioteca'}
                  className={`w-11 h-11 rounded-full flex items-center justify-center transition-all ${
                    heroInLibrary
                      ? 'bg-white/90 text-[#0F1116] shadow-lg'
                      : 'glass-btn text-white'
                  }`}
                >
                  {heroInLibrary ? <Check className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={() => onSelectItem(heroItem)}
                  title="Más detalles"
                  aria-label="Más detalles"
                  className="glass-btn w-11 h-11 rounded-full flex items-center justify-center text-white"
                >
                  <Info className="w-4 h-4" />
                </button>

                {visibleItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const unwatched = visibleItems.filter(
                        (i) => !activeProfile.progress[progressKey(i.id)]?.watched,
                      );
                      const pool = unwatched.length > 0 ? unwatched : visibleItems;
                      const pick = pool[Math.floor(Math.random() * pool.length)];
                      if (pick) onSelectItem(pick);
                    }}
                    title="Sorpréndeme (elegir un título al azar)"
                    aria-label="Elegir un título al azar"
                    className="glass-btn h-11 px-4 rounded-full inline-flex items-center gap-2 text-xs font-medium text-white/90"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sorpréndeme</span>
                  </button>
                )}
              </div>
            </div>

            {heroSlides.length > 1 && (
              <div
                className="flex items-center gap-1.5 glass-pill rounded-full px-3 py-2 shrink-0"
                aria-label="Selector de destacados"
              >
                {heroSlides.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Ver ${slide.title}`}
                    aria-current={idx === safeHeroIndex ? 'true' : undefined}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      idx === safeHeroIndex
                        ? 'w-6 bg-white'
                        : 'w-1.5 bg-white/40 hover:bg-white/70'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* User-ordered Editorial Content Shelves */}
      <div
        className={`w-full max-w-[1440px] mx-auto px-5 sm:px-10 flex flex-col gap-12 relative z-10 ${
          homePrefs.showHero ? '-mt-2' : 'pt-28'
        }`}
      >
        {homePrefs.shelfOrder.map((shelfId) => shelves[shelfId])}
      </div>
    </div>
  );
}
