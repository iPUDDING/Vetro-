# ESTADO.md — Vetro+ (Centro Multimedia)

## Rebanada actual: 2 (Chromecast, Calendario, Colecciones, `.nfo`, PiP y auto-siguiente)

### Qué funciona (probado en build y pruebas rápidas)
- Todo lo de la Rebanada 1 (Inicio, Explorar con `Ctrl+K`, Perfiles aislados, Ficha con selector agrupado por addon, Reproductor MP4/HLS con subtítulos `.srt`/`.vtt` y ajuste en ms, Biblioteca, Complementos `manifest.json` validados con Zod, Ajustes con exportar/importar JSON).
- **Chromecast / Transmitir a TV (`src/lib/chromecast.ts`):**
  - Integración real con **Google Cast Sender SDK** (`CC1AD845`, Default Media Receiver) cargando `gstatic.com` bajo demanda + respaldo nativo con **Remote Playback API** del navegador.
  - Botón **Transmitir** en la ficha de detalles y en el reproductor, con panel remoto en pantalla (*Pausar/Reanudar TV*, *−15s / +15s*, *Detener*).
  - Validación clara cuando intentas transmitir un archivo local (`blob:`) sin servidor LAN o desde un navegador sin soporte.
- **Calendario (`src/pages/CalendarView.tsx`):** pestaña nueva con próximos estrenos y episodios recientes, filtro *Solo mi biblioteca*, y exclusión automática de series pausadas o abandonadas.
- **Colecciones personalizadas:** crear/eliminar listas propias por perfil en **Biblioteca**, filtrar por colección y agregar/quitar títulos desde cualquier ficha. Migración compatible con datos guardados de la Rebanada 1 (`collections` por defecto `[]`).
- **Importación Kodi `.nfo` (`src/lib/nfoParser.ts`):** parser XML seguro (`text/xml` + `textContent`) dentro de **Agregar video** para autocompletar título, año, sinopsis, valoración, duración, géneros y reparto.
- **Mejoras del reproductor:** **Picture-in-Picture (PiP)** (ventana flotante) y **Siguiente episodio automático** con cuenta regresiva de 8 s y cancelación.
- **Bloqueo de perfiles con PIN / contraseña (`src/lib/profileLock.ts`):**
  - Resumen criptográfico **PBKDF2 (SHA-256, 100 000 iteraciones + sal aleatoria por perfil)** con Web Crypto API; nunca se guarda la clave en texto plano.
  - PIN/contraseña opcional al crear perfiles, candado visual en selector y barra lateral, verificación requerida para **cambiar** o **eliminar** un perfil bloqueado, y panel en **Ajustes** para activar, cambiar o quitar el bloqueo.
- **Complementos oficiales y de la comunidad (`src/lib/addonClient.ts`, `src/pages/AddonsView.tsx`):**
  - Pestañas **Instalados**, **Oficiales** (`Cinemeta`, `YouTube`, `WatchHub`, `OpenSubtitles v3`, excluyendo torrents/loopback) y **Comunidad** (directorio público en vivo `api.strem.io/addonscollection.json`, 133 complementos, con búsqueda y filtro por función).
  - Normalización de direcciones (`https://`, `stremio://`, `/configure`, dominio directo) y rechazo de esquemas inseguros (`javascript:`, `ftp:`).
  - Esquemas Zod tolerantes a campos reales (`null`, `imdb_id`, `genre`, `released`, `ytId`, `extraSupported`/`extraRequired`, redirecciones HTTP `302`).
  - Botón **Probar** conexión con latencia real y botón **Configurar** para complementos configurables.
  - Consulta cruzada de metadatos, fuentes y subtítulos en **todos** los complementos activos usando `imdbId ?? id` (`Big Buck Bunny`: `tt1254207`, `Sintel`: `tt1727587`, `Tears of Steel`: `tt2285752`), y recarga automática de hasta 2 catálogos por complemento en **Explorar**.

