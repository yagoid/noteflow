# Sync: origen del dir de notas

- [Origen del dir de notas: qué protege](#origen-del-dir-de-notas-qué-protege)
- [El dato `settings.syncOrigin`](#el-dato-settingssyncorigin)
- [Decisión pura](#decisión-pura)
- [Un registro por dir de notas](#un-registro-por-dir-de-notas)
- [Puerta de GitHub](#puerta-de-github)
- [Puerta de NoteFlow Cloud](#puerta-de-noteflow-cloud)
- [Cruce entre backends (`stale`)](#cruce-entre-backends-stale)
- [Archivo local](#archivo-local)
- [Renderer: diálogo y avisos](#renderer-diálogo-y-avisos)
- [Alcance y huecos](#alcance-y-huecos)

## Origen del dir de notas: qué protege

Preguntar antes de mezclar remotos. Sin esto, conectar GitHub al repo A, desconectar (`disconnectGitHub`
deja las notas en disco) y conectar al repo B subía las notas de A a B sin preguntar; en NoteFlow Cloud,
cerrar sesión con la cuenta A y entrar con B (con la auto-activación de lo pagado) hacía lo mismo. Cada
backend recuerda la identidad con la que este dispositivo reconcilió el dir y, si la identidad cambia (o el
registro está `stale`) **y hay notas sincronizables en disco**, no sincroniza nada hasta que el usuario
elige.

Decisión: `.agents/decisions/sync-origin-gate-derived.md`.

## El dato `settings.syncOrigin`

Vive en `userData/settings.json` (local, nunca en el dir de notas). Forma estable, porque la app y el CLI
la leen y escriben: `syncOrigin: { github?: { repoId?: number; owner: string; repo: string; stale?: true;
notesDir?: string }, cloud?: { userId: string; email?: string; stale?: true; notesDir?: string } }`.

- `cloud.email` = email de la cuenta al registrarla: **solo etiqueta** del diálogo, nunca se compara.
- `stale` (solo se escribe `true`; ausente = vigente): las notas en disco ya no vienen de ese remoto porque
  el «usar solo las de…» del **otro** backend las sustituyó (§ "Cruce entre backends (`stale`)"). Toda
  adopción (`withSyncOrigin`) escribe el registro sin él. El CLI nunca lo escribe (solo lo lee).
- `notesDir` = el dir de notas que describe el registro (`path.resolve`, sin separador final), escrito en
  toda adopción o resolución; ausente = el dir por defecto (§ "Un registro por dir de notas").
- `repoId` = `id` numérico de la API de GitHub (sobrevive a renombrar o transferir el repo). Se escribe
  siempre que se conoce: la app lo obtiene **antes** de adoptar (Device Flow: `ensureRepo`; pull: el mismo
  `GET /repos/{o}/{r}` de la rama por defecto, cacheado por repo, sin request extra), así que solo falta si
  ese GET falló (el siguiente pull OK lo rellena). Readoptar el **mismo** repo con una identidad que aún no
  lo trae **conserva el `repoId` guardado** (el resto del registro se escribe nuevo y `stale` nunca se
  conserva). También se guarda en `settings.githubSync.repoId`.
- **Comparación:** por `repoId` si ambos lados lo tienen; si no, `owner/repo` sin distinguir mayúsculas.
- **Escrituras:** read-modify-write sobre el fichero, que rechaza escribir si el fichero existe y no parsea.
  GitHub escribe el origen con `withSyncOrigin` dentro de `adoptGithubOrigin` (la misma escritura que limpia
  `githubSync`); `writeSyncOriginFile` es para los backends que solo fijan el origen (Cloud, CLI).
- `disconnectGitHub` **no** borra el origen: las notas en disco siguen viniendo de ese repo.

## Decisión pura

`electron/syncOrigin.ts` (sin Electron, agnóstica del backend; tests en `tests/electron/syncOrigin.test.ts`;
el CLI lleva un espejo comprobado por paridad, `.agents/context/sync/cli-github.md` § "Paridad CLI ↔ app").
`decideOrigin({ stored, next, hasLocalNotes, dirs? })`:

- con `dirs` y el registro de **otro** dir, o sin registro fuera del dir por defecto → `proceed` **sin**
  adoptar (`foreign-dir`): nada se usa, escribe ni resetea;
- sin origen guardado → `proceed` + adoptar, **sin diálogo** (primera conexión, o instalación previa con
  conexión viva; mismo criterio que el dueño desconocido de Cloud, `.agents/context/cloud/engine.md` § "Dueño de la cuenta");
- registro `stale` **con** notas → `ask` (con `stale: true`, **aunque la identidad coincida**); **sin**
  notas → `proceed` + adoptar (`stale-empty`, con el mismo reset del estado del remoto que `changed-empty`);
- misma identidad → `proceed` (adopta solo para refrescar un renombrado, un `repoId` o `email` que faltaba
  o cambió, o el `notesDir` de un registro anterior a él);
- distinta **sin** notas sincronizables → `proceed` + adoptar (`changed-empty`);
- distinta **con** notas → `ask`.

«Notas sincronizables» = `listSyncedNoteDirs(notesDir)` no vacío (las `localOnly` no cuentan; las
vinculadas no están en el dir). `hasLocalNotes` es perezoso (solo se lista si la identidad cambió o el
registro está `stale`) y **fail-closed** (`hasSyncedLocalNotes`: dir ilegible o desconocido = «hay notas»;
dir inexistente = no). Las etiquetas para el diálogo y el nombre del archivo salen de `identityLabel` e
`identityArchiveLabel` (saneado para nombre de carpeta).

## Un registro por dir de notas

`settings.json` lo comparten todos los dirs a los que un proceso puede apuntar (`NOTEFLOW_NOTES_DIR`, y el
CLI en Windows), pero el origen describe UN dir. Motivo: con un registro global, un override vacío
conectado a B daba `changed-empty`, adoptaba B, y el dir real (con notas de A) veía luego «misma
identidad» y sincronizaba con B sin preguntar.

Regla (la aplican las dos puertas de la app y el CLI): el registro de un backend solo cuenta si
`sameNotesDir(record.notesDir ?? defaultNotesDir(), dirActual)`. `sameNotesDir`: `path.resolve` de ambos,
sin separadores finales; sin distinguir mayúsculas en win32 y darwin, exacto en linux; **sin** `realpath`.
`defaultNotesDir()` vive en `syncOrigin.ts` y `main.ts` lo usa para `NOTES_DIR` (no hay dos copias de la
ruta).

- Registro del dir actual → todo como siempre (y la adopción escribe `notesDir`).
- Registro de **otro** dir → no se usa ni se reescribe: `foreign-dir` (sin adoptar, sin el reset de
  `changed-empty`, sin elección pendiente; `resolveOriginChoice`/`resolveCloudOriginChoice` →
  `not-pending`). Al volver al dir real, registro A frente a conexión B con notas → `ask`.
- **Sin registro y dir actual distinto del por defecto** → `proceed` sin escribir: si no, un override vacío
  registraría el remoto nuevo y el dir real quedaría sin protección. En la práctica solo el dir por defecto
  tiene registros.
- `stale` solo se marca en el registro del otro backend si es del mismo dir que el `replace`; la siembra de
  Cloud desde `cloudSync.userId` al evaluar la puerta y la de GitHub desde `githubSync` solo ocurren en el
  dir por defecto. Excepción deliberada: la siembra **previa a un reset de dueño**
  (`bindCloudSyncToAccount`) graba siempre el dueño que se va **para el dir por defecto**, también desde un
  override: allí ese registro es ajeno y no cambia nada, pero al volver al dir por defecto protege sus
  notas (peor caso, una pregunta de más; nunca una subida).
- Efecto aceptado: con override se siguen compartiendo `githubSync`/`cloudSync`/`lastSync`/journal
  (`NOTEFLOW_NOTES_DIR` no aísla los ajustes); el origen solo protege el dir al que pertenece. Las puertas
  toman el dir actual de `setNotesDir`/`initCloudSync` (antes de eso asumen el por defecto).

## Puerta de GitHub

Es un estado derivado, no un flag (`refreshOriginGate()` en `githubSync.ts`): se calcula de la conexión
`settings.githubSync`, `syncOrigin.github`, las notas en disco, `cloudSync.enabled` y el dir de notas →
`'clear' | 'ask' | 'unreadable'`. Así sobrevive a un reinicio sola y detecta la conexión cambiada **por el
CLI** (en Windows comparte `settings.json` y su `login` puede dejar `githubSync` en otro repo sin pasar por
la app). Se cachea en memoria y se recalcula en `loadSyncSettings` (arranque; `main.ts` llama antes a
`setNotesDir`), al final del Device Flow, al activar o desactivar Cloud, en la resolución, en
`disconnectGitHub` y al inicio de `pullNotes`, `retrySyncJournal` (el tick drena **antes** del pull) y
`pushAllNotes`. Las rutas calientes usan el valor cacheado (`originGateBlocked()`).

### Bloqueada

Con `ask` o `unreadable` no hay pull, ni push (`schedulePush`, `schedulePushUnguarded`, `pushPathsNow`,
`pushAllNotes`), ni borrados (`scheduleDelete`/`scheduleDeleteDir` son no-op **sin journal**: la resolución
resetea el journal), ni drain, ni espejo (`error: 'origin-choice-pending'`), ni
`migrateRemoteToV2IfNeeded`. El chequeo está **dentro del motor** (defensa en profundidad) además de en los
call sites de `main.ts`.

- Al pasar a bloqueada se cancelan los timers de push e `initialPullStatus` vuelve a `'pending'` y se queda
  ahí: el timeout del arranque **no** la pone en `'failed'` si la causa es la puerta.
- Un `pullNotes` bloqueado devuelve un resultado vacío con `incomplete: true` (no cuenta como pull limpio
  para la caducidad de notas temporales).
- `SyncStatus.originChoice` (`{previous, next}` con `owner/repo`) solo existe en `ask`; el cambio se emite
  por el `statusListener` (→ `sync:status-changed`).

### `unreadable`

`settings.json` existe y no parsea, **o** una adopción no se pudo escribir (EPERM, disco lleno, un `rename`
que Windows sigue rechazando). Bloquea sin diálogo y se reintenta en la siguiente evaluación. Un error de
lectura o escritura nunca «abre» la puerta (vale para `changed-empty` y también para `no-origin`).

### Con NoteFlow Cloud habilitado

GitHub es espejo de solo escritura y el dueño del dir es la cuenta de Cloud: la puerta es `clear` y un
refresco **no toca** `syncOrigin.github`. Excepción: el **Device Flow explícito** (conectar GitHub desde la
app con Cloud activo, `adoptConnectedRepoUnderCloud`) adopta el repo conectado y le quita el `stale` (con
reset del estado del remoto si el registro guardado era otro repo o estaba `stale`); un registro de otro dir
no se toca.

### El estado es de un repo

`sync-state.json` lleva estampado el repo que describe (`githubRemote`: `{repoId?, owner, repo}`, como el
`cli-github-state.json` del CLI). Motivo: el CLI (mismo `settings.json` en Windows) con `noteflow origin
merge` / `login --merge` puede cambiar a la vez la conexión y `syncOrigin.github` **sin pasar por
`adoptGithubOrigin`**; la puerta vería «misma identidad» con el journal (subidas y borrados pendientes) y
los shas del repo anterior.

- `persistState` rellena la marca si falta (con la conexión viva) y completa una del **mismo** repo según
  `sameIdentity` (el `repoId` que faltaba, el owner/repo nuevo de un renombrado con el mismo `repoId`), para
  que un renombrado no descarte un journal legítimo; **nunca** relabela una de otro repo. Un estado **sin**
  marca pertenece a la conexión viva y se estampa al persistir.
- Al principio de `refreshOriginGate`, `ensureStateOfConnection` compara la marca con la conexión viva y, si
  no coincide, **descarta** el estado en el orden estricto de `adoptGithubOrigin` (§ "Adopción con reset"),
  con una diferencia: el journal y los shas vacíos se escriben **todavía marcados con el repo viejo**, para
  que un fallo en los pasos siguientes se rehaga en la próxima evaluación; la marca pasa al repo vivo solo al
  final, en memoria. Si falla, la puerta queda `unreadable`.
- Cloud no lo necesita: su journal va ligado a `cloudSync.userId` y `bindCloudSyncToAccount` lo compara con
  la sesión de la app; el CLI usa su propia sesión y estado.

### Adopción con reset

Las adopciones `proceed` se escriben **ya**, en la decisión y antes del pull: un crash a mitad no puede
parecer luego un cambio de identidad. `changed-empty` y la resolución **resetean el estado del remoto
anterior**: journal (un `deleteDir` pendiente de A nunca debe ejecutarse contra B), bases (el almacén de B
se vacía y los demás del dir se olvidan: los shas de A no son base para B), timers de push, avisos de
conflicto, `lastSync` (con el `lastSync` de B que dejó el CLI, la regla de borrado del pull **borraría** las
notas locales que B no tiene) y `remoteFormatMigratedAt`.

Todo en `adoptGithubOrigin`, **estricto y en este orden**:

1. `sync-state.json` se reescribe vacío (estampado con el repo nuevo) y la escritura **tiene que** salir
   bien (no usa `persistState`, que se traga el error).
2. **Un solo read-modify-write** de `settings.json` quita `lastSync`/`remoteFormatMigratedAt` del
   `githubSync` **leído del fichero** y escribe `syncOrigin.github` a la vez (token y claves ajenas
   intactos; en un `replace`, marca `syncOrigin.cloud` `stale` en esa misma escritura).
3. Solo entonces se actualiza la memoria.

Cualquier fallo → `false` → la puerta queda `unreadable` y se reintenta desde lo que diga el disco. Así el
disco nunca tiene «origen = B» junto al journal, los shas o el `lastSync` de A. Si el paso 1 sale bien y el
2 falla, el journal de A ya se perdió, pero el origen sigue siendo A y la puerta cerrada. `pullNotes` relee
`syncSettings` tras evaluar la puerta (si adoptó dentro del propio pull, `lastSync`/`needsFullReconcile` ya
son los reseteados).

### Flujo del Device Flow

`schedulePoll`: token → `validateToken` → `ensureRepo` (devuelve el `repoId`) → guarda `settings.githubSync`
→ evalúa la puerta. Si no es `clear` → `onComplete({ ok: true, owner, repo, pendingOriginChoice: true })`
**sin** pull ni push; `sync:initiate` emite `sync:status-changed`, arranca el autosync (el tick se salta
solo) y **no** lanza la migración v2. Si es `clear`, pull + `pushAllNotes` en segundo plano.

### Resolución de GitHub

IPC `sync:resolve-origin(choice, backend?, key?)`, `choice: 'merge' | 'replace' | 'cancel'`, con guarda de
reentrada común a los dos backends.

- `merge` → `resolveOriginChoice('merge')`: adopta (el usuario consintió), resetea el estado del remoto
  anterior, abre la puerta, `pullNotes` y `pushAllNotes`; `main.ts` hace `broadcastPullResult`, autosync,
  drain y migración v2.
- `replace` → primero `archiveLocalNotesForOriginSwitch(label, origin, {stillValid})` (§ "Archivo local").
  Tras las esperas (ventanas, guardados pendientes: hasta ~3,5 s) y justo antes del archivo síncrono,
  `stillValid` re-comprueba que la elección sigue pendiente y es la misma (mismo `previous`/`next`,
  conectado, Cloud apagado); si no → `not-pending` sin mover nada. Si el archivo falla →
  `{ok:false, error:'archive-failed', detail}` **sin pull** y la puerta sigue pendiente. Si va bien,
  `resolveOriginChoice('replace')` = lo mismo que `merge` **sin** `pushAllNotes`. `resolveOriginChoice`
  comprueba el estado **cacheado** (re-derivarlo tras archivar daría «sin notas» → `changed-empty`) y acepta
  que la puerta ya se resolviera sola con el repo conectado adoptado. Con un registro `stale` del mismo repo
  no lo da por adoptado (`alreadyAdopted` exige `!stale` y que el registro sea de este dir): lo adopta con
  reset.
- `cancel` → `disconnectGithubSync()` (lo mismo que `sync:disconnect`, incluido
  `cliConnect.cleanupAfterAppGithubDisconnect()`); notas y origen intactos.
- `backend` (por defecto `'github'`): si ese backend no tiene elección pendiente → `not-pending` (también
  `cancel`). `key` es la clave opaca de la elección que el usuario tiene en pantalla
  (`electron/originChoiceKey.ts`: GitHub, los dos repos y `stale`; Cloud, las dos cuentas, `stale` y
  `staleFrom`); si la elección pendiente ya no es esa (otra cuenta, el CLI cambió el repo…) → `not-pending`
  y no se aplica nada. Sin `key` no se comprueba.

## Puerta de NoteFlow Cloud

`refreshCloudOriginGate()` en `cloudSync.ts`, mismo modelo que GitHub; tests e2e en
`tests/electron/syncOriginCloud.test.ts` con un Cloud simulado de dos cuentas. Resumen del lado Cloud en
`.agents/context/cloud/engine.md` § "Sync engine".

### Estado derivado

`'clear' | 'ask' | 'unreadable'` de `cloudSync.enabled`, `account.getUserId()` de la app,
`syncOrigin.cloud`, las notas en disco y el dir de notas. Cloud apagado, no configurado o sin sesión →
`clear`. Se recalcula en `initCloudSync`, `bindCloudSyncToAccount` (cada cambio de cuenta),
`enableCloudSync`/`disableCloudSync`, la resolución y al inicio de `pullNotes`/`retrySyncJournal`; las rutas
calientes usan el cacheado (`cloudOriginBlocked()`, que lo re-deriva si se calculó para otra cuenta). Guarda
de reentrada: el `statusListener` que emite una adopción no vuelve a derivarla.

### Siembra

Sin `syncOrigin.cloud` pero con `settings.cloudSync.userId` (instalación previa; el dueño del
journal/`pullSeq`), el origen guardado ES ese userId y se persiste (estricto) antes de decidir
(`resolveStoredCloudOrigin`).

- `bindCloudSyncToAccount` siembra **antes** de que `resetCloudSyncState` sobrescriba `cloudSync.userId`:
  si no, quien cerró sesión con A antes de actualizar y entra con B adoptaría B sin preguntar.
- Si la siembra no se puede escribir, **no resetea**: el dueño sigue siendo A y todo queda bloqueado
  (`ownerMismatch()`: estado de otra cuenta = puerta cerrada; `enableCloudSync` no fija `userId` en ese caso).
- Sin origen y sin `cloudSync.userId` → `no-origin`, adopta sin preguntar (= «Dueño desconocido»).
- Dónde se siembra según el dir: § "Un registro por dir de notas".

### Bloqueada en Cloud

Con `ask`, `unreadable` u `ownerMismatch` nada de Cloud se mueve:

- `pullNotes` devuelve un resultado vacío con `incomplete: true` (sin tocar `lastSync` ni poner
  `initialPullStatus = 'ok'`, así que tampoco hay catch-up); `retrySyncJournal` no drena.
- `schedulePush` (`onComplete('sync-gated:origin-choice')`), `schedulePushUnguarded`, `pushPathsNow`, los
  timers al dispararse y `scheduleDelete`/`scheduleDeleteDir` son no-op **sin journal** (la resolución
  resetea el journal); `flushPathForSnapshot` → `'gated'` (el snapshot del historial de versiones responde
  error, sin RPC); como defensa en profundidad, `uploadFileRow`/`removeRemoteByPathKeys` comprueban la puerta
  justo antes de enviar.
- Al pasar a bloqueada se cancelan los timers de push e `initialPullStatus` vuelve a `'pending'`.
- En `main.ts`: `runCloudSyncCycleOnce` re-deriva la puerta y sale pronto (emite estado; ni unlock, ni pull,
  ni drain), el tiempo real no arranca (`syncCloudRealtimeState`), «Mirror to GitHub» →
  `'origin-choice-pending'` y el pull manual (`cloud:pull`/`sync:pull-active`) → `origin-choice-pending`.
- `CloudSyncStatus.originChoice` (`previous`, `next`, `stale?`, `staleFrom?`, `githubConnected?`) solo existe
  en `ask`; `githubConnected` se calcula al leer, no se cachea.

### Adopción estricta en Cloud

`adoptCloudOrigin`, mismo orden que GitHub:

1. `settings.json` legible.
2. Con reset: `cloud-sync-state.json` reescrito vacío con escritura que propaga errores (journal + copia de
   las bases), el almacén de bases de esa cuenta y este dir vaciado y los de otras cuentas del dir olvidados
   (`resetBases`), caché de claves de nota, timers, avisos de conflicto, `stateGeneration++` (lo que
   estuviera en vuelo no persiste nada).
3. **Un** read-modify-write de `settings.json` que quita
   `pullSeq/pullCursor/lastSync/pullRetry/basesBootstrapped/basesBootstrapPending` del `cloudSync` leído del
   fichero, fija `cloudSync.userId` y escribe `syncOrigin.cloud = {userId, email, notesDir}` sin `stale` (en
   un `replace`, marcando además `syncOrigin.github` `stale` en esa misma escritura).
4. Memoria e `initialPullStatus = 'pending'`.

Fallo → `false` → `unreadable`. Hay reset siempre, salvo `same` no-stale y `no-origin` (que tampoco tocan
`cloudSync.userId`: eso es de `bindStateOwner`). La adopción es idempotente con el reset por cambio de
cuenta de `bindCloudSyncToAccount` (`.agents/context/cloud/engine.md` § "Dueño de la cuenta").

### Resolución de Cloud

`sync:resolve-origin(choice, 'cloud')` → `resolveCloudOrigin` en `main.ts`:

- `merge` → `resolveCloudOriginChoice('merge')` (adopta con reset) + ciclo manual: unlock → pull (primer
  sync de la cuenta) → el catch-up sube todo lo local → drain.
- `replace` → `archiveLocalNotesForOriginSwitch` con la etiqueta de donde venían las notas (la cuenta
  anterior; con `stale`, el repo `staleFrom`) y `stillValid` = Cloud encendido, misma sesión y misma
  elección pendiente. Error → `archive-failed`, nada adoptado ni bajado. OK → adopta (marca GitHub `stale`),
  `disconnectGithubSync()` si GitHub estaba conectado (su repo tiene las notas apartadas; incluye la limpieza
  del CLI) y ciclo (solo baja: no queda nada sincronizable que subir).
- `cancel` → `disableCloudSync()` + `stopCloudAutoSync()` + `dropRestoreSurface('cloud')`: sesión, notas y
  origen intactos; no vuelve a preguntar hasta que el usuario encienda Cloud a mano (o un login nuevo
  reactive lo pagado).

### Connect the CLI too

`cli-connect:*` se rechaza con `originChoicePending` mientras la elección del backend correspondiente está
pendiente (GitHub: también con su puerta cerrada); la UI deshabilita el botón con la explicación.

## Cruce entre backends (`stale`)

El «usar solo las notas de…» de un backend sustituye las notas en disco, así que el origen del **otro** deja
de ser verdad: `replace` de GitHub marca `syncOrigin.cloud` `stale` y `replace` de Cloud marca
`syncOrigin.github` `stale`, siempre en la misma escritura que la adopción (sembrando antes el registro
implícito de una instalación previa con `withSeededOrigin`, y solo si es del mismo dir). `merge` no marca
nada.

Después, ese backend pregunta con notas en disco **aunque la identidad sea la misma** (encender Cloud con la
cuenta de siempre, reconectar el mismo repo), y sin notas se re-adopta con reset (`stale-empty`: sin él, el
`pullSeq` de la cuenta saltaría sus notas, que ya no están en disco). Las etiquetas del diálogo nombran de
dónde vienen las notas: GitHub `stale` → `staleFrom.email` (la cuenta de Cloud); Cloud `stale` →
`staleFrom` = `owner/repo` del `syncOrigin.github` vigente. Desconocido → `''` y el renderer pone un texto
genérico.

## Archivo local

`electron/notesArchive.ts` (sin Electron, root inyectado; `main.ts` usa `userData/notes-archive`; tests en
`tests/electron/notesArchive.test.ts`). `archiveSyncedNotes` mueve a `<root>/<label>-<ISO ':'→'-'>/notes/`
las carpetas de `listSyncedNoteDirs` y los json de `ARCHIVED_METADATA_FILES`, y escribe `manifest.json`
(origen, dir, qué se movió, filtró o copió: es lo que permitirá un futuro «restaurar»).
**`ui-settings.json` se copia y se queda** (apariencia del dispositivo). Las `localOnly` y las vinculadas no
se tocan.

### Metadatos que también describen notas que se quedan

Los grupos y carpetas de una nota `localOnly` o de una vinculada (su `group`/`folder` va en
`linked-notes.json`, pero el id apunta a `groups.json`/`folders.json`), su sitio en `note-order.json` o los
colores de sus secciones (en una vinculada, su única sección = nombre del fichero). Mover el fichero entero
los dejaría colgando, así que se **archiva el original completo** y se deja en su sitio una **versión
filtrada** con solo las entradas que usan las notas que se quedan (una carpeta conservada arrastra su grupo;
`filterMetadataForKept`). Nada usado → no queda fichero. Efecto aceptado: en el primer pull del repo nuevo
(sin base) esas entradas se **unen** con las del repo y se suben (solo nombres y colores de grupo, como la
nota de bienvenida en `.agents/context/sync/edge-cases.md` § "Notas solo-locales").

### Antipérdida del archivo

Síncrono (nada más del proceso main escribe el dir mientras corre). Por elemento, `rename`; si `EXDEV` (otro
volumen) → copia recursiva + verificación byte a byte + borrar el origen (si ese borrado falla a medias,
restaura el origen desde la copia verificada). Cualquier fallo (EBUSY/EPERM de Windows…) **deshace todo** en
orden inverso (un fichero filtrado se sustituye al devolver el original) y lanza; con el rollback completo se
retiran las carpetas vacías del archivo. Si el propio rollback falla, no se borra nada más: el error lista
«original → copia en el archivo» y lo movido queda en el archivo.

### Orquestación en `main.ts`

`archiveLocalNotesForOriginSwitch(label, origin)`, reutilizable por backend, en este orden: cierra las
stickies y ventanas de sección de esas notas (con `close()`, su `beforeunload` vuelca lo pendiente) y espera;
vuelca los guardados pendientes de la ventana principal (`flushMainWindowEdits`; el renderer además hace
`settleNoteWrites()` antes de invocar); marca los movimientos como escrituras internas para el watcher; pasa
los `group`/`folder`/`sectionName` de las vinculadas como `keep`; archiva; quita cada carpeta del índice
semántico; emite `notes-archived` y después `notes-updated` sin ruta.

- **Un guardado tardío no recrea una nota archivada:** `applyNoteWrite` rechaza escribir en una carpeta
  archivada en esta sesión mientras no exista (si un pull la trae de vuelta, se escribe normal).
- Journal, timers y caché de shas los resetea la resolución, no el archivo.

### Las notas archivadas salen de la memoria de cada ventana

La recarga sin ruta no basta: `loadNotes` ignora a propósito un resultado **vacío** mientras el store tiene
notas (un `readdir` vacío transitorio en Windows; `fs:read-all-notes` además reintenta 6×800 ms), y un dir
vacío es justo lo que deja el archivo cuando el remoto nuevo no trae nada o el pull falla. Por eso
`forgetArchivedNoteDirs` (`main.ts`) emite a **todas** las ventanas `notes-archived` `{noteIds, dirs}` (`dirs`
por si un id no se pudo leer) **antes** del `notes-updated`, y cada ventana que carga notas
(`bindArchivedNotes()` de `notesStore`) llama a `removeArchivedNotes` (lógica pura en
`src/lib/archivedNotes.ts`).

- Quita las notas por id o por nombre de carpeta (nunca una vinculada), cierra sus paneles, suelta sus
  desbloqueos de sesión, **descarta** sus guardados con debounce (`discardPendingEdits`) y reprograma las
  alarmas. Sin paneles, la principal y las stickies abren otra nota; las de rol `section` (ventana de sección
  y chat) se quedan vacías.
- Es **solo memoria**: no pasa por `deleteNote` ni toca disco o remoto; cualquier escritura posterior de esas
  notas es un no-op porque todos los caminos de escritura buscan antes la nota en el store. No queda lista de
  ids vetados: si el pull trae una nota con el mismo id, la recarga normal la vuelve a añadir.
- También se emite si el archivo falla **sin** poder deshacerse del todo.
- Si el archivo dejó el dir **sin ninguna nota**, `fs:read-all-notes` no reintenta
  (`notesDirEmptiedByArchive`: vacío es la respuesta real; sin eso la ventana mostraría «Loading notes…»
  ~4 s). El flag se limpia en cuanto el dir vuelve a tener notas, por tres caminos: un guardado
  (`applyNoteWrite`), un pull de cualquiera de los dos backends que escriba alguna carpeta
  (`broadcastPulledNotes`) o un `fs:read-all-notes` que encuentre notas. El del pull hace falta porque las
  notas bajadas se recargan una a una (`notes-updated` con ruta, sin pasar por `fs:read-all-notes`): sin él
  el flag seguiría puesto y un `readdir` vacío transitorio posterior ya no se reintentaría.

### UI de las copias

Ajustes → Sync muestra «Open local copies» cuando `sync:archives-status` dice que hay alguna
(`SyncOriginNotices.tsx`): fila en la vista general con un backend activo, línea al pie sin ella. Las copias
sobreviven a la conexión que las creó.

## Renderer: diálogo y avisos

`OriginChoiceDialog.tsx` (genérico para los dos backends), montado por `TitleBar.tsx`. Invariantes:

- Se abre solo cuando aparece una elección **nueva** en `ActiveSyncStatus.originChoice` (la clave de
  «Decide later» incluye backend, `stale` y etiquetas) y se reabre desde el botón de sync o desde Ajustes
  (evento `noteflow:open-origin-choice`). La `key` de la elección vuelve con la respuesta.
- Tres opciones **sin preselección ni foco** en ninguna (el foco va al propio diálogo) + «Continue». Escape
  y «Decide later» solo cierran: la elección sigue pendiente. Con `archive-failed` muestra el error y no se
  cierra. Con Cloud, «Cancel» explica que apaga NoteFlow Cloud en este dispositivo (la sesión sigue), «Use
  only the notes from …» avisa si desconectará GitHub Sync y, con `stale`, la intro dice que las notas
  vienen de otra sincronización.
- Etiquetas: GitHub `owner/repo`, Cloud el email; `''` = desconocida → texto genérico de
  `src/lib/originChoiceLabels.ts`.
- Estado `choice` del botón de sync (`src/lib/syncStatus.ts`): prioridad justo tras `syncing` y antes de
  `locked`; nunca «Synced»; vale para los dos backends.
- En Ajustes → Sync la elección pendiente es siempre la del backend activo y vive en la vista general
  (`SyncOverview.tsx`, mismo `ActiveSyncStatus` que la titlebar): insignia «Action needed», **«Sync now»
  deshabilitado**, aviso «Choose…» bajo la tarjeta (`OriginPendingNotice`). Con la elección de **Cloud**
  pendiente, «Mirror to GitHub» queda deshabilitado; «Connect the CLI too» también
  (`useCliConnect.originPending`). Un pull o un espejo que se cuelen igualmente responden
  `origin-choice-pending` y se muestran como error.
- `useGitHubSync` avisa a `SyncPanel` si GitHub quedó desconectado desde fuera (el «Cancel» del diálogo o el
  `replace` de Cloud).

## Alcance y huecos

Cubiertos: GitHub Sync y NoteFlow Cloud en la app y el CLI (GitHub y Cloud, con su espejo de la decisión y
la misma forma de `syncOrigin`: `.agents/context/sync/cli-github.md` § "Origen del dir de notas en el CLI" y
`.agents/context/cloud/cli.md` § "Origen del dir de notas en el CLI"). En el CLI **no existe** «usar solo lo remoto»
(ni archivo local): solo `noteflow origin merge` / `--merge`, o cancelar con `logout` / `cloud logout`.

Huecos conocidos: restaurar una copia archivada desde la app y preguntar al desconectar.
