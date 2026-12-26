import {
  CalendarDays,
  Compass,
  EyeOff,
  FolderHeart,
  Home,
  Lock,
  Plus,
  Puzzle,
  Search,
  Settings,
} from 'lucide-react';
import { APP_CONFIG } from '../config/app';
import { useApp } from '../state/store';
import type { NavTab, UserProfile } from '../types/media';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeProfile: UserProfile;
  onOpenProfiles: () => void;
  onOpenAddLocal?: () => void;
}

const PRIMARY_NAV: { id: NavTab; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'explore', label: 'Explorar', icon: Compass },
  { id: 'library', label: 'Biblioteca', icon: FolderHeart },
  { id: 'calendar', label: 'Calendario', icon: CalendarDays },
  { id: 'addons', label: 'Complementos', icon: Puzzle },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  activeProfile,
  onOpenProfiles,
  onOpenAddLocal,
}: SidebarProps) {
  const { privateMode, togglePrivateMode } = useApp();
  const isLocked = Boolean(activeProfile.pinHash && activeProfile.pinSalt);

  return (
    <>
      {/* Floating frosted-glass top navigation pill (Desktop / Tablet) */}
      <header
        aria-label="Navegación principal"
        className="hidden md:flex fixed top-5 inset-x-0 z-30 px-6 lg:px-10 items-center justify-between pointer-events-none"
      >
        {/* Left spacer to keep pill truly centered */}
        <div className="w-40 flex items-center pointer-events-auto">
          <button
            type="button"
            onClick={() => onSelectTab('explore')}
            title="Buscar (Ctrl+K)"
            aria-label="Buscar"
            className="glass-btn w-10 h-10 rounded-full flex items-center justify-center text-white/85 hover:text-white"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>

        {/* Center Floating Glass Pill */}
        <nav className="glass-pill pointer-events-auto rounded-full px-7 py-2.5 flex items-center gap-7 lg:gap-9">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="inline-flex items-center gap-2 font-editorial text-2xl leading-none text-white tracking-tight hover:opacity-90 transition-opacity pr-2"
          >
            <img
              src="/vetro-plus-logo.png"
              alt=""
              className="w-6 h-6 rounded-[7px] shadow-[0_0_12px_rgba(186,230,253,0.3)]"
            />
            {APP_CONFIG.name}
          </button>

          <div className="flex items-center gap-5 lg:gap-7">
            {PRIMARY_NAV.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-1 text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                    isActive ? 'text-white' : 'text-white/65 hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute -bottom-0.5 inset-x-0 h-[1.5px] rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Right Floating Controls */}
        <div className="w-52 flex items-center justify-end gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={togglePrivateMode}
            title={
              privateMode
                ? 'Modo privado activo (no guarda historial) — pulsa para desactivar'
                : 'Activar modo privado (no guardar historial)'
            }
            aria-label="Alternar modo privado"
            aria-pressed={privateMode}
            className={`glass-btn w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              privateMode
                ? 'bg-sky-400/25 border-sky-300/60 text-sky-200 hover:bg-sky-400/35'
                : 'text-white/75 hover:text-white'
            }`}
          >
            <EyeOff className="w-4 h-4" />
          </button>

          {onOpenAddLocal && (
            <button
              type="button"
              onClick={onOpenAddLocal}
              title="Agregar video local o enlace"
              aria-label="Agregar video"
              className="glass-btn w-10 h-10 rounded-full flex items-center justify-center text-white/90 hover:text-white"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            title="Ajustes"
            aria-label="Ajustes"
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`glass-btn w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              activeTab === 'settings'
                ? 'bg-white text-[#0F1116] border-white hover:bg-white/90'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenProfiles}
            title={`Perfil: ${activeProfile.name}`}
            aria-label="Cambiar perfil"
            className="relative w-10 h-10 rounded-full flex items-center justify-center text-xs font-semibold text-[#0F1116] ring-1 ring-white/30 shadow-lg hover:scale-105 transition-transform shrink-0"
            style={{ backgroundColor: activeProfile.avatarColor }}
          >
            {activeProfile.name.slice(0, 1).toUpperCase()}
            {isLocked && (
              <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0F1116] border border-white/40 text-white flex items-center justify-center">
                <Lock className="w-2.5 h-2.5" />
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Mobile compact top bar */}
      <header className="md:hidden fixed top-3 inset-x-3 z-30 glass-pill rounded-full px-4 py-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="font-editorial text-xl text-white leading-none"
        >
          {APP_CONFIG.name}
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectTab('explore')}
            aria-label="Buscar"
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          {onOpenAddLocal && (
            <button
              type="button"
              onClick={onOpenAddLocal}
              aria-label="Agregar video"
              className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenProfiles}
            aria-label="Cambiar perfil"
            className="relative w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-[#0F1116] ring-1 ring-white/25"
            style={{ backgroundColor: activeProfile.avatarColor }}
          >
            {activeProfile.name.slice(0, 1).toUpperCase()}
            {isLocked && (
              <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0F1116] border border-white/40 text-white flex items-center justify-center">
                <Lock className="w-2 h-2" />
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Mobile floating bottom frosted-glass pill dock */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-3 inset-x-3 z-30 glass-pill rounded-full flex items-center justify-around px-2 py-2"
      >
        {[...PRIMARY_NAV, { id: 'settings' as NavTab, label: 'Ajustes', icon: Settings }].map(
          (item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-full text-[10px] font-medium transition-all ${
                  isActive ? 'text-white bg-white/15' : 'text-white/55'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          },
        )}
      </nav>
    </>
  );
}