### Qué falta (siguientes rebanadas)
- Compilación real y pruebas en Windows 10 (`npx tauri build` — guía en `COMPILAR_WINDOWS.md`, `[VERIFICAR]`).
- Integración embebida de **libmpv** dentro de la ventana nativa si se desea reproducir MKV/HEVC sin abrir VLC/mpv externo.
- Escaneo automático de carpetas locales en Windows 10 y guía EPG para canales de TV en vivo.

### Decisiones tomadas
- **Nombre oficial:** `Vetro+` (`src/config/app.ts`; `storageKey` conserva `vela_media_state_v1` por compatibilidad).
- **CSP actualizada:** permite `https://www.gstatic.com` únicamente para el SDK oficial de Google Cast.
- **Stack:** Vite `8.4.6` + React `19.3.1` + TypeScript `7.1.2` + Tailwind CSS `4.3.5` + `lucide-react` `1.96.0` + `zod` `4.6.7` + `hls.js` `1.7.5` + base Tauri `2`.
- **Variables de entorno:** ninguna.

### Archivos nuevos/modificados en Rebanada 2 + mejoras
- `src/lib/chromecast.ts`, `src/lib/nfoParser.ts`, `src/lib/profileLock.ts`, `src/pages/CalendarView.tsx` *(nuevos)*
- `index.html`, `src-tauri/tauri.conf.json`, `src/types/media.ts`, `src/data/sampleCatalog.ts`, `src/lib/storage.ts`, `src/lib/addonClient.ts`, `src/state/store.tsx`, `src/components/Sidebar.tsx`, `src/components/ProfileModal.tsx`, `src/components/AddLocalMediaModal.tsx`, `src/components/DetailsModal.tsx`, `src/components/VideoPlayerModal.tsx`, `src/pages/LibraryView.tsx`, `src/pages/AddonsView.tsx`, `src/pages/ExploreView.tsx`, `src/pages/SettingsView.tsx`, `src/App.tsx`

