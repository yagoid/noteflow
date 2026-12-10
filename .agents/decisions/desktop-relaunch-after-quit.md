# Un lanzamiento durante la salida relanza la app tras salir, sin soltar antes el lock

Fecha: 2026-11-14 · Ámbito: `electron/main.ts` (`relaunchAfterQuit`, `electron/relaunchArgs.ts`)

## Decisión

Cuando llega un `second-instance` mientras la app está saliendo, el proceso moribundo programa una sola vez
`app.relaunch()` con el argv limpiado (o el helper `/bin/sh` en AppImage). El single-instance lock se
mantiene hasta el final de la salida.

## Motivo

Electron retiene el lock hasta `quit`, cuando ya se han cerrado las ventanas y se están volcando ediciones;
un clic en el icono en ese intervalo perdía el lock y moría sin abrir nada. Relanzar tras salir no tiene
solape: la instancia nueva arranca cuando la vieja ya ha muerto.

## Descartado

- Soltar el lock en `before-quit` (`releaseSingleInstanceLock()`): se probó. La instancia nueva arrancaba
  mientras la vieja aún volcaba ediciones (`beforeunload` de `App.tsx`), reescribía el estado de sync
  (`cloud-sync-state.json`, el de GitHub) y `activity-log.json` (`will-quit`) y, sobre todo, retenía el lock
  del LevelDB de localStorage de `userData`: Chromium podía dejar al renderer nuevo con localStorage en
  memoria y se perdían tema y ajustes en esa sesión.
