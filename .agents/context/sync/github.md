# GitHub Sync

## GitHub Sync (`electron/githubSync.ts`)
- **Auth:** Device Flow OAuth — sin client secret; el usuario autoriza en
  `github.com/login/device`. Client ID `Ov23liut9QOJ2pJFF0KR` (público por diseño).
- **Token:** `safeStorage.encryptString()` (cifrado a nivel OS) con fallback a base64, en
  `settings.json`.
- **Modelo de rutas:** el remoto espeja el local — `<dir>/note.md`, `<dir>/<secId>.md`; los json
  de metadatos y README en la raíz. Las rutas relativas se codifican **por segmento**
  (`encodeRemotePath`). Push/delete por archivo siguen usando la **Contents API** (acepta rutas
  con `/`); el **listado** usa la **Git Trees API** (`GET /git/trees/{branch}?recursive=1`,
  `default_branch` cacheado **por repo** junto con el `id` numérico — `getRepoInfo`; antes era un
  valor global que sobrevivía a un cambio de repo hecho por el CLI).
- **Push:** `schedulePush(relPath, content, onStart?, onEnd?)` — debounce 5s **keyed por ruta
  relativa** (dos archivos de la misma nota debouncen independientes); llamado desde
  `fs:write-note` (por cada archivo escrito), `groups:set`, `folders:set`, `section-colors:set`,
  `note-order:set`. Los callbacks alimentan `pendingPushFiles` → evento `sync:push-state`.
  Cada push se apunta en el **journal** (abajo) al armar el timer y se da de baja al completar;
  un push fallido setea `syncError` y queda journaled para que `retrySyncJournal` lo reintente
  (antes se perdía hasta que el usuario reeditara). Con GitHub como backend activo cada subida de un
  fichero de nota **o de un JSON de raíz** es **condicionada** (tres vías contra su base, ver "Subida
  condicionada"): si el fichero cambió en GitHub desde la versión de la que desciende el disco, **no** se
  sube — no es un error (sin `syncError`, sin bump de `lastSync`): el op queda `stale` y se pide un pull.
  **Push durable por lotes:** `pushPathsNow(notesDir, relPaths)` sube un set de archivos **ya**
  (awaited, sin debounce, leyendo de disco) y **NO bumpea `lastSync`**. Lo usan `notes:write-imported` y
  las tools del chat: lo importado llega a GitHub cuanto antes (la regla de borrado del pull ya no puede
  borrar una carpeta sin base, pero hasta la etapa 1 la de `updated <= lastSync` sí podía, y por eso nació
  esto). No-op si el gate de push está cerrado (`initialPullStatus!=='ok'`) — ahí
  `flushPendingLocalChanges` las sube tras el primer pull.
- **⚠️ INVARIANTE — un PUT solo ocurre si el contenido DIFIERE del remoto.** La Contents API
  **commitea un PUT idéntico igualmente** (un commit cuyo tree es el del padre), así que reenviar un
  fichero sin cambios ensucia el historial sin cambiar nada: el repo del usuario llegó a tener un
  **23,8 % de commits vacíos** (ráfagas de 170+ sobre 309 ficheros). Dos guardas, ninguna con
  requests extra:
  1. **`upsertRemoteFileNow`:** el GET que ya hace para obtener el `sha` (token de concurrencia que
     la Contents API exige) devuelve **el git blob sha** del fichero → si coincide con
     `gitBlobSha(content)` **no hay PUT** y la función retorna OK. Los llamantes que cuentan
     `pushed++` y limpian el journal **siguen siendo correctos**: el remoto ya tiene exactamente ese
     contenido, la intención está satisfecha. Defensivo: si la respuesta no trae un `sha` string (un
     directorio responde con un array) no se salta nada. El reintento por conflicto (`_retrying`)
     reentra por la misma función y hereda la guarda.
  2. **Catch-up del pull** (`flushPendingLocalChanges`): ver abajo.
- **Pull:** `pullNotes(notesDir)` — agrupa los blobs del árbol por carpeta de nota y decide por fichero
  contra las bases del almacén compartido (`SyncState.shas` es la vista de la app de ese almacén). Un solo
  pull a la vez; cada 25 carpetas cede el turno. Por carpeta: (1) **camino de conflicto** (solo con GitHub
  como backend activo, `conflictsAllowed`) cuando algún blob listado no es su base (o una base desapareció
  del tree) o hay un op `stale` bajo la carpeta: `planGithubDirConflict` → **fast-forward** (solo cambió
  GitHub: la carpeta remota se aplica, diga lo que diga `updated:`; salvo que deje de listar una sección
  viva con prueba de edición, `dropsLiveSection`, que la manda a la fusión) o **fusión**
  (`resolveRemoteDirConflict` → `mergeGithubConflictDir`, ver "Subida condicionada" abajo); (2) **caché**:
  ancla y secciones iguales a su base → se salta sin ninguna petición; (3) sin base del ancla, la regla
  histórica: el `updated:` de `note.md` decide la carpeta entera (remoto más nuevo → se escribe entera y
  se borran las secciones locales que GitHub no tiene; misma versión → solo las secciones cambiadas que
  el ancla local lista y siguen en su base). Todo lo que escribe va bajo el lock de la nota y con las bases
  releídas (I3/I4): si la carpeta cambió aquí durante las descargas, otro proceso movió una base desde el
  listado o el almacén no se pudo leer (`basesFresh`), no escribe nada y queda para el siguiente pull
  (`incomplete`). Una versión del listado que es la que acaba de reemplazar un PUT propio (`replacedShas`,
  60 s: las lecturas de GitHub pueden ir unos segundos por detrás) también se aplaza, y una versión que este
  disco envió sin ver la respuesta se adopta (`sent`). `updatedFiles` lleva paths de DIRECTORIOS. **No hay
  cursor:** cada pull lista el árbol completo (`git/trees?recursive=1`). Si un GET falla (`getRemoteFile`
  se traga el error y devuelve `null`; también si no logra los bytes de un fichero de más de 1 MB, ver
  "Ficheros de más de 1 MB") o el tree viene truncado, el pull no añade nada a `errors` pero devuelve
  `incomplete: true` (no se muestra; solo frena la caducidad de notas temporales, ver `patterns.md`).
  **Borrado local de una nota ausente de GitHub:** solo con `shouldRunDeletionRule` (abajo) y solo si
  **todos** los ficheros de la carpeta siguen exactamente en su base (`localDirIsAtBase`: GitHub los conocía
  y se borraron allí), con las bases frescas, GitHub confirmando por la Contents API que el `note.md` no está
  (un listado puede ir por detrás) y bajo el lock de la nota. Si algo de la carpeta es solo de aquí (sin base
  o distinto de ella), o las bases vienen del `.bak` (`restored`), la carpeta **vuelve a subir entera**
  (`restoreRemoteDir`: una edición gana al borrado). Una carpeta de la que GitHub aún tiene algún fichero
  sin su `note.md` (un borrado a medias de otro dispositivo, o lo que quedó de uno que cruzó una edición)
  no se toca hasta que lo que queda lleva 60 s igual; entonces se suben los ficheros que GitHub no tiene.
  Una carpeta que `noteflow delete` de este equipo está borrando (`cliPendingDirDeletes`) no se vuelve a
  bajar mientras GitHub siga en esas versiones.
  **Repo existente VACÍO (sin commits):** la Git Trees API responde **409 "Git Repository is
  empty."**; `fetchRemoteTree` (único listado: pull, espejo, `deleteRemoteDirNow`, migración v2) lo
  trata como listado **vacío y completo** — `isGitHubEmptyRepoError(status, message)` en
  `syncState.ts` (puro y testeado; exige status 409/404 **y** el mensaje de repo vacío, cualquier otro
  error sigue propagándose). El pull inicial termina OK (`initialPullStatus: 'ok'`, sin `syncError`) y
  el catch-up sube las notas locales; antes quedaba `failed` con el error visible hasta un "Sync now"
  manual. Sin riesgo para la regla de borrado: sin marcador v2 el remoto no es v2. `githubRequest`
  rechaza con `GitHubApiError` (mensaje de GitHub + `status` HTTP) para poder distinguirlo.
  **Secciones que llegan después de su ancla (arreglado):** el push sube `note.md` y las secciones
  en commits **separados** (cola serializada, debounce por fichero). Un pull entre medias aplicaba el
  ancla nueva con las secciones viejas y cacheaba el sha del ancla; como la caché solo miraba el ancla
  (y, sin caché, `remoto <= local` también salta), la carpeta se saltaba para siempre y las secciones
  nuevas no se bajaban nunca (reproducido con un GitHub simulado). Ahora la caché guarda también el
  sha de cada **sección** y `planSectionRefresh` (`syncState.ts`, puro y testeado) separa las
  secciones del tree no reconciliadas: si el fichero local ya es ese blob (`gitBlobSha`) se cachea
  sin request (cubre los pushes propios y las cachés de builds anteriores — la primera pasada tras
  actualizar solo lee disco); las demás pasan a "cambiadas". Con secciones cambiadas se hace el GET
  del ancla: **misma versión** (`updated` igual) → se bajan solo esas secciones (regla de secciones
  sueltas de Cloud); **local estrictamente más nuevo** → se respeta y **no** se cachea (cuando aterrice
  el push propio vuelven a ser la misma versión y se bajan las secciones que este dispositivo no
  tocó); timestamps ilegibles → salto histórico, cacheado. Se ignoran las secciones con `upsert` o
  `delete` pendiente en el journal, y las que el **ancla local no lista** (`listAnchorSectionFiles`
  de `cloudSyncLogic.ts`: p. ej. dos dispositivos que migraron la misma nota v1→v2 tienen el mismo
  `updated` pero ids de sección aleatorios distintos — se bajarían como huérfanas).
  ⚠️ **Nunca con GitHub como espejo obsoleto:** con **Cloud habilitado** (leído fail-closed con
  `isCloudSyncEnabledFailClosed()`, como la regla de borrado) o con **`needsFullReconcile`**
  pendiente, no hay refresco de secciones (ni GET del ancla por ellas, ni se cachean las
  "cambiadas"; solo se adoptan las idénticas) — `shouldRefreshSections`, puro en `syncState.ts`. En
  ese estado el repo puede tener "ancla t2 + sección X vieja" mientras Cloud ya trajo X' con el mismo
  t2 (el catch-up subió el ancla pero no la sección); refrescar escribiría X encima de X' y el
  catch-up, que compara con el tree ya leído, descartaría la subida de X': X' perdida. Se decide
  antes del bucle y se re-comprueba justo antes de escribir. Una carpeta con ancla cacheada que ya **no existe en local** se
  sigue saltando (nunca se resucita desde aquí). En el estado estable no hay GETs nuevos.
  ⚠️ Caso límite no cubierto: si el ancla nueva lista una sección que aún no está en el tree, el
  pull intermedio no la crea (sí llega luego por lo anterior); si en ese hueco el usuario edita la
  nota, el editor puede recrearla vacía y subirla (Cloud lo evita bajando las secciones listadas).
  El **journal** (abajo) además guarda al pull de los agujeros de datos: se salta dirs remotos con `deleteDir` pendiente y ficheros con `delete` pendiente (no resucitar borrados que
  aún no aterrizaron), y la regla de borrado local se salta cualquier dir con `upsert` pendiente
  (su push no aterrizó; borrarlo sería pérdida de datos — el upsert se apunta al **armar** el timer,
  así que también cubre la ventana de debounce de 5 s).
- **⚠️ Con Cloud habilitado, GitHub NO borra nada en local (espejo de solo-escritura).** La regla de
  borrado del pull asume que `lastSync` significa "el remoto conocía TODO lo que había en disco en
  ese instante", y esa premisa se rompe en cuanto GitHub queda **pausado por NoteFlow Cloud**: no
  recibe pushes y su `lastSync` deja de describir lo que el repo contiene, así que las notas que
  llegan por Cloud están ausentes del repo **y** con `updated <= lastSync` → la regla las borraba
  (bug de pérdida de datos real: un usuario perdió 42 notas al pulsar Sincronizar en Settings → Sync
  → GitHub). La decisión vive en `shouldRunDeletionRule(lastSyncTime, needsFullReconcile,
  cloudEnabled, remoteIsV2, treeTruncated)` (`syncState.ts`, puro y testeado): solo se borra con
  `lastSync` válido (no nulo ni NaN), remoto v2, **Cloud deshabilitado**, sin reconcile pendiente y
  con el **listado del tree completo** — si GitHub lo trunca (`truncated: true`, repos enormes), una
  carpeta ausente del listado puede seguir existiendo en remoto, así que ese pull no borra nada en
  local (además marca el resultado `incomplete`, ver arriba). `pullNotes` lee
  `cloudEnabled` de `settings.json` **plano y fail-closed** (`isCloudSyncEnabledFailClosed()`: si el
  fichero no se puede leer o parsear responde "Cloud activo" ⇒ no borrar; solo la ausencia de sección
  `cloudSync` — el usuario solo-GitHub — responde false), y lo más tarde posible dentro del pull.
  No usa `readSettings()` porque ese degrada cualquier fallo a `{}` = fail-**open** en un guard
  antipérdida. Importar `cloudSync.ts` sería un ciclo: ahora es él quien importa `githubSync.ts`.
- **`needsFullReconcile` (flag one-shot en `settings.githubSync`, ausente = false):** gobierna el
  **catch-up completo de subida**. Lo pone `markNeedsFullReconcile()` (setter en `githubSync.ts`:
  escribe la variable en memoria **y** `settings.json` a la vez, porque cada push hace
  `settings.githubSync = syncSettings` y machacaría un write externo; no-op sin repo conectado), y lo
  llaman **`enableCloudSync()` Y `disableCloudSync()`** — marcar también a la **salida** es lo que
  protege a) a los usuarios que ya tenían Cloud activo de builds anteriores (nunca recibieron el flag
  al entrar y no hay backfill en el arranque) y b) a las notas que Cloud trajo de otro dispositivo con
  un `updated` viejo, que el flush normal nunca sube. Cerrar sesión (y el apagado por suscripción
  caducada) pasa por `disableCloudSync()`, así que también marca. El **primer pull que termine OK** lo consume y corre `flushPendingLocalChanges`
  con `previousLastSync = undefined`, que re-encola todas las carpetas de nota **cuyo `updated` sea
  parseable** (las que no lo sea se saltan, igual que en el flush normal) — y dentro de cada una,
  solo los ficheros que **difieran** del remoto (filtro por blob sha, abajo: es justo el caso que
  producía las ráfagas de 170+ commits vacíos). Solo se limpia en el camino
  de éxito, nunca en el `catch`. Mientras Cloud siga habilitado, los pulls posteriores corren el flush
  **normal** (desde `previousLastSync`): mantiene el repo razonablemente fresco sin re-subir el corpus
  entero, pero ⚠️ **filtra por el `updated` del `note.md`, no por el momento de llegada**, así que una
  nota que Cloud traiga con `updated` anterior a `previousLastSync` NO se sube — de ahí que el flag se
  vuelva a poner al apagar Cloud, que es cuando el borrado se rehabilita.
  ⚠️ Al tocar cualquier `syncSettings = { ...s, … }` usar como base `syncSettings ?? s` (patrón de
  `persistMigratedAt`): las closures del push debounced viven minutos (debounce + cola de mutaciones
  serializada) y escribir sobre el snapshot viejo borraría un `needsFullReconcile` puesto entretanto,
  re-armando la regla de borrado.
