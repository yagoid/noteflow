# Los renderers arrancan con `--heap-growing-percent=30` para acotar la memoria en reposo

Fecha: 2026-11-15 · Ámbito: `electron/v8Flags.ts`, `electron/main.ts`

## Decisión

Se fija el factor de crecimiento del heap de V8 a 1,3 en todos los renderers (switch `js-flags`), el modo
«conservative» que Chrome aplica en equipos con poca memoria.

## Motivo

El heap de JS no era el problema (~15–26 MB): lo que crecía era el heap de Blink (Oilpan), ~8 MB vivos en
~190 MB reservados. V8 programa ambos juntos y en heaps pequeños deja crecer el conjunto hasta ×4 antes de
recolectar. Cada cambio de sección genera mucha basura de Blink (layout y repintado de las transiciones del
mapa de secciones y de la fila del sidebar) y, cuando por fin se recolecta, las páginas vacías van al pool de
Oilpan, que no se devuelve al sistema: la memoria en reposo queda fijada por el pico.

Medido con Electron 35.7, 48 notas reales, 60 cambios de sección seguidos (working set de todos los
procesos): pico ~500 → ~300 MB y reposo posterior ~405 → ~255 MB; a ritmo humano, reposo ~340 → ~236 MB.
El coste: GC mayores de 6 a 63 y pausa total de 67 a 222 ms, pero cada pausa de 3–9 ms, por debajo de un
fotograma. Con el factor 1,3 el GC salta más o menos una vez por cambio y el pool se queda en ~6 MB.

## Descartado

- `--optimize-for-size`: reposo ~241 MB, pero 330 scavenges y ~900 ms de pausas en la misma prueba, y cambia
  decisiones del compilador.
- `--heap-growing-percent` de 60 o 100: reposo ~267 / ~295 MB.
- Recargar el renderer mientras está oculto: pierde estado de la UI.
- Reactivar `backgroundThrottling` en la ventana principal: está desactivado a propósito porque con él el
  renderer podía caerse tras suspender el equipo o tras mucho rato oculto (comentario en `createWindow`).
- Liberar después (GC forzado, `webFrame.clearCache()`, ocultar la ventana): no devuelve el pool.
