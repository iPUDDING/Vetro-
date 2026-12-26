# Nuvio runtime — estado de implementación

Rama: \`feature/nuvio-provider-runtime\`

## Implementado

- Módulo nativo Rust \`src-tauri/src/nuvio_manifest.rs\`.
- Tipos tipados para el manifiesto de repositorio y sus proveedores.
- Límite de 256 KiB por manifiesto y máximo de 64 proveedores.
- Validación de identificadores y duplicados sin distinguir mayúsculas.
- Validación de rutas JavaScript relativas; rechaza rutas absolutas, traversal, separadores Windows, esquemas, query strings y rutas codificadas.
- Normalización y validación de tipos de contenido \`movie\` y \`tv\`.
- Resumen serializable hacia la interfaz.
- Comando Tauri \`validate_nuvio_repository_manifest\`.
- Tipos TypeScript y wrapper en \`src/lib/tauriBridge.ts\`.
- Pruebas unitarias Rust escritas para manifiesto válido, traversal, duplicados, tipos desconocidos y límite de tamaño.

## Aún no implementado

- Descarga de manifiestos y archivos JS desde repositorios remotos.
- Runtime QuickJS/Rust y ejecución de proveedores.
- Bridge HTTP, aislamiento de cookies y política SSRF.
- Instalación, actualización, activación y desinstalación persistente.
- Adaptador de resultados Nuvio a \`StreamSource\`.
- Interfaz de gestión de proveedores Nuvio.

## Validación pendiente

No se ejecutaron \`cargo test\`, \`cargo check\`, \`npm run typecheck\` ni el empaquetado Windows en este entorno. Las pruebas incluidas son código de prueba, no resultados de ejecución. Antes de activar ejecución de código externo, estos checks y una revisión de seguridad son obligatorios.


## Decisión técnica en evaluación

Se documentó ADR-001 y se seleccionó rquickjs 0.15.0 como candidato QuickJS-NG. La dependencia todavía no está añadida: primero debe compilarse y probarse en Windows MSVC, especialmente el manejo de Promises, interrupciones y límites de memoria. Ver `docs/ADR-001-nuvio-javascript-runtime.md`.

## Política de seguridad

Este primer corte solo interpreta metadatos JSON. No descarga ni ejecuta código JavaScript y no concede acceso a archivos, perfiles, almacenamiento ni APIs de Tauri a ningún proveedor.
