import { lazy, Suspense, useEffect, useState } from 'react';
import { AddLocalMediaModal } from './components/AddLocalMediaModal';
import { DetailsModal } from './components/DetailsModal';
import { ProfileModal } from './components/ProfileModal';
import { Sidebar } from './components/Sidebar';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { ExploreView } from './pages/ExploreView';
import { HomeView } from './pages/HomeView';
import { LibraryView } from './pages/LibraryView';
import { fetchAddonManifest } from './lib/addonClient';
import { isTauriDesktop, listenDeepLinks } from './lib/tauriBridge';
import { AppProvider, useApp } from './state/store';
import type { EpisodeItem, MediaItem, NavTab, StreamSource, SubtitleTrack } from './types/media';

const AddonsView = lazy(() => import('./pages/AddonsView').then((m) => ({ default: m.AddonsView })));
const CalendarView = lazy(() => import('./pages/CalendarView').then((m) => ({ default: m.CalendarView })));
const SettingsView = lazy(() => import('./pages/SettingsView').then((m) => ({ default: m.SettingsView })));

function ViewFallback() {
  return (
    <div className="flex items-center justify-center py-24 text-sm text-white/50">
      Cargando vista…
    </div>
  );
}

interface ActivePlayback {
  item: MediaItem;
  stream: StreamSource;
  availableStreams: StreamSource[];
  subtitles: SubtitleTrack[];
  episode?: EpisodeItem;
}

