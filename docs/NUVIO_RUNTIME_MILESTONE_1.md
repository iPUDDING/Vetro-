# Nuvio runtime — hito 1: motor JavaScript aislado

## Qué se incorporó

- Dependencia `rquickjs 0.15.0`, motor JavaScript embebido basado en QuickJS-NG.
- Un runtime y contexto nuevos por ejecución del proveedor.
- Contrato CommonJS inicial: `module.exports.getStreams(tmdbId, mediaType, season, episode)`.
- Compatibilidad inicial con resultados síncronos y promesas JavaScript que se resuelven sin operaciones de host.
- Límite de código de 512 KiB, heap de 16 MiB, pila de 256 KiB, interrupción por tiempo y máximo de 100 enlaces / 1 MiB de respuesta.
- Normalización de enlaces HTTP/HTTPS y validación de metadatos/cabeceras.
- No se registran APIs de Node.js, navegador, filesystem, procesos, módulos nativos, red ni Tauri en el contexto del proveedor.

## Limitaciones conocidas

Este hito **no equivale todavía a compatibilidad completa con repositorios Nuvio**. Los proveedores que necesitan `fetch`, Axios, Cheerio, módulos auxiliares o llamadas HTTP no pueden funcionar todavía. QuickJS no incluye esas APIs de plataforma por defecto; la red debe implementarse como puente nativo controlado y con validación anti-SSRF antes de habilitarla.

Tampoco se ha conectado aún el runtime con la pantalla de complementos ni con la reproducción de Vetro+. No mostrar esta capacidad como disponible al usuario final hasta completar esos pasos.

## Pruebas automatizadas

Se agregan pruebas para:
- proveedor CommonJS síncrono;
- proveedor asíncrono basado en Promise;
- exportación `getStreams` ausente;
- rechazo de enlaces que no sean HTTP/HTTPS;
- interrupción de bucle infinito;
- ausencia de globals de host (`process`, `require`, `fetch`, `window`, `Deno`).

Las pruebas deben ejecutarse en Windows CI antes de integrar este hito.
