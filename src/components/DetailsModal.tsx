import {
  Bookmark,
  BookmarkCheck,
  Cast,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FolderPlus,
  Loader2,
  Play,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  addonSupportsResource,
  fetchAddonMeta,
  fetchAddonStreams,
  fetchAddonSubtitles,
} from '../lib/addonClient';
import {
  buildNuvioArgs,
  fetchNuvioScraperStreams,
  scraperSupportsType,
} from '../lib/nuvioClient';
import { startCastSession } from '../lib/chromecast';
import { formatDuration, formatMinutes, progressKey } from '../lib/format';
import { getUserRating, setUserRating } from '../lib/homePrefs';
import { dedupeAndSortStreams } from '../lib/streamUtils';
import { isTauriDesktop, openExternalPlayer } from '../lib/tauriBridge';
import { useApp } from '../state/store';
import type { EpisodeItem, MediaItem, StreamSource, SubtitleTrack } from '../types/media';

interface DetailsModalProps {
  item: MediaItem;
  onClose: () => void;
  onPlay: (
    item: MediaItem,
    stream: StreamSource,
    availableStreams: StreamSource[],
    subtitles: SubtitleTrack[],
    episode?: EpisodeItem,
  ) => void;
}

interface AddonGroupState {
  addonId: string;
  addonName: string;
  sourceKind?: 'stremio' | 'nuvio';
  loading: boolean;
  error: string | null;
  streams: StreamSource[];
  removedDupes?: number;
}

