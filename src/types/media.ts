import { z } from 'zod';

export type MediaType = 'movie' | 'series' | 'channel' | 'local';
export type LibraryStatus = 'plan' | 'watching' | 'completed' | 'paused' | 'dropped';
export type NavTab = 'home' | 'explore' | 'library' | 'calendar' | 'addons' | 'settings';

export interface CustomCollection {
  id: string;
  name: string;
  itemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StreamSource {
  id: string;
  addonId: string;
  addonName: string;
  title: string;
  url: string;
  quality?: string;
  format?: 'mp4' | 'hls' | 'webm' | 'mkv' | 'unknown';
  isLocal?: boolean;
  external?: boolean;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  lang: string;
  url: string;
  source?: string;
}

export interface EpisodeItem {
  id: string;
  season: number;
  episode: number;
  title: string;
  overview?: string;
  durationSec?: number;
  released?: string;
  thumbnail?: string;
  streams?: StreamSource[];
}

export interface IntroMarker {
  startSec: number;
  endSec: number;
  label: string;
}

export interface MediaItem {
  id: string;
  imdbId?: string;
  tmdbId?: string;
  type: MediaType;
  title: string;
  year?: number;
  rating?: number;
  runtimeMin?: number;
  genres: string[];
  overview: string;
  poster?: string;
  backdrop?: string;
  cast?: string[];
  source: 'builtin' | 'local' | 'addon';
  addonId?: string;
  streams?: StreamSource[];
  subtitles?: SubtitleTrack[];
  episodes?: EpisodeItem[];
  introMarker?: IntroMarker;
  licenseNote?: string;
  createdAt: string;
}

export interface WatchProgressEntry {
  itemId: string;
  episodeId?: string;
  currentTimeSec: number;
  durationSec: number;
  updatedAt: string;
  watched: boolean;
}

export interface LibraryEntry {
  itemId: string;
  status: LibraryStatus;
  addedAt: string;
  updatedAt: string;
}

export interface SubtitlePreferences {
  sizePx: number;
  color: string;
  bgOpacity: number;
  defaultOffsetMs: number;
}

export interface UserProfile {
  id: string;
  name: string;
  avatarColor: string;
  pinHash?: string;
  pinSalt?: string;
  watchedThresholdPct: number;
  subtitlePrefs: SubtitlePreferences;
  library: LibraryEntry[];
  collections: CustomCollection[];
  progress: Record<string, WatchProgressEntry>;
  disabledAddonIds: string[];
  recentSearches: string[];
  createdAt: string;
}

export const AddonResourceSchema = z.union([
  z.string().min(1),
  z
    .object({
      name: z.string().min(1),
      types: z
        .array(z.unknown())
        .nullish()
        .transform((arr) => arr?.filter((x): x is string => typeof x === 'string' && x.length > 0)),
      idPrefixes: z
        .array(z.unknown())
        .nullish()
        .transform((arr) => arr?.filter((x): x is string => typeof x === 'string' && x.length > 0)),
    })
    .passthrough(),
]);

export const AddonCatalogDefSchema = z
  .object({
    type: z.string().min(1),
    id: z.string().min(1),
    name: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? undefined : String(v))),
    extraSupported: z
      .array(z.unknown())
      .nullish()
      .transform((arr) => arr?.filter((x): x is string => typeof x === 'string')),
    extraRequired: z
      .array(z.unknown())
      .nullish()
      .transform((arr) => arr?.filter((x): x is string => typeof x === 'string')),
    extra: z
      .array(
        z
          .object({
            name: z.string().min(1),
            isRequired: z.union([z.boolean(), z.number()]).nullish().transform((v) => Boolean(v)),
            options: z
              .array(z.unknown())
              .nullish()
              .transform((arr) =>
                arr
                  ?.filter((x) => typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean')
                  .map(String),
              ),
            optionsLimit: z
              .union([z.number(), z.string()])
              .nullish()
              .transform((v) => {
                if (v == null) return undefined;
                const n = Number(v);
                return Number.isFinite(n) ? n : undefined;
              }),
          })
          .passthrough(),
      )
      .nullish(),
  })
  .passthrough();

