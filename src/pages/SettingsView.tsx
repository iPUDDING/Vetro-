import { Download, Lock, Monitor, RotateCcw, Unlock, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { APP_CONFIG } from '../config/app';
import {
  isFamilyProfileEnabled,
  loadAllUserRatings,
  loadHomePrefs,
  loadParentalProfiles,
  loadPreferredSubLang,
  saveAllUserRatings,
  saveHomePrefs,
  saveParentalProfiles,
  savePreferredSubLang,
  setFamilyProfileEnabled,
  type HomePreferences,
  type HomeShelfId,
} from '../lib/homePrefs';
import {
  hashProfileSecret,
  validateProfileSecret,
  verifyProfileSecret,
} from '../lib/profileLock';
import { exportStateJson, parseImportedState } from '../lib/storage';
import { useApp } from '../state/store';

interface SettingsViewProps {
  onOpenProfiles: () => void;
}

export function SettingsView({ onOpenProfiles }: SettingsViewProps) {
  const {
    state,
    activeProfile,
    renameProfile,
    setProfileLock,
    updateThreshold,
    updateSubtitlePrefs,
    replaceState,
    resetAllData,
    storageWarning,
  } = useApp();

  const [profileName, setProfileName] = useState(activeProfile.name);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [uiZoom, setUiZoom] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('vela_ui_zoom'));
      return Number.isFinite(saved) && saved >= 85 && saved <= 120 ? saved : 100;
    } catch {
      return 100;
    }
  });

  const handleUiZoomChange = (next: number) => {
    const clamped = Math.min(120, Math.max(85, next));
    setUiZoom(clamped);
    document.documentElement.style.fontSize = `${clamped}%`;
    try {
      localStorage.setItem('vela_ui_zoom', String(clamped));
    } catch {
      // Ignore storage quota errors
    }
  };

  const [homePrefs, setHomePrefs] = useState<HomePreferences>(() => loadHomePrefs());
  const [subLang, setSubLang] = useState<string>(() => loadPreferredSubLang());
  const [familyMode, setFamilyMode] = useState<boolean>(() =>
    isFamilyProfileEnabled(activeProfile.id),
  );

  useEffect(() => {
    setFamilyMode(isFamilyProfileEnabled(activeProfile.id));
  }, [activeProfile.id]);

  const toggleFamilyMode = () => {
    const next = !familyMode;
    setFamilyMode(next);
    setFamilyProfileEnabled(activeProfile.id, next);
  };

  const toggleHomePref = (key: keyof Omit<HomePreferences, 'shelfOrder'>) => {
    setHomePrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveHomePrefs(next);
      return next;
    });
  };

  const moveShelf = (shelfId: HomeShelfId, dir: -1 | 1) => {
    setHomePrefs((prev) => {
      const order = [...prev.shelfOrder];
      const idx = order.indexOf(shelfId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= order.length) return prev;
      [order[idx], order[target]] = [order[target], order[idx]];
      const next = { ...prev, shelfOrder: order };
      saveHomePrefs(next);
      return next;
    });
  };

  const handleSubLangChange = (next: string) => {
    setSubLang(next);
    savePreferredSubLang(next);
  };

  const hasLock = Boolean(activeProfile.pinHash && activeProfile.pinSalt);

  useEffect(() => {
    setProfileName(activeProfile.name);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
  }, [activeProfile.id, activeProfile.name]);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const check = validateProfileSecret(newPin);
    if (!check.ok) {
      setMessage({ kind: 'err', text: check.error ?? 'Clave inválida.' });
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      setMessage({ kind: 'err', text: 'Las dos claves no coinciden.' });
      return;
    }

    setPinBusy(true);
    try {
      if (hasLock && activeProfile.pinHash && activeProfile.pinSalt) {
        const ok = await verifyProfileSecret(
          currentPin,
          activeProfile.pinHash,
          activeProfile.pinSalt,
        );
        if (!ok) {
          setMessage({ kind: 'err', text: 'El PIN o contraseña actual es incorrecto.' });
          return;
        }
      }
      const lock = await hashProfileSecret(newPin);
      setProfileLock(activeProfile.id, lock);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setMessage({
        kind: 'ok',
        text: hasLock
          ? 'PIN / contraseña actualizado correctamente.'
          : 'Bloqueo activado para este perfil.',
      });
    } catch (err) {
      setMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'No se pudo guardar la clave.',
      });
    } finally {
      setPinBusy(false);
    }
  };

  const handleRemovePin = async () => {
    if (!hasLock || !activeProfile.pinHash || !activeProfile.pinSalt) return;
    setMessage(null);
    setPinBusy(true);
    try {
      const ok = await verifyProfileSecret(
        currentPin,
        activeProfile.pinHash,
        activeProfile.pinSalt,
      );
      if (!ok) {
        setMessage({
          kind: 'err',
          text: 'Escribe tu PIN o contraseña actual para poder quitar el bloqueo.',
        });
        return;
      }
      setProfileLock(activeProfile.id, null);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setMessage({ kind: 'ok', text: 'Bloqueo eliminado de este perfil.' });
    } catch (err) {
      setMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'No se pudo quitar la clave.',
      });
    } finally {
      setPinBusy(false);
    }
  };

  const handleExport = () => {
    const baseState = JSON.parse(exportStateJson(state)) as Record<string, unknown>;
    const payload = {
      ...baseState,
      velaUiPrefs: {
        uiZoom,
        homePrefs,
        preferredSubLang: subLang,
        parentalProfiles: loadParentalProfiles(),
        userRatings: loadAllUserRatings(),
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${APP_CONFIG.slug}-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ kind: 'ok', text: 'Respaldo completo descargado correctamente (incluye preferencias y modo familiar).' });
  };

  const handleImport = (file: File | null) => {
    if (!file) return;
    file
      .text()
      .then((text) => {
        const raw = JSON.parse(text) as {
          velaUiPrefs?: {
            uiZoom?: number;
            homePrefs?: HomePreferences;
            preferredSubLang?: string;
            parentalProfiles?: Record<string, boolean>;
            userRatings?: Record<string, Record<string, number>>;
          };
        };
        const next = parseImportedState(text);
        replaceState(next);
        if (raw.velaUiPrefs) {
          if (
            typeof raw.velaUiPrefs.uiZoom === 'number' &&
            raw.velaUiPrefs.uiZoom >= 85 &&
            raw.velaUiPrefs.uiZoom <= 120
          ) {
            handleUiZoomChange(raw.velaUiPrefs.uiZoom);
          }
          if (raw.velaUiPrefs.homePrefs) {
            saveHomePrefs(raw.velaUiPrefs.homePrefs);
            setHomePrefs(loadHomePrefs());
          }
          if (typeof raw.velaUiPrefs.preferredSubLang === 'string') {
            handleSubLangChange(raw.velaUiPrefs.preferredSubLang);
          }
          if (
            raw.velaUiPrefs.parentalProfiles &&
            typeof raw.velaUiPrefs.parentalProfiles === 'object' &&
            !Array.isArray(raw.velaUiPrefs.parentalProfiles)
          ) {
            saveParentalProfiles(raw.velaUiPrefs.parentalProfiles);
            setFamilyMode(isFamilyProfileEnabled(next.activeProfileId));
          }
          if (
            raw.velaUiPrefs.userRatings &&
            typeof raw.velaUiPrefs.userRatings === 'object' &&
            !Array.isArray(raw.velaUiPrefs.userRatings)
          ) {
            saveAllUserRatings(raw.velaUiPrefs.userRatings);
          }
        }
        setMessage({ kind: 'ok', text: 'Respaldo, preferencias y modo familiar restaurados correctamente.' });
      })
      .catch((err) => {
        setMessage({
          kind: 'err',
          text: err instanceof Error ? err.message : 'No se pudo importar el respaldo.',
        });
      });
  };

  return (
    <div className="flex flex-col gap-6 pb-24 md:pb-12 max-w-3xl">
      <div>
        <h1 className="font-editorial text-3xl sm:text-4xl font-normal tracking-tight text-white">Ajustes</h1>
        <p className="text-sm text-slate-400">
          Configuración de perfil, subtítulos, respaldos y almacenamiento local.
        </p>
      </div>

      {storageWarning && (
        <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-2.5">
          {storageWarning}
        </p>
      )}

      {message && (
        <p
          className={`text-xs rounded-xl px-4 py-2.5 border ${
            message.kind === 'ok'
              ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
              : 'text-rose-300 bg-rose-500/10 border-rose-500/25'
          }`}
        >
          {message.text}
        </p>
      )}

      {/* Profile settings */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100">Perfil activo</h2>
          <button
            type="button"
            onClick={onOpenProfiles}
            className="text-xs font-medium text-white/95 hover:text-white"
          >
            Administrar perfiles
          </button>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            aria-label="Nombre del perfil activo"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            maxLength={40}
            className="flex-1 rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 focus:border-white focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              renameProfile(activeProfile.id, profileName);
              setMessage({ kind: 'ok', text: 'Nombre de perfil actualizado.' });
            }}
            className="px-4 py-2 rounded-xl bg-white hover:bg-white/90 text-[#0F1116] font-semibold text-sm transition-colors"
          >
            Guardar nombre
          </button>
        </div>

        <label className="flex flex-col gap-2 pt-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">
              Marcar como "Visto" automáticamente al llegar al:
            </span>
            <span className="font-mono text-white/95 font-semibold">
              {activeProfile.watchedThresholdPct}%
            </span>
          </div>
          <input
            type="range"
            min={80}
            max={100}
            step={1}
            value={activeProfile.watchedThresholdPct}
            onChange={(e) => updateThreshold(Number(e.target.value))}
            className="accent-white cursor-pointer"
          />
        </label>
      </section>

      {/* Profile PIN / password lock */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            {hasLock ? (
              <Lock className="w-4 h-4 text-white/90" />
            ) : (
              <Unlock className="w-4 h-4 text-slate-400" />
            )}
            PIN o contraseña del perfil
          </h2>
          <span
            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
              hasLock
                ? 'bg-white/15 text-white/95 border-white/25'
                : 'bg-white/[0.05] text-slate-400 border-white/10'
            }`}
          >
            {hasLock ? 'Protegido' : 'Sin bloqueo'}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-slate-400">
          La clave se guarda como resumen cifrado (PBKDF2 SHA-256), nunca en texto plano. Sirve para
          evitar cambios accidentales entre perfiles en un mismo PC o TV; no cifra los archivos del
          navegador ni sustituye el bloqueo de usuario de Windows.
        </p>

        <form onSubmit={handleSavePin} className="flex flex-col gap-3">
          {hasLock && (
            <div className="flex flex-col gap-1">
              <label htmlFor="pin-current" className="text-xs text-slate-300">
                PIN o contraseña actual
              </label>
              <input
                id="pin-current"
                type="password"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                placeholder="Requerido para cambiar o quitar el bloqueo"
                className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="pin-new" className="text-xs text-slate-300">
                {hasLock ? 'Nuevo PIN o contraseña' : 'PIN o contraseña (mín. 4 caracteres)'}
              </label>
              <input
                id="pin-new"
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="Ej. 1234 o clave"
                maxLength={64}
                className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="pin-confirm" className="text-xs text-slate-300">
                Confirmar clave
              </label>
              <input
                id="pin-confirm"
                type="password"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                placeholder="Repite la clave"
                maxLength={64}
                className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={pinBusy || !newPin.trim() || !confirmPin.trim()}
              className="px-4 py-2 rounded-xl bg-white hover:bg-white/90 disabled:opacity-50 text-[#0F1116] font-semibold text-xs transition-colors"
            >
              {pinBusy ? 'Guardando…' : hasLock ? 'Cambiar bloqueo' : 'Activar bloqueo'}
            </button>

            {hasLock && (
              <button
                type="button"
                disabled={pinBusy || !currentPin.trim()}
                onClick={handleRemovePin}
                className="px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-rose-300 border border-rose-500/25 font-semibold text-xs transition-colors"
              >
                Quitar bloqueo
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Interface Zoom (Stremio #85 accessibility pattern) */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Escala de la interfaz</h2>
            <p className="text-xs text-white/50">
              Ajusta el tamaño general de textos y controles (útil en monitores 4K o modo TV).
            </p>
          </div>
          <span className="font-mono text-sm font-semibold text-white">{uiZoom}%</span>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={85}
            max={120}
            step={5}
            value={uiZoom}
            onChange={(e) => handleUiZoomChange(Number(e.target.value))}
            aria-label="Escala de la interfaz"
            className="flex-1 accent-white cursor-pointer"
          />
          {uiZoom !== 100 && (
            <button
              type="button"
              onClick={() => handleUiZoomChange(100)}
              className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs text-white"
            >
              100%
            </button>
          )}
        </div>
      </section>

      {/* Parental control (basic family filter per profile — Infuse pattern) */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Modo familiar ({activeProfile.name})
            </h2>
            <p className="text-xs text-white/50">
              Oculta títulos etiquetados como terror, adulto o contenido +18 en Inicio y Explorar.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/30 border border-white/15 cursor-pointer text-xs text-white">
            <input
              type="checkbox"
              checked={familyMode}
              onChange={toggleFamilyMode}
              className="accent-white w-4 h-4 cursor-pointer"
            />
            {familyMode ? 'Activado' : 'Desactivado'}
          </label>
        </div>
        <p className="text-[11px] text-white/45">
          Filtro orientativo basado en géneros y metadatos disponibles en tu navegador/complementos.
          Para restringir el cambio a otros perfiles, actívales un PIN arriba.
        </p>
      </section>

      {/* Home screen customization (Kodi-style toggle & reorder, fixes Plex clutter complaint) */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Secciones de Inicio</h2>
          <p className="text-xs text-white/50">
            Elige qué filas mostrar y reordénalas a tu gusto (sin anuncios ni contenido forzado).
          </p>
        </div>
        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/[0.08] cursor-pointer text-xs text-white/85">
          <span>Carrusel destacado (arriba)</span>
          <input
            type="checkbox"
            checked={homePrefs.showHero}
            onChange={() => toggleHomePref('showHero')}
            className="accent-white w-4 h-4 cursor-pointer"
          />
        </label>
        <div className="flex flex-col gap-2">
          {homePrefs.shelfOrder.map((shelfId, idx) => {
            const meta: Record<
              HomeShelfId,
              { key: keyof Omit<HomePreferences, 'shelfOrder'>; label: string }
            > = {
              continueWatching: { key: 'showContinueWatching', label: 'Continuar viendo' },
              openCatalog: { key: 'showOpenCatalog', label: 'Selección abierta' },
              localLibrary: { key: 'showLocalLibrary', label: 'Tu biblioteca local' },
              addonCatalogs: { key: 'showAddonCatalogs', label: 'Desde tus complementos' },
            };
            const { key, label } = meta[shelfId];
            return (
              <div
                key={shelfId}
                className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-black/25 border border-white/[0.08] text-xs text-white/85"
              >
                <label className="flex items-center gap-2.5 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(homePrefs[key])}
                    onChange={() => toggleHomePref(key)}
                    className="accent-white w-4 h-4 cursor-pointer"
                  />
                  <span>{label}</span>
                </label>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveShelf(shelfId, -1)}
                    aria-label={`Subir ${label}`}
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={idx === homePrefs.shelfOrder.length - 1}
                    onClick={() => moveShelf(shelfId, 1)}
                    aria-label={`Bajar ${label}`}
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white"
                  >
                    ↓
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Subtitle styling */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100">Subtítulos</h2>
          <label className="flex items-center gap-2 text-xs text-white/70">
            <span>Idioma preferido:</span>
            <select
              value={subLang}
              onChange={(e) => handleSubLangChange(e.target.value)}
              aria-label="Idioma preferido de subtítulos"
              className="rounded-full bg-black/40 border border-white/15 px-3 py-1 text-xs text-white focus:border-white/50 focus:outline-none"
            >
              <option value="es" className="bg-[#141821]">Español</option>
              <option value="en" className="bg-[#141821]">Inglés</option>
              <option value="pt" className="bg-[#141821]">Portugués</option>
              <option value="fr" className="bg-[#141821]">Francés</option>
              <option value="all" className="bg-[#141821]">Cualquiera</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-slate-300">
              Tamaño de letra ({activeProfile.subtitlePrefs.sizePx} px)
            </span>
            <input
              type="range"
              min={12}
              max={32}
              value={activeProfile.subtitlePrefs.sizePx}
              onChange={(e) => updateSubtitlePrefs({ sizePx: Number(e.target.value) })}
              className="accent-white cursor-pointer"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-slate-300">
              Opacidad del fondo ({Math.round(activeProfile.subtitlePrefs.bgOpacity * 100)}%)
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activeProfile.subtitlePrefs.bgOpacity}
              onChange={(e) => updateSubtitlePrefs({ bgOpacity: Number(e.target.value) })}
              className="accent-white cursor-pointer"
            />
          </label>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-300">Color de texto:</span>
          {['#FFFFFF', '#FDE047', '#67E8F9'].map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => updateSubtitlePrefs({ color: hex })}
              aria-label={`Color subtítulo ${hex}`}
              className={`w-7 h-7 rounded-full border ${
                activeProfile.subtitlePrefs.color === hex
                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[#151922] border-white'
                  : 'border-white/25'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </section>

      {/* Local storage & Backup */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-4">
        <h2 className="text-base font-semibold text-slate-100">Respaldo y datos locales</h2>
        <p className="text-xs leading-relaxed text-slate-400">
          Tus perfiles, biblioteca, historial y complementos se guardan{' '}
          <strong className="text-slate-200">únicamente en este equipo / navegador</strong> (sin
          cuentas ni servidores externos). Exporta un respaldo periódicamente si cambias de PC o borras
          los datos del navegador.
        </p>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-semibold transition-colors"
          >
            <Download className="w-4 h-4" />
            Exportar respaldo (.json)
          </button>

          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-semibold cursor-pointer transition-colors">
            <Upload className="w-4 h-4" />
            Importar respaldo
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => handleImport(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-xs font-semibold ml-auto transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reiniciar datos
            </button>
          ) : (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs text-rose-300">¿Seguro? Se borrarán perfiles y listas.</span>
              <button
                type="button"
                onClick={() => {
                  resetAllData();
                  setConfirmReset(false);
                  setMessage({ kind: 'ok', text: 'Datos restablecidos a los valores iniciales.' });
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-semibold hover:bg-rose-400"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-slate-200 text-xs"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Windows 10 Desktop info */}
      <section className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex items-start gap-3">
        <Monitor className="w-5 h-5 text-white/90 shrink-0 mt-0.5" />
        <div className="flex flex-col gap-1 text-xs text-slate-400">
          <h2 className="text-sm font-semibold text-slate-100">
            Empaquetado nativo para Windows 10 (Tauri 2)
          </h2>
          <p className="leading-relaxed">
            La carpeta <code className="text-white/95">src-tauri/</code> deja lista la estructura
            para compilar el instalador <code className="text-slate-200">.exe / .msi</code> liviano
            con WebView2 en Windows 10. En la siguiente fase conectaremos el lanzador opcional de{' '}
            <strong className="text-slate-200">mpv</strong> para reproducir archivos MKV/HEVC y
            subtítulos ASS avanzados.
          </p>
        </div>
      </section>
    </div>
  );
}
