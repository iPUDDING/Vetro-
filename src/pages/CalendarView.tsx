import { CalendarDays, CheckCircle2, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { progressKey } from '../lib/format';
import { useApp } from '../state/store';
import type { EpisodeItem, MediaItem } from '../types/media';

interface CalendarViewProps {
  onSelectItem: (item: MediaItem) => void;
  onPlayEpisode: (item: MediaItem, episode: EpisodeItem) => void;
}

interface CalendarRow {
  item: MediaItem;
  episode: EpisodeItem;
  dateStr: string;
  isUpcoming: boolean;
}

export function CalendarView({ onSelectItem, onPlayEpisode }: CalendarViewProps) {
  const { allItems, activeProfile } = useApp();
  const [onlyLibrary, setOnlyLibrary] = useState(false);

  const rows = useMemo<CalendarRow[]>(() => {
    const libraryIds = new Set(activeProfile.library.map((e) => e.itemId));
    const pausedOrDropped = new Set(
      activeProfile.library
        .filter((e) => e.status === 'paused' || e.status === 'dropped')
        .map((e) => e.itemId),
    );
    const todayIso = new Date().toISOString().slice(0, 10);

    const out: CalendarRow[] = [];
    for (const item of allItems) {
      if (!item.episodes?.length) continue;
      if (pausedOrDropped.has(item.id)) continue;
      if (onlyLibrary && !libraryIds.has(item.id)) continue;

      for (const ep of item.episodes) {
        if (!ep.released) continue;
        const dateStr = ep.released.slice(0, 10);
        out.push({
          item,
          episode: ep,
          dateStr,
          isUpcoming: dateStr >= todayIso,
        });
      }
    }

    return out.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  }, [allItems, activeProfile.library, onlyLibrary]);

  const upcoming = rows.filter((r) => r.isUpcoming);
  const recent = rows.filter((r) => !r.isUpcoming).reverse();

  const renderGroup = (title: string, list: CalendarRow[], emptyText: string) => (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-slate-200">{title}</h2>
      {list.length === 0 ? (
        <p className="text-xs text-slate-500 rounded-xl border border-dashed border-white/10 p-5">
          {emptyText}
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {list.map(({ item, episode, dateStr, isUpcoming }) => {
            const watched = activeProfile.progress[progressKey(item.id, episode.id)]?.watched;
            const formattedDate = formatReadableDate(dateStr);
            return (
              <article
                key={`${item.id}-${episode.id}`}
                className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-white/25 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-24 sm:w-28 h-16 rounded-lg overflow-hidden bg-[#171d29] shrink-0 border border-white/10">
                    {episode.thumbnail || item.backdrop || item.poster ? (
                      <img
                        src={episode.thumbnail ?? item.backdrop ?? item.poster}
                        alt={episode.title}
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold px-2 py-0.5 rounded-full ${
                          isUpcoming
                            ? 'bg-white/[0.12] text-white border border-white/25'
                            : 'bg-white/[0.07] text-slate-300'
                        }`}
                      >
                        {formattedDate}
                      </span>
                      <span className="text-slate-400">
                        T{episode.season} · E{episode.episode}
                      </span>
                      {watched && (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Visto
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="text-left text-sm font-semibold text-slate-100 hover:text-white/95 truncate"
                    >
                      {item.title} — {episode.title}
                    </button>
                    {episode.overview && (
                      <p className="text-xs text-slate-400 line-clamp-1">{episode.overview}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {episode.streams?.length ? (
                    <button
                      type="button"
                      onClick={() => onPlayEpisode(item, episode)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-white/90 text-[#0F1116] text-xs font-semibold transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Ver
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-slate-200"
                    >
                      Detalles
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-6 pb-24 md:pb-12 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50 flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-white/90" />
            Calendario
          </h1>
          <p className="text-sm text-slate-400">
            Próximos episodios y estrenos recientes (excluye series pausadas o abandonadas).
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyLibrary}
            onChange={(e) => setOnlyLibrary(e.target.checked)}
            className="accent-white"
          />
          Solo mi biblioteca
        </label>
      </div>

      {renderGroup(
        `Próximos estrenos (${upcoming.length})`,
        upcoming,
        'No hay episodios futuros programados con este filtro.',
      )}

      {renderGroup(
        `Publicados recientemente (${recent.length})`,
        recent,
        'No hay episodios anteriores registrados todavía.',
      )}
    </div>
  );
}

function formatReadableDate(iso: string): string {
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