- **Espejo local → repo (`mirrorToGitHub(notesDir)`), acción manual solo-Cloud:** deja el repo como
  **copia exacta** del dir de notas — sube lo que falte o difiera, **borra del remoto** lo que ya no
  exista en local y reafirma el marcador v2. Botón "Mirror to GitHub"/"Espejar en GitHub" en
  Settings → Sync → GitHub, **junto a "Desconectar" y solo si Cloud está
  habilitado** (con diálogo de confirmación: el repo se sobrescribe y se borran ficheros de él).
  Existe porque con Cloud activo GitHub es un espejo de **solo escritura**: no recibe borrados y el
  flush del pull filtra por el `updated` del `note.md`, así que una nota que Cloud trajo de otro
  dispositivo con `updated` viejo nunca sube. "Sincronizar ahora" (`sync:pull`) queda oculto y rechazado con Cloud activo.
  - **Gate de Cloud en `main.ts`** (`sync:mirror-to-github` → `{ok:false, error:'cloud-required'}`
    si Cloud está apagado, y `{ok:false, error:'cloud-initial-pull-pending'}` si el pull inicial de
    Cloud de este dispositivo aún no está en `'ok'` **o** quedan filas en el set de reintento del
    pull (`hasPendingPullRetries()`): en un dispositivo recién activado, o con carpetas que no se
    pudieron aplicar, el disco todavía no es el estado de la cuenta y el espejo borraría del repo
    todo lo no descargado): `githubSync.ts` no puede importar `cloudSync.ts` (ciclo). El handler no
    emite `notes-updated` (el disco no cambia), solo `sync:status-changed`.
  - **Decisión pura y testeada en `electron/mirrorPlan.ts`** (sin imports de Electron, patrón
    `syncState.ts`): `planMirror(localFiles, remoteBlobs, metadataFilenames)` → `{toUpload, toDelete,
    unchanged}`. Los idénticos se saltan **sin ninguna request** comparando el **git blob sha
    calculado en local** (`gitBlobSha` = `sha1("blob <bytes>\0<content>")`) con el sha del tree.
  - ⚠️ **Dos condiciones más para borrar, ambas antipérdida:**
    1. **Solo se toca lo que hay dentro de una carpeta de nota REAL del remoto**, es decir anclada
       por `<dir>/note.md` (misma regla que `groupRemoteNoteDirs`). Una carpeta remota **sin ancla**
       se deja **intacta por completo** (ni `deleteDir` ni `delete` por fichero): no es una nota para
       ninguna parte de la app y el pull ni la mira, así que dejarla no resucita nada, mientras que
       journalar un `deleteDir` sobre ella sería peligroso — si luego se apaga Cloud,
       `retrySyncJournal` la drena con `deleteRemoteDirNow`, que barre **todo** lo que cuelgue de
       `<dir>/` sin allowlist (un `docs/` del usuario perdería `<dir>/docs/logo.png` y sus subcarpetas).
       *Efecto colateral aceptado:* secciones huérfanas de una carpeta cuyo `note.md` nunca se subió
       no se limpian; el pull las ignora igual.
    2. **Si falló la lectura de CUALQUIER fichero local, la fase de borrado se salta entera.** Con
       la foto local incompleta, "no existe en local" no significa nada: un `note.md` ilegible
       (EACCES, lock de antivirus) parecería una nota borrada y se llevaría su carpeta del repo. El
       resultado lo comunica con un **código** en `warnings` (`'deletions-skipped-unreadable'`) que
       el renderer traduce, separado de `errors` — ahí van los mensajes crudos de la API de GitHub,
       que no son copy nuestro.
       En la misma línea, el espejo empieza con un `readdirSync(notesDir)` explícito: `listNoteDirs`
       traga el fallo y devuelve `[]` (tolerancia intencionada que usan otros sitios), lo que aquí
       sería indistinguible de "el usuario borró todas las notas" — vaciaría el repo **y** el run
       parecería limpio. Un dir **vacío pero legible** sí espeja (vaciar el repo es justo lo que se
       pide, y el diálogo lo avisa).
  - ⚠️ **`toDelete` viene AGRUPADO en entradas de journal (`MirrorDeletion`)**, no como lista plana:
    una carpeta de nota que ya no existe en local se borra como **un solo `deleteDir` con clave
    `<dir>`** (como `scheduleDeleteDir`), y el `delete` por fichero queda solo para secciones sueltas
    de una nota que SÍ sigue en local y para ficheros de raíz. Es una **cuestión de pérdida de
    datos**, no de estética: si el DELETE de `<dir>/note.md` falla y estaba journalado como `delete`
    de fichero, el pull **no lo respeta** — `shouldPullSkipDir` solo mira `deleteDir`, y el ancla se
    reescribe sin pasar por `shouldPullSkipFile` (esa guarda solo cubre las secciones) → la nota
    borrada resucita en disco y Cloud la propaga a todos los dispositivos.
  - ⚠️ **Allowlist de borrado (`isMirrorDeletable`) — lo crítico:** solo se borra (a) `<dir>/*.md`
    dentro de una carpeta de nota, (b) un `METADATA_FILENAMES` de raíz, (c) un `.md` plano de raíz
    (restos de v1). **Nunca** `README.md` (lo escribe NoteFlow y no existe en local), nunca nada con
    un segmento que empiece por `.` (marcador `.noteflow-format`, `.github/`, `.gitignore`), nunca
    otras extensiones de raíz (LICENSE…) ni anidamiento más profundo. La lista de metadatos se
    **pasa como parámetro** para no crear un 5º espejo de `METADATA_FILENAMES`.
  - **Durabilidad:** toda subida/borrado pasa por `upsertRemoteFile`/`removeRemoteFile` (la cola
    serializada) y se journala con las mismas claves que el push/delete normales, **persistiendo
    `sync-state.json` en el acto** al journalar cada borrado (como `scheduleDelete`/
    `scheduleDeleteDir`): si se persistiera solo al final, cerrar la app a media pasada dejaría la
    carpeta a medio borrar en el repo y **sin** entrada en el journal → el siguiente pull manual
    resucitaría la nota desde el `note.md` que quedó. ⚠️ **Pero aquí el
    journal NO significa reintento automático:** el espejo solo corre con Cloud activo, y en ese
    estado **nada drena el journal de GitHub** (el tick del autosync sale antes — `main.ts` — y
    `retrySyncJournal` está gateado por `initialPullStatus === 'ok'`). El journal sirve de red ante
    crash y de **guarda del pull manual** (un `deleteDir` pendiente impide que "Sincronizar ahora"
    resucite la nota); la recuperación real de un fallo es **volver a lanzar el espejo**, y la única
    señal son `syncError` y los `errors` que devuelve la acción. Si más tarde se apaga Cloud, un
    `deleteDir` journalado sí se reintenta vía `deleteRemoteDirNow`, que barre **todos** los blobs
    bajo la carpeta (igual que borrar una nota normalmente).
    Tras cada subida/skip se cachea el sha de los anclas `<dir>/note.md` y de los metadatos, y se
    poda con `pruneShas` a lo que queda en el remoto. Los ficheros que resultan **idénticos** también
    dan de baja su `upsert` journalado (un timer de push cancelado al empezar): dejarlo colgado
    desarmaría para siempre la regla de borrado local de ese dir (`shouldDeletionRuleSkipDir`).
  - **Al terminar SIN errores** bumpea `lastSync` (al instante **previo** a leer el disco, para no
    exponer a la regla de borrado una nota escrita durante el espejo) y **consume
    `needsFullReconcile`**: tras un espejo exacto el repo sí conoce todo lo que hay en disco. Con
    cualquier error no toca ninguno de los dos. Guarda de reentrada `mirrorInFlight` (doble clic) y
    cancelación de los `pushTimers` al empezar (como `pushAllNotes`).
