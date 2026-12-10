# La base del sync es un hecho del disco, compartida por la app y el CLI

Fecha: 2026-11 · Ámbito: `electron/baseStore.ts`, `electron/diskBases.ts` (y su copia generada en `cli/noteflow.js`)

## Decisión

Una sola base por fichero y por dir de notas (`sync-bases/<clave>/state.json` en el dir de ajustes del
CLI), que leen y mueven la app, cada comando del CLI y un build de desarrollo sobre el mismo dir. Las
versiones que este disco envió sin ver la respuesta se reconocen con un registro persistente (`sent`), no
con listas en memoria.

## Motivo

La base dice de qué versión del remoto desciende el fichero del disco: es de todos los procesos que
escriben ese disco. Con una base por proceso, cada uno veía como ajeno lo que el otro había subido y
fusionaba de más (bloques ⚠️ entre dos guardados del mismo equipo) o, peor, decidía borrados con una base
atrasada. Un registro en memoria se pierde al reiniciar o al morir el proceso del CLI.

## Descartado

- Bases separadas por proceso con parches para adoptar las del otro (`adoptAppBases`/`appShas`,
  `adoptAppCloudBases`/`floors`, `holdAppSyncedUploads`, `readDesktopCloudState`, `cliSyncState.ts`,
  `cloudBaseStore.ts`): cada caso nuevo pedía otro parche y seguían las carreras.
- Versiones propias en memoria (`ownVersions`/`adoptOwnVersion`, `scheduledSaves`, `unconfirmedUploads`,
  `catchUpHandouts`): no sobreviven a un reinicio ni cubren al CLI.
- Saltarse el catch-up en vivo cuando el CLI sincroniza solo (`cliSyncsBackend`): con la base compartida,
  lo que el CLI ya subió es igual a su base y no se sube dos veces, y lo que no pudo subir lo sube la app.
