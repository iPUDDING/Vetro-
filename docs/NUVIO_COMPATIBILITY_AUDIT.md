# Auditoría de compatibilidad — Nuvio Providers Latino

Repositorio inspeccionado: https://github.com/KennethJYS/Nuvio-Providers-Latino
Manifiesto inspeccionado: rama `main`, versión declarada `2.0.0`.

## Contrato del repositorio

El manifiesto declara diez proveedores CommonJS individuales en `providers/*.js`, con `module.exports.getStreams(tmdbId, mediaType, season, episode)`. El README indica que los archivos se generan como CommonJS ES2016 para Hermes / React Native.

## APIs detectadas al inspeccionar los diez archivos publicados

- Los diez archivos usan `fetch` para consultar sitios y servicios.
- Varios usan `Response.text()`, `Response.json()`, métodos POST, cabeceras personalizadas y redirecciones.
- Se detectan usos de `URL` y `URLSearchParams`.
- Se detectan usos de `atob`; algunos incluyen fallback a `Buffer`.
- Tres archivos incluyen fallback con `XMLHttpRequest`.
- Dos archivos contienen un require externo de `crypto-js` en el bundle.
- El README declara que no usan Axios ni AbortController y que no hacen require dinámico.

## Consecuencia para Vetro+

El motor QuickJS básico del hito 1 puede ejecutar el contrato JavaScript y procesar respuestas puras, pero no puede ejecutar correctamente estos diez proveedores por sí solo. La compatibilidad práctica exige implementar y probar, como mínimo:

1. `fetch` nativo mediado por Rust, con GET/POST, headers, texto/JSON, redirects controlados, timeout y límites de bytes.
2. `URL` y `URLSearchParams` compatibles con los usos observados.
3. `atob` y `btoa`.
4. `XMLHttpRequest` como fallback compatible con los patrones del repositorio.
5. Compatibilidad con la dependencia `crypto-js` utilizada por dos bundles, respetando su licencia MIT y evitando un cargador arbitrario de módulos.
6. Manejo de respuestas HTTP y cabeceras de reproducción, separado de las cabeceras usadas durante scraping.

## Seguridad y pruebas requeridas

- Validar cada URL y cada salto de red; bloquear loopback, IP privadas, link-local, multicast y destinos no públicos para las peticiones originadas por proveedores.
- Desactivar proxies implícitos y evitar redirecciones automáticas que eludan la validación de destino.
- Limitar tamaño de respuesta, tiempo total, número de solicitudes concurrentes y cantidad de redirecciones.
- Mantener cookies y cabeceras aisladas por proveedor y por ejecución.
- Probar los diez proveedores en Windows con fixtures controlados antes de declarar compatibilidad. La disponibilidad de cada sitio externo puede cambiar y no se puede garantizar desde el motor.

## Estado

Esta auditoría describe requisitos observados, no declara compatibilidad implementada. El runtime QuickJS del hito 1 todavía no incluye estas APIs web ni el puente HTTP.
