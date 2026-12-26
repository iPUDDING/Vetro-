import type Hls from 'hls.js';
import {
  ArrowLeft,
  Cast,
  FastForward,
  Keyboard,
  Maximize,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  SkipBack,
  SkipForward,
  Subtitles,
  Upload,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getActiveCastDeviceName,
  seekActiveCast,
  startCastSession,
  stopActiveCastSession,
  toggleActiveCastPlayback,
} from '../lib/chromecast';
import { formatDuration, progressKey } from '../lib/format';
import { loadPreferredSubLang, trackMatchesLanguage } from '../lib/homePrefs';
import { createSubtitleBlobUrl } from '../lib/subtitles';
import { useApp } from '../state/store';
import type { EpisodeItem, MediaItem, StreamSource, SubtitleTrack } from '../types/media';

interface VideoPlayerModalProps {
  item: MediaItem;
  initialStream: StreamSource;
  availableStreams: StreamSource[];
  initialSubtitles: SubtitleTrack[];
  episode?: EpisodeItem;
  onSelectEpisode?: (episode: EpisodeItem) => void;
  onClose: () => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];
const SCALE_MODES = [
  { id: 'contain', label: 'Ajustar', cls: 'object-contain' },
  { id: 'cover', label: 'Rellenar', cls: 'object-cover' },
  { id: 'fill', label: 'Estirar', cls: 'object-fill' },
] as const;
type ScaleModeId = (typeof SCALE_MODES)[number]['id'];
type TimerMode = 'total' | 'remaining' | 'ends';

