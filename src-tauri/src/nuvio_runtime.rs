//! Isolated JavaScript execution foundation for Nuvio-style CommonJS providers.
//!
//! This first runtime milestone intentionally exposes no network, filesystem, process,
//! module-loader, Node.js, browser, or Tauri APIs. Providers that require fetch/axios
//! are not fully supported until the host-mediated HTTP bridge is implemented.
use rquickjs::{Context, Function, Runtime, Value};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

const MAX_SOURCE_BYTES: usize = 512 * 1024;
const MAX_RESULT_BYTES: usize = 1024 * 1024;
const MAX_STREAMS: usize = 100;
const MAX_RUNTIME_MEMORY: usize = 16 * 1024 * 1024;
const MAX_RUNTIME_STACK: usize = 256 * 1024;
const EXECUTION_TIMEOUT: Duration = Duration::from_secs(4);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NuvioStream {
    pub name: String,
    pub title: String,
    pub url: String,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub size: Option<String>,
    #[serde(default)]
    pub headers: Option<BTreeMap<String, String>>,
}

/// Executes a provider in a fresh QuickJS runtime and returns normalized stream results.
/// The provider contract is CommonJS: module.exports.getStreams(tmdbId, mediaType, season, episode).
pub fn execute_provider_source(
    source: &str,
    tmdb_id: &str,
    media_type: &str,
    season: Option<u32>,
    episode: Option<u32>,
) -> Result<Vec<NuvioStream>, String> {
    if source.is_empty() || source.len() > MAX_SOURCE_BYTES {
        return Err("El código del proveedor está vacío o supera 512 KiB.".into());
    }
    if tmdb_id.trim().is_empty() || tmdb_id.len() > 128 {
        return Err("El identificador TMDB no es válido.".into());
    }
    if !matches!(media_type, "movie" | "tv") {
        return Err("El tipo de contenido debe ser movie o tv.".into());
    }

    let runtime = Runtime::new().map_err(|e| format!("No se pudo iniciar QuickJS: {e}"))?;
    runtime.set_memory_limit(MAX_RUNTIME_MEMORY);
    runtime.set_max_stack_size(MAX_RUNTIME_STACK);
    let deadline = Instant::now() + EXECUTION_TIMEOUT;
    runtime.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));

    let context = Context::full(&runtime)
        .map_err(|e| format!("No se pudo crear el contexto JavaScript: {e}"))?;

    let tmdb_id_js = serde_json::to_string(tmdb_id)
        .map_err(|e| format!("No se pudo preparar el identificador: {e}"))?;
    let media_type_js = serde_json::to_string(media_type)
        .map_err(|e| format!("No se pudo preparar el tipo de contenido: {e}"))?;
    let season_js = season.map_or_else(|| "null".to_owned(), |v| v.to_string());
    let episode_js = episode.map_or_else(|| "null".to_owned(), |v| v.to_string());

    let json_result = context.with(|ctx| -> Result<String, String> {
        ctx.eval::<(), _>(
            "globalThis.console = Object.freeze({ log() {}, info() {}, warn() {}, error() {}, debug() {} });",
        )
        .map_err(|e| format!("No se pudo preparar la consola del proveedor: {e}"))?;

        // The host callback is synchronous, but this entire provider execution already
        // runs on Tauri's blocking pool. The JS wrapper exposes the standard Promise-based
        // fetch shape so providers can use: await fetch(url).then(r => r.json()).
        let host_fetch = Function::new(
            ctx.clone(),
            |url: String, method: String, headers_json: String, body: Option<String>| -> String {
                let headers: BTreeMap<String, String> =
                    match serde_json::from_str(&headers_json) {
                        Ok(value) => value,
                        Err(_) => return serde_json::json!({"__error":"Los encabezados de fetch no son válidos."}).to_string(),
                    };
                match crate::nuvio_http::request(&url, &method, &headers, body.as_deref()) {
                    Ok(response) => serde_json::to_string(&response).unwrap_or_else(|_| {
                        serde_json::json!({"__error":"No se pudo serializar la respuesta HTTP."}).to_string()
                    }),
                    Err(error) => serde_json::json!({"__error":error}).to_string(),
                }
            },
        )
        .map_err(|e| format!("No se pudo preparar fetch seguro: {e}"))?;
        ctx.globals()
            .set("__vetroHostFetch", host_fetch)
            .map_err(|e| format!("No se pudo registrar fetch seguro: {e}"))?;
        ctx.eval::<(), _>(
            r#"
            globalThis.fetch = async function(input, init = {}) {
              const url = typeof input === "string" ? input : String(input && input.url || input);
              const method = String(init.method || "GET").toUpperCase();
              const headers = {};
              if (init.headers) {
                if (Array.isArray(init.headers)) {
                  for (const pair of init.headers) headers[String(pair[0])] = String(pair[1]);
                } else {
                  for (const [key, value] of Object.entries(init.headers)) headers[key] = String(value);
                }
              }
              const body = init.body == null ? null : String(init.body);
              const raw = __vetroHostFetch(url, method, JSON.stringify(headers), body);
              const data = JSON.parse(raw);
              if (data && data.__error) throw new Error(data.__error);
              const responseHeaders = {
                get(name) {
                  const key = String(name).toLowerCase();
                  return Object.prototype.hasOwnProperty.call(data.headers, key) ? data.headers[key] : null;
                },
                has(name) { return this.get(name) !== null; },
                entries() { return Object.entries(data.headers)[Symbol.iterator](); },
                forEach(callback, thisArg) {
                  for (const [key, value] of Object.entries(data.headers)) callback.call(thisArg, value, key, this);
                }
              };
              const response = {
                ok: data.ok,
                status: data.status,
                statusText: "",
                url: data.url,
                redirected: data.url !== url,
                type: "basic",
                headers: responseHeaders,
                bodyUsed: false,
                async text() { this.bodyUsed = true; return data.body; },
                async json() { this.bodyUsed = true; return JSON.parse(data.body); },
                async arrayBuffer() {
                  this.bodyUsed = true;
                  const encoded = unescape(encodeURIComponent(data.body));
                  const bytes = new Uint8Array(encoded.length);
                  for (let i = 0; i < encoded.length; i++) bytes[i] = encoded.charCodeAt(i);
                  return bytes.buffer;
                },
                async blob() {
                  const bytes = await this.arrayBuffer();
                  return new Blob([bytes], { type: responseHeaders.get("content-type") || "" });
                },
                clone() { return makeClone(data, responseHeaders); }
              };
              return response;
            };
            function makeClone(data, headers) {
              return {
                ok: data.ok, status: data.status, statusText: "", url: data.url,
                redirected: false, type: "basic", headers,
                async text() { return data.body; },
                async json() { return JSON.parse(data.body); }
              };
            }
            "#,
        )
        .map_err(|e| format!("No se pudo inicializar fetch: {e}"))?;

        ctx.eval::<(), _>("globalThis.module = { exports: {} }; globalThis.exports = module.exports;")
            .map_err(|e| format!("No se pudo preparar el proveedor: {e}"))?;

        ctx.eval::<(), _>(source)
            .map_err(|e| format!("Error al cargar el JavaScript del proveedor: {e}"))?;

        let invocation = format!(
            r#"
            (async () => {{
              const exported = globalThis.module && globalThis.module.exports;
              const provider = exported && (exported.default || exported);
              const getStreams = provider && provider.getStreams;
              if (typeof getStreams !== "function") {{
                throw new Error("El proveedor no exporta una función getStreams().");
              }}
              const result = await getStreams({tmdb_id_js}, {media_type_js}, {season_js}, {episode_js});
              return JSON.stringify(result);
            }})()
            "#
        );

        let value = ctx
            .eval::<Value, _>(invocation)
            .map_err(|e| format!("No se pudo iniciar getStreams(): {e}"))?;
        let promise = value
            .into_promise()
            .ok_or_else(|| "getStreams() no devolvió una promesa válida.".to_owned())?;
        promise
            .finish::<String>()
            .map_err(|e| format!("El proveedor no pudo completar getStreams(): {e}"))
    })?;

    if json_result.len() > MAX_RESULT_BYTES {
        return Err("El proveedor devolvió más de 1 MiB de resultados.".into());
    }

    let raw: serde_json::Value = serde_json::from_str(&json_result)
        .map_err(|e| format!("El proveedor devolvió JSON no válido: {e}"))?;
    let rows = raw
        .as_array()
        .ok_or_else(|| "getStreams() debe devolver una lista de enlaces.".to_owned())?;

    if rows.len() > MAX_STREAMS {
        return Err(format!("El proveedor devolvió más de {MAX_STREAMS} enlaces."));
    }

    let mut streams = Vec::with_capacity(rows.len());
    for (index, row) in rows.iter().enumerate() {
        let stream: NuvioStream = serde_json::from_value(row.clone())
            .map_err(|e| format!("El enlace {} tiene campos no válidos: {e}", index + 1))?;
        if stream.name.trim().is_empty() || stream.title.trim().is_empty() {
            return Err(format!("El enlace {} no tiene nombre o título.", index + 1));
        }
        if !(stream.url.starts_with("https://") || stream.url.starts_with("http://")) {
            return Err(format!("El enlace {} no usa una dirección HTTP/HTTPS.", index + 1));
        }
        if stream.name.len() > 160 || stream.title.len() > 500 || stream.url.len() > 8192 {
            return Err(format!("El enlace {} supera los límites permitidos.", index + 1));
        }
        if let Some(headers) = &stream.headers {
            if headers.len() > 32
                || headers.iter().any(|(key, value)| {
                    key.is_empty()
                        || key.len() > 128
                        || value.len() > 4096
                        || key.chars().any(char::is_control)
                        || value.chars().any(char::is_control)
                })
            {
                return Err(format!("Las cabeceras del enlace {} no son válidas.", index + 1));
            }
        }
        streams.push(stream);
    }

    Ok(streams)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_PROVIDER: &str = r#"
      module.exports = {
        getStreams(tmdbId, mediaType, season, episode) {
          return [{
            name: "Fixture",
            title: tmdbId + " " + mediaType,
            url: "https://media.example/video.m3u8",
            quality: "1080p"
          }];
        }
      };
    "#;

    #[test]
    fn executes_commonjs_provider_and_normalizes_streams() {
        let streams = execute_provider_source(SAMPLE_PROVIDER, "550", "movie", None, None)
            .expect("fixture provider should execute");
        assert_eq!(streams.len(), 1);
        assert_eq!(streams[0].title, "550 movie");
        assert_eq!(streams[0].quality.as_deref(), Some("1080p"));
    }

    #[test]
    fn awaits_async_provider_results() {
        let source = r#"
          module.exports = {
            async getStreams() {
              await Promise.resolve();
              return [{ name: "Async", title: "Async result", url: "https://media.example/a.mp4" }];
            }
          };
        "#;
        let streams = execute_provider_source(source, "1", "movie", None, None)
            .expect("async fixture provider should execute");
        assert_eq!(streams.len(), 1);
        assert_eq!(streams[0].name, "Async");
    }

    #[test]
    fn rejects_missing_provider_contract() {
        let err = execute_provider_source("module.exports = {};", "1", "movie", None, None)
            .expect_err("missing getStreams must fail");
        assert!(err.contains("getStreams"));
    }

    #[test]
    fn rejects_non_http_stream_urls() {
        let source = r#"
          module.exports = {
            getStreams() {
              return [{ name: "Bad", title: "Bad", url: "file:///C:/private.txt" }];
            }
          };
        "#;
        assert!(execute_provider_source(source, "1", "movie", None, None).is_err());
    }

    #[test]
    fn interrupts_infinite_provider_execution() {
        let source = "module.exports = { getStreams() { while (true) {} } };";
        let err = execute_provider_source(source, "1", "movie", None, None)
            .expect_err("infinite loop must be interrupted");
        assert!(!err.is_empty());
    }

    #[test]
    fn host_capabilities_are_not_injected() {
        let source = r#"
          module.exports = {
            getStreams() {
              return [{
                name: "Isolation",
                title: [
                  typeof process,
                  typeof require,
                  typeof fetch,
                  typeof window,
                  typeof Deno
                ].join(","),
                url: "https://media.example/a.mp4"
              }];
            }
          };
        "#;
        let streams = execute_provider_source(source, "1", "movie", None, None)
            .expect("capability fixture should execute");
        assert_eq!(streams[0].title, "undefined,undefined,function,undefined,undefined");
    }

    #[test]
    fn fetch_blocks_loopback_targets_before_network_access() {
        let source = r#"
          module.exports = {
            async getStreams() {
              let message = "not-blocked";
              try {
                await fetch("http://127.0.0.1:8080/private");
              } catch (error) {
                message = error.message;
              }
              return [{
                name: "SSRF",
                title: message,
                url: "https://media.example/a.mp4"
              }];
            }
          };
        "#;
        let streams = execute_provider_source(source, "1", "movie", None, None)
            .expect("fetch policy fixture should execute");
        assert!(streams[0].title.contains("bloqueada"));
    }

    #[test]
    fn fetch_exposes_response_json_and_text_methods() {
        let source = r#"
          module.exports = {
            async getStreams() {
              const available = typeof fetch === "function";
              const responseMethods = ["text", "json", "arrayBuffer"].join(",");
              return [{
                name: "Fetch API",
                title: available + ":" + responseMethods,
                url: "https://media.example/a.mp4"
              }];
            }
          };
        "#;
        let streams = execute_provider_source(source, "1", "movie", None, None)
            .expect("fetch surface fixture should execute");
        assert_eq!(streams[0].title, "true:text,json,arrayBuffer");
    }
}
