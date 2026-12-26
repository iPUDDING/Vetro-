//! Host-mediated HTTP transport for untrusted Nuvio providers.
//!
//! Every hop is resolved and pinned to validated public IP addresses. Redirects are
//! handled manually so a redirect cannot bypass the SSRF checks. No system proxy,
//! cookies, filesystem, or browser APIs are exposed to provider JavaScript.
use reqwest::{
    blocking::Client,
    header::{HeaderMap, HeaderName, HeaderValue, LOCATION},
    redirect::Policy,
    Method, StatusCode,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::Read,
    net::{IpAddr, SocketAddr, ToSocketAddrs},
    time::Duration,
};
use url::Url;

const MAX_REQUEST_BODY: usize = 1024 * 1024;
const MAX_RESPONSE_BODY: usize = 2 * 1024 * 1024;
const MAX_HEADERS: usize = 40;
const MAX_HEADER_VALUE: usize = 8 * 1024;
const MAX_REDIRECTS: usize = 5;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(4);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(12);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub ok: bool,
    pub url: String,
    pub headers: BTreeMap<String, String>,
    pub body: String,
}

/// Executes a bounded HTTP request. This function must only be called from a blocking
/// worker thread; provider JavaScript never receives a raw socket or HTTP client.
pub fn request(
    raw_url: &str,
    method: &str,
    headers: &BTreeMap<String, String>,
    body: Option<&str>,
) -> Result<HttpResponse, String> {
    if raw_url.len() > 8 * 1024 {
        return Err("La URL supera el límite de 8 KiB.".into());
    }
    if headers.len() > MAX_HEADERS {
        return Err(format!("Se permiten como máximo {MAX_HEADERS} encabezados."));
    }
    if body.is_some_and(|value| value.len() > MAX_REQUEST_BODY) {
        return Err("El cuerpo de la solicitud supera 1 MiB.".into());
    }

    let method = Method::from_bytes(method.as_bytes())
        .map_err(|_| "Método HTTP no válido.".to_owned())?;
    if method != Method::GET
        && method != Method::POST
        && method != Method::PUT
        && method != Method::PATCH
        && method != Method::DELETE
        && method != Method::HEAD
        && method != Method::OPTIONS
    {
        return Err("Método HTTP no permitido.".into());
    }

    let mut safe_headers = HeaderMap::new();
    for (name, value) in headers {
        let lower = name.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "host" | "connection" | "content-length" | "transfer-encoding"
                | "upgrade" | "proxy-authorization" | "proxy-connection"
        ) {
            return Err(format!("El encabezado '{name}' no está permitido."));
        }
        if value.len() > MAX_HEADER_VALUE || value.contains('\r') || value.contains('\n') {
            return Err(format!("Valor de encabezado no válido: '{name}'."));
        }
        let header_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| format!("Nombre de encabezado no válido: '{name}'."))?;
        let header_value = HeaderValue::from_str(value)
            .map_err(|_| format!("Valor de encabezado no válido: '{name}'."))?;
        safe_headers.insert(header_name, header_value);
    }

    let mut current_url = parse_and_validate_url(raw_url)?;
    let mut current_method = method;
    let mut current_body = body.map(str::to_owned);
    let mut current_headers = safe_headers;

    for redirect_count in 0..=MAX_REDIRECTS {
        let (host, addresses) = resolve_public_host(&current_url)?;
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .resolve_to_addrs(&host, &addresses)
            .build()
            .map_err(|e| format!("No se pudo preparar la conexión HTTP: {e}"))?;

        let mut builder = client
            .request(current_method.clone(), current_url.clone())
            .headers(current_headers.clone());
        if let Some(payload) = current_body.as_ref() {
            builder = builder.body(payload.clone());
        }

        let mut response = builder
            .send()
            .map_err(|e| format!("Falló la solicitud HTTP del proveedor: {e}"))?;

        let status = response.status();
        if is_redirect(status) {
            if redirect_count == MAX_REDIRECTS {
                return Err("La solicitud superó el máximo de redirecciones.".into());
            }
            let location = response
                .headers()
                .get(LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or_else(|| "El servidor devolvió una redirección sin Location válido.".to_owned())?;
            let next_url = current_url
                .join(location)
                .map_err(|_| "La URL de redirección no es válida.".to_owned())?;
            let next_url = parse_and_validate_url(next_url.as_str())?;

            if !same_origin(&current_url, &next_url) {
                current_headers.remove("authorization");
                current_headers.remove("cookie");
                current_headers.remove("proxy-authorization");
            }

            if status == StatusCode::SEE_OTHER
                || ((status == StatusCode::MOVED_PERMANENTLY || status == StatusCode::FOUND)
                    && current_method != Method::GET
                    && current_method != Method::HEAD)
            {
                current_method = Method::GET;
                current_body = None;
                current_headers.remove("content-type");
            }
            current_url = next_url;
            continue;
        }

        let mut bytes = Vec::new();
        response
            .by_ref()
            .take((MAX_RESPONSE_BODY + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("No se pudo leer la respuesta HTTP: {e}"))?;
        if bytes.len() > MAX_RESPONSE_BODY {
            return Err("La respuesta HTTP supera el límite de 2 MiB.".into());
        }

        let response_headers = response
            .headers()
            .iter()
            .map(|(name, value)| {
                (
                    name.as_str().to_ascii_lowercase(),
                    value.to_str().unwrap_or("").to_owned(),
                )
            })
            .collect();

        return Ok(HttpResponse {
            status: status.as_u16(),
            ok: status.is_success(),
            url: current_url.to_string(),
            headers: response_headers,
            body: String::from_utf8_lossy(&bytes).into_owned(),
        });
    }

    Err("No se pudo completar la solicitud HTTP.".into())
}

fn is_redirect(status: StatusCode) -> bool {
    matches!(
        status,
        StatusCode::MOVED_PERMANENTLY
            | StatusCode::FOUND
            | StatusCode::SEE_OTHER
            | StatusCode::TEMPORARY_REDIRECT
            | StatusCode::PERMANENT_REDIRECT
    )
}

fn same_origin(left: &Url, right: &Url) -> bool {
    left.scheme() == right.scheme()
        && left.host_str() == right.host_str()
        && left.port_or_known_default() == right.port_or_known_default()
}

fn parse_and_validate_url(raw: &str) -> Result<Url, String> {
    let mut url = Url::parse(raw).map_err(|_| "La URL del proveedor no es válida.".to_owned())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Solo se permiten URLs HTTP y HTTPS.".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("No se permiten credenciales incrustadas en la URL.".into());
    }
    let port = url.port_or_known_default().ok_or_else(|| "La URL no especifica un puerto válido.".to_owned())?;
    if port == 0 || (port < 1024 && !matches!(port, 80 | 443)) {
        return Err("El puerto de destino no está permitido.".into());
    }
    if url.host_str().is_none() {
        return Err("La URL no contiene un host válido.".into());
    }
    url.set_fragment(None);
    Ok(url)
}

