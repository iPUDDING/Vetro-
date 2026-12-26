use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;

use serde::Serialize;
use tiny_http::{Header, Request, Response, Server, StatusCode};
use uuid::Uuid;

const ALLOWED_EXTENSIONS: &[&str] = &["mp4", "m4v", "webm", "mkv", "mov", "srt", "vtt", "m3u8"];
const DEFAULT_PORT: u16 = 47821;

#[derive(Default)]
struct ServerInner {
    port: u16,
    started: bool,
    // Strictly allowlisted token -> canonical file path (no arbitrary filesystem reads).
    tokens: HashMap<String, PathBuf>,
}

#[derive(Clone, Default)]
pub struct LanServerState {
    inner: Arc<Mutex<ServerInner>>,
}

#[derive(Serialize)]
pub struct LanMediaHandle {
    pub url: String,
    pub ip: String,
    pub port: u16,
    pub token: String,
}

fn header(name: &str, value: &str) -> Option<Header> {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).ok()
}

fn push_header(headers: &mut Vec<Header>, name: &str, value: &str) {
    if let Some(h) = header(name, value) {
        headers.push(h);
    }
}

fn cors_headers(content_type: &str) -> Vec<Header> {
    let mut headers = Vec::with_capacity(5);
    push_header(&mut headers, "Content-Type", content_type);
    push_header(&mut headers, "Accept-Ranges", "bytes");
    push_header(&mut headers, "Access-Control-Allow-Origin", "*");
    push_header(
        &mut headers,
        "Access-Control-Expose-Headers",
        "Content-Range, Content-Length, Accept-Ranges",
    );
    headers
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("mov") => "video/quicktime",
        Some("vtt") => "text/vtt; charset=utf-8",
        Some("srt") => "application/x-subrip; charset=utf-8",
        Some("m3u8") => "application/vnd.apple.mpegurl",
        _ => "application/octet-stream",
    }
}

