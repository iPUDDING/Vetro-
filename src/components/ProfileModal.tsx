import { ArrowLeft, Eye, EyeOff, Lock, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { hashProfileSecret, validateProfileSecret, verifyProfileSecret } from '../lib/profileLock';
import { AVATAR_COLORS } from '../lib/storage';
import { useApp } from '../state/store';
import type { UserProfile } from '../types/media';

interface ProfileModalProps {
  onClose: () => void;
}

interface PendingChallenge {
  profile: UserProfile;
  action: 'switch' | 'delete';
}

export function ProfileModal({ onClose }: ProfileModalProps) {
  const { state, selectProfile, createProfile, deleteProfile } = useApp();
  const [name, setName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [color, setColor] = useState(AVATAR_COLORS[1]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [challenge, setChallenge] = useState<PendingChallenge | null>(null);
  const [unlockInput, setUnlockInput] = useState('');
  const [showUnlockInput, setShowUnlockInput] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const isLocked = (p: UserProfile) => Boolean(p.pinHash && p.pinSalt);

  const handleSelectProfile = (profile: UserProfile) => {
    if (profile.id === state.activeProfileId) {
      onClose();
      return;
    }
    if (isLocked(profile)) {
      setChallenge({ profile, action: 'switch' });
      setUnlockInput('');
      setUnlockError(null);
      return;
    }
    selectProfile(profile.id);
    onClose();
  };

  const handleRequestDelete = (profile: UserProfile) => {
    if (state.profiles.length <= 1) return;
    if (isLocked(profile)) {
      setChallenge({ profile, action: 'delete' });
      setUnlockInput('');
      setUnlockError(null);
      return;
    }
    deleteProfile(profile.id);
  };

  const handleVerifyChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge || !challenge.profile.pinHash || !challenge.profile.pinSalt) return;
    setVerifying(true);
    setUnlockError(null);
    try {
      const ok = await verifyProfileSecret(
        unlockInput,
        challenge.profile.pinHash,
        challenge.profile.pinSalt,
      );
      if (!ok) {
        setUnlockError('PIN o contraseña incorrectos.');
        return;
      }
      if (challenge.action === 'switch') {
        selectProfile(challenge.profile.id);
        onClose();
      } else {
        deleteProfile(challenge.profile.id);
        setChallenge(null);
        setUnlockInput('');
      }
    } catch (err) {
      setUnlockError(
        err instanceof Error ? err.message : 'No se pudo verificar el PIN o contraseña.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('Escribe un nombre para el perfil.');
      return;
    }

    setError(null);
    setCreating(true);
    try {
      let lock: { hash: string; salt: string } | undefined;
      if (newPin.trim().length > 0) {
        const check = validateProfileSecret(newPin);
        if (!check.ok) {
          setError(check.error ?? 'PIN o contraseña inválidos.');
          return;
        }
        lock = await hashProfileSecret(newPin);
      }
      createProfile(clean, color, lock);
      setName('');
      setNewPin('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el perfil.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="w-full max-w-lg rounded-[24px] bg-[#141821]/92 backdrop-blur-2xl border border-white/[0.14] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2 id="profile-modal-title" className="text-lg font-semibold text-slate-50">
              {challenge
                ? challenge.action === 'switch'
                  ? `Desbloquear ${challenge.profile.name}`
                  : `Confirmar eliminación de ${challenge.profile.name}`
                : '¿Quién está viendo?'}
            </h2>
            <p className="text-xs text-slate-400">
              {challenge
                ? 'Ingresa el PIN o contraseña de este perfil para continuar.'
                : 'Cada perfil guarda su biblioteca, colecciones, progreso y bloqueo propio.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de perfiles"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {challenge ? (
          <form onSubmit={handleVerifyChallenge} className="p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <span
                className="w-12 h-12 rounded-full flex items-center justify-center text-lg font-bold text-[#0F1116] shrink-0"
                style={{ backgroundColor: challenge.profile.avatarColor }}
              >
                {challenge.profile.name.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-100">{challenge.profile.name}</p>
                <p className="text-xs text-white/95 inline-flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" />
                  Perfil protegido
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="unlock-secret" className="text-xs font-medium text-slate-300">
                PIN o contraseña
              </label>
              <div className="relative">
                <input
                  id="unlock-secret"
                  type={showUnlockInput ? 'text' : 'password'}
                  autoFocus
                  value={unlockInput}
                  onChange={(e) => {
                    setUnlockInput(e.target.value);
                    setUnlockError(null);
                  }}
                  placeholder="Ingresa tu clave"
                  className="w-full rounded-xl bg-black/35 border border-white/10 pl-3.5 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockInput((v) => !v)}
                  aria-label={showUnlockInput ? 'Ocultar clave' : 'Mostrar clave'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-100"
                >
                  {showUnlockInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {unlockError && <p className="text-xs text-rose-400">{unlockError}</p>}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  setChallenge(null);
                  setUnlockInput('');
                  setUnlockError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-slate-200"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Volver
              </button>
              <button
                type="submit"
                disabled={verifying || !unlockInput.trim()}
                className={`px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 transition-colors ${
                  challenge.action === 'delete'
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-white hover:bg-white/90 text-[#0F1116]'
                }`}
              >
                {verifying
                  ? 'Verificando…'
                  : challenge.action === 'delete'
                    ? 'Eliminar perfil'
                    : 'Entrar'}
              </button>
            </div>
          </form>
        ) : (
          <div className="p-6 flex flex-col gap-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {state.profiles.map((profile) => {
                const isActive = profile.id === state.activeProfileId;
                const locked = isLocked(profile);
                return (
                  <div
                    key={profile.id}
                    className={`relative rounded-xl border p-3 flex flex-col items-center gap-2 transition-all ${
                      isActive
                        ? 'bg-white/[0.1] border-white/40'
                        : 'bg-white/[0.03] border-white/[0.08] hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectProfile(profile)}
                      className="flex flex-col items-center gap-2 w-full"
                    >
                      <span
                        className="relative w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold text-[#0F1116] shadow-md"
                        style={{ backgroundColor: profile.avatarColor }}
                      >
                        {profile.name.slice(0, 1).toUpperCase()}
                        {locked && (
                          <span
                            title="Protegido con PIN/contraseña"
                            className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#0F1116] border border-white/40 text-white/95 flex items-center justify-center"
                          >
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </span>
                      <span className="text-sm font-medium text-slate-100 truncate max-w-full">
                        {profile.name}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {isActive ? 'Activo' : locked ? 'Bloqueado' : `${profile.library.length} en lista`}
                      </span>
                    </button>

                    {state.profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(profile)}
                        aria-label={`Eliminar perfil ${profile.name}`}
                        className="absolute top-1.5 right-1.5 p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleCreate}
              className="pt-4 border-t border-white/[0.08] flex flex-col gap-3"
            >
              <label htmlFor="new-profile-name" className="text-sm font-medium text-slate-200">
                Crear perfil nuevo
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="new-profile-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  placeholder="Ej. Familia, Niños, Invitado"
                  maxLength={40}
                  className="flex-1 rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-white/90 disabled:opacity-50 text-[#0F1116] text-sm font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  {creating ? 'Creando…' : 'Agregar'}
                </button>
              </div>

              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="new-profile-pin"
                  type={showNewPin ? 'text' : 'password'}
                  aria-label="PIN o contraseña opcional para el nuevo perfil"
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value);
                    setError(null);
                  }}
                  placeholder="PIN o contraseña (opcional, mín. 4 caracteres)"
                  maxLength={64}
                  className="w-full rounded-xl bg-black/35 border border-white/10 pl-9 pr-10 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPin((v) => !v)}
                  aria-label={showNewPin ? 'Ocultar clave' : 'Mostrar clave'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-100"
                >
                  {showNewPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Color:</span>
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-label={`Color ${c}`}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      color === c
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-[#151922] scale-110'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