- **Metadata:** `METADATA_FILENAMES` = groups.json, **folders.json**, section-colors.json,
  **note-order.json**, templates.json, snippets.json, ui-settings.json (los dos en negrita se pusheaban
  pero NO se pulleaban — bug arreglado con el cambio de formato). `templates.json` (plantillas),
  `snippets.json` (fragmentos del toolbar) y `ui-settings.json` (apariencia + ajustes del editor + el
  interruptor de tareas con agentes, ver `architecture.md`) siguen el mismo patrón simple que note-order: push debounced + pull. ⚠️ La lista
  tiene espejos en `CLOUD_METADATA_FILENAMES` (`cloudSyncLogic.ts`; si el JSON es un array de objetos
  con `id`, valorar también `CLOUD_MERGEABLE_METADATA`), en `RESERVED_ROOT_NAMES` (`main.ts`) y en el
  CLI (`cli/noteflow.js`: `CLOUD_METADATA_FILES` — un test de interop lo compara con el de escritorio —
  y `CLOUD_MERGEABLE_METADATA`; su `METADATA_FILES` de GitHub es más corto: no lleva templates ni
  snippets) — mantenerlas en sync al añadir un JSON raíz.
  **Clientes antiguos:** un desktop/CLI anterior que reciba de Cloud un JSON raíz que no conoce lo salta
  como `unsafe remote path skipped` (error de ese pull, no se reintenta); por GitHub lo ignora (ni lo
  pullea ni lo borra en el espejo).
  **Pull de metadatos (`planGithubMetadataPull`, puro en `electron/githubMetadata.ts`, testeado en
  `tests/electron/githubMetadata.test.ts` + e2e en `githubConditionalSync.test.ts` y
  `tests/sync/metadataSync.test.ts`).** El pull solo hace GET de un json cuyo sha del tree difiere de su
  base — o, con el sha igual, si el fichero **falta en local** (la app nunca los borra: se restaura desde
  el remoto). Con el sha igual a la base y el fichero local distinto de ella (lo cambió otro proceso: el
  CLI sin red, un editor) y sin subida en camino, lo **sube** encima de esa base. Si no, decide según la
  base (la del almacén compartido, ver "Metadatos de raíz con base"):
  - **Con base:** solo cambió GitHub → gana el remoto; cambiaron los dos → **fusión a tres vías**
    (`mergeMetadata`) con el texto de la base (del almacén o pedido por sha) y el resultado se sube; sin
    texto de base, unión de las dos con **lo local ganando** en los choques (es lo que aún no se subió) y la
    versión de GitHub guardada aparte. Desde la etapa 4 la subida es condicionada a esa base, así que el
    residual de antes (una edición dentro del debounce que pisaba sin fusionar una versión remota bajada
    entretanto) ya no existe: se rechaza y el pull la fusiona.
  - **Sin base** — este dispositivo nunca reconcilió ese fichero con este repo: **primer connect**
    (`initiateDeviceFlow` → `pullNotes`, también a un repo que ya usó otro dispositivo), tras
    `disconnectGitHub` + reconectar, el estado perdido, o un json que reaparece en el remoto. Antes ganaba
    el remoto y se perdían **en silencio** los grupos/carpetas/plantillas locales. Ahora sigue **la regla
    del primer pull de Cloud reutilizando su mismo `planMetadataPull`** (`firstPull: true`): copia de lo
    local que se vaya a sobrescribir en `userData/github-metadata-backups/<ISO con ':'→'-'>/` (fuera del
    dir de notas; si la copia falla, **no se sobrescribe** ni se cachea: el siguiente pull lo reintenta),
    los `CLOUD_MERGEABLE_METADATA` (groups, folders, templates, snippets) reciben la **unión por `id`
    prefiriendo el remoto**, y los que no son arrays con `id` (`ui-settings.json`, `section-colors.json`,
    `note-order.json`) toman el remoto (con copia). Si lo que queda en disco **difiere del remoto**, el
    pull lo **sube** (`schedulePushUnguarded`, journalado). Se cachea el sha remoto como base igualmente.
  - Cuando lo local gana un choque sin texto de base, o se pierde un reordenado del remoto, la versión de
    GitHub se guarda en los backups como `<fichero>.remote.json`. Se loguean solo recuentos. Aplica también
    con Cloud activo (el pull inicial del connect de GitHub): unir es estrictamente mejor que sobrescribir.
  ⚠️ Lo que queda: este pull de metadatos de la app escribe sin el lock del fichero y sin escritura atómica
  (los comandos del CLI y los pulls de Cloud sí los usan).
