@echo off
chcp 65001 >nul
echo ============================================
echo   Compilador local de Vetro+ para Windows 10
echo ============================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Falta Node.js LTS. Instalalo desde https://nodejs.org/ y vuelve a intentar.
  pause
  exit /b 1
)

where rustc >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Falta Rust. Instalalo desde https://rustup.rs/ y reinicia la PC.
  pause
  exit /b 1
)

REM Intentar cargar automaticamente Visual Studio Build Tools (link.exe) si no esta en PATH
where link.exe >nul 2>&1
if errorlevel 1 (
  set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
  if exist "%VSWHERE%" (
    for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do (
      if exist "%%i\VC\Auxiliary\Build\vcvars64.bat" (
        echo [INFO] Cargando entorno C++ de Visual Studio...
        call "%%i\VC\Auxiliary\Build\vcvars64.bat" >nul
      )
    )
  )
)

where link.exe >nul 2>&1
if errorlevel 1 (
  echo.
  echo [ERROR] No se encontro link.exe ^(Visual Studio Build Tools C++^).
  echo Ejecuta este comando en CMD como Administrador para instalarlo:
  echo   winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  echo O descargalo desde: https://visualstudio.microsoft.com/visual-cpp-build-tools/
  echo ^(Marca "Desarrollo para el escritorio con C++" y reinicia la PC.^)
  echo.
  pause
  exit /b 1
)

echo [1/4] Verificando versiones...
node -v
rustc --version

echo.
echo [2/4] Instalando dependencias de la interfaz...
call npm install
if errorlevel 1 (
  echo [ERROR] Fallo npm install.
  pause
  exit /b 1
)

echo.
echo [3/4] Instalando Tauri CLI 2...
call npm install --no-save @tauri-apps/cli@2
if errorlevel 1 (
  echo [ERROR] Fallo la instalacion de @tauri-apps/cli@2.
  pause
  exit /b 1
)

echo.
echo [4/4] Compilando instalador .exe y .msi (puede tardar varios minutos)...
call npx tauri build
if errorlevel 1 (
  echo [ERROR] Fallo la compilacion. Revisa que tengas Rust ^>= 1.95 ^(rustup update stable^).
  pause
  exit /b 1
)

echo.
echo ============================================
echo   LISTO! Tus instaladores estan en:
echo   src-tauri\target\release\bundle\nsis\
echo   src-tauri\target\release\bundle\msi\
echo ============================================
explorer src-tauri\target\release\bundle\nsis
pause
