use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const MAX_MANIFEST_BYTES: usize = 256 * 1024;
const MAX_PROVIDERS: usize = 64;
const MAX_TEXT_FIELD: usize = 240;

/// Public, non-executable description of a Nuvio-compatible repository.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NuvioRepositoryManifest {
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub scrapers: Vec<NuvioProviderManifest>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NuvioProviderManifest {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub supported_types: Vec<String>,
    pub filename: String,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub content_language: Vec<String>,
}

fn default_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NuvioManifestSummary {
    pub name: String,
    pub version: String,
    pub providers: Vec<NuvioProviderSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NuvioProviderSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    pub author: String,
    pub supported_types: Vec<String>,
    pub filename: String,
    pub enabled: bool,
    pub content_language: Vec<String>,
}

fn validate_text(value: &str, field: &str, max: usize) -> Result<(), String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("El campo '{field}' no puede estar vacío."));
    }
    if value.len() > max {
        return Err(format!("El campo '{field}' supera el límite permitido."));
    }
    if value.chars().any(|c| c.is_control()) {
        return Err(format!("El campo '{field}' contiene caracteres de control."));
    }
    Ok(())
}

fn validate_provider_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(format!("Identificador de proveedor no válido: '{id}'."));
    }
    Ok(())
}

/// Only repository-relative JavaScript paths are accepted. This deliberately rejects
/// URL schemes, query strings, encoded paths, Windows separators and traversal.
fn validate_provider_filename(filename: &str) -> Result<(), String> {
    validate_text(filename, "filename", 180)?;
    if filename.starts_with('/')
        || filename.contains('\\')
        || filename.contains(':')
        || filename.contains('?')
        || filename.contains('#')
        || filename.contains('%')
        || filename.split('/').any(|part| part.is_empty() || part == "." || part == "..")
        || !filename.ends_with(".js")
    {
        return Err(format!("Ruta de proveedor no segura: '{filename}'."));
    }
    Ok(())
}

pub fn validate_manifest_json(input: &str) -> Result<NuvioManifestSummary, String> {
    if input.len() > MAX_MANIFEST_BYTES {
        return Err("El manifiesto supera el tamaño máximo de 256 KiB.".into());
    }

    let manifest: NuvioRepositoryManifest = serde_json::from_str(input)
        .map_err(|e| format!("Manifiesto Nuvio inválido: {e}"))?;

    validate_text(&manifest.name, "name", MAX_TEXT_FIELD)?;
    validate_text(&manifest.version, "version", 64)?;

    if manifest.scrapers.is_empty() {
        return Err("El manifiesto no declara proveedores.".into());
    }
    if manifest.scrapers.len() > MAX_PROVIDERS {
        return Err(format!("El manifiesto supera el máximo de {MAX_PROVIDERS} proveedores."));
    }

    let mut ids = HashSet::with_capacity(manifest.scrapers.len());
    let mut providers = Vec::with_capacity(manifest.scrapers.len());

    for provider in manifest.scrapers {
        validate_provider_id(&provider.id)?;
        if !ids.insert(provider.id.to_ascii_lowercase()) {
            return Err(format!("Identificador de proveedor duplicado: '{}'.", provider.id));
        }
        validate_text(&provider.name, "provider.name", MAX_TEXT_FIELD)?;
        validate_text(&provider.version, "provider.version", 64)?;
        validate_provider_filename(&provider.filename)?;

        if provider.description.len() > 1000 || provider.author.len() > MAX_TEXT_FIELD {
            return Err(format!("Metadatos demasiado extensos para '{}'.", provider.id));
        }
        if provider.description.chars().any(char::is_control)
            || provider.author.chars().any(char::is_control)
        {
            return Err(format!("Metadatos no válidos para '{}'.", provider.id));
        }

        let mut supported_types = Vec::new();
        for media_type in provider.supported_types {
            let normalized = media_type.trim().to_ascii_lowercase();
            if !matches!(normalized.as_str(), "movie" | "tv") {
                return Err(format!(
                    "Tipo de contenido no admitido '{media_type}' en '{}'.",
                    provider.id
                ));
            }
            if !supported_types.contains(&normalized) {
                supported_types.push(normalized);
            }
        }
        if supported_types.is_empty() {
            return Err(format!("El proveedor '{}' no declara tipos compatibles.", provider.id));
        }

        if provider.content_language.len() > 16
            || provider
                .content_language
                .iter()
                .any(|lang| lang.len() > 16 || lang.chars().any(char::is_control))
        {
            return Err(format!("Idiomas no válidos para '{}'.", provider.id));
        }
        let content_language = provider
            .content_language
            .into_iter()
            .map(|lang| lang.trim().to_ascii_lowercase())
            .filter(|lang| !lang.is_empty())
            .collect();

        providers.push(NuvioProviderSummary {
            id: provider.id,
            name: provider.name,
            description: provider.description,
            version: provider.version,
            author: provider.author,
            supported_types,
            filename: provider.filename,
            enabled: provider.enabled,
            content_language,
        });
    }

    Ok(NuvioManifestSummary {
        name: manifest.name,
        version: manifest.version,
        providers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID: &str = r#"{
      "name":"Latino Providers",
      "version":"2.0.0",
      "scrapers":[{
        "id":"lamovie",
        "name":"LaMovie",
        "version":"2.0.0",
        "filename":"providers/lamovie.js",
        "supportedTypes":["movie","tv"],
        "enabled":true,
        "contentLanguage":["es"]
      }]
    }"#;

    #[test]
    fn accepts_valid_repository_manifest() {
        let parsed = validate_manifest_json(VALID).expect("manifest should be valid");
        assert_eq!(parsed.name, "Latino Providers");
        assert_eq!(parsed.providers.len(), 1);
        assert_eq!(parsed.providers[0].id, "lamovie");
        assert_eq!(parsed.providers[0].supported_types, vec!["movie", "tv"]);
    }

    #[test]
    fn rejects_path_traversal_and_absolute_paths() {
        for filename in ["../evil.js", "providers/../../evil.js", "/tmp/evil.js", "C:/evil.js"] {
            let input = VALID.replace("providers/lamovie.js", filename);
            assert!(validate_manifest_json(&input).is_err(), "accepted {filename}");
        }
    }

    #[test]
    fn rejects_duplicate_provider_ids_case_insensitively() {
        let duplicate = VALID.replace(
            "\n      }]\n    }",
            r#"
      },{
        "id":"LAMOVIE",
        "name":"Duplicate",
        "version":"1",
        "filename":"providers/other.js",
        "supportedTypes":["movie"]
      }]
    }"#,
        );
        assert!(validate_manifest_json(&duplicate).is_err());
    }

    #[test]
    fn rejects_unknown_media_types() {
        let input = VALID.replace(r#""movie","tv""#, r#""torrent""#);
        assert!(validate_manifest_json(&input).is_err());
    }

    #[test]
    fn rejects_oversized_manifests() {
        let input = " ".repeat(MAX_MANIFEST_BYTES + 1);
        assert!(validate_manifest_json(&input).is_err());
    }
}