- **Autosync** (`startAutoSync` en `main.ts`; decisiones puras en `electron/githubAutoPull.ts`,
  testeadas en `tests/electron/githubAutoPull.test.ts`; E/S en `githubSync.autoPullNotes`). Mientras
  esté conectado (y Cloud apagado), cada tick: primero drena el journal (`retrySyncJournal`); si quedan
  mutaciones en vuelo, se salta el pull; si no, `autoPullNotes`. El **sync manual**
  (`githubManualPull`: "Sync now" de Settings y el botón de la titlebar) drena y luego hace el pull
  completo (`pullNotes`), sin posponerse por mutaciones en vuelo ni pasar por el atajo del HEAD.
  - **Cadencia adaptativa:** temporizador encadenado (`setTimeout` que se reprograma al acabar cada
    tick, nunca dos ticks a la vez): **15 s** si alguna ventana de NoteFlow tiene el foco
    (`BrowserWindow.getFocusedWindow()`), **5 min** si no (minimizada, bandeja, otra app). Al **ganar el
    foco** (`app.on('browser-window-focus')`) se lanza un tick inmediato, salvo que haya uno en curso o
    el último empezara hace < 5 s (`shouldRunFocusTick`: no en cada alt-tab). `stopAutoSync` sube una
    generación para que un tick que sobreviva a un stop/start no reprograme un segundo bucle.
  - **Comprobación barata del HEAD:** antes del árbol, `GET /repos/{o}/{r}/git/ref/heads/{branch}`
    (`fetchRemoteHead`, sobre `githubRequestWithMeta`, la variante de `githubRequest` que acepta
    cabeceras y devuelve status + ETag) con `If-None-Match: <ETag guardado>`. **304** (no consume rate
    limit) o **200 con el mismo commit** ⇒ no se pide el árbol ni se emite nada (`unchanged`); otro
    commit, sin sha o error (red, 404 rama, 409 repo vacío) ⇒ pull normal, que gestiona cada caso como
    siempre. Si ya hay otro pull en curso (manual, de conflicto, de la elección de origen) el tick se
    retira (`busy`).
  - **Pull completo igualmente** (`planAutoPull` → `full`) si no hay HEAD confirmado (primer tick tras
    arrancar: el estado vive **solo en memoria**), si es de otra conexión (clave
    `owner/repo#rama`, repo sin mayúsculas), si `needsFullReconcile` o el pull inicial no está `ok`, y
    si el último pull completo confirmado tiene **≥ 5 min** (`GITHUB_FULL_PULL_MAX_AGE_MS`, la cadencia
    de antes): así lo que el pull hace además de bajar cambios remotos (limpiar `syncError`, caducar
    notas temporales, catch-up, ops `stale` sin pull de conflicto) nunca espera más que antes. En un
    pull completo el HEAD se lee igual primero (sin ETag), para poder confirmarlo después.
  - **Invariante de "visto":** se guarda el commit + ETag **leídos antes del pull** y solo se confirman
    si ese pull terminó **completo** (`headToConfirm`: sin `errors` ni `incomplete` — árbol truncado,
    puerta de origen, GET transitorio fallido). Un pull fallido o incompleto deja el HEAD sin confirmar
    (el siguiente tick vuelve a hacer pull completo); un tick saltado por mutaciones en vuelo no toca
    nada (el siguiente tick lo reintenta). Un commit que llegue durante el pull es posterior al leído ⇒
    el siguiente tick lo ve. **Nunca** se confirma el commit de un push propio (podría tapar un commit
    ajeno intermedio): tras un push el siguiente tick pide el árbol una vez. `invalidateSeenHead` lo
    olvida (y una época descarta lo que confirmaría un pull que estaba en curso) en `disconnectGitHub`,
    `resetStateStrict` (reseteo del journal/caché de shas: adopción de origen, estado de otro repo) y
    `markNeedsFullReconcile`; cambiar de repo o rama no necesita llamada (cambia la clave).
