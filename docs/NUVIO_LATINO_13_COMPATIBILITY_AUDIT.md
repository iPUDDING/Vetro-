# Auditoría de compatibilidad — Nuvio Latino 13.0.1

Repositorio: https://github.com/adrianjael/pluggin-latino
Manifiesto: rama `main`, versión `13.0.1`.

## Estructura observada

El manifiesto declara 17 proveedores en formato CommonJS, cada uno con `filename` dentro de `providers/` y el contrato `getStreams(tmdbId, mediaType, season, episode)`.

## Dependencias / APIs declaradas por el proyecto

El README del repositorio indica que sus proveedores pueden acceder mediante `require()` a:
- `cheerio-without-node-native` para analizar HTML;
- `crypto-js` para operaciones criptográficas;
- `axios` para solicitudes HTTP.

También declara disponibles `fetch` y `console` como globals.

## Consecuencia para Vetro+

La compatibilidad con este repositorio requiere, además del contrato CommonJS:
1. Puente HTTP nativo con semántica compatible con Fetch y Axios, incluyendo GET/POST, query/form body, headers, cookies, status, texto/JSON, redirecciones controladas y timeouts.
2. Un cargador CommonJS cerrado por lista permitida: únicamente módulos compatibles revisados y empaquetados con Vetro+, nunca `require` arbitrario, módulos nativos o rutas del disco.
3. Una implementación compatible con el subconjunto usado de `cheerio-without-node-native`.
4. Compatibilidad con `crypto-js`, incluyendo la versión/licencia correspondiente.
5. Aislamiento de cada proveedor, límites de memoria/tiempo/respuesta y validación de resultados.

## Licencias

El README declara GPL-3.0 para este repositorio. Vetro+ no debe copiar ni redistribuir sus scripts o componentes sin una revisión de compatibilidad y obligaciones de licencia. La compatibilidad se debe lograr mediante un runtime genérico que el usuario pueda apuntar al repositorio remoto, manteniendo los archivos de terceros separados de los binarios de Vetro+.

## Estado

Esta auditoría es una lista de requisitos observados, no declara compatibilidad implementada. El primer hito QuickJS todavía no incluye Axios, Cheerio, CryptoJS ni puente HTTP.