export function DetailsModal({ item, onClose, onPlay }: DetailsModalProps) {
  const {
    state,
    activeProfile,
    getLibraryStatus,
    toggleLibraryItem,
    removeLibraryItem,
    toggleItemInCollection,
    markWatched,
    clearProgress,
    removeCustomItem,
  } = useApp();

  const [hydratedMeta, setHydratedMeta] = useState<Partial<MediaItem> | null>(null);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(
    item.episodes?.[0]?.id ?? null,
  );
  const [addonGroups, setAddonGroups] = useState<AddonGroupState[]>([]);
  const [addonSubtitles, setAddonSubtitles] = useState<SubtitleTrack[]>([]);
  const [castFeedback, setCastFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [castingBusy, setCastingBusy] = useState(false);
  const [streamFilter, setStreamFilter] = useState<
    'all' | 'direct' | 'hls' | '4k' | '1080p' | 'external'
  >('all');
  const [copiedStreamId, setCopiedStreamId] = useState<string | null>(null);
  const [copiedTitle, setCopiedTitle] = useState(false);
  const [myRating, setMyRating] = useState<number>(() =>
    getUserRating(activeProfile.id, item.id),
  );

  useEffect(() => {
    setMyRating(getUserRating(activeProfile.id, item.id));
  }, [activeProfile.id, item.id]);

  const copyTitleInfo = async () => {
    const label = mergedItem.year ? `${mergedItem.title} (${mergedItem.year})` : mergedItem.title;
    try {
      await navigator.clipboard.writeText(label);
      setCopiedTitle(true);
      window.setTimeout(() => setCopiedTitle(false), 1800);
    } catch {
      // Clipboard blocked in some sandbox contexts
    }
  };

  const copyStreamUrl = async (stream: StreamSource) => {
    try {
      await navigator.clipboard.writeText(stream.url);
      setCopiedStreamId(stream.id);
      window.setTimeout(() => setCopiedStreamId((cur) => (cur === stream.id ? null : cur)), 1800);
    } catch {
      // Clipboard blocked in some sandbox contexts
    }
  };

  const matchesStreamFilter = (stream: StreamSource) => {
    if (streamFilter === 'all') return true;
    const text = `${stream.title} ${stream.quality ?? ''}`.toLowerCase();
    if (streamFilter === 'direct') return !stream.external;
    if (streamFilter === 'hls') return stream.format === 'hls' || text.includes('hls');
    if (streamFilter === '4k') return text.includes('4k') || text.includes('2160');
    if (streamFilter === '1080p') return text.includes('1080');
    if (streamFilter === 'external') return Boolean(stream.external);
    return true;
  };

  const mergedItem = useMemo<MediaItem>(
    () => ({
      ...item,
      ...(hydratedMeta ?? {}),
      overview: hydratedMeta?.overview || item.overview,
      genres: hydratedMeta?.genres?.length ? hydratedMeta.genres : item.genres,
      episodes: hydratedMeta?.episodes?.length ? hydratedMeta.episodes : item.episodes,
    }),
    [item, hydratedMeta],
  );

  const selectedEpisode = useMemo(
    () => mergedItem.episodes?.find((ep) => ep.id === selectedEpisodeId) ?? mergedItem.episodes?.[0],
    [mergedItem.episodes, selectedEpisodeId],
  );

  const activeVideoId = selectedEpisode?.id ?? mergedItem.id;
  const queryLookupId = selectedEpisode?.id ?? mergedItem.imdbId ?? mergedItem.id;
  const activeProgress = activeProfile.progress[progressKey(mergedItem.id, selectedEpisode?.id)];
  const libStatus = getLibraryStatus(mergedItem.id);

  // Close with Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Enrich metadata from any enabled addon that supports "meta" (e.g. Cinemeta)
  useEffect(() => {
    const metaId = item.imdbId ?? item.id;
    const metaAddons = state.installedAddons.filter(
      (a) =>
        !activeProfile.disabledAddonIds.includes(a.id) &&
        addonSupportsResource(a.manifest, 'meta', item.type, metaId),
    );
    if (metaAddons.length === 0) return;

    // Prefer the addon that owns the item first, then fallback to others (e.g. Cinemeta)
    const ordered = [...metaAddons].sort((a, b) =>
      a.id === item.addonId ? -1 : b.id === item.addonId ? 1 : 0,
    );

    let cancelled = false;
    (async () => {
      for (const addon of ordered) {
        try {
          const meta = await fetchAddonMeta(addon, item.type, metaId);
          if (!cancelled && meta) {
            setHydratedMeta(meta);
            if (meta.episodes?.length && !selectedEpisodeId) {
              setSelectedEpisodeId(meta.episodes[0].id);
            }
            break;
          }
        } catch {
          // Try next meta addon
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.imdbId, item.type, item.addonId, state.installedAddons, activeProfile.disabledAddonIds]);

  // Fetch streams independently per addon (Nuvio pattern: one slow addon never blocks others)
  useEffect(() => {
    const enabledStreamAddons = state.installedAddons.filter(
      (addon) =>
        !activeProfile.disabledAddonIds.includes(addon.id) &&
        addonSupportsResource(addon.manifest, 'stream', mergedItem.type, queryLookupId),
    );

    const nuvioArgs = buildNuvioArgs(
      mergedItem,
      queryLookupId,
      selectedEpisode?.season,
      selectedEpisode?.episode,
    );
    const enabledNuvioScrapers = state.installedNuvioRepos.flatMap((repo) =>
      repo.manifest.scrapers
        .filter(
          (scraper) =>
            scraper.enabled !== false &&
            !repo.disabledScraperIds.includes(scraper.id) &&
            scraperSupportsType(scraper, nuvioArgs.mediaType),
        )
        .map((scraper) => ({
          groupId: `${repo.id}:${scraper.id}`,
          repo,
          scraper,
        })),
    );

    const initialGroups: AddonGroupState[] = [
      ...enabledStreamAddons.map((addon) => ({
        addonId: addon.id,
        addonName: addon.manifest.name,
        sourceKind: 'stremio' as const,
        loading: true,
        error: null,
        streams: [],
      })),
      ...enabledNuvioScrapers.map(({ groupId, scraper }) => ({
        addonId: groupId,
        addonName: scraper.name,
        sourceKind: 'nuvio' as const,
        loading: true,
        error: null,
        streams: [],
      })),
    ];

    setAddonGroups(initialGroups);

    let cancelled = false;

    for (const addon of enabledStreamAddons) {
      fetchAddonStreams(addon, mergedItem.type, queryLookupId)
        .then((rawStreams) => {
          if (cancelled) return;
          const { streams, removedCount } = dedupeAndSortStreams(rawStreams);
          setAddonGroups((prev) =>
            prev.map((g) =>
              g.addonId === addon.id
                ? { ...g, loading: false, streams, removedDupes: removedCount, error: null }
                : g,
            ),
          );
        })
        .catch((err) => {
          if (cancelled) return;
          setAddonGroups((prev) =>
            prev.map((g) =>
              g.addonId === addon.id
                ? {
                    ...g,
                    loading: false,
                    error: err instanceof Error ? err.message : 'Error al consultar fuentes.',
                  }
                : g,
            ),
          );
        });
    }

    for (const { groupId, repo, scraper } of enabledNuvioScrapers) {
      fetchNuvioScraperStreams(repo, scraper, nuvioArgs)
        .then((rawStreams) => {
          if (cancelled) return;
          const { streams, removedCount } = dedupeAndSortStreams(rawStreams);
          setAddonGroups((prev) =>
            prev.map((g) =>
              g.addonId === groupId
                ? { ...g, loading: false, streams, removedDupes: removedCount, error: null }
                : g,
            ),
          );
        })
        .catch((err) => {
          if (cancelled) return;
          setAddonGroups((prev) =>
            prev.map((g) =>
              g.addonId === groupId
                ? {
                    ...g,
                    loading: false,
                    error: err instanceof Error ? err.message : 'Error al ejecutar el plugin.',
                  }
                : g,
            ),
          );
        });
    }

    // Fetch subtitles in parallel without blocking stream list
    const subAddons = state.installedAddons.filter(
      (addon) =>
        !activeProfile.disabledAddonIds.includes(addon.id) &&
        addonSupportsResource(addon.manifest, 'subtitles', mergedItem.type, queryLookupId),
    );
    setAddonSubtitles([]);
    for (const addon of subAddons) {
      fetchAddonSubtitles(addon, mergedItem.type, queryLookupId)
        .then((subs) => {
          if (!cancelled && subs.length > 0) {
            setAddonSubtitles((prev) => [...prev, ...subs]);
          }
        })
        .catch(() => {
          // Ignore subtitle provider failures; user can still load local subtitles.
        });
    }

    return () => {
      cancelled = true;
    };
  }, [activeVideoId, queryLookupId, mergedItem.type, mergedItem.tmdbId, selectedEpisode?.season, selectedEpisode?.episode, state.installedAddons, state.installedNuvioRepos, activeProfile.disabledAddonIds]);

  const builtinOrLocalStreams = useMemo<StreamSource[]>(() => {
    if (selectedEpisode?.streams?.length) return selectedEpisode.streams;
    return mergedItem.streams ?? [];
  }, [mergedItem.streams, selectedEpisode]);

  const allPlayableStreams = useMemo<StreamSource[]>(() => {
    const fromAddons = addonGroups.flatMap((g) => g.streams).filter((s) => !s.external);
    return [...builtinOrLocalStreams, ...fromAddons];
  }, [builtinOrLocalStreams, addonGroups]);

  const allSubtitles = useMemo<SubtitleTrack[]>(() => {
    return [...(mergedItem.subtitles ?? []), ...addonSubtitles];
  }, [mergedItem.subtitles, addonSubtitles]);

  const handleLaunchStream = (stream: StreamSource) => {
    if (stream.external) {
      window.open(stream.url, '_blank', 'noopener,noreferrer');
      return;
    }
    onPlay(mergedItem, stream, allPlayableStreams, allSubtitles, selectedEpisode);
  };

  const primaryStream = allPlayableStreams[0];

  const handleCastPrimary = async () => {
    if (!primaryStream) return;
    setCastingBusy(true);
    setCastFeedback(null);
    try {
      const res = await startCastSession({
        url: primaryStream.url,
        title: selectedEpisode
          ? `${mergedItem.title} · T${selectedEpisode.season}E${selectedEpisode.episode}`
          : mergedItem.title,
        subtitle: selectedEpisode?.title ?? primaryStream.title,
        posterUrl: mergedItem.poster ?? mergedItem.backdrop,
        format: primaryStream.format,
        currentTimeSec: activeProgress && !activeProgress.watched ? activeProgress.currentTimeSec : 0,
      });
      setCastFeedback({ kind: 'ok', text: `Transmitiendo en ${res.deviceName}.` });
    } catch (err) {
      setCastFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'No se pudo iniciar la transmisión a Chromecast.',
      });
    } finally {
      setCastingBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-2 sm:p-6 bg-black/80 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="details-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92vh] rounded-[24px] bg-[#12151E]/95 backdrop-blur-2xl border border-white/[0.14] shadow-2xl overflow-y-auto"
      >
        {/* Backdrop hero */}
        <div className="relative h-60 sm:h-80 bg-[#171B24] overflow-hidden">
          {mergedItem.backdrop || mergedItem.poster ? (
            <img
              src={mergedItem.backdrop ?? mergedItem.poster}
              alt=""
              className="w-full h-full object-cover opacity-70"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-[#12151E] via-[#12151E]/45 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalles"
            className="absolute top-4 right-4 p-2 rounded-full bg-black/60 hover:bg-black/85 text-slate-100 border border-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="absolute bottom-5 left-5 right-5 flex flex-col sm:flex-row sm:items-end gap-4">
            <div className="hidden sm:block w-24 aspect-[2/3] rounded-lg overflow-hidden border border-white/15 shadow-xl bg-[#141925] shrink-0">
              {mergedItem.poster ? (
                <img src={mergedItem.poster} alt={mergedItem.title} className="w-full h-full object-cover" />
              ) : null}
            </div>
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                {mergedItem.year && <span>{mergedItem.year}</span>}
                {mergedItem.runtimeMin && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatMinutes(mergedItem.runtimeMin)}
                  </span>
                )}
                {mergedItem.rating !== undefined && (
                  <span className="inline-flex items-center gap-1 text-white/95 font-semibold">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    {mergedItem.rating.toFixed(1)}
                  </span>
                )}
                {mergedItem.genres.slice(0, 3).map((g) => (
                  <span
                    key={g}
                    className="px-2 py-0.5 rounded-full bg-white/10 text-slate-200 border border-white/10"
                  >
                    {g}
                  </span>
                ))}
              </div>
              <h2 id="details-title" className="font-editorial text-3xl sm:text-4xl font-normal text-white tracking-tight">
                {mergedItem.title}
              </h2>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 flex flex-col gap-6">
          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            {primaryStream ? (
              <button
                type="button"
                onClick={() => handleLaunchStream(primaryStream)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white hover:bg-white/90 text-[#0F1116] font-semibold text-sm transition-colors shadow-lg shadow-black/30"
              >
                <Play className="w-4 h-4 fill-current" />
                {activeProgress && !activeProgress.watched && activeProgress.currentTimeSec > 5
                  ? `Reanudar (${formatDuration(activeProgress.currentTimeSec)})`
                  : 'Reproducir'}
              </button>
            ) : (
              <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] text-slate-400 text-sm">
                Sin fuentes directas disponibles
              </span>
            )}

            <button
              type="button"
              onClick={() =>
                libStatus ? removeLibraryItem(mergedItem.id) : toggleLibraryItem(mergedItem.id, 'plan')
              }
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                libStatus
                  ? 'bg-teal-400/15 border-teal-400/35 text-teal-300 hover:bg-teal-400/20'
                  : 'bg-white/[0.05] border-white/10 text-slate-100 hover:bg-white/[0.1]'
              }`}
            >
              {libStatus ? (
                <>
                  <BookmarkCheck className="w-4 h-4" />
                  En tu biblioteca
                </>
              ) : (
                <>
                  <Bookmark className="w-4 h-4" />
                  Agregar a biblioteca
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => markWatched(mergedItem.id, !activeProgress?.watched, selectedEpisode?.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                activeProgress?.watched
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-white/[0.05] border-white/10 text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {activeProgress?.watched ? 'Visto' : 'Marcar visto'}
            </button>

            {activeProgress && (
              <button
                type="button"
                onClick={() => clearProgress(mergedItem.id, selectedEpisode?.id)}
                title="Reiniciar el progreso guardado a 0:00"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-medium bg-white/[0.05] border border-white/10 text-slate-300 hover:bg-white/[0.1] hover:text-white transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Reiniciar
              </button>
            )}

            {primaryStream && (
              <button
                type="button"
                disabled={castingBusy}
                onClick={handleCastPrimary}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-200 disabled:opacity-50 transition-colors"
              >
                {castingBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Cast className="w-4 h-4" />
                )}
                Transmitir
              </button>
            )}

            <button
              type="button"
              onClick={copyTitleInfo}
              title="Copiar título y año"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-sm font-medium bg-white/[0.05] border border-white/10 text-slate-300 hover:bg-white/[0.1] hover:text-white transition-colors"
            >
              {copiedTitle ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
              <span className="hidden sm:inline">{copiedTitle ? 'Copiado' : 'Copiar'}</span>
            </button>

            {mergedItem.imdbId && /^tt\d+$/i.test(mergedItem.imdbId) && (
              <a
                href={`https://www.imdb.com/title/${mergedItem.imdbId}/`}
                target="_blank"
                rel="noopener noreferrer"
                title="Abrir ficha en IMDb"
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-sm font-medium bg-white/[0.05] border border-white/10 text-slate-300 hover:bg-white/[0.1] hover:text-white transition-colors"
              >
                IMDb
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            {mergedItem.source === 'local' && (
              <button
                type="button"
                onClick={() => {
                  removeCustomItem(mergedItem.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-sm text-rose-300 hover:bg-rose-500/15 border border-rose-500/25 ml-auto transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Eliminar
              </button>
            )}
          </div>

          {/* Cast feedback */}
          {castFeedback && (
            <p
              className={`text-xs rounded-xl px-3.5 py-2.5 border ${
                castFeedback.kind === 'ok'
                  ? 'bg-sky-500/10 border-sky-400/30 text-sky-200'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              }`}
            >
              {castFeedback.text}
            </p>
          )}

          {/* Personal 1-5 star rating per profile (Infuse 8.5 / Trakt-like local) */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Tu valoración ({activeProfile.name}):</span>
            <div className="inline-flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = star <= myRating;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Valorar con ${star} ${star === 1 ? 'estrella' : 'estrellas'}`}
                    onClick={() => {
                      const next = myRating === star ? 0 : star;
                      setMyRating(next);
                      setUserRating(activeProfile.id, mergedItem.id, next);
                    }}
                    className="p-0.5 transition-transform hover:scale-110"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        filled ? 'text-white fill-white' : 'text-white/25 hover:text-white/60'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            {myRating > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMyRating(0);
                  setUserRating(activeProfile.id, mergedItem.id, 0);
                }}
                className="text-[11px] text-white/45 hover:text-white/80 ml-1"
              >
                Quitar
              </button>
            )}
          </div>

          {/* Collections quick toggle */}
          {activeProfile.collections.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <FolderPlus className="w-3.5 h-3.5" />
                Colecciones:
              </span>
              {activeProfile.collections.map((col) => {
                const included = col.itemIds.includes(mergedItem.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => toggleItemInCollection(col.id, mergedItem.id)}
                    className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                      included
                        ? 'bg-teal-400/20 border-teal-400/40 text-teal-200 font-semibold'
                        : 'bg-white/[0.04] border-white/10 text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {included ? '✓ ' : '+ '}
                    {col.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Overview */}
          <div className="flex flex-col gap-2">
            <p className="text-sm leading-relaxed text-slate-300">{mergedItem.overview}</p>
            {addonSubtitles.length > 0 && (
              <p className="text-xs text-teal-300 font-medium">
                {addonSubtitles.length} subtítulos encontrados desde tus complementos (disponibles
                dentro del reproductor).
              </p>
            )}
            {mergedItem.cast?.length ? (
              <p className="text-xs text-slate-400">
                <span className="text-slate-300 font-medium">Reparto / créditos:</span>{' '}
                {mergedItem.cast.join(', ')}
              </p>
            ) : null}
            {mergedItem.licenseNote && (
              <p className="text-[11px] text-slate-500">{mergedItem.licenseNote}</p>
            )}
          </div>

          {/* Episodes list if series */}
          {mergedItem.episodes && mergedItem.episodes.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-slate-100">Episodios</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {mergedItem.episodes.map((ep) => {
                  const epProg = activeProfile.progress[progressKey(mergedItem.id, ep.id)];
                  const active = selectedEpisode?.id === ep.id;
                  return (
                    <div
                      key={ep.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedEpisodeId(ep.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedEpisodeId(ep.id);
                        }
                      }}
                      className={`text-left p-3 rounded-xl border transition-all flex flex-col gap-1 cursor-pointer ${
                        active
                          ? 'bg-white/[0.1] border-white/35'
                          : 'bg-white/[0.03] border-white/[0.08] hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white/95">
                          T{ep.season} · E{ep.episode}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markWatched(mergedItem.id, !epProg?.watched, ep.id);
                          }}
                          title={epProg?.watched ? 'Marcar como no visto' : 'Marcar episodio como visto'}
                          className={`text-[11px] inline-flex items-center gap-1 px-2 py-0.5 rounded-full transition-colors ${
                            epProg?.watched
                              ? 'text-emerald-300 bg-emerald-500/15 border border-emerald-400/30'
                              : 'text-white/45 hover:text-white/90 hover:bg-white/10'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {epProg?.watched ? 'Visto' : 'Marcar'}
                        </button>
                      </div>
                      <span className="text-sm font-medium text-slate-100 line-clamp-1">
                        {ep.title}
                      </span>
                      {ep.overview && (
                        <span className="text-xs text-slate-400 line-clamp-2">{ep.overview}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Grouped stream picker (Nuvio pattern + quality filters & VLC link copy) */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Fuentes disponibles</h3>
              {(builtinOrLocalStreams.length > 0 ||
                addonGroups.some((g) => g.streams.length > 0)) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'Todas'],
                      ['direct', 'Directo'],
                      ['hls', 'HLS'],
                      ['4k', '4K'],
                      ['1080p', '1080p'],
                      ['external', 'Externos'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setStreamFilter(id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        streamFilter === id
                          ? 'bg-white text-[#0F1116] border-white font-semibold'
                          : 'bg-white/[0.05] text-white/65 border-white/10 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {builtinOrLocalStreams.filter(matchesStreamFilter).length > 0 && (
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">
                    {builtinOrLocalStreams[0].addonName}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {builtinOrLocalStreams.filter(matchesStreamFilter).length}{' '}
                    {builtinOrLocalStreams.filter(matchesStreamFilter).length === 1
                      ? 'opción'
                      : 'opciones'}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {builtinOrLocalStreams.filter(matchesStreamFilter).map((stream) => (
                    <div
                      key={stream.id}
                      className="flex items-center gap-1.5 rounded-lg bg-black/35 hover:bg-white/[0.08] border border-white/[0.06] hover:border-white/30 transition-colors pr-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleLaunchStream(stream)}
                        className="flex-1 flex items-center justify-between gap-3 px-3 py-2.5 text-left min-w-0"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Play className="w-4 h-4 text-white/90 shrink-0" />
                          <span className="text-sm text-slate-100 truncate">{stream.title}</span>
                        </div>
                        {stream.quality && (
                          <span className="px-2 py-0.5 rounded-md bg-white/[0.07] text-[11px] font-semibold text-white/95 shrink-0">
                            {stream.quality}
                          </span>
                        )}
                      </button>
                      {/^https?:\/\//i.test(stream.url) && (
                        <>
                          {isTauriDesktop() && (
                            <button
                              type="button"
                              onClick={() => {
                                openExternalPlayer('vlc', stream.url).catch((err) =>
                                  setCastFeedback({
                                    kind: 'err',
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : 'No se pudo abrir VLC.',
                                  }),
                                );
                              }}
                              title="Abrir en VLC"
                              className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/15 text-[10px] font-semibold text-white/80 shrink-0"
                            >
                              VLC
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => copyStreamUrl(stream)}
                            title="Copiar enlace (para VLC o mpv)"
                            aria-label={`Copiar enlace de ${stream.title}`}
                            className="p-2 rounded-md text-white/50 hover:text-white hover:bg-white/10 shrink-0"
                          >
                            {copiedStreamId === stream.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-300" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {addonGroups.map((group) => {
              const filteredStreams = group.streams.filter(matchesStreamFilter);
              return (
                <div
                  key={group.addonId}
                  className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`text-xs font-semibold ${group.sourceKind === 'nuvio' ? 'text-violet-300' : 'text-sky-300'}`}>
                        {group.addonName}
                      </span>
                      {group.sourceKind === 'nuvio' && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-400/15 border border-violet-400/25 text-[10px] font-medium text-violet-200">
                          Plugin Nuvio
                        </span>
                      )}
                    </div>
                    {group.loading ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Consultando…
                      </span>
                    ) : group.error ? (
                      <span className="text-[11px] text-rose-400">{group.error}</span>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        {filteredStreams.length}{' '}
                        {filteredStreams.length === 1 ? 'opción' : 'opciones'}
                        {group.removedDupes && group.removedDupes > 0
                          ? ` · ${group.removedDupes} duplicados ocultos`
                          : ''}
                      </span>
                    )}
                  </div>

                  {!group.loading && !group.error && filteredStreams.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      {filteredStreams.map((stream) => (
                        <div
                          key={stream.id}
                          className="flex items-center gap-1.5 rounded-lg bg-black/35 hover:bg-sky-400/10 border border-white/[0.06] hover:border-sky-400/40 transition-colors pr-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => handleLaunchStream(stream)}
                            className="flex-1 flex items-center justify-between gap-3 px-3 py-2.5 text-left min-w-0"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {stream.external ? (
                                <ExternalLink className="w-4 h-4 text-sky-400 shrink-0" />
                              ) : (
                                <Play className="w-4 h-4 text-white/90 shrink-0" />
                              )}
                              <span className="text-sm text-slate-100 truncate">{stream.title}</span>
                            </div>
                            {stream.quality && (
                              <span className="px-2 py-0.5 rounded-md bg-white/[0.07] text-[11px] font-semibold text-slate-200 shrink-0">
                                {stream.quality}
                              </span>
                            )}
                          </button>
                          {/^https?:\/\//i.test(stream.url) && (
                            <button
                              type="button"
                              onClick={() => copyStreamUrl(stream)}
                              title="Copiar enlace (para VLC o navegador)"
                              aria-label={`Copiar enlace de ${stream.title}`}
                              className="p-2 rounded-md text-white/50 hover:text-white hover:bg-white/10 shrink-0"
                            >
                              {copiedStreamId === stream.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-300" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {!group.loading && !group.error && filteredStreams.length === 0 && (
                    <p className="text-xs text-slate-500">
                      {group.streams.length > 0
                        ? 'Ninguna fuente coincide con el filtro seleccionado.'
                        : 'Este complemento no devolvió fuentes para este título.'}
                    </p>
                  )}
                </div>
              );
            })}

            {builtinOrLocalStreams.length === 0 && addonGroups.length === 0 && (
              <p className="text-xs text-slate-400 rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
                No hay complementos de fuentes activos para este título. Puedes instalar un complemento
                compatible en la pestaña <strong className="text-slate-200">Complementos</strong> o agregar
                un archivo local.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