fn resolve_public_host(url: &Url) -> Result<(String, Vec<SocketAddr>), String> {
    let parsed_host = url.host().ok_or_else(|| "La URL no contiene un host.".to_owned())?;
    let port = url.port_or_known_default().unwrap_or(443);

    let (host, addresses): (String, Vec<SocketAddr>) = match parsed_host {
        url::Host::Ipv4(ip) => (ip.to_string(), vec![SocketAddr::new(IpAddr::V4(ip), 0)]),
        url::Host::Ipv6(ip) => (ip.to_string(), vec![SocketAddr::new(IpAddr::V6(ip), 0)]),
        url::Host::Domain(domain) => {
            let host = domain.to_ascii_lowercase();
            let addresses = (host.as_str(), port)
                .to_socket_addrs()
                .map_err(|_| "No se pudo resolver el dominio del proveedor.".to_owned())?
                .map(|address| SocketAddr::new(address.ip(), 0))
                .collect();
            (host, addresses)
        }
    };

    if addresses.is_empty() {
        return Err("El dominio del proveedor no tiene direcciones IP.".into());
    }
    if addresses.iter().any(|address| !is_public_ip(address.ip())) {
        return Err("La solicitud fue bloqueada: el dominio resuelve a una dirección de red privada o reservada.".into());
    }

    let mut unique = addresses;
    unique.sort_unstable();
    unique.dedup();
    Ok((host, unique))
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_public_ipv4(ip),
        IpAddr::V6(ip) => {
            let segments = ip.segments();
            if let Some(mapped) = ip.to_ipv4_mapped() {
                return is_public_ipv4(mapped);
            }
            if ip.is_unspecified()
                || ip.is_loopback()
                || ip.is_multicast()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
            {
                return false;
            }
            // Reject IPv6 documentation, benchmarking, Teredo, 6to4, and NAT64 ranges.
            if segments[..6].iter().all(|segment| *segment == 0)
                || (segments[0] == 0x2001 && segments[1] <= 0x01ff)
                || (segments[0] == 0x2001 && segments[1] == 0x0db8)
                || (segments[0] == 0x2002)
                || (segments[0] == 0x0064
                    && segments[1] == 0xff9b
                    && (segments[2] == 0 || segments[2] == 1))
            {
                return false;
            }
            true
        }
    }
}