function AppShell() {
  const { activeProfile, addCustomItem, installAddon } = useApp();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedItem, setSelectedItem] = useState<MediaItem | null>(null);
  const [playback, setPlayback] = useState<ActivePlayback | null>(null);
  const [showProfiles, setShowProfiles] = useState(false);
  const [showAddLocal, setShowAddLocal] = useState(false);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Track offline/online state so users know local playback stays available
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Listen for stremio:// deep links when running inside Tauri 2 Windows 10 desktop
  useEffect(() => {
    if (!isTauriDesktop()) return;
    let unlisten: (() => void) | null = null;
    listenDeepLinks(async (urls) => {
      const target = urls.find((u) => /^stremio:\/\//i.test(u));
      if (!target) return;
      try {
        const { transportUrl, manifest } = await fetchAddonManifest(target);
        installAddon(transportUrl, manifest);
        setActiveTab('addons');
        setDeepLinkNotice(`Complemento "${manifest.name}" instalado desde enlace stremio://.`);
      } catch (err) {
        setDeepLinkNotice(
          err instanceof Error ? err.message : 'No se pudo instalar desde el enlace stremio://.',
        );
      }
      window.setTimeout(() => setDeepLinkNotice(null), 5000);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [installAddon]);

  // Global shortcut Ctrl+K to jump to search/explore + apply saved UI zoom
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem('vela_ui_zoom'));
      if (Number.isFinite(saved) && saved >= 85 && saved <= 120) {
        document.documentElement.style.fontSize = `${saved}%`;
      }
    } catch {
      // Ignore storage access errors
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveTab('explore');
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const map: Record<string, NavTab> = {
          '1': 'home',
          '2': 'explore',
          '3': 'library',
          '4': 'calendar',
          '5': 'addons',
          '6': 'settings',
        };
        const target = map[e.key];
        if (target) {
          e.preventDefault();
          setActiveTab(target);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleQuickPlay = (item: MediaItem) => {
    const firstEpisode = item.episodes?.[0];
    const streams = firstEpisode?.streams?.length ? firstEpisode.streams : (item.streams ?? []);
    if (streams.length === 0) {
      setSelectedItem(item);
      return;
    }
    setPlayback({
      item,
      stream: streams[0],
      availableStreams: streams,
      subtitles: item.subtitles ?? [],
      episode: firstEpisode,
    });
  };

  const handleAddLocal = (item: MediaItem, autoPlay?: boolean) => {
    addCustomItem(item);
    if (autoPlay && item.streams?.[0]) {
      setPlayback({
        item,
        stream: item.streams[0],
        availableStreams: item.streams,
        subtitles: item.subtitles ?? [],
      });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0F1116] text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeProfile={activeProfile}
        onOpenProfiles={() => setShowProfiles(true)}
        onOpenAddLocal={() => setShowAddLocal(true)}
      />

      {/* Main content area — Home hero bleeds edge-to-edge under the floating glass pill */}
      <main
        className={
          activeTab === 'home'
            ? 'flex-1 w-full'
            : 'flex-1 px-5 sm:px-10 pt-24 md:pt-28 max-w-[1440px] w-full mx-auto'
        }
      >
          {activeTab === 'home' && (
            <HomeView
              onSelectItem={setSelectedItem}
              onQuickPlay={handleQuickPlay}
              onOpenAddLocal={() => setShowAddLocal(true)}
            />
          )}
          {activeTab === 'explore' && (
            <ExploreView onSelectItem={setSelectedItem} onQuickPlay={handleQuickPlay} />
          )}
          {activeTab === 'library' && (
            <LibraryView
              onSelectItem={setSelectedItem}
              onQuickPlay={handleQuickPlay}
              onOpenAddLocal={() => setShowAddLocal(true)}
            />
          )}
          {activeTab === 'calendar' && (
            <Suspense fallback={<ViewFallback />}>
              <CalendarView
                onSelectItem={setSelectedItem}
                onPlayEpisode={(item, episode) => {
                  const streams = episode.streams?.length ? episode.streams : (item.streams ?? []);
                  if (streams[0]) {
                    setPlayback({
                      item,
                      stream: streams[0],
                      availableStreams: streams,
                      subtitles: item.subtitles ?? [],
                      episode,
                    });
                  } else {
                    setSelectedItem(item);
                  }
                }}
              />
            </Suspense>
          )}
          {activeTab === 'addons' && (
            <Suspense fallback={<ViewFallback />}>
              <AddonsView />
            </Suspense>
          )}
          {activeTab === 'settings' && (
            <Suspense fallback={<ViewFallback />}>
              <SettingsView onOpenProfiles={() => setShowProfiles(true)} />
            </Suspense>
          )}
      </main>

      {selectedItem && (
        <DetailsModal
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onPlay={(item, stream, availableStreams, subtitles, episode) => {
            setSelectedItem(null);
            setPlayback({ item, stream, availableStreams, subtitles, episode });
          }}
        />
      )}

      {playback && (
        <VideoPlayerModal
          key={`${playback.item.id}-${playback.episode?.id ?? 'movie'}`}
          item={playback.item}
          initialStream={playback.stream}
          availableStreams={playback.availableStreams}
          initialSubtitles={playback.subtitles}
          episode={playback.episode}
          onSelectEpisode={(nextEp) => {
            const streams = nextEp.streams?.length ? nextEp.streams : (playback.item.streams ?? []);
            if (streams[0]) {
              setPlayback({
                item: playback.item,
                stream: streams[0],
                availableStreams: streams,
                subtitles: playback.subtitles,
                episode: nextEp,
              });
            }
          }}
          onClose={() => setPlayback(null)}
        />
      )}

      {showProfiles && <ProfileModal onClose={() => setShowProfiles(false)} />}

      {showAddLocal && (
        <AddLocalMediaModal onAdd={handleAddLocal} onClose={() => setShowAddLocal(false)} />
      )}

      {!isOnline && (
        <div
          role="status"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-40 glass-pill rounded-full px-4 py-1.5 text-xs font-medium text-white/90 border border-white/25 shadow-xl"
        >
          Sin conexión — tu biblioteca local y progreso siguen disponibles
        </div>
      )}

      {deepLinkNotice && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 glass-pill rounded-full px-5 py-2.5 text-xs font-medium text-white shadow-2xl">
          {deepLinkNotice}
        </div>
      )}
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