### Último build verificado
- **Rediseño visual aplicado:** **Cristal Editorial** (inspirado en Apple TV+): barra superior flotante en cápsula de cristal esmerilado (`backdrop-blur`), tipografía serif editorial (`.font-editorial`, offline-safe), hero a pantalla completa, botones cápsula blancos, tarjetas panorámicas `16:9` con esquinas `18px` y barras de progreso blancas ultrafinas. Cero referencias `amber-` restantes.
- **Mejoras funcionales aplicadas:**
  - **Sincronización global automática de complementos (`src/state/store.tsx`):** al instalar, activar o desactivar un complemento de catálogo, **Inicio** y **Explorar** se actualizan solos sin pasos manuales.
  - **Carrusel editorial rotativo en Inicio (`src/pages/HomeView.tsx`):** hasta 5 destacados con avance automático cada 9 s (se pausa al pasar el cursor), flechas de cristal y puntos indicadores.
  - **Selector de catálogos por complemento en Explorar (`src/pages/ExploreView.tsx`):** cápsulas para cambiar entre *Todos los orígenes* o cada catálogo individual (p. ej. *Cinemeta · Popular Películas / Series*) + botón **Recargar catálogos**.
  - **Conversión y limpieza real de subtítulos SRT → WebVTT (`src/lib/subtitles.ts`):** elimina índices numéricos duplicados de OpenSubtitles v3 (como `"1 "`) y sanea etiquetas HTML inseguras dejando solo `<i>`, `<b>`, `<u>`.
  - **Mejoras del reproductor inspiradas en Stremio v5 / #85 / #92 (dic 2026) (`src/components/VideoPlayerModal.tsx`):** reloj en vivo, temporizador alternable (*duración total* / *restante* / *hora estimada de fin* ajustada a velocidad), encuadre persistente (`A`: *Ajustar* / *Rellenar* / *Estirar*), panel de estadísticas técnicas (`D`: resolución, formato, velocidad, búfer, subtítulos) y ajuste fino de subtítulos `±100 ms` / `±250 ms` / `0`.
  - **Escala de interfaz accesible (`src/pages/SettingsView.tsx`, `src/App.tsx`):** zoom global `85% – 120%` persistido en `localStorage`.
  - **Filtros de calidad en fuentes + copiar enlace VLC/mpv (`src/components/DetailsModal.tsx`):** cápsulas `Todas`, `Directo`, `HLS`, `4K`, `1080p`, `Externos` y botón para copiar el enlace HTTP directo de cada fuente.
  - **Caché de catálogos de complementos (`src/lib/addonClient.ts`):** `sessionStorage` con vencimiento de 10 minutos (red `103 ms` → caché `1 ms` en prueba Node 24) que se omite al pulsar **Actualizar / Recargar catálogos**.
  - **Conector legal Jellyfin / Emby (`src/lib/jellyfinClient.ts`, `src/pages/AddonsView.tsx`):** nueva pestaña **Servidor propio** con validación Zod, prueba de servidor (`/System/Info/Public`) e importación de hasta 40 películas/series con carátulas y reproducción directa.
  - **Base nativa Windows 10 / Tauri 2 (`src-tauri/`, `src/lib/tauriBridge.ts`, `COMPILAR_WINDOWS.md`):** servidor HTTP LAN seguro con tokens UUID v4 y `HTTP 206 Range` para Chromecast local (`lan_server.rs`), deep-link `stremio://` (`tauri-plugin-deep-link 2.6.3`), comando `open_external_player` (lista blanca `vlc`/`mpv` sin shell) y guía paso a paso para compilar `.exe`/`.msi`. *(Pendiente compilar en Windows 10 con Rust ≥ 1.94: `[VERIFICAR]`.)*
  - **Mejoras inspiradas en Nova Video Player, Kodi y Plex/Jellyfin:**
    - **Modo privado / incógnito (`src/state/store.tsx`, `src/components/Sidebar.tsx`, `src/components/VideoPlayerModal.tsx`):** pausa el guardado de historial y progreso para pruebas o préstamos de pantalla.
    - **Audio Boost (150% / 200%) y Modo noche (`src/components/VideoPlayerModal.tsx`):** procesamiento real con Web Audio API (`DynamicsCompressorNode` + `GainNode`).
    - **Estadísticas de visionado + Exportar CSV (`src/pages/LibraryView.tsx`):** totales reales (biblioteca, vistos, en curso, horas vistas) y descarga CSV protegida contra inyección de fórmulas en Excel/Sheets.
    - **Ordenamiento en Explorar (`src/pages/ExploreView.tsx`):** *Relevancia*, *Mejor valoradas*, *Más recientes* y *Título A–Z*.
  - **Correcciones basadas en quejas reales de usuarios (Reddit 2025–2026: Stremio, Kodi, Plex, Jellyfin):**
    - **Reintentar y cambio de fuente conservando el minuto exacto (`src/components/VideoPlayerModal.tsx`):** resuelve la principal queja de Stremio (caídas del reproductor).
    - **Botón `CC` de 1 clic + idioma preferido de subtítulos + filtro rápido (`src/lib/homePrefs.ts`, `src/components/VideoPlayerModal.tsx`, `src/pages/SettingsView.tsx`):** prioriza y auto-selecciona el idioma elegido (`es`/`en`/`pt`/`fr`).
    - **Personalizar secciones de Inicio (`src/pages/SettingsView.tsx`, `src/pages/HomeView.tsx`):** elige exactamente qué filas ver y **reordénalas (`↑`/`↓`)** sin contenido forzado ni anuncios (queja central sobre Plex / fortaleza de Kodi).
    - **Deduplicación y orden por calidad de fuentes (`src/lib/streamUtils.ts`, `src/components/DetailsModal.tsx`):** oculta URLs repetidas, prioriza enlaces directos y mayor calidad (`4K` > `1080p` > `720p` > externo) e indica cuántos duplicados se ocultaron.
    - **Modo familiar por perfil (`src/lib/homePrefs.ts`, `src/pages/SettingsView.tsx`, `src/pages/HomeView.tsx`, `src/pages/ExploreView.tsx`):** filtro parental orientativo basado en géneros/etiquetas (+18, terror, adulto) independiente para cada perfil.
  - **Rendimiento, navegación y respaldo completo:**
    - **Carga diferida de `hls.js` (`src/components/VideoPlayerModal.tsx`):** reduce el paquete inicial de **`1,087.67 kB` → `512.61 kB` (`148.04 kB` gzip, −55%)**; `hls.js` (`577.28 kB`) solo se descarga al reproducir un flujo `.m3u8`.
    - **Indicador sin conexión + atajos `Alt+1`–`Alt+6` (`src/App.tsx`):** aviso discreto cuando se pierde Internet y salto instantáneo entre *Inicio*, *Explorar*, *Biblioteca*, *Calendario*, *Complementos* y *Ajustes*.
    - **Respaldo JSON completo (`src/pages/SettingsView.tsx`, `src/lib/homePrefs.ts`):** ahora exporta/restaura también *Escala de interfaz*, *Secciones de Inicio / orden*, *Idioma preferido de subtítulos* y *Modo familiar por perfil* (`parentalProfiles`), saneando tipos al importar.
  - **Auditoría y corrección de errores v0.1.1 (`dist/assets/index-D9r94EQa.js`, lazy `hls-ZUpwRYS-.js`, `index-CpmGZnBh.css`):**
    - **`src-tauri/tauri.conf.json`:** añadido `"withGlobalTauri": true` (antes `window.__TAURI__.event.listen` no existía en Tauri 2 y los enlaces `stremio://` se ignoraban en silencio), iconos `src-tauri/icons/` (`.ico` + PNGs) y versión `0.1.1` unificada en `package.json`, `src/config/app.ts`, `Cargo.toml` y `tauri.conf.json`.
    - **`src-tauri/src/lan_server.rs`:** servidor HTTP LAN concurrente (hilo por petición para no bloquear `Range`/subtítulos/CORS durante streaming), soporte `HEAD`, cabecera `Access-Control-Expose-Headers`, `usize::try_from` para archivos >4 GB, eliminación de `Content-Length` duplicado en `GET` (que `tiny_http` ya añade) y eliminación de `unwrap()`.
    - **`src-tauri/src/lib.rs`:** `open_external_player` ahora busca `vlc.exe`/`mpv.exe` también en sus rutas estándar de Windows (`Program Files`, `Program Files (x86)`, `%LOCALAPPDATA%\Programs\mpv`), sin shell.
    - **`compilar-vela.bat`:** detección y carga automática de `vcvars64.bat` vía `vswhere.exe` y diagnóstico claro de `link.exe`.
    - **Compilación final Windows `.exe`:** pendiente de ejecutar en Windows o GitHub Actions (`[VERIFICAR]`).
  - **Ola 6 — `v0.1.2` (reproductor, biblioteca y code-splitting de vistas):**
    - **Temporizador de apagado automático (`src/components/VideoPlayerModal.tsx`):** `Off`, `15/30/45/60 min` o *Fin del episodio*; pausa la reproducción, guarda el progreso y muestra insignia con cuenta regresiva en la cabecera.
    - **Atajos de teclado `?` / `H` + `J`/`L` ±10 s (`src/components/VideoPlayerModal.tsx`):** ventana modal de cristal con todos los atajos y salto rápido estilo YouTube/Kodi.
    - **Búsqueda instantánea en Biblioteca (`src/pages/LibraryView.tsx`):** filtra por título, año, género o sinopsis con botón de limpiar y contador de resultados.
    - **Carga diferida de vistas (`src/App.tsx`):** `CalendarView` (`4.28 kB`), `SettingsView` (`18.70 kB`) y `AddonsView` (`26.52 kB`) ahora cargan bajo demanda con `React.lazy` + `Suspense`, bajando el paquete inicial a **`472.80 kB` (`139.26 kB` gzip, −57% vs `1,087.67 kB`)**.
  - **Ola 7 — `v0.1.3` (ergonomía de escritorio y gestión de biblioteca):**
    - **Doble clic = pantalla completa + rueda del ratón = volumen ±5% (`src/components/VideoPlayerModal.tsx`):** experiencia clásica de escritorio (VLC/mpv) con retardo anti-pausa en doble clic y aviso flotante de porcentaje.
    - **Reiniciar progreso (`src/components/DetailsModal.tsx`):** botón directo **Reiniciar** conectado a `clearProgress` para volver cualquier película o episodio a `0:00`.
    - **Filtros por tipo (`Todo tipo` / `Películas` / `Series`) y género automático + `Limpiar filtros` (`src/pages/LibraryView.tsx`):** gestiona bibliotecas grandes (p. ej. Jellyfin/Emby o locales) al instante.
  - **Ola 8 — `v0.1.4` (descubrimiento rápido, controles simétricos y enlaces externos):**
    - **Botón `Sorpréndeme` en Inicio (`src/pages/HomeView.tsx`):** elige al azar un título no visto respetando **Modo familiar** y abre su ficha.
    - **Control simétrico `−10 s` / `Play` / `+10 s` (`src/components/VideoPlayerModal.tsx`):** botón `SkipBack` junto a pausa/reproducir para navegación rápida con ratón o pantalla táctil.
    - **Copiar título/año y enlace seguro a IMDb (`src/components/DetailsModal.tsx`):** botón **Copiar** y enlace externo validado (`/^tt\d+$/i`) hacia `imdb.com/title/<id>/`.
  - **Ola 9 — `v0.1.5` (resiliencia ante errores, reanudación inteligente y seguimiento por episodio):**
    - **`ErrorBoundary` global (`src/components/ErrorBoundary.tsx`, `src/main.tsx`):** evita pantallas negras ante fallos inesperados con recuperación *Cristal Editorial* (**Recargar Vela** o **Restablecer ajustes de interfaz** sin borrar perfiles ni biblioteca).
    - **Aviso de reanudación con `Desde el inicio` (`src/components/VideoPlayerModal.tsx`):** al retomar un video guardado, muestra durante 8 s un banner flotante (*Reanudando desde MM:SS*) con botón de 1 clic para saltar a `0:00`.
    - **Marcar episodio como visto/no visto en lista (`src/components/DetailsModal.tsx`):** botón directo en cada tarjeta de episodio sin necesidad de abrirlo.
  - **Ola 10 — `v0.2.0` (análisis competitivo 2026: Infuse 8.5, Jellyfin, Kodi, Plex):**
    - **Importador de listas M3U / M3U8 (`src/lib/m3uParser.ts`, 5.ª pestaña `Listas M3U` en `src/pages/AddonsView.tsx`):** parsea `#EXTM3U`/`#EXTINF` (`tvg-logo`, `group-title`) desde archivo `.m3u`/`.m3u8`, URL o texto pegado; valida estrictamente `http/https`, deduplica URLs y limita a 100 canales.
    - **Selección múltiple en Biblioteca (`src/pages/LibraryView.tsx`):** inspirado en Infuse 8.4.3; permite seleccionar varios títulos o todos los visibles para **Marcar vistos**, **No vistos** o **Añadir a colección** en 1 clic.
    - **Valoración personal `1–5 ★` por perfil (`src/lib/homePrefs.ts`, `src/components/DetailsModal.tsx`, `src/pages/SettingsView.tsx`):** aislada por perfil (`vela_user_ratings_v1`), incluida y saneada en el respaldo JSON completo (`velaUiPrefs.userRatings`).
