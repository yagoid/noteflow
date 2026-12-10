# GitHub Sync: espejo local → repo (`mirrorToGitHub`)

`mirrorToGitHub(notesDir)`, acción manual **solo con Cloud activo** («Mirror to GitHub» en Ajustes → Sync →
GitHub, con diálogo de confirmación): deja el repo como **copia exacta** del dir de notas, sube lo que falte o
difiera, **borra del remoto** lo que ya no exista en local y reafirma el marcador v2. Existe porque con Cloud
activo GitHub no recibe borrados y el flush del pull filtra por `updated`. «Sincronizar ahora»
(`sync:pull`) queda oculto y rechazado con Cloud activo. Journal, cola de mutaciones y `needsFullReconcile`:
`.agents/context/sync/github.md`.

- **Gate en `main.ts`** (`githubSync.ts` no puede importar `cloudSync.ts`): `sync:mirror-to-github` →
  `cloud-required` si Cloud está apagado, y `cloud-initial-pull-pending` si el pull inicial de Cloud de este
  dispositivo aún no está en `'ok'` **o** quedan filas en el set de reintento del pull
  (`hasPendingPullRetries()`): el disco todavía no es el estado de la cuenta y el espejo borraría del repo lo
  no descargado. El handler no emite `notes-updated` (el disco no cambia).
- **Decisión pura** en `electron/mirrorPlan.ts` (`planMirror`): los idénticos se saltan sin ninguna request
  comparando el git blob sha calculado en local con el del tree.
- **Solo dentro de una carpeta de nota real del remoto** (anclada por `<dir>/note.md`). Una carpeta remota
  **sin ancla** se deja intacta: journalar un `deleteDir` sobre ella sería peligroso, porque si luego se apaga
  Cloud, `retrySyncJournal` la drena con `deleteRemoteDirNow`, que barre todo lo que cuelgue de `<dir>/` sin
  allowlist (un `docs/` del usuario perdería sus ficheros). Efecto aceptado: secciones huérfanas de una
  carpeta cuyo `note.md` nunca se subió no se limpian; el pull las ignora igual.
- **Si falló la lectura de cualquier fichero local, la fase de borrado se salta entera:** con la foto local
  incompleta, un `note.md` ilegible (EACCES, lock de antivirus) parecería una nota borrada. Se comunica con el
  código `'deletions-skipped-unreadable'` en `warnings` (que el renderer traduce), separado de `errors` (los
  mensajes crudos de la API). Por lo mismo el espejo empieza con un `readdirSync(notesDir)` explícito:
  `listNoteDirs` traga el fallo y devuelve `[]`, indistinguible de «el usuario borró todas las notas». Un dir
  **vacío pero legible** sí espeja (vaciar el repo es lo que se pide, y el diálogo lo avisa).
- **`toDelete` viene agrupado en entradas de journal (`MirrorDeletion`):** una carpeta de nota que ya no
  existe en local se borra como **un solo `deleteDir`** con clave `<dir>`, y el `delete` por fichero queda para
  secciones sueltas de una nota que sigue en local y para ficheros de raíz. Motivo de pérdida de datos: si el
  DELETE de `<dir>/note.md` falla y estaba journalado como `delete` de fichero, el pull no lo respeta
  (`shouldPullSkipDir` solo mira `deleteDir` y el ancla no pasa por `shouldPullSkipFile`) → la nota borrada
  resucita y Cloud la propaga a todos los dispositivos.
- **Allowlist de borrado (`isMirrorDeletable`):** solo `<dir>/*.md` dentro de una carpeta de nota, un
  `METADATA_FILENAMES` de raíz o un `.md` plano de raíz (restos de v1). **Nunca** `README.md` (lo escribe
  NoteFlow y no existe en local), nada con un segmento que empiece por `.` (`.noteflow-format`, `.github/`,
  `.gitignore`), otras extensiones de raíz (LICENSE…) ni anidamiento más profundo. La lista de metadatos se
  pasa como parámetro para no crear otro espejo de `METADATA_FILENAMES`.
- **Durabilidad:** toda subida o borrado pasa por la cola serializada y se journala con las mismas claves que
  el push y el delete normales, **persistiendo `sync-state.json` en el acto** al journalar cada borrado:
  cerrar la app a media pasada dejaría la carpeta a medio borrar y sin entrada → el siguiente pull manual
  resucitaría la nota.
- **Aquí el journal no es reintento automático:** con Cloud activo nada drena el journal de GitHub (el tick
  sale antes y `retrySyncJournal` está gateado por `initialPullStatus`). Sirve de red ante crash y de guarda
  del pull manual; la recuperación de un fallo es **volver a lanzar el espejo**, y la única señal son
  `syncError` y los `errors` devueltos. Si más tarde se apaga Cloud, un `deleteDir` journalado sí se reintenta
  vía `deleteRemoteDirNow`.
- Tras cada subida o salto se cachea el sha de los anclas y de los metadatos, y se poda con `pruneShas`. Los
  ficheros **idénticos** también dan de baja su `upsert` journalado (dejarlo colgado desarmaría para siempre la
  regla de borrado local de ese dir).
- **Al terminar sin errores** bumpea `lastSync` (al instante **previo** a leer el disco, para no exponer a la
  regla de borrado una nota escrita durante el espejo) y **consume `needsFullReconcile`**: tras un espejo
  exacto el repo sí conoce todo lo que hay en disco. Con cualquier error no toca ninguno de los dos. Guarda de
  reentrada `mirrorInFlight` y cancelación de los `pushTimers` al empezar.