fn is_public_ipv4(ip: std::net::Ipv4Addr) -> bool {
    let [a, b, c, d] = ip.octets();
    if ip.is_unspecified()
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_multicast()
    {
        return false;
    }
    // IANA special-purpose, shared, documentation, benchmarking and reserved blocks.
    if a == 0
        || (a == 100 && (64..=127).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 192 && b == 88 && c == 99)
        || (a == 198 && (b == 18 || b == 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
        || a >= 240
    {
        return false;
    }
    let _ = (c, d);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_http_schemes_and_embedded_credentials() {
        assert!(parse_and_validate_url("file:///etc/passwd").is_err());
        assert!(parse_and_validate_url("ftp://example.com/file").is_err());
        assert!(parse_and_validate_url("https://user:pass@example.com/").is_err());
    }

    #[test]
    fn rejects_dangerous_ports() {
        assert!(parse_and_validate_url("http://example.com:22/").is_err());
        assert!(parse_and_validate_url("http://example.com:8080/").is_ok());
    }

    #[test]
    fn blocks_private_and_special_ipv4_ranges() {
        for ip in [
            "0.0.0.1", "10.0.0.1", "100.64.0.1", "127.0.0.1",
            "169.254.1.1", "172.16.0.1", "192.168.1.1", "192.0.2.1",
            "198.18.0.1", "203.0.113.1", "224.0.0.1", "240.0.0.1",
        ] {
            assert!(!is_public_ip(ip.parse().unwrap()), "accepted {ip}");
        }
    }

    #[test]
    fn permits_representative_public_ipv4_addresses() {
        for ip in ["1.1.1.1", "8.8.8.8", "93.184.216.34"] {
            assert!(is_public_ip(ip.parse().unwrap()), "rejected {ip}");
        }
    }

    #[test]
    fn blocks_private_and_special_ipv6_ranges() {
        for ip in [
            "::", "::1", "fc00::1", "fe80::1", "ff02::1",
            "2001:db8::1", "2001:2::1", "2001:0::1", "2002::1",
            "::ffff:127.0.0.1", "::8.8.8.8", "64:ff9b::127.0.0.1",
            "64:ff9b:1::808:808",
        ] {
            assert!(!is_public_ip(ip.parse().unwrap()), "accepted {ip}");
        }
    }

    #[test]
    fn permits_representative_public_ipv6_addresses() {
        for ip in ["2606:4700:4700::1111", "2001:4860:4860::8888"] {
            assert!(is_public_ip(ip.parse().unwrap()), "rejected {ip}");
        }
    }

    #[test]
    fn rejects_header_injection_and_hop_by_hop_headers() {
        let mut headers = BTreeMap::new();
        headers.insert("X-Test".into(), "safe\r\nHost: localhost".into());
        assert!(request("https://example.com/", "GET", &headers, None).is_err());

        headers.clear();
        headers.insert("Host".into(), "localhost".into());
        assert!(request("https://example.com/", "GET", &headers, None).is_err());
    }
}
