import {
  Activity,
  CheckCircle2,
  Code2,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchAddonManifest,
  fetchCommunityAddonsDirectory,
  fetchManifestAuto,
  fetchOfficialAddonsDirectory,
  getConfigureUrl,
  getResourceNames,
  testAddonConnection,
} from '../lib/addonClient';
import {
  createDemoNuvioRepo,
  testNuvioScraper,
} from '../lib/nuvioClient';
import { fetchJellyfinItems, testJellyfinServer } from '../lib/jellyfinClient';
import {
  fetchM3uFromUrl,
  m3uChannelsToMediaItems,
  parseM3uPlaylist,
} from '../lib/m3uParser';
import { useApp } from '../state/store';
import type { DirectoryAddonEntry, InstalledAddon, InstalledNuvioRepo, NuvioScraper } from '../types/media';

type AddonsTab = 'installed' | 'plugins' | 'official' | 'community' | 'server' | 'm3u';
type ResourceFilter = 'all' | 'catalog' | 'meta' | 'stream' | 'subtitles';

interface TestResult {
  loading: boolean;
  ok?: boolean;
  text?: string;
}

export function AddonsView() {
  const {
    state,
    activeProfile,
    installAddon,
    removeAddon,
    toggleAddonForProfile,
    toggleAddonTrust,
    installNuvioRepo,
    removeNuvioRepo,
    toggleNuvioScraper,
    addCustomItem,
  } = useApp();

  const [tab, setTab] = useState<AddonsTab>('installed');
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Jellyfin / Emby self-hosted server state (API key kept strictly in memory!)
  const [jfUrl, setJfUrl] = useState('');
  const [jfApiKey, setJfApiKey] = useState('');
  const [jfBusy, setJfBusy] = useState(false);
  const [jfStatus, setJfStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // M3U / M3U8 playlist importer state (Infuse 8.5.6 / Kodi PVR pattern)
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uRawText, setM3uRawText] = useState('');
  const [m3uBusy, setM3uBusy] = useState(false);
  const [m3uStatus, setM3uStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [officialList, setOfficialList] = useState<DirectoryAddonEntry[]>([]);
  const [officialLoading, setOfficialLoading] = useState(false);
  const [officialError, setOfficialError] = useState<string | null>(null);

  const [communityList, setCommunityList] = useState<DirectoryAddonEntry[]>([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [communityQuery, setCommunityQuery] = useState('');
  const [resourceFilter, setResourceFilter] = useState<ResourceFilter>('all');

  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [installingId, setInstallingId] = useState<string | null>(null);

  const installedIds = useMemo(
    () => new Set(state.installedAddons.map((a) => a.id)),
    [state.installedAddons],
  );

  const loadOfficial = async () => {
    setOfficialLoading(true);
    setOfficialError(null);
    try {
      const list = await fetchOfficialAddonsDirectory();
      setOfficialList(list);
    } catch (err) {
      setOfficialError(
        err instanceof Error ? err.message : 'No se pudo cargar el catálogo oficial.',
      );
    } finally {
      setOfficialLoading(false);
    }
  };

  const loadCommunity = async () => {
    setCommunityLoading(true);
    setCommunityError(null);
    try {
      const list = await fetchCommunityAddonsDirectory();
      setCommunityList(list);
    } catch (err) {
      setCommunityError(
        err instanceof Error ? err.message : 'No se pudo cargar el directorio de la comunidad.',
      );
    } finally {
      setCommunityLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'official' && officialList.length === 0 && !officialLoading) {
      loadOfficial();
    }
    if (tab === 'community' && communityList.length === 0 && !communityLoading) {
      loadCommunity();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleInstallUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await fetchManifestAuto(url);
      setUrl('');
      if (res.kind === 'nuvio') {
        installNuvioRepo({
          id: res.id,
          manifestUrl: res.manifestUrl,
          baseUrl: res.baseUrl,
          manifest: res.manifest,
          installedAt: new Date().toISOString(),
          disabledScraperIds: [],
        });
        setSuccess(
          `Repositorio Nuvio "${res.manifest.name}" v${res.manifest.version} instalado (${res.manifest.scrapers.length} scrapers).`,
        );
        setTab('plugins');
      } else {
        installAddon(res.transportUrl, res.manifest);
        const configNote = res.manifest.behaviorHints?.configurationRequired
          ? ' Este complemento requiere configuración previa desde su botón "Configurar".'
          : '';
        setSuccess(
          `Complemento Stremio "${res.manifest.name}" v${res.manifest.version} instalado.${configNote}`,
        );
        setTab('installed');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo instalar el complemento desde esa dirección.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleInstallDirectoryEntry = async (entry: DirectoryAddonEntry) => {
    setError(null);
    setSuccess(null);
    setInstallingId(entry.manifest.id);
    try {
      const { transportUrl, manifest } = await fetchAddonManifest(entry.transportUrl);
      installAddon(transportUrl, manifest);
      setSuccess(`"${manifest.name}" v${manifest.version} instalado correctamente.`);
    } catch {
      // Fallback: install manifest directly from directory entry if CORS blocked manifest re-fetch
      installAddon(entry.transportUrl, entry.manifest);
      setSuccess(
        `"${entry.manifest.name}" instalado desde el directorio. Usa "Probar" en Instalados para comprobar conexión.`,
      );
    } finally {
      setInstallingId(null);
    }
  };

  const handleTest = async (addon: InstalledAddon) => {
    setTestResults((prev) => ({ ...prev, [addon.id]: { loading: true } }));
    try {
      const res = await testAddonConnection(addon);
      setTestResults((prev) => ({
        ...prev,
        [addon.id]: { loading: false, ok: res.ok, text: res.summary },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [addon.id]: {
          loading: false,
          ok: false,
          text: err instanceof Error ? err.message : 'Error al probar el complemento.',
        },
      }));
    }
  };

  const handleTestNuvioScraper = async (repo: InstalledNuvioRepo, scraper: NuvioScraper) => {
    const key = `${repo.id}:${scraper.id}`;
    setTestResults((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const res = await testNuvioScraper(repo, scraper);
      setTestResults((prev) => ({
        ...prev,
        [key]: { loading: false, ok: res.ok, text: res.summary },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          ok: false,
          text: err instanceof Error ? err.message : 'Error al probar el plugin.',
        },
      }));
    }
  };

  const filteredCommunity = useMemo(() => {
    const q = communityQuery.trim().toLowerCase();
    return communityList.filter((entry) => {
      const resources = getResourceNames(entry.manifest);
      if (resourceFilter !== 'all' && !resources.includes(resourceFilter)) return false;
      if (!q) return true;
      return (
        entry.manifest.name.toLowerCase().includes(q) ||
        (entry.manifest.description ?? '').toLowerCase().includes(q) ||
        entry.manifest.id.toLowerCase().includes(q)
      );
    });
  }, [communityList, communityQuery, resourceFilter]);

  const renderDirectoryCard = (entry: DirectoryAddonEntry) => {
    const installed = installedIds.has(entry.manifest.id);
    const resources = getResourceNames(entry.manifest);
    const needsConfig = Boolean(entry.manifest.behaviorHints?.configurationRequired);
    const configureUrl = entry.manifest.behaviorHints?.configurable
      ? getConfigureUrl(entry.transportUrl)
      : null;

    return (
      <article
        key={`${entry.source}-${entry.manifest.id}`}
        className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] p-4 flex flex-col gap-3 hover:border-white/25 transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
              {entry.manifest.logo && entry.manifest.logo.startsWith('http') ? (
                <img
                  src={entry.manifest.logo}
                  alt=""
                  className="w-full h-full object-contain p-1"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : (
                <Puzzle className="w-5 h-5 text-white/75" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100 truncate">
                  {entry.manifest.name}
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  v{entry.manifest.version}
                </span>
              </div>
              <p className="text-xs text-slate-400 line-clamp-2 mt-0.5">
                {entry.manifest.description || 'Complemento compatible con protocolo manifest.json.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {configureUrl && needsConfig && !installed ? (
              <a
                href={configureUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 text-xs font-semibold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Configurar
              </a>
            ) : installed ? (
              <button
                type="button"
                onClick={() => removeAddon(entry.manifest.id)}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/10 text-xs font-semibold transition-colors"
              >
                Instalado
              </button>
            ) : (
              <button
                type="button"
                disabled={installingId === entry.manifest.id}
                onClick={() => handleInstallDirectoryEntry(entry)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white hover:bg-white/90 disabled:opacity-50 text-[#0F1116] text-xs font-semibold transition-colors"
              >
                {installingId === entry.manifest.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Instalar
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {resources.map((name) => (
            <span
              key={name}
              className="px-2 py-0.5 rounded-md bg-sky-400/10 text-sky-300 border border-sky-400/20"
            >
              {name}
            </span>
          ))}
          {entry.manifest.catalogs.length > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-white/[0.05] text-slate-400">
              {entry.manifest.catalogs.length} catálogos
            </span>
          )}
          {needsConfig && (
            <span className="px-2 py-0.5 rounded-md bg-white/[0.09] text-white/90 border border-white/20">
              Requiere configuración
            </span>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-6 pb-24 md:pb-12 max-w-5xl">
      <div>
        <h1 className="font-editorial text-3xl sm:text-4xl font-normal tracking-tight text-white">Complementos</h1>
        <p className="text-sm text-slate-400">
          Instala addons HTTP de <strong className="text-white/90">Stremio</strong> o repositorios de plugins JS de{' '}
          <strong className="text-white/90">Nuvio</strong> mediante{' '}
          <code className="text-xs px-1.5 py-0.5 rounded bg-white/10 text-white/95">
            manifest.json
          </code>
          . Vetro+ detecta automáticamente el tipo.
        </p>
      </div>

      {/* Install by URL */}
      <form
        onSubmit={handleInstallUrl}
        className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] p-5 flex flex-col gap-3"
      >
        <label htmlFor="addon-url" className="text-sm font-medium text-slate-100">
          Instalar addon de Stremio o repositorio de plugins Nuvio por URL
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="addon-url"
            type="text"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
              setSuccess(null);
            }}
            placeholder="https://v3-cinemeta.strem.io/manifest.json  o  stremio://..."
            className="flex-1 rounded-xl bg-black/35 border border-white/10 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-white hover:bg-white/90 disabled:opacity-50 disabled:cursor-not-allowed text-[#0F1116] font-semibold text-sm transition-colors shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Instalar
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Admite direcciones <code className="text-slate-300">https://</code>,{' '}
          <code className="text-slate-300">stremio://</code>, enlaces{' '}
          <code className="text-slate-300">/configure</code> o el dominio directo.
        </p>
        {error && (
          <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        {success && (
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {success}
          </p>
        )}
      </form>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('installed')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
            tab === 'installed'
              ? 'bg-white text-[#0F1116] border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
          }`}
        >
          <Puzzle className="w-3.5 h-3.5" />
          Instalados ({state.installedAddons.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('plugins')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
            tab === 'plugins'
              ? 'bg-white text-[#0F1116] border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          Plugins Nuvio ({state.installedNuvioRepos.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('official')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
            tab === 'official'
              ? 'bg-white text-[#0F1116] border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Oficiales
        </button>
        <button
          type="button"
          onClick={() => setTab('community')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
            tab === 'community'
              ? 'bg-white text-[#0F1116] border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          Comunidad {communityList.length > 0 ? `(${communityList.length})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setTab('server')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
            tab === 'server'
              ? 'bg-white text-[#0F1116] border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
          }`}
        >
          <Server className="w-3.5 h-3.5" />
          Servidor propio
        </button>
        <button
          type="button"
          onClick={() => setTab('m3u')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
            tab === 'm3u'
              ? 'bg-white text-[#0F1116] border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/[0.08]'
          }`}
        >
          <Tv className="w-3.5 h-3.5" />
          Listas M3U
        </button>
      </div>

      {/* Security disclaimer */}
      <div className="rounded-xl bg-white/[0.05] border border-white/[0.12] backdrop-blur-xl p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-white/95 shrink-0 mt-0.5" />
        <p className="text-xs leading-relaxed text-white/75">
          Vetro+ no aloja contenido ni audita complementos externos de la comunidad: instala solo
          fuentes legales en las que confíes. Cada respuesta JSON se valida antes de mostrarse y tu
          historial nunca se envía salvo que actives expresamente la confianza de eventos.
        </p>
      </div>

      {/* Installed Tab */}
      {tab === 'installed' && (
        <section className="flex flex-col gap-3">
          {state.installedAddons.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-10 text-center flex flex-col items-center gap-3">
              <Puzzle className="w-8 h-8 text-slate-500" />
              <p className="text-sm text-slate-300">Todavía no instalaste complementos.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('official')}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-white/90 text-[#0F1116] text-xs font-semibold"
                >
                  Explorar oficiales (Cinemeta, OpenSubtitles…)
                </button>
                <button
                  type="button"
                  onClick={() => setTab('community')}
                  className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-semibold"
                >
                  Explorar comunidad
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {state.installedAddons.map((addon) => {
                const disabled = activeProfile.disabledAddonIds.includes(addon.id);
                const resources = getResourceNames(addon.manifest);
                const configureUrl = addon.manifest.behaviorHints?.configurable
                  ? getConfigureUrl(addon.transportUrl)
                  : null;
                const testState = testResults[addon.id];

                return (
                  <article
                    key={addon.id}
                    className={`rounded-2xl border p-4 flex flex-col gap-3 transition-colors ${
                      disabled
                        ? 'bg-white/[0.02] border-white/[0.06] opacity-75'
                        : 'bg-white/[0.045] backdrop-blur-xl border-white/[0.1]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-100">
                            {addon.manifest.name}
                          </h3>
                          <span className="text-[11px] font-mono text-slate-400">
                            v{addon.manifest.version}
                          </span>
                        </div>
                        {addon.manifest.description && (
                          <p className="text-xs text-slate-400 mt-1">
                            {addon.manifest.description}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 mt-1 truncate font-mono">
                          {addon.transportUrl}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={testState?.loading}
                          onClick={() => handleTest(addon)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-slate-200 disabled:opacity-50"
                        >
                          {testState?.loading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Activity className="w-3.5 h-3.5 text-white/90" />
                          )}
                          Probar
                        </button>
                        {configureUrl && (
                          <a
                            href={configureUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs font-medium text-sky-200"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Configurar
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleAddonForProfile(addon.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            disabled
                              ? 'bg-white/[0.05] text-slate-300 border-white/15 hover:bg-white/[0.1]'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30 hover:bg-emerald-500/25'
                          }`}
                        >
                          {disabled ? 'Activar' : 'Activo'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAddon(addon.id)}
                          aria-label={`Quitar ${addon.manifest.name}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {testState && !testState.loading && testState.text && (
                      <p
                        className={`text-xs rounded-lg px-3 py-2 border ${
                          testState.ok
                            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                        }`}
                      >
                        {testState.text}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {resources.map((name) => (
                        <span
                          key={name}
                          className="px-2 py-0.5 rounded-md bg-sky-400/10 text-sky-300 border border-sky-400/20"
                        >
                          {name}
                        </span>
                      ))}
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.06] text-slate-300">
                        {addon.manifest.catalogs.length} catálogos
                      </span>

                      <button
                        type="button"
                        onClick={() => toggleAddonTrust(addon.id)}
                        className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-colors ${
                          addon.trustedForEvents
                            ? 'bg-teal-400/15 text-teal-300 border-teal-400/30'
                            : 'bg-white/[0.03] text-slate-400 border-white/10 hover:text-slate-200'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {addon.trustedForEvents ? 'Recibe eventos' : 'Sin enviar historial'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Nuvio JS Plugins Tab */}
      {tab === 'plugins' && (
        <section className="flex flex-col gap-4">
          <div className="rounded-2xl bg-violet-500/[0.07] border border-violet-400/20 p-4 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-violet-300 shrink-0" />
                <h2 className="text-sm font-semibold text-white">
                  Plugins de Nuvio (scrapers JavaScript aislados)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  const demo = createDemoNuvioRepo();
                  installNuvioRepo(demo);
                  setSuccess('Repositorio Demo de Nuvio instalado correctamente.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-[#0F1116] hover:bg-white/90 text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Instalar Demo
              </button>
            </div>
            <p className="text-xs text-white/70 leading-relaxed">
              A diferencia de un addon HTTP de Stremio (que corre en un servidor remoto y aporta
              catálogo, fichas, subtítulos y streams usando IDs de IMDb o propios), un plugin de
              Nuvio es un archivo JS que corre en tu dispositivo dentro de un{' '}
              <strong className="text-white/90">Web Worker aislado</strong> (sin acceso al DOM ni a
              tus datos), recibe el <strong className="text-white/90">ID de TMDB</strong> y devuelve
              solo streams mediante <code className="text-violet-200">getStreams(tmdbId, mediaType, season, episode)</code>.
            </p>
          </div>

          {state.installedNuvioRepos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-10 text-center flex flex-col items-center gap-3">
              <Code2 className="w-8 h-8 text-slate-500" />
              <p className="text-sm text-slate-300">
                Todavía no instalaste repositorios de plugins Nuvio.
              </p>
              <p className="text-xs text-slate-500 max-w-md">
                Pega la URL de un <code className="text-slate-300">manifest.json</code> con la lista{' '}
                <code className="text-slate-300">scrapers</code> arriba o instala el plugin Demo
                para probar la ejecución aislada.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {state.installedNuvioRepos.map((repo) => (
                <article
                  key={repo.id}
                  className="rounded-2xl bg-white/[0.045] backdrop-blur-xl border border-white/[0.1] p-4 flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-100">
                          {repo.manifest.name}
                        </h3>
                        <span className="text-[11px] font-mono text-slate-400">
                          v{repo.manifest.version}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-violet-400/15 text-violet-200 border border-violet-400/25 text-[10px] font-semibold">
                          {repo.manifest.scrapers.length}{' '}
                          {repo.manifest.scrapers.length === 1 ? 'scraper' : 'scrapers'}
                        </span>
                      </div>
                      {repo.manifest.description && (
                        <p className="text-xs text-slate-400 mt-1">{repo.manifest.description}</p>
                      )}
                      <p className="text-[11px] text-slate-500 mt-1 truncate font-mono">
                        {repo.manifestUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeNuvioRepo(repo.id)}
                      aria-label={`Quitar ${repo.manifest.name}`}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 pt-1">
                    {repo.manifest.scrapers.map((scraper) => {
                      const disabled =
                        scraper.enabled === false || repo.disabledScraperIds.includes(scraper.id);
                      const testKey = `${repo.id}:${scraper.id}`;
                      const testState = testResults[testKey];
                      return (
                        <div
                          key={scraper.id}
                          className={`rounded-xl border p-3 flex flex-col gap-2 transition-colors ${
                            disabled
                              ? 'bg-black/20 border-white/[0.05] opacity-70'
                              : 'bg-black/30 border-white/[0.08]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-medium text-slate-100">
                                  {scraper.name}
                                </span>
                                <span className="text-[11px] font-mono text-slate-500">
                                  v{scraper.version}
                                </span>
                                {scraper.supportedTypes.map((t) => (
                                  <span
                                    key={t}
                                    className="px-1.5 py-0.5 rounded bg-violet-400/10 text-violet-300 border border-violet-400/20 text-[10px]"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                                {scraper.filename}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={testState?.loading}
                                onClick={() => handleTestNuvioScraper(repo, scraper)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-slate-200 disabled:opacity-50"
                              >
                                {testState?.loading ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Activity className="w-3.5 h-3.5 text-white/90" />
                                )}
                                Probar
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleNuvioScraper(repo.id, scraper.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                  disabled
                                    ? 'bg-white/[0.05] text-slate-300 border-white/15 hover:bg-white/[0.1]'
                                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30 hover:bg-emerald-500/25'
                                }`}
                              >
                                {disabled ? 'Activar' : 'Activo'}
                              </button>
                            </div>
                          </div>
                          {testState && !testState.loading && testState.text && (
                            <p
                              className={`text-xs rounded-lg px-3 py-2 border ${
                                testState.ok
                                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                              }`}
                            >
                              {testState.text}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Official Tab */}
      {tab === 'official' && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              Complementos oficiales verificados: catálogos, metadatos, subtítulos y enlaces legales.
            </p>
            <button
              type="button"
              onClick={loadOfficial}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${officialLoading ? 'animate-spin' : ''}`} />
              Recargar
            </button>
          </div>
          {officialLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
              <Loader2 className="w-4 h-4 animate-spin text-white/90" />
              Cargando directorio oficial…
            </div>
          )}
          {officialError && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-3">
              {officialError}
            </p>
          )}
          {!officialLoading && officialList.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {officialList.map(renderDirectoryCard)}
            </div>
          )}
        </section>
      )}

      {/* Community Tab */}
      {tab === 'community' && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={communityQuery}
                onChange={(e) => setCommunityQuery(e.target.value)}
                placeholder="Buscar en el directorio de la comunidad…"
                aria-label="Buscar complementos de la comunidad"
                className="w-full rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 pl-10 pr-4 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-white focus:outline-none"
              />
            </div>
            <select
              aria-label="Filtrar por función"
              value={resourceFilter}
              onChange={(e) => setResourceFilter(e.target.value as ResourceFilter)}
              className="rounded-xl bg-white/[0.045] backdrop-blur-xl border border-white/10 px-3 py-2 text-xs text-slate-200 focus:border-white focus:outline-none"
            >
              <option value="all">Todas las funciones</option>
              <option value="catalog">Catálogos</option>
              <option value="meta">Metadatos</option>
              <option value="subtitles">Subtítulos</option>
              <option value="stream">Fuentes (stream)</option>
            </select>
            <button
              type="button"
              onClick={loadCommunity}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${communityLoading ? 'animate-spin' : ''}`} />
              Recargar
            </button>
          </div>

          {communityLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
              <Loader2 className="w-4 h-4 animate-spin text-white/90" />
              Cargando directorio público de la comunidad…
            </div>
          )}

          {communityError && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-3">
              {communityError}
            </p>
          )}

          {!communityLoading && filteredCommunity.length > 0 && (
            <>
              <p className="text-xs text-slate-500">
                Mostrando {Math.min(filteredCommunity.length, 40)} de {filteredCommunity.length}{' '}
                complementos encontrados.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredCommunity.slice(0, 40).map(renderDirectoryCard)}
              </div>
            </>
          )}

          {!communityLoading && !communityError && communityList.length > 0 && filteredCommunity.length === 0 && (
            <p className="text-sm text-slate-400 text-center py-8">
              No se encontraron complementos con esa búsqueda o filtro.
            </p>
          )}
        </section>
      )}

      {/* Self-hosted server tab (Jellyfin / Emby) */}
      {tab === 'server' && (
        <section className="glass-panel rounded-[22px] p-6 flex flex-col gap-4 max-w-2xl">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Server className="w-5 h-5 text-white" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-white">
                Conectar servidor Jellyfin / Emby
              </h2>
              <p className="text-xs text-white/55 mt-0.5 leading-relaxed">
                Importa películas y series de tu propio servidor doméstico con carátulas, sinopsis
                y reproducción directa. Tu clave API solo se usa en memoria durante esta sesión.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-xs">
              <span className="text-white/75 font-medium">Dirección del servidor</span>
              <input
                type="url"
                value={jfUrl}
                onChange={(e) => {
                  setJfUrl(e.target.value);
                  setJfStatus(null);
                }}
                placeholder="https://media.tuservidor.com  o  http://192.168.1.50:8096"
                className="rounded-xl bg-black/35 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white/50 focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs">
              <span className="text-white/75 font-medium">
                Clave API (opcional para probar, necesaria para importar biblioteca)
              </span>
              <input
                type="password"
                value={jfApiKey}
                onChange={(e) => {
                  setJfApiKey(e.target.value);
                  setJfStatus(null);
                }}
                placeholder="Panel de control → Claves de API"
                autoComplete="off"
                className="rounded-xl bg-black/35 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white/50 focus:outline-none"
              />
            </label>
          </div>

          {jfStatus && (
            <p
              className={`text-xs rounded-xl px-3.5 py-2.5 border ${
                jfStatus.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              }`}
            >
              {jfStatus.text}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={jfBusy || !jfUrl.trim()}
              onClick={async () => {
                setJfBusy(true);
                setJfStatus(null);
                try {
                  const info = await testJellyfinServer(jfUrl);
                  setJfStatus({
                    kind: 'ok',
                    text: `Conectado a "${info.serverName}" (versión ${info.version}).`,
                  });
                } catch (err) {
                  setJfStatus({
                    kind: 'err',
                    text: err instanceof Error ? err.message : 'No se pudo probar el servidor.',
                  });
                } finally {
                  setJfBusy(false);
                }
              }}
              className="glass-btn inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-medium text-white disabled:opacity-50"
            >
              {jfBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              Probar servidor
            </button>

            <button
              type="button"
              disabled={jfBusy || !jfUrl.trim() || !jfApiKey.trim()}
              onClick={async () => {
                setJfBusy(true);
                setJfStatus(null);
                try {
                  const items = await fetchJellyfinItems({ serverUrl: jfUrl, apiKey: jfApiKey }, 40);
                  for (const item of items) addCustomItem(item);
                  setJfApiKey('');
                  setJfStatus({
                    kind: 'ok',
                    text: `Importados ${items.length} títulos desde tu servidor. Ya aparecen en Inicio y Biblioteca.`,
                  });
                } catch (err) {
                  setJfStatus({
                    kind: 'err',
                    text: err instanceof Error ? err.message : 'No se pudo importar la biblioteca.',
                  });
                } finally {
                  setJfBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-white hover:bg-white/90 disabled:opacity-50 text-[#0F1116] text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Importar biblioteca (hasta 40)
            </button>
          </div>

          <p className="text-[11px] text-white/45 leading-relaxed">
            Nota de seguridad: Vetro+ envía tu clave API únicamente a la dirección que indicaste y la
            borra del campo tras importar. Los enlaces de pósters/video importados incluyen el token
            de lectura para poder reproducirlos luego; usa una clave revocable desde el panel de
            Jellyfin/Emby y evita compartir tu archivo de respaldo JSON si contiene esos enlaces.
          </p>
        </section>
      )}

      {/* M3U / M3U8 Live TV & Playlist Tab (Infuse 8.5.6 / Kodi PVR pattern) */}
      {tab === 'm3u' && (
        <section className="glass-panel rounded-2xl p-6 flex flex-col gap-4 max-w-2xl">
          <div>
            <h2 className="text-lg font-semibold text-white">Importar listas M3U / M3U8</h2>
            <p className="text-xs text-white/55 mt-1 leading-relaxed">
              Importa listas legales de canales abiertos o playlists propias en formato{' '}
              <code className="text-white/80">#EXTM3U</code> desde un archivo, URL o texto pegado
              (máximo 100 canales únicos, solo enlaces <code className="text-white/80">http/https</code>).
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={m3uUrl}
              onChange={(e) => setM3uUrl(e.target.value)}
              placeholder="https://ejemplo.org/canales-abiertos.m3u8"
              className="flex-1 rounded-xl bg-black/35 border border-white/10 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-white focus:outline-none"
            />
            <button
              type="button"
              disabled={m3uBusy || !m3uUrl.trim()}
              onClick={async () => {
                setM3uBusy(true);
                setM3uStatus(null);
                try {
                  const channels = await fetchM3uFromUrl(m3uUrl);
                  const items = m3uChannelsToMediaItems(channels);
                  for (const item of items) addCustomItem(item);
                  setM3uStatus({
                    kind: 'ok',
                    text: `Importados ${items.length} canales desde la lista M3U. Ya aparecen en Inicio y Biblioteca.`,
                  });
                  setM3uUrl('');
                } catch (err) {
                  setM3uStatus({
                    kind: 'err',
                    text: err instanceof Error ? err.message : 'No se pudo importar la lista M3U.',
                  });
                } finally {
                  setM3uBusy(false);
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-full bg-white hover:bg-white/90 disabled:opacity-50 text-[#0F1116] text-xs font-semibold shrink-0"
            >
              {m3uBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Importar URL
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="glass-btn inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs text-white cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Cargar archivo .m3u / .m3u8
              <input
                type="file"
                accept=".m3u,.m3u8,text/plain,application/x-mpegurl"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setM3uStatus(null);
                  try {
                    const text = await file.text();
                    const channels = parseM3uPlaylist(text);
                    if (channels.length === 0) {
                      setM3uStatus({
                        kind: 'err',
                        text: 'No se encontraron enlaces http/https válidos en el archivo.',
                      });
                      return;
                    }
                    const items = m3uChannelsToMediaItems(channels);
                    for (const item of items) addCustomItem(item);
                    setM3uStatus({
                      kind: 'ok',
                      text: `Importados ${items.length} canales desde "${file.name}".`,
                    });
                  } catch {
                    setM3uStatus({ kind: 'err', text: 'No se pudo leer el archivo M3U.' });
                  }
                }}
              />
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="m3u-raw" className="text-xs text-white/60">
              O pega contenido <code className="text-white/80">#EXTM3U</code>:
            </label>
            <textarea
              id="m3u-raw"
              rows={4}
              value={m3uRawText}
              onChange={(e) => setM3uRawText(e.target.value)}
              placeholder={'#EXTM3U\n#EXTINF:-1 group-title="Abierto",Mi Canal\nhttps://ejemplo.org/stream.m3u8'}
              className="w-full rounded-xl bg-black/35 border border-white/10 p-3 text-xs font-mono text-white placeholder:text-slate-600 focus:border-white focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!m3uRawText.trim()}
                onClick={() => {
                  setM3uStatus(null);
                  const channels = parseM3uPlaylist(m3uRawText);
                  if (channels.length === 0) {
                    setM3uStatus({
                      kind: 'err',
                      text: 'No se encontraron enlaces http/https válidos en el texto pegado.',
                    });
                    return;
                  }
                  const items = m3uChannelsToMediaItems(channels);
                  for (const item of items) addCustomItem(item);
                  setM3uRawText('');
                  setM3uStatus({
                    kind: 'ok',
                    text: `Importados ${items.length} canales M3U correctamente.`,
                  });
                }}
                className="glass-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs text-white disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Importar texto pegado
              </button>
            </div>
          </div>

          {m3uStatus && (
            <p
              className={`text-xs rounded-xl px-3.5 py-2.5 border ${
                m3uStatus.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              }`}
            >
              {m3uStatus.text}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
