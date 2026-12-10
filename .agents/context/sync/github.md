# GitHub Sync (`electron/githubSync.ts`)

- [Auth, token y repo](#auth-token-y-repo)
- [Modelo de rutas y APIs](#modelo-de-rutas-y-apis)
- [Serialización de mutaciones remotas](#serialización-de-mutaciones-remotas)
- [Un PUT solo si el contenido difiere del remoto](#un-put-solo-si-el-contenido-difiere-del-remoto)
- [Push](#push)
- [Pull](#pull)
- [Con Cloud habilitado, GitHub no borra nada en local](#con-cloud-habilitado-github-no-borra-nada-en-local)
- [`needsFullReconcile`](#needsfullreconcile)
- [Catch-up de subida](#catch-up-de-subida)
- [Delete](#delete)
- [Journal y bases](#journal-y-bases)
- [Metadatos de raíz](#metadatos-de-raíz)
- [Ficheros de más de 1 MB](#ficheros-de-más-de-1-mb)
- [Autosync](#autosync)
- [`initialPullStatus` y migración remota](#initialpullstatus-y-migración-remota)

Lo común a GitHub y NoteFlow Cloud (base por disco, fusión por ítems, la edición gana al borrado, metadatos
con base, coordinación con el CLI) vive en `.agents/context/sync.md`; la puerta de origen del dir, en
`.agents/context/sync/origin.md`; la subida condicionada y el camino de conflicto del pull, en
`.agents/context/sync/github-conditional.md`; el espejo «Mirror to GitHub», en
`.agents/context/sync/github-mirror.md`; el CLI con GitHub, en
`.agents/context/sync/cli-github.md` § "El CLI con GitHub".

## Auth, token y repo

- **Auth:** Device Flow OAuth, sin client secret; el usuario autoriza en `github.com/login/device`. El
  client ID (`electron/githubClientId.ts`, y en `cli/noteflow.js`) es público por diseño.
- **Token:** `safeStorage.encryptString()` (cifrado del SO) con fallback a base64, en `settings.json`.
- **Repo:** se crea automáticamente con `private: true` + `auto_init: true` si no existe.

## Modelo de rutas y APIs

El remoto espeja el local: `<dir>/note.md`, `<dir>/<secId>.md`; los json de metadatos y el README en la
raíz. Las rutas relativas se codifican **por segmento** (`encodeRemotePath`). Push y delete por fichero usan
la **Contents API** (acepta rutas con `/`); el **listado** usa la **Git Trees API**
(`GET /git/trees/{branch}?recursive=1`), con `default_branch` y el `id` numérico cacheados **por repo**
(`getRepoInfo`): un valor global sobrevivía a un cambio de repo hecho por el CLI.

Un guardado real cuesta **2 commits** (`note.md` + la sección tocada). El push por la Git Data API
(blobs → tree → commit, un commit por guardado) está descartado por ahora.

## Serialización de mutaciones remotas

Invariante, leer antes de tocar el sync. La Contents API **commitea de una en una por rama** (cada
PUT/DELETE mueve el HEAD), así que dos escrituras o borrados **concurrentes** chocan con un `409/422` por SHA
obsoleto. Por eso toda mutación remota pasa por una **única cola** (`enqueueMutation`):
`upsertRemoteFile`/`removeRemoteFile` encolan su trabajo real (`*Now`) y se ejecutan estrictamente en serie.

- Cualquier write o delete remoto nuevo **debe** ir por estos dos puntos; nunca `githubRequest` con
  PUT/DELETE en paralelo ni saltándose la cola. Vale para notas, grupos, carpetas y metadatos.
- Ambos **reintentan una vez** ante conflicto (re-fetch del SHA) y tratan `404` como «ya no está» (éxito).
- **Nunca** se traga un error de borrado en silencio: se registra `syncError` y queda en el **journal** para
  reintento. Un borrado remoto perdido hace que la nota **reaparezca** en el siguiente pull.
- El autosync **se pospone** si `hasPendingRemoteMutations()` (no rehace una nota cuyo borrado remoto aún
  está en cola).

Motivo: un borrado o edición múltiple (p. ej. en lote desde la vista de grupo) disparaba N mutaciones
concurrentes → 409 silenciosos → notas restauradas.

## Un PUT solo si el contenido difiere del remoto

La Contents API **commitea un PUT idéntico igualmente** (un commit cuyo tree es el del padre): reenviar un
fichero sin cambios ensucia el historial (llegó a haber ráfagas de 170+ commits vacíos). Dos guardas, sin
requests extra:

1. **`upsertRemoteFileNow`:** el GET que ya hace para el `sha` (token de concurrencia que la Contents API
   exige) devuelve el git blob sha; si coincide con `gitBlobSha(content)` **no hay PUT** y retorna OK. Los
   llamantes que cuentan `pushed++` y limpian el journal siguen siendo correctos: el remoto ya tiene ese
   contenido. Si la respuesta no trae un `sha` string (un directorio responde con un array) no se salta
   nada. El reintento por conflicto reentra por la misma función y hereda la guarda.
2. **Catch-up del pull:** filtro por blob sha (§ "Catch-up de subida").

## Push

`schedulePush(relPath, content, onStart?, onEnd?)`: debounce de 5 s **por ruta relativa** (dos ficheros de
la misma nota debouncen independientes). Lo llaman `fs:write-note` (por cada fichero escrito) y los
`*:set` de los JSON de raíz. Los callbacks alimentan `pendingPushFiles` → evento `sync:push-state`.

- Cada push se apunta en el journal **al armar el timer** (sobrevive a cerrar la app durante el debounce) y
  se da de baja al completar; un push fallido pone `syncError` y queda en el journal para
  `retrySyncJournal`.
- Con GitHub como backend activo, la subida de un fichero de nota **o de un JSON de raíz** es condicionada
  (`.agents/context/sync/github-conditional.md`): si el fichero cambió en GitHub desde la versión de la que desciende el disco,
  **no** se sube. No es un error (sin `syncError`, sin bump de `lastSync`): el op queda `stale` y se pide un
  pull.
- **Push durable por lotes:** `pushPathsNow(notesDir, relPaths)` sube un conjunto de ficheros **ya**
  (awaited, sin debounce, leyendo de disco) y **no bumpea `lastSync`**. Lo usan `notes:write-imported` y
  las tools del chat, para que lo importado llegue a GitHub cuanto antes. No-op si el gate de push está
  cerrado (`initialPullStatus !== 'ok'`): ahí `flushPendingLocalChanges` lo sube tras el primer pull.

## Pull

`pullNotes(notesDir)` agrupa los blobs del árbol por carpeta de nota y decide por fichero contra las bases
del almacén compartido (`SyncState.shas` es la vista de la app de ese almacén). Un solo pull a la vez; cada
25 carpetas cede el turno. **No hay cursor:** cada pull lista el árbol completo. Por carpeta:

1. **Camino de conflicto** (solo con GitHub activo; `.agents/context/sync/github-conditional.md` § "Pull: camino de conflicto").
2. **Caché:** ancla y secciones iguales a su base → se salta sin ninguna petición.
3. **Sin base del ancla**, la regla LWW: el `updated:` de `note.md` decide la carpeta entera (remoto más
   nuevo → se escribe entera y se borran las secciones locales que GitHub no tiene; misma versión → solo las
   secciones cambiadas que el ancla local lista y siguen en su base).

Invariantes del pull:

- Todo lo que escribe va bajo el lock de la nota y con las bases releídas: si la carpeta cambió aquí durante
  las descargas, otro proceso movió una base desde el listado o el almacén no se pudo leer (`basesFresh`), no
  escribe nada y queda para el siguiente pull (`incomplete`). Una versión del listado que acaba de reemplazar
  un PUT propio (`replacedShas`, 60 s) también se aplaza; una versión que este disco envió sin ver la
  respuesta se adopta (`sent`).
- `updatedFiles` lleva paths de **directorios**.
- Si un GET falla (`getRemoteFile` se traga el error y devuelve `null`, también si no logra los bytes de un
  fichero de más de 1 MB) o el tree viene truncado, el pull no añade nada a `errors` pero devuelve
  `incomplete: true` (no se muestra; frena la caducidad de notas temporales,
  `.agents/context/desktop/platform.md` § "Motor de alarmas y notas temporales").
- El journal protege al pull: se salta dirs remotos con `deleteDir` pendiente y ficheros con `delete`
  pendiente (no resucitar borrados que aún no aterrizaron), y la regla de borrado local se salta cualquier
  dir con `upsert` pendiente (su push no aterrizó; como el upsert se apunta al armar el timer, cubre también
  la ventana de debounce).
- Una carpeta que `noteflow delete` de este equipo está borrando (`cliPendingDirDeletes`) no se vuelve a
  bajar mientras GitHub siga en esas versiones.

### Repo vacío (409)

Un repo existente sin commits hace que la Git Trees API responda **409 «Git Repository is empty.»**.
`fetchRemoteTree` (único listado: pull, espejo, `deleteRemoteDirNow`, migración v2) lo trata como listado
**vacío y completo** (`isGitHubEmptyRepoError`, en `syncState.ts`: exige status 409/404 **y** el mensaje de
repo vacío; cualquier otro error se propaga). El pull inicial termina OK y el catch-up sube las notas
locales. Sin riesgo para la regla de borrado: sin marcador v2 el remoto no es v2. `githubRequest` rechaza con
`GitHubApiError` (mensaje + `status`) para poder distinguirlo.

### Borrado local de una nota ausente de GitHub

Solo con `shouldRunDeletionRule` (§ "Con Cloud habilitado, GitHub no borra nada en local") y solo si
**todos** los ficheros de la carpeta siguen exactamente en su base (`localDirIsAtBase`: GitHub los conocía y
se borraron allí), con las bases frescas, GitHub confirmando por la Contents API que el `note.md` no está (un
listado puede ir por detrás) y bajo el lock de la nota.

- Si algo de la carpeta es solo de aquí (sin base o distinto de ella), o las bases vienen del `.bak`
  (`restored`), la carpeta **vuelve a subir entera** (`restoreRemoteDir`: una edición gana al borrado).
- Una carpeta de la que GitHub aún tiene algún fichero sin su `note.md` (un borrado a medias de otro
  dispositivo, o lo que quedó de uno que cruzó una edición) no se toca hasta que lo que queda lleva 60 s
  igual; entonces se suben los ficheros que GitHub no tiene.

### Secciones que llegan después de su ancla

El push sube `note.md` y las secciones en commits **separados**, así que un pull entre medias puede ver el
ancla nueva con las secciones viejas. La caché guarda el sha de cada sección además del ancla, y
`planSectionRefresh` (`syncState.ts`) separa las secciones del tree no reconciliadas: si el fichero local ya
es ese blob se cachea sin request; las demás pasan a «cambiadas». Con secciones cambiadas se hace el GET del
ancla:

- **misma versión** (`updated` igual) → se bajan solo esas secciones;
- **local estrictamente más nuevo** → se respeta y **no** se cachea (cuando aterrice el push propio vuelven a
  ser la misma versión);
- timestamps ilegibles → se salta, cacheado.

Se ignoran las secciones con `upsert` o `delete` pendiente en el journal y las que el **ancla local no
lista** (`listAnchorSectionFiles`: dos dispositivos que migraron la misma nota v1→v2 tienen el mismo
`updated` pero ids de sección distintos, y se bajarían como huérfanas). Una carpeta con ancla cacheada que ya
**no existe en local** se sigue saltando (nunca se resucita desde aquí).

**Nunca con GitHub como espejo obsoleto:** con Cloud habilitado (leído fail-closed) o con
`needsFullReconcile` pendiente no hay refresco de secciones (ni GET del ancla, ni se cachean las
«cambiadas»; solo se adoptan las idénticas): `shouldRefreshSections`. Motivo: el repo puede tener «ancla t2 +
sección X vieja» mientras Cloud ya trajo X' con el mismo t2; refrescar escribiría X encima de X' y el
catch-up, que compara con el tree ya leído, descartaría la subida de X'. Se decide antes del bucle y se
re-comprueba justo antes de escribir.

Hueco conocido: si el ancla nueva lista una sección que aún no está en el tree, el pull intermedio no la crea
(llega después); si en ese hueco el usuario edita la nota, el editor puede recrearla vacía y subirla (Cloud
lo evita bajando las secciones listadas).

## Con Cloud habilitado, GitHub no borra nada en local

GitHub es un espejo de solo escritura. La regla de borrado del pull («ausente del remoto + `updated <=
lastSync` ⇒ borrada») asume que `lastSync` significa «el remoto conocía todo lo que había en disco en ese
instante», y esa premisa se rompe cuando GitHub queda pausado por NoteFlow Cloud: las notas que llegan por
Cloud están ausentes del repo **y** con `updated <= lastSync`, y la regla las borraba (pérdida real de
notas al pulsar Sincronizar en Ajustes → Sync → GitHub).

`shouldRunDeletionRule(lastSyncTime, needsFullReconcile, cloudEnabled, remoteIsV2, treeTruncated)`
(`syncState.ts`, puro y testeado) solo permite borrar con `lastSync` válido, remoto v2, **Cloud
deshabilitado**, sin reconcile pendiente y con el **listado del tree completo** (si GitHub lo trunca, una
carpeta ausente del listado puede seguir existiendo; ese pull no borra nada y queda `incomplete`).

`cloudEnabled` se lee de `settings.json` **plano y fail-closed** (`isCloudSyncEnabledFailClosed()`: fichero
ilegible o que no parsea ⇒ «Cloud activo» ⇒ no borrar; solo la ausencia de sección `cloudSync` responde
false), lo más tarde posible dentro del pull. No usa `readSettings()`, que degrada cualquier fallo a `{}`
(fail-open en un guard antipérdida), ni importa `cloudSync.ts` (es él quien importa `githubSync.ts`: ciclo).

## `needsFullReconcile`

Flag one-shot en `settings.githubSync` (ausente = false) que gobierna el **catch-up completo de subida**.

- Lo pone `markNeedsFullReconcile()`, que escribe la memoria **y** `settings.json` a la vez (cada push hace
  `settings.githubSync = syncSettings` y machacaría un write externo); no-op sin repo conectado.
- Lo llaman `enableCloudSync()` **y** `disableCloudSync()` (también al cerrar sesión o caducar la
  suscripción, que pasan por `disableCloudSync()`). Marcar también a la **salida** protege a quien ya tenía
  Cloud activo antes de existir el flag (no hay backfill al arrancar) y a las notas que Cloud trajo de otro
  dispositivo con un `updated` viejo, que el flush normal nunca sube.
- El **primer pull que termine OK** lo consume y corre `flushPendingLocalChanges` con
  `previousLastSync = undefined`: re-encola todas las carpetas cuyo `updated` sea parseable y, dentro de
  cada una, solo los ficheros que **difieran** del remoto. Solo se limpia en el camino de éxito, nunca en el
  `catch`.
- Mientras Cloud siga habilitado, los pulls corren el flush **normal**, que filtra por el `updated` del
  `note.md` y no por el momento de llegada: una nota que Cloud traiga con `updated` anterior a
  `previousLastSync` no se sube. Por eso el flag se vuelve a poner al apagar Cloud, que es cuando el borrado
  se rehabilita.

Trampa: al escribir cualquier `syncSettings = { ...s, … }` usa como base `syncSettings ?? s` (patrón de
`persistMigratedAt`). Las closures del push debounced viven minutos (debounce + cola serializada) y escribir
sobre el snapshot viejo borraría un `needsFullReconcile` puesto entretanto, re-armando la regla de borrado.

## Catch-up de subida

`flushPendingLocalChanges`, con dos niveles de filtro:

1. **Por carpeta:** se salta la nota cuyo `note.md` tiene `updated <= lastSync` (o un `updated` no
   parseable). El timestamp no dice qué sección cambió, así que selecciona la carpeta entera.
2. **Por fichero (blob sha):** dentro de la carpeta se salta cada `.md` cuyo `gitBlobSha` coincida con el sha
   del **tree que el pull ya trajo** (`treeShaByPath`, `remoteHasContent` en `mirrorPlan.ts`): cero requests
   extra. **Nunca se salta por falta de datos**: sin mapa de shas, con el path ausente del tree o si falla la
   lectura ⇒ se encola (saltar sería perder un push).

Al saltar un fichero se **da de baja su `upsert` journalado**: la intención está satisfecha, y dejarlo
colgado desarmaría para siempre la regla de borrado local de ese dir (`shouldDeletionRuleSkipDir`). La
función devuelve si el journal cambió y `pullNotes` lo persiste.

## Delete

`scheduleDelete(relPath)` (sección suelta) y `scheduleDeleteDir(dir)` (lista el árbol y borra cada blob bajo
`<dir>/`), usados al borrar una nota y para las notas temporales caducadas (estas solo justo tras un pull
limpio del backend activo, porque el borrado es incondicional:
`.agents/context/desktop/platform.md` § "Motor de alarmas y notas temporales").

- Ambos se journalan antes de ejecutarse y en fallo ponen `syncError` y **quedan** en el journal, sin tope de
  intentos: un borrado remoto perdido = nota que resucita en el siguiente pull.
- Si el listado viene **truncado**, `deleteRemoteDirNow` **lanza antes de borrar nada**
  (`planRemoteDirDelete`): con ficheros fuera del listado se borraría a medias y se daría el journal por
  completado. Así el `deleteDir` sigue en el journal y la nota queda entera en remoto.
- Con GitHub activo ambos son condicionados (`.agents/context/sync/github-conditional.md` § "Borrados condicionados").

## Journal y bases

`electron/syncState.ts` + `userData/sync-state.json` + el almacén compartido. Estado local de durabilidad,
deliberadamente fuera del dir de notas (no debe sincronizarse). Se limpia en `disconnectGitHub()` y cuando
el dir cambia de origen (`adoptGithubOrigin`, `.agents/context/sync/origin.md` § "Adopción con reset").
Escritura atómica con `.bak` (`syncStateFile.ts`); corrupto o ausente degrada a estado vacío, nunca bloquea
el sync. Lógica de transiciones pura en `syncState.ts` (`tests/electron/syncState.test.ts`).

### `ops`: journal de mutaciones remotas pendientes

- Cada push debounced se apunta como `upsert` (por relPath) al armar el timer; `scheduleDelete` y
  `scheduleDeleteDir` como `delete`/`deleteDir` (este descarta los ops de fichero bajo el dir). Baja al
  completar con éxito; en fallo queda (`attempts++`).
- `retrySyncJournal(notesDir)` lo drena: los upserts releen el contenido **actual** de disco (si el fichero
  ya no existe, se descarta la entrada: el borrado lo cubre su propia entrada) y los deletes se re-ejecutan.
  **No bumpea `lastSync`**. Lo llama `main.ts` en cada tick del autosync y en el sync manual **antes** de
  `pullNotes`, y tras el pull inicial OK; gated por `initialPullStatus === 'ok'`.
- El drain se salta los ops `stale` (los resuelve el pull) y los que ya no son el op del snapshot
  (completados o sustituidos mientras drenaba).
- Un dir con upsert pendiente que también cambió en GitHub lo resuelve el camino de conflicto (fusión); si
  solo cambió el remoto, el pull lo aplica por fast-forward. La regla de `updated` (LWW por carpeta) solo rige
  con base desconocida.
- Un estado leído del `.bak` no aporta borrados pendientes (`journalDropDeletes`).
- Flags del op en GitHub: `stale` (upserts y deletes de sección), `conflictCopied` (dedupe de copias) y
  `recovered` (la sección en claro de una nota cifrada ya guardada como copia sin cifrar); `force` es solo de
  Cloud.

### `shas`: las bases

La vista de la app de las bases del almacén compartido (`baseView()`,
`.agents/context/sync.md` § "Qué es una base y dónde vive"): relPath del ancla, de cada sección o de un metadato → blob-sha de la versión de la que desciende el
disco.

- Se relee del almacén cuando otro proceso lo movió (`getState`/`lockedState`) y se guarda en él con cada
  cambio (`saveBases`); `sync-state.json` lleva solo una copia (`sharedBases: true`) para una app anterior.
- Se mueve tras cada decisión del pull que deja el disco en esa versión **y tras cada subida propia** (PUT o
  salto por idéntico: `recordPushedBase`, con el texto); un DELETE la borra (`forgetRemoteBase`).
- Se poda a los paths presentes en el tree, salvo los que este dispositivo subió después del listado y los de
  ficheros que siguen en disco (sin su base, lo que GitHub borró parecería nuevo aquí).

### `emptyFileRepairDone`

Flag one-shot (ausente = pendiente): la reparación única de ficheros vaciados ya corrió y restauró todo
(§ "Ficheros de más de 1 MB").

## Metadatos de raíz

`METADATA_FILENAMES` (en `githubSync.ts`): los JSON de raíz (grupos, carpetas, colores de sección, orden,
plantillas, fragmentos, `ui-settings.json`), todos con push debounced + pull.

- La lista tiene espejos que hay que mantener al añadir un JSON de raíz: `CLOUD_METADATA_FILENAMES`
  (`cloudSyncLogic.ts`; si el JSON es un array de objetos con `id`, valorar también
  `CLOUD_MERGEABLE_METADATA`), `RESERVED_ROOT_NAMES` (`main.ts`) y el CLI (`cli/noteflow.js`:
  `CLOUD_METADATA_FILES`, comparado con el de escritorio por un test de interop, y
  `CLOUD_MERGEABLE_METADATA`; su `METADATA_FILES` de GitHub es más corto: no lleva templates ni snippets).
- **Clientes antiguos:** un desktop o CLI anterior que reciba de Cloud un JSON de raíz que no conoce lo salta
  como `unsafe remote path skipped` (error de ese pull, no se reintenta); por GitHub lo ignora (ni lo pullea
  ni lo borra en el espejo).

### Pull de metadatos

`planGithubMetadataPull` (puro en `electron/githubMetadata.ts`; tests en
`tests/electron/githubMetadata.test.ts`, `githubConditionalSync.test.ts` y `tests/sync/metadataSync.test.ts`).
La base es la del almacén compartido (`.agents/context/sync.md` § "Metadatos de raíz con base").

- Solo hace GET de un json cuyo sha del tree difiere de su base o, con el sha igual, si el fichero **falta en
  local** (la app nunca los borra: se restaura desde el remoto). Con el sha igual a la base y el fichero local
  distinto (lo cambió otro proceso: el CLI sin red, un editor) y sin subida en camino, lo **sube** encima de
  esa base.
- **Con base:** solo cambió GitHub → gana el remoto; cambiaron los dos → fusión a tres vías
  (`mergeMetadata`) con el texto de la base (del almacén o pedido por sha) y el resultado se sube; sin texto
  de base, unión con **lo local ganando** los choques (es lo que aún no se subió) y la versión de GitHub
  guardada aparte. La subida es condicionada a esa base: una edición dentro del debounce que choque con una
  versión remota bajada entretanto se rechaza y el pull la fusiona.
- **Sin base** (primer connect, también a un repo que ya usó otro dispositivo; reconectar tras
  `disconnectGitHub`; estado perdido; un json que reaparece en el remoto): la regla del primer pull de Cloud
  con su mismo `planMetadataPull` (`firstPull: true`). Copia de lo local que se vaya a sobrescribir en
  `userData/github-metadata-backups/<ISO ':'→'-'>/` (fuera del dir de notas; si la copia falla, **no se
  sobrescribe** ni se cachea y el siguiente pull reintenta); los `CLOUD_MERGEABLE_METADATA` reciben la
  **unión por `id` prefiriendo el remoto**; los que no son arrays con `id` toman el remoto (con copia). Si lo
  que queda en disco difiere del remoto, el pull lo sube (`schedulePushUnguarded`, journalado). Se cachea el
  sha remoto como base igualmente. Motivo: ganar el remoto perdía en silencio grupos, carpetas y plantillas
  locales.
- Cuando lo local gana un choque sin texto de base, o se pierde un reordenado del remoto, la versión de
  GitHub se guarda en los backups como `<fichero>.remote.json`. Se loguean solo recuentos. Aplica también con
  Cloud activo (el pull inicial del connect de GitHub): unir es estrictamente mejor que sobrescribir.
- Hueco conocido: este pull de metadatos de la app escribe sin el lock del fichero y sin escritura atómica
  (los comandos del CLI y los pulls de Cloud sí los usan).

## Ficheros de más de 1 MB

`GET /repos/{o}/{r}/contents/{path}` (media type por defecto) solo incluye el contenido hasta 1 MB: entre 1 MB
y 100 MB responde **200 con `content: ""`, `encoding: "none"`** y el `sha`/`size` reales. Las secciones
llevan las imágenes como data URIs base64 y pasan de 1 MB. Decodificar ese `content` daba `''`: el pull
escribía la sección vacía y cacheaba el sha real como base, y el siguiente push subía la versión vacía a
todos los dispositivos (pérdida real de datos).

### Lectura

`getRemoteFile` (app y su espejo en el CLI) devuelve el texto **completo** o `null`. Usa el contenido inline
solo si es base64 y su longitud en bytes coincide con `size` (`decodeContentsApiFile`, en
`electron/githubContents.ts`); si no, baja los bytes por la **Git Blobs API** (`GET git/blobs/{sha}`, base64
hasta 100 MB) y exige que **los bytes** den ese sha (`decodeGitBlob`). Un fichero realmente vacío (`size: 0`)
es `''`.

### Fail-closed

Nunca se escribe texto vacío o parcial de un fichero remoto no vacío; todo `null` es «no reconciliado»: el
pull no escribe ni cachea.

- La escritura completa de una carpeta (remoto más nuevo) baja **todas** las secciones **antes** de escribir
  nada; si una falla, la carpeta queda intacta e `incomplete`.
- Tras las descargas, re-comprobación síncrona antes de escribir: si este dispositivo subió algo a la carpeta
  desde el listado (`dirMutatedSince`) o el `note.md` local cambió desde la decisión, no escribe ni cachea
  nada e `incomplete`.
- La migración remota v1→v2 no borra un plano que no pudo leer (`.agents/context/note-format.md` § "Migración v1 → v2").
- El CLI: `noteflow pull` igual (baja todo antes de escribir; si falla, error para esa nota) y
  `githubResolveConflictDir` devuelve `null` sin tocar nada.

### Reparación única de ficheros vaciados

- **App:** `planEmptyFileRepair` (`syncState.ts`), en el pull antes del bucle de carpetas y solo con GitHub
  activo: ficheros del tree (de nota y metadatos) con el local de **0 bytes**, base cacheada **no vacía** y
  blob remoto no vacío se re-bajan (exigiendo el sha del listado), se cachean y se **completa su `upsert`
  pendiente** (el pull viejo podía haber journalado el vacío). Una sección vaciada a propósito y aún sin subir
  reaparece una vez: aceptable frente a perder imágenes. `emptyFileRepairDone` solo se pone con listado
  completo y todos los candidatos restaurados.
- Mientras falte, **red en el push** (`shouldHoldBackEmptyUpload` en `upsertRemoteFileNow`): una subida
  condicionada de contenido vacío sobre un remoto no vacío que **sigue siendo la base** se retiene como
  `RemoteChangedError` (op `stale`, se pide pull, que repara).
- **CLI:** `repairEmptiedFiles` en `noteflow pull` (flag en `cli-github-state.json`; **sin** condición de
  base, porque el pull del CLI nunca guardó base para el fichero vaciado). Hasta que corra,
  `upsertRemoteFile` **rechaza** subir un fichero vacío sobre contenido no vacío en GitHub (`… run 'noteflow
  pull' once …`, que avisa de que el pull restaura el contenido de GitHub y, si el vaciado era intencionado,
  hay que volver a vaciarlo). El CLI tampoco repara con Cloud activo (`githubConditionalActive`).
- Huecos: lo que ya se subió vacío no se recupera solo (el blob anterior sigue en el historial de git, por su
  sha), ni se detecta un dispositivo envenenado cuyo usuario ya editó la sección vaciada (esa edición se sube
  sin obstáculo; recuperación desde el historial de git).

### Timeout

`githubRequest` (app y CLI) usa un timeout de inactividad de socket **escalado con el cuerpo enviado**
(`githubRequestTimeoutMs` en `electron/githubContents.ts`): un PUT de varios MB se escribe de golpe y GitHub
tarda en commitearlo. Las descargas siguen con el timeout base (cada `data` reinicia el temporizador).
`githubAuthPost` y las requests de Cloud no cambian.

Las comparaciones por sha (salto por idéntico, `planGithubDirMerge`, base por blob) no dependen del tamaño.
Tests: `tests/electron/githubLargeFiles.test.ts` y `tests/cli/githubMerge.test.ts` (fakes con umbral
configurable).

## Autosync

`startAutoSync` en `main.ts`; decisiones puras en `electron/githubAutoPull.ts`
(`tests/electron/githubAutoPull.test.ts`); E/S en `githubSync.autoPullNotes`. Mientras esté conectado (y
Cloud apagado), cada tick drena primero el journal (`retrySyncJournal`); si quedan mutaciones en vuelo, se
salta el pull; si no, `autoPullNotes`. El **sync manual** (`githubManualPull`: «Sync now» de Ajustes y el
botón de la titlebar) drena y luego hace el pull completo, sin posponerse por mutaciones en vuelo ni pasar
por el atajo del HEAD.

- **Cadencia adaptativa:** temporizador encadenado (nunca dos ticks a la vez), con intervalo corto si alguna
  ventana de NoteFlow tiene el foco y largo si no (constantes en `githubAutoPull.ts`). Al ganar el foco se
  lanza un tick inmediato, salvo que haya uno en curso o el último empezara hace < 5 s
  (`shouldRunFocusTick`). `stopAutoSync` sube una generación para que un tick que sobreviva a un stop/start no
  reprograme un segundo bucle.
- **Comprobación barata del HEAD:** antes del árbol, `GET /repos/{o}/{r}/git/ref/heads/{branch}`
  (`fetchRemoteHead`) con `If-None-Match: <ETag guardado>`. **304** (no consume rate limit) o **200 con el
  mismo commit** ⇒ no se pide el árbol ni se emite nada; otro commit, sin sha o error (red, 404 rama, 409
  repo vacío) ⇒ pull normal. Si ya hay otro pull en curso, el tick se retira.
- **Pull completo igualmente** (`planAutoPull` → `full`) si no hay HEAD confirmado (primer tick tras
  arrancar: el estado vive solo en memoria), si es de otra conexión (clave `owner/repo#rama`), si
  `needsFullReconcile` o el pull inicial no está `ok`, y si el último pull completo confirmado tiene ≥ 5 min
  (`GITHUB_FULL_PULL_MAX_AGE_MS`): así lo que el pull hace además de bajar cambios (limpiar `syncError`,
  caducar notas temporales, catch-up, ops `stale`) nunca espera más de eso.
- **Invariante de «visto»:** se guarda el commit + ETag **leídos antes del pull** y solo se confirman si ese
  pull terminó **completo** (`headToConfirm`: sin `errors` ni `incomplete`). Un pull fallido o incompleto
  deja el HEAD sin confirmar; un tick saltado por mutaciones en vuelo no toca nada. **Nunca** se confirma el
  commit de un push propio (podría tapar un commit ajeno intermedio): tras un push el siguiente tick pide el
  árbol una vez. `invalidateSeenHead` lo olvida (y una época descarta lo que confirmaría un pull en curso) en
  `disconnectGitHub`, `resetStateStrict` y `markNeedsFullReconcile`; cambiar de repo o rama no necesita
  llamada (cambia la clave).

## `initialPullStatus` y migración remota

- `initialPullStatus` (`pending | ok | failed`) gatea los pushes hasta que el primer pull tenga éxito. Se
  queda en `pending` mientras haya una elección de origen pendiente
  (`.agents/context/sync/origin.md` § "Puerta de GitHub").
- Migración remota: `migrateRemoteToV2IfNeeded(notesDir)`, en
  `.agents/context/note-format.md` § "Migración v1 → v2".