export const AddonManifestSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1)),
    name: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1)),
    version: z
      .union([z.string(), z.number()])
      .nullish()
      .transform((v) => {
        const s = v == null ? '' : String(v).trim();
        return s || '1.0.0';
      }),
    description: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? undefined : String(v))),
    logo: z.string().nullish(),
    background: z.string().nullish(),
    types: z
      .array(z.unknown())
      .nullish()
      .transform((arr) => {
        const clean = arr?.filter((x): x is string => typeof x === 'string' && x.length > 0) ?? [];
        return clean.length > 0 ? clean : ['movie'];
      }),
    resources: z
      .array(AddonResourceSchema)
      .nullish()
      .transform((v) => v ?? []),
    idPrefixes: z
      .array(z.unknown())
      .nullish()
      .transform((arr) => arr?.filter((x): x is string => typeof x === 'string' && x.length > 0)),
    catalogs: z
      .array(AddonCatalogDefSchema)
      .nullish()
      .transform((v) => v ?? []),
    config: z
      .array(
        z
          .object({
            key: z.string().min(1),
            type: z.string().min(1),
            title: z.string().nullish(),
            default: z.unknown().optional(),
            required: z.boolean().nullish(),
            options: z.array(z.string()).nullish(),
          })
          .passthrough(),
      )
      .nullish(),
    behaviorHints: z
      .object({
        configurable: z.union([z.boolean(), z.number(), z.string()]).nullish().transform((v) => v === true || v === 1 || v === 'true'),
        configurationRequired: z.union([z.boolean(), z.number(), z.string()]).nullish().transform((v) => v === true || v === 1 || v === 'true'),
        adult: z.union([z.boolean(), z.number(), z.string()]).nullish().transform((v) => v === true || v === 1 || v === 'true'),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

export type AddonManifest = z.infer<typeof AddonManifestSchema>;

export interface InstalledAddon {
  id: string;
  transportUrl: string;
  manifest: AddonManifest;
  installedAt: string;
  trustedForEvents: boolean;
}

export interface DirectoryAddonEntry {
  transportUrl: string;
  manifest: AddonManifest;
  source: 'official' | 'community';
}

export const NuvioScraperSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1)),
    name: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1)),
    version: z
      .union([z.string(), z.number()])
      .nullish()
      .transform((v) => {
        const s = v == null ? '' : String(v).trim();
        return s || '1.0.0';
      }),
    filename: z.string().trim().min(1),
    supportedTypes: z
      .array(z.unknown())
      .nullish()
      .transform((arr) => {
        const clean = arr?.filter((x): x is string => typeof x === 'string' && x.length > 0) ?? [];
        return clean.length > 0 ? clean : ['movie', 'tv'];
      }),
    enabled: z
      .union([z.boolean(), z.number(), z.string()])
      .nullish()
      .transform((v) => {
        if (v === undefined || v === null) return true;
        return v === true || v === 1 || v === 'true';
      }),
    description: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? undefined : String(v))),
    logo: z.string().nullish(),
    languages: z.array(z.string()).nullish(),
  })
  .passthrough();

export type NuvioScraper = z.infer<typeof NuvioScraperSchema>;

export const NuvioPluginManifestSchema = z
  .object({
    name: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1)),
    version: z
      .union([z.string(), z.number()])
      .nullish()
      .transform((v) => {
        const s = v == null ? '' : String(v).trim();
        return s || '1.0.0';
      }),
    scrapers: z.array(NuvioScraperSchema).min(1),
    description: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? undefined : String(v))),
  })
  .passthrough();

export type NuvioPluginManifest = z.infer<typeof NuvioPluginManifestSchema>;

export interface InstalledNuvioRepo {
  id: string;
  manifestUrl: string;
  baseUrl: string;
  manifest: NuvioPluginManifest;
  installedAt: string;
  disabledScraperIds: string[];
}

export const NuvioStreamItemSchema = z
  .object({
    name: z.string().nullish(),
    title: z.string().nullish(),
    url: z.string().nullish(),
    quality: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? undefined : String(v))),
    externalUrl: z.string().nullish(),
    type: z.string().nullish(),
  })
  .passthrough();

export const AddonMetaPreviewSchema = z.object({
  id: z.string().min(1).nullish(),
  imdb_id: z.string().min(1).nullish(),
  type: z.string().min(1).nullish(),
  name: z.string().min(1),
  poster: z.string().nullish(),
  background: z.string().nullish(),
  description: z.string().nullish(),
  releaseInfo: z.union([z.string(), z.number()]).nullish(),
  released: z.string().nullish(),
  year: z.union([z.string(), z.number()]).nullish(),
  imdbRating: z.union([z.string(), z.number()]).nullish(),
  genres: z.array(z.string()).nullish(),
  genre: z.array(z.string()).nullish(),
  runtime: z.union([z.string(), z.number()]).nullish(),
});

export const AddonCatalogResponseSchema = z.object({
  metas: z.array(AddonMetaPreviewSchema).nullish().transform((v) => v ?? []),
});

export const AddonVideoSchema = z.object({
  id: z.string().min(1),
  title: z.string().nullish(),
  name: z.string().nullish(),
  season: z.number().nullish(),
  episode: z.number().nullish(),
  number: z.number().nullish(),
  overview: z.string().nullish(),
  description: z.string().nullish(),
  released: z.string().nullish(),
  thumbnail: z.string().nullish(),
});