fn parse_range_header(range_value: &str, file_len: u64) -> Option<(u64, u64)> {
    let spec = range_value.strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        let suffix = end_str.parse::<u64>().ok()?;
        if suffix == 0 || file_len == 0 {
            return None;
        }
        let start = file_len.saturating_sub(suffix);
        return Some((start, file_len - 1));
    }

    let start = start_str.parse::<u64>().ok()?;
    if start >= file_len {
        return None;
    }
    let end = if end_str.is_empty() {
        file_len - 1
    } else {
        end_str.parse::<u64>().ok()?.min(file_len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn handle_request(request: Request, shared: &Arc<Mutex<ServerInner>>) {
    let method = request.method().as_str();
    if method == "OPTIONS" {
        let mut resp = Response::empty(StatusCode(204));
        if let Some(h) = header("Access-Control-Allow-Origin", "*") {
            resp = resp.with_header(h);
        }
        if let Some(h) = header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS") {
            resp = resp.with_header(h);
        }
        if let Some(h) = header("Access-Control-Allow-Headers", "Range") {
            resp = resp.with_header(h);
        }
        let _ = request.respond(resp);
        return;
    }

    if method != "GET" && method != "HEAD" {
        let _ = request.respond(Response::empty(StatusCode(405)));
        return;
    }

    let is_head = method == "HEAD";
    let url_path = request.url().split('?').next().unwrap_or("");
    let token = match url_path.strip_prefix("/media/") {
        Some(t) if !t.is_empty() && !t.contains('/') => t.to_string(),
        _ => {
            let _ = request.respond(Response::empty(StatusCode(404)));
            return;
        }
    };

    let file_path = {
        let Ok(guard) = shared.lock() else {
            let _ = request.respond(Response::empty(StatusCode(500)));
            return;
        };
        guard.tokens.get(&token).cloned()
    };

    let Some(path) = file_path else {
        let _ = request.respond(Response::empty(StatusCode(404)));
        return;
    };

    let Ok(mut file) = File::open(&path) else {
        let _ = request.respond(Response::empty(StatusCode(404)));
        return;
    };
    let Ok(metadata) = file.metadata() else {
        let _ = request.respond(Response::empty(StatusCode(500)));
        return;
    };
    let total_len = metadata.len();
    let mime = content_type_for(&path);

    let range_header = request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Range"))
        .map(|h| h.value.as_str().to_string());

    if let Some(range_val) = range_header {
        if let Some((start, end)) = parse_range_header(&range_val, total_len) {
            let chunk_len = end - start + 1;
            let mut headers = cors_headers(mime);
            push_header(
                &mut headers,
                "Content-Range",
                &format!("bytes {start}-{end}/{total_len}"),
            );

            if is_head {
                push_header(&mut headers, "Content-Length", &chunk_len.to_string());
                let mut resp = Response::empty(StatusCode(206));
                for h in headers {
                    resp = resp.with_header(h);
                }
                let _ = request.respond(resp);
                return;
            }

            if file.seek(SeekFrom::Start(start)).is_ok() {
                let reader = file.take(chunk_len);
                let resp = Response::new(
                    StatusCode(206),
                    headers,
                    reader,
                    usize::try_from(chunk_len).ok(),
                    None,
                );
                let _ = request.respond(resp);
                return;
            }
        }
        let mut resp = Response::empty(StatusCode(416));
        if let Some(h) = header("Content-Range", &format!("bytes */{total_len}")) {
            resp = resp.with_header(h);
        }
        if let Some(h) = header("Access-Control-Allow-Origin", "*") {
            resp = resp.with_header(h);
        }
        let _ = request.respond(resp);
        return;
    }

    let mut headers = cors_headers(mime);

    if is_head {
        push_header(&mut headers, "Content-Length", &total_len.to_string());
        let mut resp = Response::empty(StatusCode(200));
        for h in headers {
            resp = resp.with_header(h);
        }
        let _ = request.respond(resp);
        return;
    }

    let resp = Response::new(
        StatusCode(200),
        headers,
        file,
        usize::try_from(total_len).ok(),
        None,
    );
    let _ = request.respond(resp);
}

impl LanServerState {
    fn ensure_started(&self) -> Result<u16, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "No se pudo bloquear el estado del servidor LAN.".to_string())?;
        if guard.started {
            return Ok(guard.port);
        }

        let bind_addr = format!("0.0.0.0:{DEFAULT_PORT}");
        let server = Server::http(&bind_addr)
            .or_else(|_| Server::http("0.0.0.0:0"))
            .map_err(|e| format!("No se pudo iniciar el servidor LAN local: {e}"))?;
        let port = server
            .server_addr()
            .to_ip()
            .map(|addr| addr.port())
            .ok_or_else(|| "No se pudo determinar el puerto local.".to_string())?;

        let shared = Arc::clone(&self.inner);
        thread::spawn(move || {
            for request in server.incoming_requests() {
                // Handle each HTTP request concurrently so Range/subtitle/CORS
                // requests never stall behind an active video stream.
                let shared_req = Arc::clone(&shared);
                thread::spawn(move || {
                    handle_request(request, &shared_req);
                });
            }
        });

        guard.started = true;
        guard.port = port;
        Ok(port)
    }

    pub fn register_file(&self, raw_path: &str) -> Result<LanMediaHandle, String> {
        let candidate = PathBuf::from(raw_path);
        let canonical = candidate
            .canonicalize()
            .map_err(|_| "El archivo seleccionado no existe o no se puede leer.".to_string())?;
        if !canonical.is_file() {
            return Err("Solo se permiten archivos individuales, no carpetas.".to_string());
        }
        let ext = canonical
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
            return Err(format!("Extensión .{ext} no permitida para transmisión LAN."));
        }

        let port = self.ensure_started()?;
        let ip = local_ip_address::local_ip()
            .map(|addr| addr.to_string())
            .map_err(|e| format!("No se pudo detectar la IP local de tu red Wi-Fi/LAN: {e}"))?;

        let token = Uuid::new_v4().to_string();
        {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Error interno al registrar archivo LAN.".to_string())?;
            guard.tokens.insert(token.clone(), canonical);
        }

        Ok(LanMediaHandle {
            url: format!("http://{ip}:{port}/media/{token}"),
            ip,
            port,
            token,
        })
    }

    pub fn revoke_token(&self, token: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.tokens.remove(token);
        }
    }
}