- **Delete:** `scheduleDelete(relPath)` (sección suelta) y `scheduleDeleteDir(dir)` (lista el
  árbol y borra cada blob bajo `<dir>/` — si el listado viene **truncado** (`truncated: true`, repos
  enormes) `deleteRemoteDirNow` **lanza antes de borrar nada** (`planRemoteDirDelete`, puro): con
  ficheros de la carpeta fuera del listado se borraría a medias y se daría el journal por completado;
  así el `deleteDir` sigue en el journal y la nota queda entera en remoto; usado por borrar nota y
  notas expiradas — estas últimas
  solo justo tras un pull limpio del backend activo, ver `patterns.md` § "Motor de alarmas y notas
  temporales", porque el borrado es incondicional). Ambos se
  journalan antes de ejecutarse y en fallo setean `syncError` y QUEDAN en el journal para retry
  (sin tope de intentos: un borrado remoto perdido = nota que resucita en el siguiente pull). Con
  GitHub activo ambos son **condicionados** (ver "Subida condicionada"): una sección que
  cambió en GitHub no se borra (op `delete` `stale`), y un `deleteDir` sobre una nota cambiada allí no
  borra **nada** — gana la edición remota y la nota vuelve en el siguiente pull.
- **Journal + bases (`electron/syncState.ts` + `userData/sync-state.json` + el almacén compartido):**
  estado LOCAL de durabilidad (deliberadamente fuera del dir de notas — no debe sincronizarse; se limpia en
  `disconnectGitHub()` y cuando el dir cambia de origen (`adoptGithubOrigin`, ver "Origen del dir de
  notas"); escritura atómica con `.bak` (`syncStateFile.ts`); corrupto/ausente degrada a estado vacío,
  nunca bloquea el sync). Dos mapas y un flag:
  - **`ops` (journal de mutaciones remotas pendientes):** cada push debounced se apunta como
    `upsert` **al armar el timer** (sobrevive a cerrar la app durante el debounce) — keyed por
    relPath; `scheduleDelete`/`scheduleDeleteDir` como `delete`/`deleteDir` (este último descarta
    los ops de fichero bajo el dir). Baja al completar con éxito; en fallo queda (`attempts++`).
    `retrySyncJournal(notesDir)` lo drena: upserts releen el contenido ACTUAL de disco (si el
    fichero local ya no existe, se descarta la entrada — el borrado lo cubre su propia entrada),
    deletes se re-ejecutan; **no bumpea `lastSync`** (mismo motivo que `pushPathsNow`). Lo llama
    `main.ts` en cada tick del autosync y en el sync manual ANTES de `pullNotes`, y tras el pull
    inicial OK; gated por `initialPullStatus === 'ok'`. Se **salta los ops `stale`** (subida/borrado ya
    retenidos por la comprobación de tres vías — los resuelve el pull) y los que ya no son el op del
    snapshot (completados o sustituidos mientras drenaba). Un dir con upsert pendiente que **también**
    cambió en GitHub lo resuelve el camino de conflicto del pull (fusión). Si solo cambió el remoto (lo
    local sigue en su base) el pull lo aplica por **avance rápido** (fast-forward) **diga lo que diga
    `updated:`**. La regla de `updated` (LWW por carpeta) solo rige cuando la base es desconocida.
    Un estado leído del `.bak` no aporta borrados pendientes (`journalDropDeletes`). Flags del op en
    GitHub: `stale` (upserts **y** deletes de sección), `conflictCopied` (dedupe de copias) y `recovered`
    (la sección en claro de una nota cifrada ya guardada como copia sin cifrar); `force` es solo de Cloud.
  - **`shas`** = la vista de la app de las **bases** del almacén compartido (`baseView()` → `BaseView`, ver
    "Modelo del sync"): relPath del ancla, de cada sección o de un metadato → blob-sha de la versión de la
    que desciende el disco. Se relee del almacén cuando otro proceso lo movió (`getState`/`lockedState`) y
    se guarda en él con cada cambio (`saveBases`); `sync-state.json` lleva solo una copia (`sharedBases:
    true`) para una app anterior. Se mueve tras cada decisión del pull que deja el disco en esa versión
    **y tras cada subida propia** (PUT o salto por idéntico: `recordPushedBase`, que guarda también el
    texto; un DELETE la borra, `forgetRemoteBase`). Permite el skip sin GET y es la **BASE** de la subida
    condicionada (abajo). Se poda a los paths presentes en el tree, salvo los que este dispositivo subió
    después del listado y los de ficheros que siguen en disco (sin su base, lo que GitHub borró parecería
    nuevo aquí). La lógica de transiciones/decisiones es pura en `syncState.ts` y está cubierta por
    `tests/electron/syncState.test.ts`.
  - **`emptyFileRepairDone` (flag one-shot, ausente = pendiente):** la reparación única de ficheros
    vaciados por el bug de 1 MB ya corrió y restauró todo — ver "Ficheros de más de 1 MB".
- **⚠️ Ficheros de más de 1 MB — la Contents API no los trae (bug de pérdida de datos real,
  arreglado 2026-11).** `GET /repos/{o}/{r}/contents/{path}` (media type por defecto) solo incluye el
  contenido hasta 1 MB: entre 1 MB y 100 MB responde **200 con `content: ""`, `encoding: "none"`** y
  el `sha`/`size` reales (verificado en vivo). Las secciones llevan las imágenes como data URIs
  base64, así que pasan de 1 MB. Antes se decodificaba `content` como base64 → `''`: el pull escribía
  la sección **vacía** y cacheaba el sha real como base, y el siguiente push (base == remoto → `put`)
  subía la versión vacía a todos los dispositivos (le pasó a un usuario).
  - **Lectura:** `getRemoteFile` (app) / `getRemoteFile` (CLI, espejo) devuelve el texto **completo**
    o `null`. Usa el contenido inline solo si es base64 y su longitud en bytes coincide con `size`
    (`decodeContentsApiFile`, puro en `electron/githubContents.ts`); si no, baja los bytes por la
    **Git Blobs API** (`GET git/blobs/{sha}`, base64 hasta 100 MB — `getRemoteBlobContent`) y exige
    que **los bytes** den ese sha (`decodeGitBlob`). Un fichero realmente vacío (`size: 0`) es `''`.
  - **Fail-closed (regla):** nunca se escribe texto vacío/parcial de un fichero remoto no vacío; todo
    `null` es "no reconciliado": el pull no escribe ni cachea. La escritura completa de una carpeta
    (remoto más nuevo) baja **todas** las secciones **antes** de escribir nada; si una falla, la
    carpeta queda intacta e `incomplete` (antes se saltaba la sección en silencio y se cacheaba el
    ancla). Tras las descargas (pueden tardar), re-comprobación síncrona antes de escribir: si este
    dispositivo subió algo a la carpeta desde el listado (`dirMutatedSince`) o el `note.md` local cambió
    desde la decisión (un guardado entre medias), no escribe ni cachea nada e `incomplete`. La
    migración remota v1→v2 no borra un plano que no pudo leer (ver `note-format.md`). El
    CLI: `noteflow pull` igual (baja todo antes de escribir; si falla, error para esa nota) y
    `githubResolveConflictDir` ya devolvía `null` sin tocar nada.
  - **Reparación única (app):** `planEmptyFileRepair` (`syncState.ts`) — en el pull, antes del bucle
    de carpetas y solo con GitHub activo: ficheros del tree (de nota y metadatos) con el local de **0
    bytes**, base cacheada **no vacía** y blob remoto no vacío se re-bajan (por `getRemoteFile`,
    exigiendo el sha del listado), se cachean y se **completa su `upsert` pendiente** (el pull viejo
    podía haber journalado el vacío). Una sección vaciada a propósito y aún sin subir reaparece una
    vez — aceptable frente a perder imágenes. El flag `emptyFileRepairDone` solo se pone con listado
    completo y todos los candidatos restaurados. Mientras falte, **red de seguridad en el push**
    (`shouldHoldBackEmptyUpload` en `upsertRemoteFileNow`): una subida condicionada de contenido vacío
    sobre un remoto no vacío que **sigue siendo la base** se retiene como `RemoteChangedError` (op
    `stale`, se pide pull, que repara). **CLI:** `repairEmptiedFiles` en `noteflow pull` (flag en
    `cli-github-state.json`; **sin** condición de base, porque el pull del CLI nunca guardó base para
    el fichero vaciado) y, hasta que corra, `upsertRemoteFile` **rechaza** subir un fichero vacío
    sobre contenido no vacío en GitHub (`… run 'noteflow pull' once …`, que avisa de que el pull
    restaura el contenido de GitHub y, si el vaciado era intencionado, hay que volver a vaciarlo); el
    CLI tampoco repara con Cloud activo (`githubConditionalActive`, como la app). Lo que ya se subió
    vacío no se recupera solo: el blob anterior sigue en el historial de git (por su sha).
    Tampoco se detecta un dispositivo envenenado cuyo usuario **ya editó** la sección vaciada (local
    no vacío, sin las imágenes): esa edición se sube sin obstáculo — recuperación desde el historial
    de git por el sha del blob anterior.
  - **Timeout:** `githubRequest` (app y CLI) usa un timeout de inactividad de socket
    **escalado con el cuerpo enviado** (`githubRequestTimeoutMs`: 15 s + 1 s por 32 KB, tope 10 min) —
    un PUT de varios MB se escribe de golpe y GitHub tarda en commitearlo. Las descargas siguen en 15 s
    (cada `data` reinicia el temporizador). `githubAuthPost` y las requests de Cloud no cambian.
  - Comparaciones por sha (salto por idéntico del catch-up, `planGithubDirMerge`, base por blob) no
    dependen del tamaño: con el contenido correcto funcionan igual. Tests:
    `tests/electron/githubLargeFiles.test.ts` y `tests/cli/githubMerge.test.ts` (fakes con umbral
    configurable).
- **⚠️ Serialización de mutaciones remotas (INVARIANTE — leer antes de tocar el sync):** la
  Contents API de GitHub **commitea de una en una por rama** (cada PUT/DELETE mueve el HEAD), así
  que dos escrituras/borrados **concurrentes** chocan con un `409/422` por SHA obsoleto. Por eso
  **TODA** mutación remota pasa por una **única cola** (`enqueueMutation` en `githubSync.ts`):
  `upsertRemoteFile`/`removeRemoteFile` son wrappers finos que encolan su trabajo real (`*Now`) y se
  ejecutan **estrictamente secuencialmente**. **Cualquier write/delete remoto nuevo DEBE ir por
  estos dos puntos** (nunca llamar a `githubRequest` con PUT/DELETE en paralelo ni saltarse la
  cola). Ambos **reintentan una vez** ante conflicto (re-fetch del SHA) y tratan `404` como "ya no
  está" (éxito); **nunca traguen un error de borrado en silencio** — si falla, registrar `syncError`
  Y dejarlo en el **journal** para retry (un borrado remoto perdido hace que la nota **reaparezca**
  en el siguiente pull). Además el
  auto-sync pull **se pospone** si `hasPendingRemoteMutations()` (no rehace una nota cuyo borrado
  remoto aún está en cola). Histórico: un borrado/edición múltiple (p. ej. batch en la group
  overview) disparaba N mutaciones concurrentes → 409s silenciosos → notas restauradas; de ahí la
  cola. Mantener este patrón al añadir operaciones que toquen el remoto (notas, grupos, carpetas,
  metadatos).
- **Subida condicionada (QA B3; desde la etapa 1, también sin base).** El bug de origen:
  `upsertRemoteFileNow` hacía GET del sha actual y PUT con él — ese sha es solo el **token de
  concurrencia** de la Contents API, no "la versión que este disco tenía" —, así que una edición hecha
  sobre una versión vieja **pisaba en todas partes** la de otro dispositivo, sin copia ni aviso. Diseño
  (lógica pura en `syncState.ts`, tests en `tests/electron/githubConflict.test.ts`; flujo completo contra
  un GitHub simulado en `tests/electron/githubConditionalSync.test.ts`):
  - **Tres vías por fichero de nota (`<dir>/<file>.md`) y por JSON de raíz:** **B** = base (la versión
    de la que desciende el disco, del almacén compartido), **R** = sha en GitHub ahora (GET de la Contents
    API en el push, tree en el pull; `null` = ausente), **L** = sha del contenido local.
    `planConditionalUpsert`: R = L → `identical` (sin PUT); R ausente o R = B → `put`; si no →
    **`conflict`**, también con **base desconocida** (nada dice que este disco tuviera esa versión; antes de
    la etapa 1 subía encima) y también si lo que se sube **es** la base (reenviar una versión vieja
    revertiría el cambio remoto). Excepción a «R ausente → `put`»: un fichero de nota que **tenía** base y
    GitHub ya no tiene (404) se retiene para el pull (su sección se borró allí: el pull decide si el borrado
    se queda o gana la edición y se vuelve a listar; una nota borrada entera vuelve entera,
    `restoreRemoteDir`).
  - **Solo con GitHub como backend activo** (`isConditionalMutation`: no forzado, fichero de nota o JSON
    de raíz y `!isCloudSyncEnabledFailClosed()`, evaluado al **ejecutar** la mutación). README y marcador:
    incondicionales. Con Cloud activo GitHub es el espejo de solo escritura: subidas incondicionales,
    `mirrorToGitHub` forzado (`force: true`) y el pull sin camino de conflicto
    (`conflictsAllowed = shouldRefreshSections(...)`).
  - **Push** (`upsertRemoteFileNow`, dentro de la cola serializada): (1) **comprobación de disco**: si el
    fichero en disco ya no es el contenido capturado (o no existe) → `'superseded'`: sin PUT, sin tocar el
    journal, sin error (una edición posterior arma su propio timer; un pull que resolvió la carpeta escribió
    otra versión); se repite justo antes del PUT (un pull de este proceso o del CLI puede haber movido disco
    y base durante las peticiones). (2) Un `note.md` que deja de listar secciones cuyo borrado GitHub no ha
    confirmado → `'held'` (borrar primero, `.agents/context/sync.md` § "La edición gana al borrado"); uno que deja una sección que
    volvió a existir en GitHub (`dropsSectionBackThere`) → retenido. (3) `planConditionalUpsert`. Antes de
    decidir, una versión de GitHub que este disco envió sin ver la respuesta se adopta como base
    (`adoptSentVersion`, registro `sent`). Un `note.md` rechazado cuyo único cambio son los sellos
    `updated` se asienta sin pull (`settleRefusedAnchor` → `settleAnchorUpload`: `done` o una subida más con
    el `updated` máximo, hasta 3 intentos por 409/422) y el disco toma el `note.md` asentado
    (`writeSettledAnchor`, solo si sigue siendo el que se subió). (4) Antes del PUT se apunta en `sent`; un
    4xx lo quita; tras el PUT, la base (`recordPushedBase`, con el texto) — salvo que el asiento del
    `note.md` diga que GitHub cambió otra cosa (`holds` false): entonces la base se queda y la trae el pull.
    Un `note.md` propio que aterriza quita las marcas `revived` que lista (`settleRevivedByUpload`). El
    reintento por 409/422 re-entra y re-evalúa.
  - **Al retenerse** (`holdBackForRemoteChange`): el op se marca `stale` (`journalMarkStale(…, op)`; se
    re-crea si faltaba), **sin** `syncError` ni bump de `lastSync`, y se avisa a `main.ts`
    (`onRemoteConflict`) que lanza un **pull de GitHub en ~3 s** (debounced; solo con GitHub activo y el pull
    inicial OK; se re-arma mientras haya mutaciones en vuelo). Un borrado de sección retenido retiene
    también el `note.md` que ya no la lista. El drain **se salta** los ops `stale`; una nueva edición local
    re-registra el op y le quita el `stale`.
  - **Borrados**: sección (`removeRemoteFileNow`) con `planConditionalDelete` (se borra si GitHub sigue en
    la base o en lo que el disco tenía al borrar, `SyncJournalOp.disk`; si no → `stale`); si el fichero
    volvió a este disco (otro proceso tomó la versión remota) tampoco se borra. `deleteDir`
    (`deleteRemoteDirNow`) lanza **antes de borrar nada** si algún blob de la carpeta no es ni su base ni lo
    que el disco tenía (`remoteDirChangesSinceBase`) → `handleDeleteDirConflict` completa el `deleteDir` y
    **borra las bases de la carpeta**, así que el siguiente pull (pedido al momento) la vuelve a bajar
    entera: la edición remota gana al borrado local. Los blobs se borran luego forzados, el `note.md`
    primero; si su DELETE falla, se para (P2), y si alguien repone el `note.md` a mitad, se reponen las
    secciones ya borradas (`undoRemoteDirDelete`). Los borrados del espejo siguen forzados.
  - **Pull — camino de conflicto** (por carpeta remota, tras `shouldPullSkipDir` y **antes** del skip por
    caché; solo si la carpeta existe en local): se evalúa solo cuando algún blob listado difiere de su base
    (o una base desapareció del tree) o hay un op `stale` bajo la carpeta — cero lecturas de disco en el
    estado estable. Se toman todos los ficheros (tree ∪ bases ∪ disco) con sus tres shas
    (`dirThreeWayShas`); los que en local ya **son** el blob listado se **adoptan** como base sin petición.
    `planGithubDirConflict` decide **conflicto** (op `stale` o algún conflicto de tres vías — no necesita
    journal: cubre ediciones del CLI con la app cerrada) o **fast-forward** (algún fichero con base cambió
    en remoto y todo fichero local sigue en su base, ya es igual al remoto, o no existe y no tiene base).
    `resolveRemoteDirConflict`: (0) mutaciones propias en vuelo → aplaza (`incomplete`); (1) GET del ancla y
    de cada sección remota, y de los textos de base de los ficheros en conflicto (del almacén o por sha;
    `readBase`); un fallo, una lectura desfasada de un PUT propio, una versión enviada cuyo autor no se puede
    saber o un fichero leído con **otro sha que el del listado** → aplaza, sin tocar nada. (Se leen uno a uno:
    un comando que escribe entre dos lecturas mezclaría versiones de la nota, y el paso 3b pondría en
    `agent.md` el estado de una línea vieja; C3-R4. Tras 3 aplazamientos seguidos por eso
    (`MIXED_READ_DEFERRALS`, por carpeta y en memoria), la carpeta se lee por los shas del listado —cada blob
    por su sha—: una versión coherente, quizá algo más vieja que la de ahora, contra la que se condicionan las
    subidas. El pull de GitHub del CLI también aplaza en `githubPullMergeDir`: lo dice
    (`<carpeta>/ changed on GitHub while it was read — run 'noteflow pull' again`), no la cuenta como bajada
    (`unpulled`) y el pull previo de un comando `task` lo avisa como un pull incompleto.) Un fichero **sin base** cambiado en los dos lados se toma por no tocado
    aquí solo si nada dice que se editó (sin subida pendiente y `note.md` no más nuevo que el último sync) y
    su contenido local es uno que GitHub tuvo; si no, dos vías. Un blob de base que GitHub no tiene (404)
    cuenta como base desconocida; uno que no se puede leer ahora, aplaza (I5). (2) **Todo síncrono y bajo el
    lock de la nota desde aquí** (`withNoteLockNow`; ocupado → aplaza): relee la carpeta y las bases
    (`lockedState`; almacén ilegible, bases movidas desde el listado o Cloud activado a mitad → aplaza) y
    **re-planifica**. **Conflicto** → `mergeGithubConflictDir` → `planGithubDirMerge` (puro,
    `electron/githubMerge.ts`): adapta los shas al **mismo planificador que Cloud** (`planThreeWayDir`, con
    seqs sintéticas) — secciones con `mergeSectionText`, `note.md` con `mergeAnchors`, `agent.md` con
    `mergeAgentDoc`, la edición gana al borrado (`keep-local`, marca `revived`, `keepAliveSections`); se
    escribe el resultado (borrados y escrituras), los blobs remotos pasan a ser las bases, se completan los
    ops de la carpeta, un fichero remoto que la fusión dejó borrado aquí se apunta como `delete` (el drain lo
    borra contra la nueva base) y **todo lo que acaba distinto de GitHub se re-sube** por
    `schedulePushUnguarded` (secciones antes que el `note.md`). Un fichero local que existe pero no se lee
    (EBUSY de OneDrive/antivirus) → no se fusiona: camino histórico, nunca "borrado aquí". Con marcas →
    aviso `SyncStatus.conflictMerges`; las marcas nombran al **equipo que fusiona** y la hora
    (`githubSync.setConflictMarkerLabels`). **Camino histórico** (sin fusión: ancla cifrada, ilegible o
    ausente en un lado, fichero ilegible, fusión que lanza): candidatos a copia = ficheros locales cambiados
    desde su base (o sin base), ninguno si todos los upserts pendientes ya están `conflictCopied`;
    `planConflictCopy` contra el contenido remoto; si hace falta, `writeConflictCopy`, se sube y se avisa;
    luego se escribe la carpeta remota entera (ancla primero), se borran las secciones locales que el remoto
    no tiene (un `agent.md` local se queda salvo que se borrara allí) y se toman los shas remotos como base.
    **Fast-forward**: la misma escritura, sin copia — salvo que el `note.md` de GitHub deje de listar una
    sección viva con prueba de edición (`dropsLiveSection`): entonces se fusiona. Un op `stale` de una
    carpeta que ya **no existe** en el remoto (listado completo) pierde el flag (`journalClearStale`): el
    drain la re-sube (la edición local gana al borrado remoto) en vez de quedar atascado.
  - **Pushes propios durante un pull:** el pull lista el tree una vez y trabaja un rato; un PUT propio
    que aterriza entretanto mueve su base mientras el listado aún muestra el blob anterior. Cada mutación
    propia sube un contador por ruta y por carpeta (`noteOwnRemoteMutation`); el pull (y
    `deleteRemoteDirNow`) captura el contador antes del listado y **no evalúa conflictos ni mueve bases**
    de nada mutado después (`cachePulled`, `dirMutatedSince`). Lo mismo con lo que movió **otro proceso**
    (el CLI) desde el listado (`readListingBases`, I4). Y una lectura desfasada de GitHub — el árbol o la
    Contents API devolviendo aún el blob que un PUT propio acaba de reemplazar, hasta 60 s
    (`replacedShas`) — aplaza la carpeta y evita que la regla de borrado toque una nota recién subida.
  - **Aviso**: el mismo que Cloud (ver "Botón de sync de la titlebar"); `SyncStatus.conflictCopies`,
    `unencryptedCopies` y `conflictMerges`, solo en memoria, acumulados hasta *Dismiss*, se limpian en
    `disconnectGitHub()`.
  - **Residuales (asumidos):** sin ninguna base de la carpeta (primera conexión, estado perdido) rige la
    regla LWW por `updated:`; una versión enviada cuyo autor no se puede averiguar (A → B → A fuera de la
    ventana de fechas) da a lo sumo una fusión de más; el ancla y las secciones se suben en commits
    separados, así que si una sección pasa la comprobación y el ancla no, el remoto queda con la sección
    nueva y el ancla de allí hasta la fusión (nada se pierde); el camino de conflicto no mira `updated:`.
    El **CLI con GitHub** sube y fusiona igual (`.agents/context/sync/provider.md` § "El CLI con GitHub").
- **Repo:** se crea automáticamente con `private: true` + `auto_init: true` si no existe.
- **initialPullStatus** (`pending|ok|failed`) gatea pushes hasta que el primer pull tenga éxito. Se
  queda en `pending` mientras haya una elección de origen pendiente (ver "Origen del dir de notas").
- **Catch-up de subida (`flushPendingLocalChanges`) — dos niveles de filtro:**
  1. **Puerta por carpeta:** se salta la nota cuyo `note.md updated <= lastSync` (o cuyo `updated` no
     sea parseable). Es lo único que distingue "hay algo que subir": el timestamp **no dice qué
     sección cambió**, así que selecciona la carpeta ENTERA.
  2. **Filtro por fichero (blob sha):** dentro de la carpeta se salta cada `.md` cuyo
     `gitBlobSha(contenido en disco)` coincida con el sha del **tree que el pull ya trajo** — se le
     pasa el `treeShaByPath` de `pullNotes` (`remoteHasContent` en `mirrorPlan.ts`, puro y testeado),
     así que **cero requests extra**. Sin él, editar el título de una nota de 8 secciones encolaba 9
     pushes de los que 8 eran no-ops (y, antes de la guarda de `upsertRemoteFileNow`, 8 commits
     vacíos). ⚠️ **Nunca se salta por falta de datos**: sin mapa de shas, con el path ausente del
     tree o si falla la lectura ⇒ se encola (saltar sería perder un push).
     Al saltar un fichero se **da de baja su `upsert` journalado** (mismo razonamiento que la pasada
     `unchanged` de `mirrorToGitHub`): la intención está satisfecha y dejarla colgada desarmaría para
     siempre la regla de borrado local de ese dir (`shouldDeletionRuleSkipDir`). La función devuelve
     si el journal cambió y `pullNotes` lo persiste con el resto del estado.

  Con esto un guardado real sigue costando **2 commits** (`note.md` + la sección tocada): el push por
  la Git Data API (blobs→tree→commit, 1 commit por guardado) está **descartado por ahora**.
- **Migración remota:** `migrateRemoteToV2IfNeeded(notesDir)` — ver `note-format.md` § "Migración v1 → v2".