- Bundle activo: `dist/assets/index-B2_u_2lV.js` (`483.38 kB` / `141.59 kB` gzip), chunks diferidos `CalendarView-BqXAsyt1.js` (`4.28 kB`), `SettingsView-CRDMPdfv.js` (`18.86 kB`), `AddonsView-C0ykG5pa.js` (`32.52 kB`), `hls-ZUpwRYS-.js` (`577.28 kB`) y `index-BWlsswsJ.css` (`70.48 kB`), HTTP `200` en `http://127.0.0.1:4173/`.
- **Rebrand `Vetro+` (`v0.3.0`):** identidad completa actualizada (`src/config/app.ts`, `index.html`, `Sidebar.tsx`, `ErrorBoundary.tsx`, `storage.ts`, `SettingsView.tsx`, `LibraryView.tsx`, `AddonsView.tsx`, `package.json`, `package-lock.json`, `src-tauri/{Cargo.toml,src/main.rs,tauri.conf.json,capabilities/default.json}`, `.github/workflows/build-windows.yml`, `compilar-vetro-plus.bat`, `COMPILAR_WINDOWS.md`, `SUBIR_A_GITHUB.md`, `README.md`) + logo cristal `V+` en `public/vetro-plus-logo.png` y `src-tauri/icons/`. Las claves de `localStorage` (`vela_media_state_v1`, etc.) se conservan intactas para no perder perfiles ni biblioteca.
- **Hotfix `v0.3.1` (`manifest.json` tolerante + Releases sin cuota de Artifacts):**
  - `src/types/media.ts`: `AddonManifestSchema` tolera `version` numérica/ausente, `options` con `null`/números/booleanos, `optionsLimit` como cadena, `types`/`idPrefixes` con `null`, `behaviorHints` flexibles (`0`/`1`/`"true"`), y `.passthrough()`.
  - `src/lib/addonClient.ts`: desenvuelve `{ manifest: { ... } }`, detecta respuestas en lista y muestra exactamente qué campos fallan cuando un JSON no es un manifest válido.
  - `.github/workflows/build-windows.yml`: publica `.exe`/`.msi` en **GitHub Releases** (evita el límite de cuota de *Artifacts*) y toma la versión dinámicamente desde `package.json`.
  - **Hotfix `v0.3.2` (detección explícita de repositorios de scrapers JS tipo Nuvio):**
    - `src/lib/addonClient.ts`: rechaza repositorios `manifest.json` con `scrapers`/`providers` (plugins JS externos de Nuvio) con explicación clara de seguridad y ámbito legal; si un complemento HTTP real de Stremio (`resources`/`catalogs` + `name`) solo omite `id`, genera un ID estable seguro a partir de su URL.
    - `src/pages/AddonsView.tsx`: aclara `(protocolo HTTP de Stremio)`.
  - Bundle activo: `dist/assets/index-B2oYZ-TM.js` (`485.53 kB` / `142.16 kB` gzip), HTTP `200` en `http://127.0.0.1:4173/`.
