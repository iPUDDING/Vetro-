# ADR-001 — Motor JavaScript para proveedores Nuvio

Estado: aceptado como candidato técnico; integración pendiente.

Fecha: 2026-12-26.

## Decisión

Evaluar rquickjs 0.15.0, bindings Rust para QuickJS-NG, como motor JavaScript embebido en el backend nativo de Vetro+.

No se incorporará todavía al grafo de dependencias hasta que exista un prototipo que compile en Windows MSVC y demuestre el contrato asíncrono requerido por los proveedores.

## Motivos

- Permite ejecutar JavaScript sin introducir Node.js ni exponer el WebView de Vetro+.
- Expone límites de memoria del heap y tamaño de stack.
- Expone un interrupt handler para interrumpir ejecución de JavaScript que no cede el control.
- Ofrece API de Promises y ejecución de trabajos pendientes; los proveedores Nuvio declaran funciones asíncronas.
- Publica bindings pre-generados para Windows x86_64 MSVC, plataforma objetivo de Vetro+.

## Configuración de seguridad prevista

- Runtime y contexto nuevos para cada ejecución.
- Límite inicial de heap: 16 MiB (ajustable tras pruebas).
- Límite inicial de stack: 256 KiB.
- Interrupción por deadline de ejecución.
- No habilitar módulos dinámicos, carga de módulos nativos ni APIs de sistema.
- No usar un contexto con APIs de Node, filesystem, procesos ni sockets.
- El bridge HTTP será una capacidad nativa independiente y con validación SSRF; no se habilitará hasta contar con validación DNS/redirecciones y límites de tamaño.
- Las Promises se resolverán con un puente host controlado; no se permitirá que el proveedor mantenga tareas en segundo plano después de terminar la llamada.

## Limitaciones conocidas

Los límites del heap y stack restringen recursos del motor, pero no equivalen a un aislamiento de proceso/OS. El interrupt handler se consulta periódicamente por el motor, no necesariamente después de cada instrucción. El proceso nativo debe ejecutar el runtime fuera del hilo UI y debe tratarse como código no confiable.

El bridge de red es la frontera crítica: el motor no debe recibir sockets ni un cliente HTTP genérico. El host debe validar cada URL y redirección, resolver DNS con controles anti-rebinding, bloquear IPs privadas/reservadas y limitar métodos, cabeceras, concurrencia, tiempo y bytes.

## Criterios para aprobar la dependencia

1. cargo check y cargo test en Windows x86_64 MSVC.
2. Ejecutar fixtures JS benignos y funciones async.
3. Demostrar que un bucle infinito se interrumpe por deadline.
4. Demostrar que una asignación excesiva queda dentro del límite de heap.
5. Demostrar que el contexto no tiene process, require, window, fetch nativo, filesystem, ni APIs Tauri.
6. Probar destrucción completa del runtime y cancelación.
7. Revisar licencias del motor, bindings y dependencias transitivas.

## Fuentes técnicas

- https://docs.rs/rquickjs/0.15.0/rquickjs/struct.Runtime.html
- https://docs.rs/rquickjs/0.15.0/rquickjs/struct.Context.html
- https://docs.rs/rquickjs/0.15.0/rquickjs/struct.Promise.html
- https://github.com/DelSkayn/rquickjs

## Alternativas descartadas por ahora

- Reutilizar el runtime Kotlin/QuickJS de Nuvio: no es directamente compatible con Tauri/Rust y exige revisión de licencia/dependencias.
- Ejecutar proveedores en el WebView: comparte demasiadas capacidades con la aplicación.
- Node.js como runtime embebido: amplía innecesariamente la superficie de ataque y las dependencias de distribución.