export const AddonMetaResponseSchema = z.object({
  meta: AddonMetaPreviewSchema.extend({
    cast: z.array(z.string()).nullish(),
    director: z.array(z.string()).nullish(),
    videos: z.array(AddonVideoSchema).nullish(),
  }).nullish(),
});

export const AddonStreamItemSchema = z.object({
  name: z.string().nullish(),
  title: z.string().nullish(),
  description: z.string().nullish(),
  url: z.string().nullish(),
  externalUrl: z.string().nullish(),
  ytId: z.string().nullish(),
  infoHash: z.string().nullish(),
  behaviorHints: z
    .object({
      notWebReady: z.boolean().nullish(),
      bingeGroup: z.string().nullish(),
    })
    .nullish(),
});

export const AddonStreamResponseSchema = z.object({
  streams: z.array(AddonStreamItemSchema).nullish().transform((v) => v ?? []),
});

export const AddonSubtitleItemSchema = z.object({
  id: z.union([z.string(), z.number()]).nullish(),
  url: z.string().min(1),
  lang: z.string().min(1),
});

export const AddonSubtitleResponseSchema = z.object({
  subtitles: z.array(AddonSubtitleItemSchema).nullish().transform((v) => v ?? []),
});

export const AppStateSchema = z.object({
  version: z.literal(1),
  activeProfileId: z.string().min(1),
  profiles: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1).max(40),
        avatarColor: z.string().min(4).max(20),
        pinHash: z.string().min(1).optional(),
        pinSalt: z.string().min(1).optional(),
        watchedThresholdPct: z.number().min(80).max(100),
        subtitlePrefs: z.object({
          sizePx: z.number().min(12).max(36),
          color: z.string().min(4).max(20),
          bgOpacity: z.number().min(0).max(1),
          defaultOffsetMs: z.number().min(-10000).max(10000),
        }),
        library: z.array(
          z.object({
            itemId: z.string().min(1),
            status: z.enum(['plan', 'watching', 'completed', 'paused', 'dropped']),
            addedAt: z.string(),
            updatedAt: z.string(),
          }),
        ),
        collections: z
          .array(
            z.object({
              id: z.string().min(1),
              name: z.string().min(1).max(50),
              itemIds: z.array(z.string()),
              createdAt: z.string(),
              updatedAt: z.string(),
            }),
          )
          .default([]),
        progress: z.record(
          z.string(),
          z.object({
            itemId: z.string().min(1),
            episodeId: z.string().optional(),
            currentTimeSec: z.number().min(0),
            durationSec: z.number().min(0),
            updatedAt: z.string(),
            watched: z.boolean(),
          }),
        ),
        disabledAddonIds: z.array(z.string()),
        recentSearches: z.array(z.string()),
        createdAt: z.string(),
      }),
    )
    .min(1),
  installedAddons: z.array(
    z.object({
      id: z.string().min(1),
      transportUrl: z.string().min(1),
      manifest: AddonManifestSchema,
      installedAt: z.string(),
      trustedForEvents: z.boolean(),
    }),
  ),
  installedNuvioRepos: z
    .array(
      z.object({
        id: z.string().min(1),
        manifestUrl: z.string().min(1),
        baseUrl: z.string().min(1),
        manifest: NuvioPluginManifestSchema,
        installedAt: z.string(),
        disabledScraperIds: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  customItems: z.array(
    z.object({
      id: z.string().min(1),
      imdbId: z.string().optional(),
      tmdbId: z.string().optional(),
      type: z.enum(['movie', 'series', 'channel', 'local']),
      title: z.string().min(1),
      year: z.number().optional(),
      rating: z.number().optional(),
      runtimeMin: z.number().optional(),
      genres: z.array(z.string()),
      overview: z.string(),
      poster: z.string().optional(),
      backdrop: z.string().optional(),
      cast: z.array(z.string()).optional(),
      source: z.enum(['builtin', 'local', 'addon']),
      addonId: z.string().optional(),
      streams: z
        .array(
          z.object({
            id: z.string(),
            addonId: z.string(),
            addonName: z.string(),
            title: z.string(),
            url: z.string(),
            quality: z.string().optional(),
            format: z.enum(['mp4', 'hls', 'webm', 'mkv', 'unknown']).optional(),
            isLocal: z.boolean().optional(),
            external: z.boolean().optional(),
          }),
        )
        .optional(),
      subtitles: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            lang: z.string(),
            url: z.string(),
            source: z.string().optional(),
          }),
        )
        .optional(),
      episodes: z.array(z.any()).optional(),
      licenseNote: z.string().optional(),
      createdAt: z.string(),
    }),
  ),
});

export interface AppState {
  version: 1;
  activeProfileId: string;
  profiles: UserProfile[];
  installedAddons: InstalledAddon[];
  installedNuvioRepos: InstalledNuvioRepo[];
  customItems: MediaItem[];
}
