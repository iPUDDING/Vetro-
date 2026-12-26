# Cómo subir Vetro+ a GitHub y compilar el `.exe` sin errores

> **Importante:** Cuando subes archivos arrastrándolos a la web de GitHub, **a veces no sube las carpetas ocultas como `.github/`**. Si no sube `.github/workflows/build-windows.yml`, GitHub no mostrará la compilación automática en **Actions**.

## Forma recomendada (Git o GitHub Desktop)
1. Crea un repositorio nuevo en `https://github.com/` (puede ser **Private**).
2. Descomprime **`vetro-plus-github-v0.3.0.zip`**.
3. Abre **GitHub Desktop** (o una terminal dentro de la carpeta):
   ```bat
   git init
   git add .
   git commit -m "Vetro+ v0.3.0"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/TU-REPO.git
   git push -u origin main
   ```
4. En GitHub, entra en **Actions → Compilar Vetro+ Windows (.exe / .msi) → Run workflow**.
   *(También se compila automáticamente en cada `push` a `main`.)*
5. Cuando termine en verde (5–8 min), descarga **`VetroPlus-Windows-Installer-EXE`** (incluye `Vetro+_0.3.0_x64-setup.exe`).

## Verificaciones previas aplicadas a este paquete (`v0.3.0`)
- Identidad y logo oficial **`Vetro+`** (`public/vetro-plus-logo.png`, `src-tauri/icons/icon.ico` + PNGs RGBA).
- `package.json` (`vetro-plus-media-center`) y `package-lock.json` sincronizados a `0.3.0` (`npm ci` OK).
- `src-tauri/Cargo.toml`: `name = "vetro-plus"`, `vetro_plus_lib`, `rust-version = "1.95"` (compatible con `tauri 2.13.1`, `tauri-build 2.8.1`, `tauri-plugin-deep-link 2.6.3`, `tiny_http 0.12.0`, `local-ip-address 0.6.15`, `uuid 1.30.0`, todos sin versión `yanked`).
- `src-tauri/tauri.conf.json`: `"productName": "Vetro+"`, `"identifier": "app.vetroplus.mediacenter"`, `"withGlobalTauri": true`, `"label": "main"`, versión `0.3.0`.
- `src-tauri/src/lan_server.rs`: servidor HTTP LAN concurrente (`HEAD`, `206 Range`, CORS, sin `Content-Length` duplicado ni `unwrap()`).
- `src-tauri/src/lib.rs`: deep-link `stremio://` y búsqueda de `vlc.exe`/`mpv.exe` en rutas estándar de Windows sin shell.
- `.github/workflows/build-windows.yml`: `shell: pwsh` explícito, `permissions: contents: read`, verificación `npm run typecheck`, `if-no-files-found: error`.
