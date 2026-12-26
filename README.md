# Vetro+ — Centro Multimedia para Windows 10

Aplicación de escritorio híbrida inspirada en las mejores ideas de **Nuvio**, **Stremio** y **Kodi**, construida desde cero para contenido propio, archivos locales, enlaces directos (`.mp4`, `.m3u8`, `.strm`) y complementos legales compatibles con el protocolo HTTP JSON (`manifest.json`).

## Instalación y uso en local (vista web)
Requisitos: **Node.js 20.19+ o 22.12+ / 24 LTS**.

```bash
npm install
npm run dev
```
Abre `http://localhost:5173`. Para compilar y verificar tipos:
```bash
npm run build
```

## Variables de entorno
Esta versión funciona 100% local y no requiere claves secretas ni variables de entorno.

## Empaquetar para Windows 10 (`.exe` / `.msi`) con Tauri 2 `[VERIFICAR]`
La carpeta `src-tauri/` contiene la base de Tauri 2. En tu PC Windows 10 necesitas:
1. **Node.js 22+ o 24 LTS**.
2. **Rust** (`https://rustup.rs`) y **Visual Studio C++ Build Tools** (carga "Desarrollo para el escritorio con C++").
3. **WebView2** (el instalador generado por Tauri lo descarga automáticamente si falta).

En la carpeta del proyecto:
```powershell
npm install
npm install --save-dev @tauri-apps/cli@2.13.1
npx tauri icon ruta\a\tu-icono.png
npx tauri build
```
Los instaladores quedan en `src-tauri/target/release/bundle/msi/` y `nsis/`.

*(Nota: la compilación Windows no se ejecutó en este entorno Linux; se probó la compilación TypeScript/Vite y la vista previa interactiva completa.)*
