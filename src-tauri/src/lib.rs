mod lan_server;
mod nuvio_manifest;
mod nuvio_runtime;
pub mod nuvio_http;

use std::path::PathBuf;
use std::process::Command;

use lan_server::{LanMediaHandle, LanServerState};
use tauri::{Emitter, State};
use tauri_plugin_deep_link::DeepLinkExt;

#[tauri::command]
fn validate_nuvio_repository_manifest(
    manifest_json: String,
) -> Result<nuvio_manifest::NuvioManifestSummary, String> {
    nuvio_manifest::validate_manifest_json(&manifest_json)
}

#[tauri::command]
async fn execute_nuvio_provider(
    source: String,
    tmdb_id: String,
    media_type: String,
    season: Option<u32>,
    episode: Option<u32>,
) -> Result<Vec<nuvio_runtime::NuvioStream>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        nuvio_runtime::execute_provider_source(&source, &tmdb_id, &media_type, season, episode)
    })
    .await
    .map_err(|e| format!("No se pudo completar la ejecución del proveedor: {e}"))?
}

#[tauri::command]
fn start_lan_media(
    path: String,
    state: State<'_, LanServerState>,
) -> Result<LanMediaHandle, String> {
    state.register_file(&path)
}

#[tauri::command]
fn revoke_lan_media(token: String, state: State<'_, LanServerState>) {
    state.revoke_token(&token);
}

fn candidate_player_paths(binary: &str) -> Vec<PathBuf> {
    let mut paths = vec![PathBuf::from(binary)];

    #[cfg(windows)]
    {
        if binary == "vlc" {
            if let Ok(pf) = std::env::var("ProgramFiles") {
                paths.push(PathBuf::from(pf).join("VideoLAN").join("VLC").join("vlc.exe"));
            }
            if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
                paths.push(PathBuf::from(pf86).join("VideoLAN").join("VLC").join("vlc.exe"));
            }
        } else if binary == "mpv" {
            if let Ok(local) = std::env::var("LOCALAPPDATA") {
                paths.push(PathBuf::from(local).join("Programs").join("mpv").join("mpv.exe"));
            }
            if let Ok(pf) = std::env::var("ProgramFiles") {
                paths.push(PathBuf::from(pf).join("mpv").join("mpv.exe"));
            }
        }
    }

    paths
}

/// Strictly allowlists VLC or mpv and only passes http(s) URLs as separate arguments
/// (no shell invocation, preventing command injection).
#[tauri::command]
fn open_external_player(player: String, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Solo se permiten enlaces http:// o https:// en reproductores externos.".into());
    }
    let binary = match player.to_ascii_lowercase().as_str() {
        "vlc" => "vlc",
        "mpv" => "mpv",
        _ => return Err("Reproductor externo no soportado (usa 'vlc' o 'mpv').".into()),
    };

    for candidate in candidate_player_paths(binary) {
        if candidate.is_absolute() && !candidate.exists() {
            continue;
        }
        if Command::new(&candidate).arg(&url).spawn().is_ok() {
            return Ok(());
        }
    }

    Err(format!(
        "No se encontró '{binary}' instalado en el sistema ni en las rutas estándar de Windows."
    ))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LanServerState::default())
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let urls: Vec<String> = event.urls().iter().map(|u| u.to_string()).collect();
                if !urls.is_empty() {
                    let _ = handle.emit("vela-deep-link", urls);
                }
            });
            #[cfg(windows)]
            {
                let _ = app.deep_link().register("stremio");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            validate_nuvio_repository_manifest,
            execute_nuvio_provider,
            start_lan_media,
            revoke_lan_media,
            open_external_player
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
