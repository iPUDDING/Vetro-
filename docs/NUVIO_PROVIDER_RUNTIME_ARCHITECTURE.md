# Vetro+ — Arquitectura de compatibilidad con proveedores Nuvio

Estado: propuesta técnica inicial para la rama \`feature/nuvio-provider-runtime\`.
Fecha: 2026-12-26.

## Objetivo

Añadir compatibilidad con repositorios de proveedores JavaScript que implementan el contrato Nuvio (\`getStreams(tmdbId, mediaType, season, episode)\`) sin ejecutar el código dentro del contexto de React ni concederle acceso a los datos internos de Vetro+.

La compatibilidad Nuvio será un adaptador independiente. El sistema HTTP de complementos Stremio existente seguirá funcionando sin cambios.

## Hallazgos verificados

- Vetro+ 0.3.2 usa React 19, TypeScript, Vite y Tauri 2; el backend nativo actual está en Rust.
- El backend Tauri actual no contiene un motor JavaScript de plugins.
- El runtime de Nuvio Latino está implementado en Kotlin/Android sobre QuickJS y expone puentes nativos para HTTP y análisis HTML. No es una biblioteca directamente reutilizable desde Tauri.
- El repositorio \`KennethJYS/Nuvio-Providers-Latino\` declara la versión 2.0.0 en \`manifest.json\`, enumera diez proveedores y documenta un contrato \`getStreams\`.
- El repositorio de proveedores consultado no muestra un archivo LICENSE en su árbol principal. No se debe copiar ni redistribuir su código hasta confirmar los permisos/licencia aplicables.
- Nuvio Latino declara GPL-3.0. Su runtime Android no debe copiarse a Vetro+ sin una revisión de compatibilidad de licencias y dependencias.

## Arquitectura propuesta

\`\`\`
React / AddonsView
       |
       | comandos tipados; nunca código JS arbitrario
       v
Tauri command boundary
       |
       v
NuvioProviderService (Rust)
       |
       +-- Manifest validator
       +-- Repository downloader (HTTPS, allowlist de hosts/redirecciones)
       +-- Provider registry (metadatos, hash, versión, estado)
       +-- Isolated JS runtime (un contexto nuevo por ejecución)
       +-- Network capability bridge (HTTP mediado por Rust)
       +-- Result validator / normalizer
       |
       v
StreamSource[] existente de Vetro+
\`\`\`

El motor se evaluará como runtime QuickJS nativo en Rust, separado del WebView. La implementación final debe fijar una versión concreta y reproducible del motor y pasar una revisión de dependencias/licencias antes de integrarse.

## Límites de seguridad obligatorios

1. **Aislamiento por ejecución:** contexto JS nuevo por proveedor/llamada; destruirlo al terminar, cancelar o superar el límite.
2. **Sin acceso a la aplicación:** no exponer DOM, \`window\`, \`localStorage\`, IndexedDB, perfiles, PIN, biblioteca, progreso, configuración, archivos locales, comandos Tauri ni variables de entorno.
3. **Sin módulos arbitrarios:** no permitir \`require\`, importaciones dinámicas, Node.js, \`process\`, \`child_process\`, \`fs\`, sockets crudos ni carga de binarios.
4. **Red mediada por el host:** el código JS no obtiene acceso directo a sockets. Toda petición pasa por una función nativa limitada a HTTP/HTTPS.
5. **Protección SSRF:** validar URL, DNS y cada redirección; bloquear loopback, redes privadas, link-local, multicast, direcciones reservadas y endpoints de metadatos. Rechazar cambios de esquema inseguros.
6. **Límites de recursos:** tiempo máximo por ejecución, memoria máxima del heap, pila acotada, tamaño máximo de respuesta, límite de peticiones simultáneas y límite de resultados.
7. **Cabeceras restringidas:** no permitir que un proveedor suplante cabeceras de transporte sensibles ni herede credenciales de Vetro+.
8. **Cookies aisladas:** almacén efímero por proveedor; no compartir cookies ni tokens entre proveedores o perfiles.
9. **Validación de salida:** validar cada URL devuelta, limitar cantidad y longitud de campos, normalizar calidad y descartar esquemas no admitidos.
10. **Transparencia:** mostrar origen, versión, hash, permisos de red, fecha de instalación y estado de confianza. Deshabilitar y quitar un proveedor debe revocar sus datos temporales.

El aislamiento del motor no convierte automáticamente una fuente de streaming en legítima. El usuario debe añadir proveedores y acceder únicamente a contenido para el que tenga autorización.

## Contrato de compatibilidad

Entrada:
- \`tmdbId\`: identificador TMDB como cadena.
- \`mediaType\`: \`movie\` o \`tv\`.
- \`season\` y \`episode\`: enteros positivos para episodios; nulos para películas.

Salida esperada: lista de objetos con:
- \`title\`: nombre legible de la fuente.
- \`url\`: URL HTTP/HTTPS de reproducción o página externa.
- \`quality\`: etiqueta opcional.
- \`headers\`: mapa opcional de cabeceras estrictamente filtradas.

Adaptación:
- \`tv\` se normaliza al tipo de serie usado por el proveedor.
- Los resultados se convierten a \`StreamSource\` de Vetro+.
- Ningún proveedor puede escribir directamente en el estado global de la aplicación.
- Los enlaces externos se identifican como externos y no se tratan como medios reproducibles hasta validar compatibilidad.

## Etapas de implementación

### Fase 1 — Base nativa
- Elegir y fijar el runtime QuickJS/Rust.
- Implementar el comando Tauri y el ciclo de vida del contexto.
- Implementar límites, cancelación y bridge HTTP.
- Añadir pruebas de aislamiento y SSRF.

### Fase 2 — Compatibilidad Nuvio
- Validar el manifiesto de repositorio.
- Descargar archivos solo desde el repositorio HTTPS configurado.
- Validar rutas relativas y rechazar traversal, archivos inesperados y tamaños excesivos.
- Adaptar el contrato \`getStreams\`.
- Normalizar y validar resultados.

### Fase 3 — Gestión desde la interfaz
- Añadir sección separada “Proveedores JavaScript”.
- Instalar desde URL de repositorio, mostrar metadatos y hash.
- Activar/desactivar, probar, actualizar y desinstalar.
- Mostrar permisos, errores y límites de ejecución.

### Fase 4 — Pruebas y distribución
- Fixtures JS benignos para probar fetch, timeout, memoria y salida.
- Pruebas de intentos de acceso a filesystem, entorno, Tauri y datos de perfiles.
- Pruebas de SSRF con localhost, IPv4/IPv6 privadas y redirecciones.
- Verificar build TypeScript/Vite y build Windows Tauri en CI.
- Publicar el cambio detrás de una función desactivada por defecto hasta completar las pruebas.

## Criterios de aceptación

- El sistema Stremio actual no sufre regresiones.
- Un proveedor no puede leer ni modificar el estado de Vetro+.
- Todas las peticiones de red están mediadas y sujetas a política.
- Una ejecución colgada o abusiva termina por timeout/límite de recursos.
- Los resultados inválidos o URLs peligrosas se descartan.
- El runtime, sus dependencias y cada proveedor tienen procedencia y licencia documentadas.
- La función permanece desactivada por defecto hasta superar pruebas de seguridad y empaquetado Windows.
