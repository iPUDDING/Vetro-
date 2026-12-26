import { CheckCircle2, Film, HardDrive, Play, Star } from 'lucide-react';
import { useState } from 'react';
import type { MediaItem, WatchProgressEntry } from '../types/media';

interface MediaCardProps {
  item: MediaItem;
  progress?: WatchProgressEntry;
  onSelect: (item: MediaItem) => void;
  onQuickPlay?: (item: MediaItem) => void;
  variant?: 'poster' | 'wide';
  className?: string;
}

export function MediaCard({
  item,
  progress,
  onSelect,
  onQuickPlay,
  variant = 'poster',
  className = '',
}: MediaCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const pct =
    progress && progress.durationSec > 0
      ? Math.min(100, Math.max(0, Math.round((progress.currentTimeSec / progress.durationSec) * 100)))
      : 0;

  const isWide = variant === 'wide';
  const imageSrc = isWide ? (item.backdrop ?? item.poster) : item.poster;

  return (
    <div className={`group relative flex flex-col gap-2.5 text-left ${className}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(item);
          }
        }}
        className={`relative ${
          isWide ? 'aspect-[16/9]' : 'aspect-[2/3]'
        } w-full rounded-[18px] overflow-hidden bg-[#171B24] border border-white/[0.1] cursor-pointer transition-all duration-300 group-hover:border-white/30 group-hover:-translate-y-1 shadow-[0_14px_34px_rgba(0,0,0,0.4)]`}
      >
        {imageSrc && !imgFailed ? (
          <img
            src={imageSrc}
            alt={item.title}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[#232938] via-[#151923] to-[#0F1116]">
            <Film className="w-8 h-8 text-white/40 mb-2" />
            <span className="text-xs font-medium text-white/75 line-clamp-3">{item.title}</span>
          </div>
        )}

        {/* Subtle editorial top badges */}
        <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-1 pointer-events-none">
          {item.source === 'local' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-black/50 text-white/90 border border-white/20 backdrop-blur-md">
              <HardDrive className="w-2.5 h-2.5" />
              Local
            </span>
          ) : item.source === 'addon' ? (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-black/50 text-white/90 border border-white/20 backdrop-blur-md">
              Complemento
            </span>
          ) : (
            <span />
          )}

          {progress?.watched && (
            <span
              className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white text-[#0F1116] shadow-md"
              title="Visto"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
            </span>
          )}
        </div>

        {/* Hover frosted play overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end justify-between p-3.5">
          {onQuickPlay ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickPlay(item);
              }}
              aria-label={`Reproducir ${item.title}`}
              className="w-10 h-10 rounded-full bg-white hover:bg-white/90 text-[#0F1116] flex items-center justify-center shadow-xl transition-transform hover:scale-105"
            >
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </button>
          ) : (
            <span />
          )}
          {item.rating !== undefined && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white">
              <Star className="w-3 h-3 fill-white" />
              {item.rating.toFixed(1)}
            </span>
          )}
        </div>

        {/* Ultra-thin white Apple TV+ style watch progress bar */}
        {pct > 0 && !progress?.watched && (
          <div className="absolute bottom-3 inset-x-3 h-[3px] rounded-full bg-white/30 overflow-hidden backdrop-blur-sm">
            <div
              className="h-full rounded-full bg-white transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onSelect(item)}
        className="text-left focus-visible:outline-white rounded px-0.5"
      >
        <h3 className="text-[13.5px] font-medium text-white/95 group-hover:text-white transition-colors line-clamp-1">
          {item.title}
        </h3>
        <p className="text-xs text-white/50 line-clamp-1 mt-0.5">
          {[item.year, item.genres[0] ?? (item.type === 'series' ? 'Serie' : 'Película')]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </button>
    </div>
  );
}