function formatClockTime(date: Date): string {
  return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function VideoPlayerModal({
  item,
  initialStream,
  availableStreams,
  initialSubtitles,
  episode,
  onSelectEpisode,
  onClose,
}: VideoPlayerModalProps) {
  const { activeProfile, recordProgress, privateMode } = useApp();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const resumedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const compRef = useRef<DynamicsCompressorNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);

  const [currentStream, setCurrentStream] = useState<StreamSource>(initialStream);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>(() => {
    const pref = loadPreferredSubLang();
    return [...initialSubtitles].sort((a, b) => {
      const am = trackMatchesLanguage(a, pref) ? 0 : 1;
      const bm = trackMatchesLanguage(b, pref) ? 0 : 1;
      return am - bm;
    });
  });
  const [subFilter, setSubFilter] = useState('');
  const [activeSubId, setActiveSubId] = useState<string | null>(() => {
    const pref = loadPreferredSubLang();
    const match = initialSubtitles.find((s) => trackMatchesLanguage(s, pref));
    return match?.id ?? initialSubtitles[0]?.id ?? null;
  });
  const [retryCount, setRetryCount] = useState(0);
  const resumeAfterSwitchRef = useRef<number | null>(null);
  const [rawSubText, setRawSubText] = useState<string | null>(null);
  const [subBlobUrl, setSubBlobUrl] = useState<string | null>(null);
  const [subOffsetMs, setSubOffsetMs] = useState<number>(activeProfile.subtitlePrefs.defaultOffsetMs);
  const [subError, setSubError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [showControls, setShowControls] = useState(true);
  const [openMenu, setOpenMenu] = useState<'none' | 'subs' | 'streams' | 'speed' | 'audio' | 'sleep'>('none');
  const [audioMode, setAudioMode] = useState<'normal' | 'boost150' | 'boost200' | 'night'>('normal');
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepEndOfEp, setSleepEndOfEp] = useState(false);
  const [sleepRemainingLabel, setSleepRemainingLabel] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [resumedBannerSec, setResumedBannerSec] = useState<number | null>(null);

  const applyAudioMode = (mode: 'normal' | 'boost150' | 'boost200' | 'night') => {
    const video = videoRef.current;
    if (!video) return;
    if (mode === 'normal' && !audioCtxRef.current) {
      setAudioMode('normal');
      return;
    }
    try {
      if (!audioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(video);
        const comp = ctx.createDynamicsCompressor();
        const gain = ctx.createGain();
        source.connect(comp);
        comp.connect(gain);
        gain.connect(ctx.destination);
        audioCtxRef.current = ctx;
        sourceNodeRef.current = source;
        compRef.current = comp;
        gainRef.current = gain;
      }
      const ctx = audioCtxRef.current;
      const comp = compRef.current!;
      const gain = gainRef.current!;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (mode === 'normal') {
        comp.threshold.value = 0;
        comp.ratio.value = 1;
        gain.gain.value = 1;
      } else if (mode === 'boost150') {
        comp.threshold.value = -6;
        comp.ratio.value = 2;
        gain.gain.value = 1.5;
      } else if (mode === 'boost200') {
        comp.threshold.value = -10;
        comp.ratio.value = 3;
        gain.gain.value = 2.0;
      } else {
        // Modo noche: strong dynamic compression to lift dialogue and tame loud peaks
        comp.threshold.value = -30;
        comp.knee.value = 20;
        comp.ratio.value = 12;
        comp.attack.value = 0.003;
        comp.release.value = 0.25;
        gain.gain.value = 1.35;
      }
      setAudioMode(mode);
      showToast(
        mode === 'normal'
          ? 'Audio: Normal'
          : mode === 'boost150'
            ? 'Audio: Refuerzo 150%'
            : mode === 'boost200'
              ? 'Audio: Refuerzo 200%'
              : 'Audio: Modo noche',
      );
    } catch {
      showToast('Este origen bloquea el procesamiento de audio en navegador (CORS).');
    }
  };

  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);
  const [castDevice, setCastDevice] = useState<string | null>(() => getActiveCastDeviceName());
  const [castPaused, setCastPaused] = useState(false);
  const [castStatusMsg, setCastStatusMsg] = useState<string | null>(null);
  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);
  const [timerMode, setTimerMode] = useState<TimerMode>('total');
  const [scaleMode, setScaleMode] = useState<ScaleModeId>(() => {
    try {
      const saved = localStorage.getItem('vela_scale_mode');
      return saved === 'cover' || saved === 'fill' ? saved : 'contain';
    } catch {
      return 'contain';
    }
  });
  const [showStats, setShowStats] = useState(false);
  const [hudToast, setHudToast] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() => formatClockTime(new Date()));
  const toastTimerRef = useRef<number | null>(null);
  const clickTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setHudToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setHudToast(null), 1800);
  };

  useEffect(() => {
    const tick = window.setInterval(() => setClockText(formatClockTime(new Date())), 15000);
    return () => {
      window.clearInterval(tick);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (resumedBannerSec === null) return;
    const t = window.setTimeout(() => setResumedBannerSec(null), 8000);
    return () => window.clearTimeout(t);
  }, [resumedBannerSec]);

  // Sleep timer countdown (pauses playback and saves progress when expired)
  useEffect(() => {
    if (!sleepEndAt) {
      setSleepRemainingLabel(sleepEndOfEp ? 'Fin ep.' : null);
      return;
    }
    const update = () => {
      const msLeft = sleepEndAt - Date.now();
      if (msLeft <= 0) {
        setSleepEndAt(null);
        setSleepRemainingLabel(null);
        const v = videoRef.current;
        if (v) {
          v.pause();
          if (v.duration > 0) recordProgress(item.id, v.currentTime, v.duration, episode?.id);
        }
        setShowControls(true);
        showToast('Temporizador finalizado · reproducción pausada');
        return;
      }
      const mins = Math.ceil(msLeft / 60000);
      setSleepRemainingLabel(`${mins} min`);
    };
    update();
    const id = window.setInterval(update, 10000);
    return () => window.clearInterval(id);
  }, [sleepEndAt, sleepEndOfEp, item.id, episode?.id, recordProgress]);

  const setSleepMinutes = (minutes: number | null | 'end') => {
    if (minutes === null) {
      setSleepEndAt(null);
      setSleepEndOfEp(false);
      showToast('Temporizador desactivado');
    } else if (minutes === 'end') {
      setSleepEndAt(null);
      setSleepEndOfEp(true);
      showToast('Se pausará al terminar el episodio');
    } else {
      setSleepEndOfEp(false);
      setSleepEndAt(Date.now() + minutes * 60000);
      showToast(`Temporizador: ${minutes} min`);
    }
  };

  const cycleScaleMode = () => {
    const idx = SCALE_MODES.findIndex((m) => m.id === scaleMode);
    const next = SCALE_MODES[(idx + 1) % SCALE_MODES.length];
    setScaleMode(next.id);
    try {
      localStorage.setItem('vela_scale_mode', next.id);
    } catch {
      // Ignore storage quota errors
    }
    showToast(`Encuadre: ${next.label}`);
  };

  const nextEpisode = useMemo(() => {
    if (!episode || !item.episodes?.length) return null;
    const idx = item.episodes.findIndex((e) => e.id === episode.id);
    if (idx < 0 || idx >= item.episodes.length - 1) return null;
    return item.episodes[idx + 1];
  }, [episode, item.episodes]);

  // Countdown for automatic next episode
  useEffect(() => {
    if (nextEpCountdown === null || !nextEpisode || !onSelectEpisode) return;
    if (nextEpCountdown <= 0) {
      setNextEpCountdown(null);
      onSelectEpisode(nextEpisode);
      return;
    }
    const timer = window.setTimeout(() => setNextEpCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextEpCountdown, nextEpisode, onSelectEpisode]);

  const savedEntry = activeProfile.progress[progressKey(item.id, episode?.id)];

  const subtitleStyle = useMemo(
    () =>
      ({
        '--sub-size': `${activeProfile.subtitlePrefs.sizePx}px`,
        '--sub-color': activeProfile.subtitlePrefs.color,
        '--sub-bg': `rgba(0, 0, 0, ${activeProfile.subtitlePrefs.bgOpacity})`,
      }) as React.CSSProperties,
    [activeProfile.subtitlePrefs],
  );

  // Load selected stream (MP4/WebM or HLS via lazy-loaded hls.js to keep startup fast)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;

    setVideoError(null);
    setBuffering(true);
    resumedRef.current = false;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls =
      currentStream.format === 'hls' || currentStream.url.toLowerCase().includes('.m3u8');

    const playDirect = () => {
      if (cancelled) return;
      video.src = currentStream.url;
      video.load();
      video.play().catch(() => {
        setPlaying(false);
      });
    };

    if (isHls) {
      import('hls.js')
        .then(({ default: HlsLib }) => {
          if (cancelled) return;
          if (HlsLib.isSupported()) {
            const hls = new HlsLib({
              enableWorker: true,
              lowLatencyMode: false,
            });
            hlsRef.current = hls;
            hls.loadSource(currentStream.url);
            hls.attachMedia(video);
            hls.on(HlsLib.Events.MANIFEST_PARSED, () => {
              video.play().catch(() => {
                // Autoplay might be blocked by browser policy until user interacts.
                setPlaying(false);
              });
            });
            hls.on(HlsLib.Events.ERROR, (_event, data) => {
              if (data.fatal) {
                setVideoError(
                  'No se pudo reproducir este flujo HLS. Prueba otra fuente o verifica la conexión/CORS del servidor.',
                );
                setBuffering(false);
              }
            });
          } else {
            // Safari / native HLS fallback
            playDirect();
          }
        })
        .catch(() => {
          if (!cancelled) {
            setVideoError('No se pudo cargar el módulo HLS. Comprueba tu conexión e inténtalo de nuevo.');
            setBuffering(false);
          }
        });
    } else {
      playDirect();
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [currentStream]);

  // Fetch active subtitle text so we can convert SRT->VTT and apply millisecond offset cleanly
  useEffect(() => {
    if (!activeSubId) {
      setRawSubText(null);
      setSubError(null);
      return;
    }
    const track = subtitles.find((s) => s.id === activeSubId);
    if (!track) return;

    let cancelled = false;
    setSubError(null);
    fetch(track.url)
      .then((res) => {
        if (!res.ok) throw new Error('Error al leer subtítulos');
        return res.text();
      })
      .then((text) => {
        if (!cancelled) setRawSubText(text);
      })
      .catch(() => {
        if (!cancelled) {
          setRawSubText(null);
          setSubError('No se pudieron cargar estos subtítulos (posible bloqueo CORS).');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeSubId, subtitles]);

  // Rebuild Blob VTT URL when raw subtitle or offset changes
  useEffect(() => {
    if (!rawSubText) {
      setSubBlobUrl(null);
      return;
    }
    const url = createSubtitleBlobUrl(rawSubText, subOffsetMs);
    setSubBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [rawSubText, subOffsetMs]);

  // Keep track enabled in video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const apply = () => {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = subBlobUrl ? 'showing' : 'hidden';
      }
    };
    apply();
    const timer = window.setTimeout(apply, 150);
    return () => window.clearTimeout(timer);
  }, [subBlobUrl]);

  // Save progress periodically while playing
  useEffect(() => {
    if (!playing || duration <= 0) return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (video && video.duration > 0) {
        recordProgress(item.id, video.currentTime, video.duration, episode?.id);
      }
    }, 4000);
    return () => window.clearInterval(interval);
  }, [playing, duration, item.id, episode?.id, recordProgress]);

  // Auto-hide controls after inactivity
  const bumpControls = () => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (playing && openMenu === 'none') {
      hideTimerRef.current = window.setTimeout(() => setShowControls(false), 3200);
    }
  };

  useEffect(() => {
    const onFsChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const persistAndClose = () => {
    const video = videoRef.current;
    if (video && video.duration > 0) {
      recordProgress(item.id, video.currentTime, video.duration, episode?.id);
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {
        // Ignore fullscreen exit rejection.
      });
    }
    onClose();
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => setPlaying(false));
    } else {
      video.pause();
      if (video.duration > 0) {
        recordProgress(item.id, video.currentTime, video.duration, episode?.id);
      }
    }
  };

  const seekBy = (delta: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.min(video.duration, Math.max(0, video.currentTime + delta));
    setCurrentTime(video.currentTime);
    bumpControls();
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const handleCast = async () => {
    setCastStatusMsg(null);
    if (castDevice) {
      stopActiveCastSession();
      setCastDevice(null);
      setCastStatusMsg('Transmisión finalizada.');
      return;
    }
    const video = videoRef.current;
    try {
      const res = await startCastSession(
        {
          url: currentStream.url,
          title: episode ? `${item.title} · T${episode.season}E${episode.episode}` : item.title,
          subtitle: episode?.title ?? currentStream.title,
          posterUrl: item.poster ?? item.backdrop,
          format: currentStream.format,
          currentTimeSec: video?.currentTime ?? currentTime,
        },
        video,
      );
      if (video && !video.paused) video.pause();
      setCastDevice(res.deviceName);
      setCastPaused(false);
    } catch (err) {
      setCastStatusMsg(
        err instanceof Error ? err.message : 'No se pudo iniciar la transmisión a Chromecast.',
      );
    }
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
        await video.requestPictureInPicture();
      } else {
        setCastStatusMsg('Tu navegador no admite el modo ventana flotante (Picture-in-Picture).');
      }
    } catch {
      setCastStatusMsg('No se pudo activar la ventana flotante.');
    }
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  // Keyboard shortcuts (Stremio / Kodi style)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'arrowleft':
          e.preventDefault();
          seekBy(-10);
          break;
        case 'arrowright':
          e.preventDefault();
          seekBy(10);
          break;
        case 'arrowup':
          e.preventDefault();
          if (videoRef.current) {
            const next = Math.min(1, videoRef.current.volume + 0.1);
            videoRef.current.volume = next;
            videoRef.current.muted = false;
            setVolume(next);
            setMuted(false);
          }
          break;
        case 'arrowdown':
          e.preventDefault();
          if (videoRef.current) {
            const next = Math.max(0, videoRef.current.volume - 0.1);
            videoRef.current.volume = next;
            setVolume(next);
          }
          break;
        case 'm':
          e.preventDefault();
          toggleMute();
          break;
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'c':
          e.preventDefault();
          if (activeSubId) {
            setActiveSubId(null);
            showToast('Subtítulos desactivados');
          } else if (subtitles.length > 0) {
            setActiveSubId(subtitles[0].id);
            showToast(`Subtítulos: ${subtitles[0].label}`);
          }
          break;
        case 'a':
          e.preventDefault();
          cycleScaleMode();
          break;
        case 'd':
          e.preventDefault();
          setShowStats((prev) => !prev);
          break;
        case 'j':
          e.preventDefault();
          seekBy(-10);
          showToast('−10 s');
          break;
        case 'l':
          e.preventDefault();
          seekBy(10);
          showToast('+10 s');
          break;
        case '?':
        case 'h':
          e.preventDefault();
          setShowShortcuts((prev) => !prev);
          break;
        case 'escape':
          e.preventDefault();
          if (showShortcuts) setShowShortcuts(false);
          else if (openMenu !== 'none') setOpenMenu('none');
          else persistAndClose();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleLoadLocalSubtitle = (file: File | null) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const id = `local-sub-${Date.now()}`;
    const newTrack: SubtitleTrack = {
      id,
      label: file.name,
      lang: 'es',
      url,
      source: 'Local',
    };
    setSubtitles((prev) => [newTrack, ...prev]);
    setActiveSubId(id);
  };

  const showSkipIntro =
    item.introMarker &&
    currentTime >= item.introMarker.startSec &&
    currentTime < item.introMarker.endSec;

  return (
    <div
      ref={containerRef}
      style={subtitleStyle}
      onMouseMove={bumpControls}
      onClick={() => {
        if (openMenu !== 'none') setOpenMenu('none');
      }}
      className="fixed inset-0 z-50 bg-black flex flex-col justify-center overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Reproductor: ${item.title}`}
    >
      <video
        ref={videoRef}
        playsInline
        crossOrigin="anonymous"
        onClick={(e) => {
          e.stopPropagation();
          if (openMenu !== 'none') {
            setOpenMenu('none');
            return;
          }
          if (clickTimerRef.current) {
            window.clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
          }
          clickTimerRef.current = window.setTimeout(() => {
            clickTimerRef.current = null;
            togglePlay();
          }, 190);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (clickTimerRef.current) {
            window.clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
          }
          toggleFullscreen();
        }}
        onWheel={(e) => {
          const v = videoRef.current;
          if (!v || openMenu !== 'none' || showShortcuts) return;
          const delta = e.deltaY < 0 ? 0.05 : -0.05;
          const next = Math.min(1, Math.max(0, Number(((v.muted ? 0 : v.volume) + delta).toFixed(2))));
          v.volume = next;
          v.muted = next === 0;
          setVolume(next);
          setMuted(next === 0);
          showToast(`Volumen: ${Math.round(next * 100)}%`);
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDuration(v.duration || 0);
          setBuffering(false);
          if (resumeAfterSwitchRef.current !== null) {
            const target = resumeAfterSwitchRef.current;
            resumeAfterSwitchRef.current = null;
            if (target < (v.duration || Infinity) - 5) {
              v.currentTime = target;
              setCurrentTime(target);
            }
          } else if (
            !resumedRef.current &&
            savedEntry &&
            !savedEntry.watched &&
            savedEntry.currentTimeSec > 5 &&
            savedEntry.currentTimeSec < (v.duration || 0) - 10
          ) {
            resumedRef.current = true;
            v.currentTime = savedEntry.currentTimeSec;
            setCurrentTime(savedEntry.currentTimeSec);
            setResumedBannerSec(savedEntry.currentTimeSec);
          }
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => {
          setPlaying(true);
          setBuffering(false);
        }}
        onPause={() => {
          setPlaying(false);
          setShowControls(true);
        }}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onError={() => {
          setBuffering(false);
          setVideoError(
            'El navegador no pudo reproducir este formato o enlace (por ejemplo, MKV/HEVC requiere motor nativo mpv en Windows 10). Prueba otra fuente MP4/HLS.',
          );
        }}
        onEnded={() => {
          const v = videoRef.current;
          if (v && v.duration > 0) {
            recordProgress(item.id, v.duration, v.duration, episode?.id);
          }
          setPlaying(false);
          setShowControls(true);
          if (sleepEndOfEp) {
            setSleepEndOfEp(false);
            setSleepRemainingLabel(null);
            showToast('Temporizador: episodio finalizado');
            return;
          }
          if (nextEpisode && onSelectEpisode) {
            setNextEpCountdown(8);
          }
        }}
        className={`w-full h-full ${
          SCALE_MODES.find((m) => m.id === scaleMode)?.cls ?? 'object-contain'
        } bg-black cursor-pointer`}
      >
        {subBlobUrl && (
          <track
            key={subBlobUrl}
            kind="subtitles"
            src={subBlobUrl}
            srcLang="es"
            label="Subtítulos activos"
            default
          />
        )}
      </video>

      {/* Buffering indicator */}
      {buffering && !videoError && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div className="w-12 h-12 rounded-full border-4 border-white/20 border-t-white animate-spin" />
        </div>
      )}

      {/* Playback error overlay with Retry & Fallback Stream switcher (fixes Stremio #1 complaint) */}
      {videoError && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-black/85 z-20">
          <div className="max-w-md rounded-[24px] bg-[#141821]/95 backdrop-blur-2xl border border-rose-500/30 p-6 flex flex-col gap-3.5 text-center shadow-2xl">
            <h3 className="text-base font-semibold text-rose-300">Error de reproducción</h3>
            <p className="text-sm text-white/75 leading-relaxed">{videoError}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resumeAfterSwitchRef.current = currentTime > 3 ? currentTime : null;
                  setVideoError(null);
                  setBuffering(true);
                  setRetryCount((c) => c + 1);
                  const v = videoRef.current;
                  if (v) {
                    v.load();
                    v.play().catch(() => {});
                  }
                }}
                className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
              >
                Reintentar{retryCount > 0 ? ` (${retryCount})` : ''}
              </button>

              {(() => {
                const idx = availableStreams.findIndex((s) => s.id === currentStream.id);
                const nextStream =
                  availableStreams.length > 1
                    ? availableStreams[(idx + 1) % availableStreams.length]
                    : null;
                if (!nextStream) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      resumeAfterSwitchRef.current = currentTime > 3 ? currentTime : null;
                      setVideoError(null);
                      setBuffering(true);
                      setCurrentStream(nextStream);
                      showToast(`Cambiando a: ${nextStream.title}`);
                    }}
                    className="px-5 py-2 rounded-full bg-white hover:bg-white/90 text-[#0F1116] text-xs font-semibold transition-colors"
                  >
                    Probar otra fuente
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={persistAndClose}
                className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/75 text-xs font-medium"
              >
                Volver
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Chromecast overlay */}
      {castDevice && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-0 top-20 flex justify-center px-4 z-20"
        >
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#141821]/85 backdrop-blur-2xl border border-sky-400/40 shadow-2xl backdrop-blur">
            <Cast className="w-4 h-4 text-sky-300 shrink-0" />
            <span className="text-xs font-medium text-sky-100">
              Transmitiendo en <strong>{castDevice}</strong>
            </span>
            <button
              type="button"
              onClick={() => seekActiveCast(Math.max(0, currentTime - 15))}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-slate-100"
            >
              −15s
            </button>
            <button
              type="button"
              onClick={() => {
                const nextPaused = !castPaused;
                toggleActiveCastPlayback(nextPaused);
                setCastPaused(nextPaused);
              }}
              className="px-2.5 py-1 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#0F1116] text-[11px] font-semibold"
            >
              {castPaused ? 'Reanudar TV' : 'Pausar TV'}
            </button>
            <button
              type="button"
              onClick={() => seekActiveCast(currentTime + 15)}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-slate-100"
            >
              +15s
            </button>
            <button
              type="button"
              onClick={() => {
                stopActiveCastSession();
                setCastDevice(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-medium"
            >
              Detener
            </button>
          </div>
        </div>
      )}

      {/* Cast / PiP status message */}
      {castStatusMsg && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-0 top-20 flex justify-center px-4 z-30"
        >
          <div className="max-w-lg flex items-start gap-2.5 px-4 py-2.5 rounded-xl bg-[#161B25]/90 backdrop-blur-2xl border border-white/25 text-xs text-slate-200 shadow-2xl">
            <span className="flex-1 leading-relaxed">{castStatusMsg}</span>
            <button
              type="button"
              onClick={() => setCastStatusMsg(null)}
              aria-label="Cerrar aviso"
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Next episode autoplay countdown */}
      {nextEpCountdown !== null && nextEpisode && onSelectEpisode && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-6 bottom-28 z-20 w-72 rounded-2xl bg-[#141821]/85 backdrop-blur-2xl border border-white/15 p-4 shadow-2xl flex flex-col gap-2.5"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wide text-white/95">
            Siguiente episodio en {nextEpCountdown}s
          </span>
          <p className="text-sm font-medium text-slate-100 line-clamp-2">
            T{nextEpisode.season}E{nextEpisode.episode} · {nextEpisode.title}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setNextEpCountdown(null);
                onSelectEpisode(nextEpisode);
              }}
              className="flex-1 py-1.5 rounded-lg bg-white hover:bg-white/90 text-[#0F1116] text-xs font-semibold"
            >
              Ver ahora
            </button>
            <button
              type="button"
              onClick={() => setNextEpCountdown(null)}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Skip intro pill */}
      {showSkipIntro && item.introMarker && !videoError && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (videoRef.current) {
              videoRef.current.currentTime = item.introMarker!.endSec;
              setCurrentTime(item.introMarker!.endSec);
            }
          }}
          className="absolute right-6 bottom-28 z-20 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-white/90 text-[#0F1116] font-semibold text-sm shadow-xl transition-transform hover:scale-105"
        >
          <FastForward className="w-4 h-4" />
          {item.introMarker.label}
        </button>
      )}

      {/* HUD toast (Scale mode / subtitle toggle feedback) */}
      {hudToast && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-30 glass-pill rounded-full px-4 py-1.5 text-xs font-medium text-white shadow-xl">
          {hudToast}
        </div>
      )}

      {/* Auto-resume toast with 1-click restart (Infuse / Apple TV+ pattern) */}
      {resumedBannerSec !== null && !videoError && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-28 left-6 z-30 glass-pill rounded-full pl-4 pr-2 py-1.5 text-xs text-white/90 flex items-center gap-2.5 shadow-xl"
        >
          <span>Reanudando desde {formatDuration(resumedBannerSec)}</span>
          <button
            type="button"
            onClick={() => {
              if (videoRef.current) {
                videoRef.current.currentTime = 0;
                setCurrentTime(0);
              }
              setResumedBannerSec(null);
              showToast('Reiniciado desde 0:00');
            }}
            className="px-2.5 py-1 rounded-full bg-white text-[#0F1116] font-semibold hover:bg-white/90 transition-colors"
          >
            Desde el inicio
          </button>
          <button
            type="button"
            onClick={() => setResumedBannerSec(null)}
            aria-label="Cerrar aviso"
            className="p-1 text-white/50 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Technical stats overlay (Stremio v5 style, toggle with D) */}
      {showStats && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-20 left-6 z-30 glass-pill rounded-2xl p-4 w-64 text-[11px] text-white/85 flex flex-col gap-1.5 shadow-2xl"
        >
          <div className="flex items-center justify-between pb-1 border-b border-white/15 mb-0.5">
            <span className="font-semibold text-white">Estadísticas</span>
            <button
              type="button"
              onClick={() => setShowStats(false)}
              className="text-white/50 hover:text-white"
              aria-label="Cerrar estadísticas"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">Resolución</span>
            <span className="font-mono">
              {videoRef.current?.videoWidth
                ? `${videoRef.current.videoWidth}×${videoRef.current.videoHeight}`
                : '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">Formato</span>
            <span className="font-mono uppercase">{currentStream.format}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">Velocidad</span>
            <span className="font-mono">{rate}×</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">Encuadre</span>
            <span>{SCALE_MODES.find((m) => m.id === scaleMode)?.label}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">Búfer</span>
            <span className="font-mono">
              {(() => {
                const v = videoRef.current;
                if (!v || !v.buffered.length) return '0s';
                const end = v.buffered.end(v.buffered.length - 1);
                return `${Math.max(0, Math.round(end - v.currentTime))}s`;
              })()}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-white/50 shrink-0">Subtítulos</span>
            <span className="truncate">
              {activeSubId
                ? subtitles.find((s) => s.id === activeSubId)?.label ?? 'Activo'
                : 'Desactivados'}
            </span>
          </div>
        </div>
      )}

      {/* Top header */}
      <div
        className={`absolute top-0 inset-x-0 p-4 sm:p-6 bg-gradient-to-b from-black/85 via-black/40 to-transparent flex items-center justify-between gap-4 transition-opacity duration-200 ${
          showControls || !playing ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={persistAndClose}
            aria-label="Cerrar reproductor"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md text-slate-100 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-50 truncate">
              {item.title}
              {episode ? ` · T${episode.season}E${episode.episode}: ${episode.title}` : ''}
            </h2>
            <p className="text-xs text-slate-300 truncate">{currentStream.title}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {sleepRemainingLabel && (
            <button
              type="button"
              onClick={() => setSleepMinutes(null)}
              title="Cancelar temporizador de apagado"
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-200 bg-indigo-500/25 border border-indigo-400/40 px-2.5 py-1 rounded-full"
            >
              <Moon className="w-3 h-3" />
              {sleepRemainingLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowShortcuts((v) => !v)}
            aria-label="Ver atajos de teclado"
            title="Atajos de teclado (?)"
            className="hidden sm:inline-flex items-center justify-center p-1.5 rounded-full glass-pill text-white/75 hover:text-white transition-colors"
          >
            <Keyboard className="w-4 h-4" />
          </button>
          {privateMode && (
            <span className="text-[11px] font-medium text-sky-200 bg-sky-500/20 border border-sky-400/40 px-2.5 py-1 rounded-full">
              Modo privado
            </span>
          )}
          <span className="text-xs font-mono font-medium text-white/90 glass-pill px-3 py-1 rounded-full">
            {clockText}
          </span>
        </div>
      </div>

      {/* Keyboard shortcuts modal (?) */}
      {showShortcuts && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-[24px] bg-[#141821]/95 backdrop-blur-2xl border border-white/15 p-5 shadow-2xl flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Atajos del reproductor</h3>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                aria-label="Cerrar atajos"
                className="text-white/50 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs text-white/80">
              {[
                ['Espacio', 'Pausa / Reanudar'],
                ['← / → o J / L', 'Retroceder / Avanzar 10 s'],
                ['↑ / ↓', 'Subir / bajar volumen'],
                ['M', 'Silenciar'],
                ['C', 'Mostrar / ocultar subs'],
                ['A', 'Cambiar encuadre'],
                ['F', 'Pantalla completa'],
                ['D', 'Datos técnicos'],
                ['? / H', 'Abrir / cerrar ayuda'],
                ['Esc', 'Cerrar menú / salir'],
              ].map(([key, label]) => (
                <div key={key} className="contents">
                  <kbd className="font-mono text-[11px] bg-white/10 border border-white/15 rounded-md px-1.5 py-0.5 text-white text-center">
                    {key}
                  </kbd>
                  <span className="self-center text-white/70">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute bottom-0 inset-x-0 p-4 sm:p-6 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex flex-col gap-3 transition-opacity duration-200 ${
          showControls || !playing ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Scrub bar */}
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-slate-200 w-12 text-right">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            aria-label="Progreso de reproducción"
            min={0}
            max={duration || 1}
            step={0.5}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = next;
              setCurrentTime(next);
            }}
            className="flex-1 h-1.5 accent-white cursor-pointer"
          />
          <button
            type="button"
            onClick={() =>
              setTimerMode((m) => (m === 'total' ? 'remaining' : m === 'remaining' ? 'ends' : 'total'))
            }
            title="Pulsa para alternar: duración total / restante / hora estimada de fin"
            className="text-xs font-mono text-white/85 hover:text-white min-w-[68px] text-right shrink-0 cursor-pointer"
          >
            {timerMode === 'total' && formatDuration(duration)}
            {timerMode === 'remaining' && `−${formatDuration(Math.max(0, duration - currentTime))}`}
            {timerMode === 'ends' &&
              (duration > currentTime
                ? `Fin ${formatClockTime(new Date(Date.now() + ((duration - currentTime) / Math.max(0.25, rate)) * 1000))}`
                : formatDuration(duration))}
          </button>
        </div>

        {/* Button row */}
        <div className="flex flex-wrap items-center justify-between gap-2 relative">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Retroceder 10 segundos"
              title="Retroceder 10 s (← / J)"
              className="p-2 rounded-xl hover:bg-white/15 text-slate-100"
            >
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pausar' : 'Reproducir'}
              className="p-2.5 rounded-xl bg-white hover:bg-white/90 text-[#0F1116] transition-colors"
            >
              {playing ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Adelantar 10 segundos"
              title="Adelantar 10 s (→ / L)"
              className="p-2 rounded-xl hover:bg-white/15 text-slate-100"
            >
              <SkipForward className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Activar sonido' : 'Silenciar'}
              className="p-2 rounded-xl hover:bg-white/15 text-slate-100"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-5 h-5" />
              ) : (
                <Volume2 className="w-5 h-5" />
              )}
            </button>
            <input
              type="range"
              aria-label="Volumen"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (videoRef.current) {
                  videoRef.current.volume = next;
                  videoRef.current.muted = next === 0;
                }
                setVolume(next);
                setMuted(next === 0);
              }}
              className="hidden sm:block w-20 accent-white cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Sleep Timer menu (VLC / Nova / Plex favorite) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'sleep' ? 'none' : 'sleep'))}
                className={`p-2 rounded-xl transition-colors ${
                  sleepRemainingLabel
                    ? 'bg-indigo-500/35 text-indigo-100 border border-indigo-400/40'
                    : 'bg-white/10 hover:bg-white/20 text-slate-100'
                }`}
                title="Temporizador de apagado automático"
                aria-label="Temporizador de apagado automático"
              >
                <Moon className="w-4 h-4" />
              </button>
              {openMenu === 'sleep' && (
                <div className="absolute bottom-12 right-0 w-44 rounded-2xl bg-[#141821]/95 backdrop-blur-2xl border border-white/15 p-2 shadow-2xl flex flex-col gap-1 z-30">
                  <span className="text-[11px] text-white/50 px-2 pt-1 pb-0.5">Pausar en…</span>
                  {(
                    [
                      [null, 'Desactivado'],
                      [15, '15 minutos'],
                      [30, '30 minutos'],
                      [45, '45 minutos'],
                      [60, '60 minutos'],
                      ...(episode ? [['end', 'Fin del episodio'] as [number | null | 'end', string]] : []),
                    ] as Array<[number | null | 'end', string]>
                  ).map(([val, label]) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => {
                        setSleepMinutes(val);
                        setOpenMenu('none');
                      }}
                      className={`text-left px-2.5 py-1.5 rounded-lg text-xs ${
                        (val === null && !sleepRemainingLabel) ||
                        (val === 'end' && sleepEndOfEp)
                          ? 'bg-white/20 text-white font-semibold'
                          : 'text-white/75 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Audio Boost / Night Mode menu (Nova Video Player pattern) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'audio' ? 'none' : 'audio'))}
                className={`px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  audioMode !== 'normal'
                    ? 'bg-white text-[#0F1116]'
                    : 'bg-white/10 hover:bg-white/20 text-slate-100'
                }`}
                title="Refuerzo de audio y Modo noche"
              >
                {audioMode === 'normal'
                  ? 'Audio'
                  : audioMode === 'boost150'
                    ? '150%'
                    : audioMode === 'boost200'
                      ? '200%'
                      : 'Noche'}
              </button>
              {openMenu === 'audio' && (
                <div className="absolute bottom-12 right-0 w-44 rounded-2xl bg-[#141821]/95 backdrop-blur-2xl border border-white/15 p-2 shadow-2xl flex flex-col gap-1 z-30">
                  <span className="text-[11px] text-white/50 px-2 pt-1 pb-0.5">Modo de audio</span>
                  {(
                    [
                      ['normal', 'Normal (100%)'],
                      ['boost150', 'Refuerzo 150%'],
                      ['boost200', 'Refuerzo 200%'],
                      ['night', 'Modo noche'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        applyAudioMode(id);
                        setOpenMenu('none');
                      }}
                      className={`text-left px-2.5 py-1.5 rounded-lg text-xs ${
                        audioMode === id
                          ? 'bg-white/20 text-white font-semibold'
                          : 'text-white/75 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Speed menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'speed' ? 'none' : 'speed'))}
                className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-100"
              >
                {rate}×
              </button>
              {openMenu === 'speed' && (
                <div className="absolute bottom-12 right-0 w-28 rounded-xl bg-[#151A26] border border-white/15 p-1 shadow-2xl flex flex-col">
                  {PLAYBACK_RATES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        if (videoRef.current) videoRef.current.playbackRate = r;
                        setRate(r);
                        setOpenMenu('none');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs text-left ${
                        rate === r
                          ? 'bg-white/20 text-white font-semibold'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {r}×
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Stream switcher */}
            {availableStreams.length > 1 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'streams' ? 'none' : 'streams'))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-slate-100"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span className="hidden sm:inline">Fuentes</span>
                </button>
                {openMenu === 'streams' && (
                  <div className="absolute bottom-12 right-0 w-64 rounded-xl bg-[#151A26] border border-white/15 p-2 shadow-2xl flex flex-col gap-1">
                    <p className="text-[11px] font-semibold text-slate-400 px-2 pb-1">
                      Cambiar fuente
                    </p>
                    {availableStreams.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setCurrentStream(s);
                          setOpenMenu('none');
                        }}
                        className={`px-2.5 py-2 rounded-lg text-left text-xs transition-colors ${
                          s.id === currentStream.id
                            ? 'bg-white/20 text-white font-semibold'
                            : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <div className="truncate">{s.title}</div>
                        <div className="text-[10px] text-slate-400">{s.addonName}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 1-click quick subtitle toggle (solves Kodi users' #1 usability complaint) */}
            {subtitles.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (activeSubId) {
                    setActiveSubId(null);
                    showToast('Subtítulos desactivados');
                  } else {
                    const pref = loadPreferredSubLang();
                    const pick = subtitles.find((s) => trackMatchesLanguage(s, pref)) ?? subtitles[0];
                    setActiveSubId(pick.id);
                    showToast(`Subtítulos: ${pick.label}`);
                  }
                }}
                title={activeSubId ? 'Desactivar subtítulos (tecla C)' : 'Activar subtítulos (tecla C)'}
                aria-label="Activar o desactivar subtítulos"
                className={`px-2 py-2 rounded-xl text-[11px] font-bold transition-colors ${
                  activeSubId
                    ? 'bg-teal-400/25 text-teal-200 border border-teal-400/40'
                    : 'bg-white/10 hover:bg-white/20 text-white/60'
                }`}
              >
                CC
              </button>
            )}

            {/* Subtitles menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'subs' ? 'none' : 'subs'))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                  activeSubId
                    ? 'bg-teal-400/25 text-teal-200 border border-teal-400/40'
                    : 'bg-white/10 hover:bg-white/20 text-slate-100'
                }`}
              >
                <Subtitles className="w-4 h-4" />
                <span className="hidden sm:inline">Subtítulos</span>
              </button>
              {openMenu === 'subs' && (
                <div className="absolute bottom-12 right-0 w-72 rounded-xl bg-[#151A26] border border-white/15 p-3 shadow-2xl flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">Subtítulos (.srt / .vtt)</span>
                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 text-white text-[11px] font-medium cursor-pointer hover:bg-white/25">
                      <Upload className="w-3 h-3" />
                      Cargar
                      <input
                        type="file"
                        accept=".srt,.vtt,text/vtt"
                        onChange={(e) => handleLoadLocalSubtitle(e.target.files?.[0] ?? null)}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveSubId(null)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs text-left ${
                      activeSubId === null ? 'bg-white/15 text-white/95 font-semibold' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    Desactivados
                  </button>

                  {subtitles.length > 4 && (
                    <input
                      type="search"
                      value={subFilter}
                      onChange={(e) => setSubFilter(e.target.value)}
                      placeholder="Filtrar idioma (ej. es, eng)…"
                      className="rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/50 focus:outline-none"
                    />
                  )}

                  <div className="max-h-36 overflow-y-auto flex flex-col gap-1">
                    {subtitles
                      .filter((s) => {
                        const q = subFilter.trim().toLowerCase();
                        if (!q) return true;
                        return `${s.label} ${s.lang}`.toLowerCase().includes(q);
                      })
                      .map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setActiveSubId(sub.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs text-left truncate ${
                            activeSubId === sub.id
                              ? 'bg-teal-400/20 text-teal-200 font-semibold'
                              : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {sub.label}
                        </button>
                      ))}
                    {subtitles.length === 0 && (
                      <p className="text-[11px] text-slate-500 px-2 py-1">
                        Sin subtítulos cargados. Pulsa <strong>Cargar</strong> para elegir un archivo .srt o .vtt.
                      </p>
                    )}
                  </div>

                  {subError && <p className="text-[11px] text-rose-400">{subError}</p>}

                  {/* Subtitle timing offset (Stremio #85 100ms precision) */}
                  <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-white/60">Sincronía</span>
                      <span className="text-[11px] font-mono text-white">
                        {subOffsetMs > 0 ? `+${subOffsetMs}` : subOffsetMs} ms
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSubOffsetMs((v) => Math.max(-10000, v - 250))}
                        className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white"
                      >
                        −250
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubOffsetMs((v) => Math.max(-10000, v - 100))}
                        className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white"
                      >
                        −100
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubOffsetMs(0)}
                        className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/15 text-[11px] text-white/70"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubOffsetMs((v) => Math.min(10000, v + 100))}
                        className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white"
                      >
                        +100
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubOffsetMs((v) => Math.min(10000, v + 250))}
                        className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-white"
                      >
                        +250
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={cycleScaleMode}
              title={`Encuadre: ${SCALE_MODES.find((m) => m.id === scaleMode)?.label} (tecla A)`}
              aria-label="Cambiar encuadre de video"
              className="hidden sm:inline-flex px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
            >
              {SCALE_MODES.find((m) => m.id === scaleMode)?.label}
            </button>

            <button
              type="button"
              onClick={handleCast}
              aria-label={castDevice ? 'Detener transmisión Chromecast' : 'Transmitir a Chromecast'}
              title={castDevice ? `Transmitiendo en ${castDevice}` : 'Transmitir a Chromecast'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                castDevice
                  ? 'bg-sky-400/25 text-sky-200 border border-sky-400/45'
                  : 'bg-white/10 hover:bg-white/20 text-slate-100'
              }`}
            >
              <Cast className="w-4 h-4" />
              <span className="hidden lg:inline">{castDevice ? 'En TV' : 'Transmitir'}</span>
            </button>

            <button
              type="button"
              onClick={togglePiP}
              aria-label="Ventana flotante (Picture-in-Picture)"
              title="Ventana flotante"
              className="p-2 rounded-xl hover:bg-white/15 text-slate-100"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              className="p-2 rounded-xl hover:bg-white/15 text-slate-100"
            >
              {fullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
