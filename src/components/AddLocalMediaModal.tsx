import { FileText, FileVideo, Link2, Subtitles, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { detectStreamFormat, isSafeHttpOrBlobUrl, makeId } from '../lib/format';
import { parseKodiNfo, type ParsedNfo } from '../lib/nfoParser';
import type { MediaItem, SubtitleTrack } from '../types/media';

interface AddLocalMediaModalProps {
  onAdd: (item: MediaItem, autoPlay?: boolean) => void;
  onClose: () => void;
}

type Mode = 'file' | 'url';

export function AddLocalMediaModal({ onAdd, onClose }: AddLocalMediaModalProps) {
  const [mode, setMode] = useState<Mode>('file');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [year, setYear] = useState('');
  const [overview, setOverview] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [nfoMeta, setNfoMeta] = useState<ParsedNfo | null>(null);
  const [nfoFileName, setNfoFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleNfoFileChange = (file: File | null) => {
    setError(null);
    if (!file) {
      setNfoMeta(null);
      setNfoFileName(null);
      return;
    }
    file
      .text()
      .then((xml) => {
        const parsed = parseKodiNfo(xml);
        setNfoMeta(parsed);
        setNfoFileName(file.name);
        if (parsed.title) setTitle(parsed.title);
        if (parsed.year) setYear(String(parsed.year));
        if (parsed.overview) setOverview(parsed.overview);
      })
      .catch((err) => {
        setNfoMeta(null);
        setNfoFileName(null);
        setError(err instanceof Error ? err.message : 'No se pudo leer el archivo .nfo.');
      });
  };

  const handleVideoFileChange = (file: File | null) => {
    setVideoFile(file);
    setError(null);
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.strm')) {
      file.text().then((content) => {
        const line = content.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0);
        if (line && isSafeHttpOrBlobUrl(line)) {
          setMode('url');
          setUrl(line);
          if (!title) setTitle(file.name.replace(/\.strm$/i, ''));
        } else {
          setError('El archivo .strm no contiene una dirección HTTP/HTTPS válida.');
        }
      });
      return;
    }
    if (!title) {
      setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[._]+/g, ' '));
    }
  };

  const handleSubmit = (e: React.FormEvent, autoPlay = false) => {
    e.preventDefault();
    setError(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Escribe un título para identificar el video.');
      return;
    }

    let playUrl = '';
    let format: 'mp4' | 'hls' | 'webm' | 'mkv' | 'unknown' = 'unknown';

    if (mode === 'file') {
      if (!videoFile) {
        setError('Selecciona un archivo de video o un archivo .strm de tu equipo.');
        return;
      }
      playUrl = URL.createObjectURL(videoFile);
      format = detectStreamFormat(videoFile.name);
    } else {
      const cleanUrl = url.trim();
      if (!isSafeHttpOrBlobUrl(cleanUrl)) {
        setError('Ingresa una dirección HTTP o HTTPS válida (ej. .mp4 o .m3u8).');
        return;
      }
      playUrl = cleanUrl;
      format = detectStreamFormat(cleanUrl);
    }

    const subtitles: SubtitleTrack[] = [];
    if (subFile) {
      subtitles.push({
        id: makeId('sub'),
        label: subFile.name,
        lang: 'es',
        url: URL.createObjectURL(subFile),
        source: 'Archivo local',
      });
    }

    const id = makeId('local');
    const numericYear = year ? Number(year) : undefined;
    const item: MediaItem = {
      id,
      type: 'local',
      title: cleanTitle,
      year: numericYear && numericYear >= 1900 && numericYear <= 2100 ? numericYear : undefined,
      rating: nfoMeta?.rating,
      runtimeMin: nfoMeta?.runtimeMin,
      genres: nfoMeta?.genres.length
        ? nfoMeta.genres
        : [mode === 'file' ? 'Archivo local' : 'Enlace directo'],
      cast: nfoMeta?.cast.length ? nfoMeta.cast : undefined,
      overview:
        overview.trim() ||
        (mode === 'file'
          ? 'Video abierto directamente desde tu equipo. El archivo no se sube a ningún servidor.'
          : 'Fuente agregada manualmente a tu biblioteca personal.'),
      source: 'local',
      streams: [
        {
          id: makeId('stream'),
          addonId: 'vela-local',
          addonName: mode === 'file' ? 'Equipo local' : 'URL personalizada',
          title: mode === 'file' ? (videoFile?.name ?? cleanTitle) : cleanUrlLabel(playUrl),
          url: playUrl,
          quality: format === 'hls' ? 'HLS' : format.toUpperCase(),
          format,
          isLocal: mode === 'file',
        },
      ],
      subtitles,
      licenseNote:
        mode === 'file'
          ? 'Los archivos locales se reproducen en la sesión actual por seguridad del navegador.'
          : undefined,
      createdAt: new Date().toISOString(),
    };

    onAdd(item, autoPlay);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-local-title"
    >
      <div className="w-full max-w-lg rounded-[24px] bg-[#141821]/92 backdrop-blur-2xl border border-white/[0.14] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2 id="add-local-title" className="text-lg font-semibold text-slate-50">
              Agregar video local o enlace
            </h2>
            <p className="text-xs text-slate-400">
              Compatible con archivos MP4/WebM, subtítulos SRT/VTT, enlaces HLS (.m3u8) y archivos .strm.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => handleSubmit(e, true)} className="p-6 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-black/35 border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'file' ? 'bg-white text-[#0F1116]' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <FileVideo className="w-4 h-4" />
              Archivo de tu PC / .strm
            </button>
            <button
              type="button"
              onClick={() => setMode('url')}
              className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'url' ? 'bg-white text-[#0F1116]' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Link2 className="w-4 h-4" />
              Enlace HTTP / HLS
            </button>
          </div>

          {mode === 'file' ? (
            <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-white/15 hover:border-white/35 bg-black/35 cursor-pointer transition-colors">
              <Upload className="w-6 h-6 text-white/90" />
              <span className="text-sm text-slate-200 font-medium text-center">
                {videoFile ? videoFile.name : 'Haz clic para elegir un video (.mp4, .webm, .mkv o .strm)'}
              </span>
              <span className="text-xs text-slate-500">
                No se sube a internet: se reproduce directo en tu equipo.
              </span>
              <input
                type="file"
                accept="video/*,.mkv,.strm"
                onChange={(e) => handleVideoFileChange(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="direct-url" className="text-xs font-medium text-slate-300">
                Dirección del video o lista HLS (.m3u8)
              </label>
              <input
                id="direct-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://servidor.com/mi-video.mp4"
                className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="local-title" className="text-xs font-medium text-slate-300">
                Título
              </label>
              <input
                id="local-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Nombre de la película o video"
                className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="local-year" className="text-xs font-medium text-slate-300">
                Año (opcional)
              </label>
              <input
                id="local-year"
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2026"
                min={1900}
                max={2100}
                className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="local-overview" className="text-xs font-medium text-slate-300">
              Nota o sinopsis (opcional)
            </label>
            <textarea
              id="local-overview"
              rows={2}
              value={overview}
              onChange={(e) => setOverview(e.target.value)}
              placeholder="Descripción breve para tu biblioteca"
              className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none resize-none"
            />
          </div>

          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/10 hover:border-white/30 cursor-pointer text-xs text-slate-300">
            <Subtitles className="w-4 h-4 text-teal-400 shrink-0" />
            <span className="truncate flex-1">
              {subFile ? `Subtítulos: ${subFile.name}` : 'Adjuntar subtítulos externos (.srt o .vtt) — opcional'}
            </span>
            <input
              type="file"
              accept=".srt,.vtt,text/vtt"
              onChange={(e) => setSubFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>

          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/10 hover:border-white/30 cursor-pointer text-xs text-slate-300">
            <FileText className="w-4 h-4 text-white/90 shrink-0" />
            <span className="truncate flex-1">
              {nfoFileName ? `Metadatos Kodi: ${nfoFileName}` : 'Importar ficha Kodi (.nfo) — opcional'}
            </span>
            <input
              type="file"
              accept=".nfo,text/xml,application/xml"
              onChange={(e) => handleNfoFileChange(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={(e) => handleSubmit(e, false)}
              className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-slate-100 text-sm font-medium transition-colors"
            >
              Guardar en biblioteca
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-white hover:bg-white/90 text-[#0F1116] text-sm font-semibold transition-colors"
            >
              Reproducir ahora
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function cleanUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname + parsed.pathname.slice(0, 32);
  } catch {
    return url.slice(0, 40);
  }
}