- Pruebas en vivo Node 24 (`jiti`) verificadas: OpenSubtitles v3 (`subs5.strem.io`, SRT limpiado y desplazado `+500 ms` sin índices duplicados), sanitizador XSS (`<img onerror>` / `<font>` / `<script>` eliminados conservando `<i>`), más los directorios oficial/comunidad, Cinemeta y WatchHub.

### Para continuar en otro chat
Pega el prompt DevMind, este `ESTADO.md` y los archivos que vayas a modificar.

- **Sistema unificado de Addons Stremio + Plugins Nuvio (agregado sobre v0.3.2):**
  - `src/types/media.ts`: soporte explícito para `config` en `AddonManifestSchema` (Stremio), campo opcional `tmdbId` en `MediaItem`, y nuevos esquemas Zod `NuvioScraperSchema`, `NuvioPluginManifestSchema`, `NuvioStreamItemSchema` + `installedNuvioRepos` (con `.default([])` compatible con respaldos anteriores).
  - `src/lib/nuvioClient.ts` *(nuevo)*: parser y validador de repositorios de plugins Nuvio (`name`, `version`, `scrapers`), resolución segura de rutas (sin `..`), caché de código con límite de 256 KB, ejecución aislada en **Web Worker** (`module.exports = { getStreams }`, sin `importScripts` ni `require`, timeout de 12 s), mapeo `movie`/`tv` + parsing de `season`/`episode` y repositorio **Demo** local listo para probar.
  - `src/lib/addonClient.ts`: nuevo `fetchManifestAuto()` que detecta automáticamente si una URL corresponde a un addon HTTP de Stremio o a un repositorio de plugins Nuvio.
  - `src/state/store.tsx` y `src/lib/storage.ts`: acciones `installNuvioRepo`, `removeNuvioRepo`, `toggleNuvioScraper` con persistencia en `localStorage`.
  - `src/pages/AddonsView.tsx`: instalador unificado con detección automática y nueva pestaña **Plugins Nuvio** (toggle por scraper, botón **Probar**, botón **Instalar Demo** y resumen de diferencias).
  - `src/components/DetailsModal.tsx`: consulta en paralelo los scrapers Nuvio activos compatibles con `movie`/`tv` y agrupa sus streams con la insignia `Plugin Nuvio`.
