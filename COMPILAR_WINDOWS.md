# Cómo obtener el instalador `.exe` / `.msi` de Vetro+ para Windows 10

> **Nota honesta:** este entorno funciona en Linux sin compilador Windows ni Rust ≥ 1.95, por lo que **no se puede generar el `.exe` real aquí**. Todo el proyecto —incluido el logo oficial **`Vetro+`** (`src-tauri/icons/icon.ico`), el flujo automático en la nube y el script de un clic— ya está listo para compilarlo.

---

## Opción A — La más fácil (sin instalar Rust ni C++ en tu PC): GitHub Actions
1. Descarga el archivo **`vetro-plus-github-v0.3.0.zip`** y descomprímelo en una carpeta.
2. Crea una cuenta gratuita en `https://github.com/` (si no tienes) y pulsa **New repository** (puedes dejarlo en **Private**).
3. Sube todo el contenido (incluida la carpeta oculta `.github/workflows/build-windows.yml`; consulta `SUBIR_A_GITHUB.md` para usar GitHub Desktop o Git).
4. Ve a la pestaña **Actions** → elige **Compilar Vetro+ Windows (.exe / .msi)** → pulsa **Run workflow**.
5. Espera unos **5–8 minutos** a que termine en verde y descarga el instalador **`Vetro+_0.3.1_x64-setup.exe`** desde la pestaña **Releases** de tu repositorio.

---

## Opción B — Compilar en tu propia PC con Windows 10 (`compilar-vetro-plus.bat`)

## Paso 1: Mostrar extensiones de archivo en Windows
1. Abre el **Explorador de archivos** (teclas `Win + E`).
2. Arriba, pulsa la pestaña **Vista**.
3. Marca la casilla **Extensiones de nombre de archivo** (así evitarás que un archivo termine como `archivo.json.txt`).

## Paso 2: Instalar los programas necesarios (una sola vez)
1. **Node.js LTS:** descarga e instala la versión **LTS** desde `https://nodejs.org/` (deja las opciones por defecto).
2. **Visual Studio Build Tools (C++):** descarga **Build Tools for Visual Studio** desde `https://visualstudio.microsoft.com/visual-cpp-build-tools/`. En el instalador, marca **Desarrollo para el escritorio con C++** y pulsa *Instalar*.
3. **Rust (versión 1.94 o superior):** descarga e instala `rustup-init.exe` desde `https://rustup.rs/` y pulsa `Enter` en la ventana negra para aceptar la instalación estándar.
4. **WebView2:** Windows 10 suele incluirlo actualizado; si falta, el instalador de Vela lo descargará automáticamente (`downloadBootstrapper`).
5. **Reinicia la PC** una vez para que Windows reconozca `node`, `cargo` y `rustc`.

## Paso 3: Abrir la terminal dentro de la carpeta del proyecto
1. Copia la carpeta completa **`vela-app`** a tu PC (por ejemplo en `C:\Proyectos\vela-app`).
2. Abre esa carpeta en el Explorador de archivos.
3. Haz clic en la barra de dirección de arriba, escribe `powershell` y pulsa **Enter**.

## Paso 4: Ejecutar la compilación (1 clic) o comandos manuales
- **Opción rápida:** haz doble clic en **`compilar-vetro-plus.bat`** dentro de la carpeta del proyecto (necesita Node.js LTS, Build Tools C++ y **Rust ≥ 1.95**). Comprobará todo, instalará dependencias y abrirá automáticamente la carpeta con tu `.exe` al terminar.
- **Opción manual en PowerShell** (uno por uno):

1. Verifica Node y Rust:
   ```powershell
   node -v
   rustc --version
   ```
   *Resultado esperado:* `node` v20+ (ideal v24 LTS) y `rustc` **1.94.0 o superior**.

2. Instala las dependencias de la interfaz:
   ```powershell
   npm install
   ```

3. Instala la herramienta de compilación de Tauri 2 (CLI):
   ```powershell
   npm install -D @tauri-apps/cli@2
   ```

## Paso 5: Probar la app de escritorio antes de empaquetar
```powershell
npx tauri dev
```
*Resultado esperado:* la primera vez tardará unos minutos en descargar y compilar Rust. Luego se abrirá **Vela** como ventana nativa de Windows.

## Paso 6: Generar el instalador `.exe` y `.msi`
```powershell
npx tauri build
```
*Resultado esperado:* al terminar, encontrarás los instaladores listos en:
- `src-tauri\target\release\bundle\nsis\Vela_0.1.0_x64-setup.exe` *(recomendado)*
- `src-tauri\target\release\bundle\msi\Vela_0.1.0_x64_en-US.msi`

## Qué funciones nativas se activan en Windows 10
- **Servidor LAN seguro para Chromecast (`src-tauri/src/lan_server.rs`):** permite transmitir archivos locales del disco en tu red Wi-Fi usando un token aleatorio temporal por archivo y soporte de adelantar/retroceder (`HTTP 206 Range`). La primera vez, el Firewall de Windows te pedirá permiso en red **Privada** — pulsa **Permitir acceso**.
- **Enlaces `stremio://` del sistema:** al hacer clic en un enlace `stremio://` de un complemento legal en tu navegador, se abrirá Vela para instalarlo automáticamente.
- **Reproductores externos (`VLC` / `mpv`):** si tienes VLC o mpv instalados y añadidos al `PATH` de Windows, puedes abrir cualquier enlace HTTP(S) desde Vela sin riesgo de inyección de comandos.

## Solución rápida de problemas
- **`cargo` o `rustc` no se reconoce:** cierra PowerShell y vuelve a abrirlo (o reinicia Windows) después de instalar Rust.
- **Error de versión de Rust menor a 1.94:** ejecuta `rustup update stable` y repite `npx tauri build`.
- **Error de compilador C++ (`link.exe not found`):** abre *Visual Studio Installer* → **Modificar** en Build Tools y confirma que está marcada la carga **Desarrollo para el escritorio con C++**.
- **Chromecast no alcanza un archivo local:** revisa que tu PC y tu Chromecast estén en la misma red Wi-Fi y que el perfil de red en Windows esté configurado como **Privada** (no *Pública*).
