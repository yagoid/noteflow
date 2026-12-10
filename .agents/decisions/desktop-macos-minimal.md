# macOS se distribuye sin firmar, solo arm64, y se actualiza abriendo el dmg

Fecha: 2026-06 · Ámbito: `electron/main.ts` (ramas `darwin`), `package.json` (bloque `mac`), workflow de release

## Decisión

La build de macOS es un único `.dmg` arm64 con firma ad-hoc (`CSC_IDENTITY_AUTO_DISCOVERY=false`), sin
notarizar. El auto-update descarga el dmg, lo abre en Finder y avisa con una notificación para que el
usuario arrastre la app a Applications y la relance; la app no sale sola.

## Motivo

Se añadió sin un Mac para probar: se eligió la mínima superficie de riesgo. Sin notarizar no se puede usar
Squirrel.Mac, y un reemplazo automático del `.app` no se puede probar a ciegas.

## Descartado

- Reemplazo automático del `.app` (Squirrel.Mac o copia propia): Squirrel.Mac exige notarización y un
  reemplazo propio no se puede probar a ciegas.
