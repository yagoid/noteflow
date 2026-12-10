# NoteFlow Cloud: cliente CLI

- [Cliente CLI (headless)](#cliente-cli-headless)
- [Sesión y claves](#sesión-y-claves)
- [Estado propio y dueño de la cuenta](#estado-propio-y-dueño-de-la-cuenta)
- [Origen del dir de notas en el CLI](#origen-del-dir-de-notas-en-el-cli)
- [Subidas y journal mínimo (`pendingUpserts`)](#subidas-y-journal-mínimo-pendingupserts)
- [Pull del CLI](#pull-del-cli)
- [Fusión en tres vías en el CLI](#fusión-en-tres-vías-en-el-cli)
- [Residuales del CLI](#residuales-del-cli)

## Cliente CLI (headless)

`cli/noteflow.js` lleva su propio cliente Cloud (`noteflow cloud login|logout|status|setup|push|pull`), sin
dependencias (webcrypto + `fetch` de Node ≥ 18). Uso de cara al agente: `cli/noteflow-cli/SKILL.md`.

- **Cripto y mapeo son puertos 1:1** de `electron/cloudCrypto.ts` y `electron/cloudSyncLogic.ts` (mismos
  parámetros); interop comprobada por round-trip contra los módulos compilados de `dist-electron/`
  (`tests/cli/cloudInterop.test.ts`). Al importarse con `require`, el CLI exporta sus funciones puras para los
  tests.
- `CLOUD_METADATA_FILES` lista los **7** JSON de raíz (el `METADATA_FILES` de GitHub del CLI tiene 5, sin
  `templates.json` ni `snippets.json`). También espeja `CLOUD_MERGEABLE_METADATA`, **sin test que lo compare**:
  al cambiarlo en la app, cámbialo a mano aquí.
- **Prioridad de Cloud sobre GitHub** (espejo de `syncProvider.ts`): con `cliCloud.enabled` + sesión,
  `noteflow push/pull/status` y el sync automático de los comandos van a Cloud y no tocan GitHub.

## Sesión y claves

- **Sesión propia:** `settings.cliAccount = {email, userId, refreshToken}` (base64 plano, mismo trade-off que
  el token de GitHub del CLI; `chmod 0600` best-effort en POSIX). **Nunca comparte `settings.account`** con la
  app: GoTrue rota el refresh token en cada uso y compartirlo los deslogearía mutuamente. El token rotado se
  persiste **antes** de usar el access token; un 400/401 del refresh borra `cliAccount` («Session expired»).
  Un access token por invocación.
- La única lectura de `settings.account` es la pista `desktopApp` de `status --json` (presencia de la sesión y
  email; nunca el token; `.agents/context/cli/auth-install.md` § "Pista `desktopApp` en `status --json`"). Login en dos pasos sin stdin para agentes: `.agents/context/cli/auth-install.md`.
- **La DEK se obtiene en cada invocación y nunca se cachea en disco** (ni la passphrase): managed →
  `cloud-keys/unlock` en cada ejecución; e2ee → `NOTEFLOW_CLOUD_PASSPHRASE` o prompt con eco oculto (una entrada
  con forma de recovery code se trata como tal). Motivo: en e2ee la máquina no debe custodiar la clave; ese es
  el contrato del modo privado en una caja headless.
- **`cloud setup` = solo managed** (409 si ya hay claves). El setup e2ee (recovery code que se muestra una vez)
  es exclusivo de la app.
- **Pull tras `cloud login`:** solo con claves managed (se desbloquea sin prompt) encadena un `cmdCloudPull()`
  best-effort (un fallo se informa sin invalidar la sesión; `--no-pull` lo omite). Con e2ee o sin claves no hay
  pull: pediría la passphrase en mitad del login.

## Estado propio y dueño de la cuenta

- `settings.cliCloud = {enabled, pullSeq, lastSync, userId, pendingUpserts, forceUpserts, pendingDirDeletes,
  pullRetry, basesBootstrapped, basesBootstrapPending}` (más `pullCursor` heredado hasta el primer pull por
  `seq`). Cursor y `lastSync` son independientes de `settings.cloudSync`: cada cliente reconcilia por su cuenta.
  Las bases por fichero son las del almacén compartido con la app.
- `userId` es el **dueño** de ese estado y sobrevive al `logout` (que solo borra `cliAccount`): un re-login con
  la misma cuenta retoma en incremental. Con **otra** cuenta, `cliCloudForUser` descarta cursores, pendientes,
  retry set y flags de bootstrap, y `bindCliCloudToAccount` vacía las bases de esa cuenta (`clearCliCloudBases`):
  un watermark ajeno saltaría, por `seq > pullSeq`, todas las filas de la cuenta nueva por debajo. Se aplica en
  `cloud login` (antes del pull automático) y al inicio de todo pull o reconcile.
- Nada más queda ligado a la cuenta en disco: DEK, claves por nota y access token viven solo en memoria.

### Dueño desconocido

Estado de antes de guardar `userId`: en `cloud login` el dueño es el `userId` de la sesión anterior si seguía
abierta (re-login sin logout) y se reinicia solo si es otra cuenta. Sin sesión anterior, o en un pull con
sesión activa, se **adopta** la cuenta actual sin reiniciar. Motivo: reiniciar no es gratis; sin estado el pull
filtra `deleted=eq.false`, pierde las lápidas antiguas (las notas borradas en otro sitio se quedan en disco) y el
siguiente push las resucita en remoto. Adoptar solo falla para quien cambió de cuenta antes de existir esta
regla, y el coste es esconder notas antiguas (intactas en remoto), no destruir datos. La app aplica la misma
regla (`.agents/context/cloud/engine.md` § "Dueño de la cuenta").

## Origen del dir de notas en el CLI

Identidad `{kind: 'cloud', userId: cliAccount.userId, email}` frente a `settings.syncOrigin.cloud` (compartido
con la app). Modelo y reglas: `.agents/context/sync/origin.md`. Lo propio del CLI:

- **Siembra** sin `syncOrigin.cloud` (`cloudOriginSeed`): `settings.cloudSync.userId` de la app, si no
  `cliCloud.userId`, si no, en `cloud login`, el `userId` de la sesión anterior; se persiste antes de decidir. Sin
  ninguno se adopta la cuenta que entra. Con `NOTEFLOW_NOTES_DIR` distinto del dir por defecto no se siembra ni
  se escribe nada (el estado Cloud de settings es del dir por defecto).
- **Puerta cerrada** (otra cuenta + notas sincronizables, `evaluateCloudOrigin`): ni pull
  (`cloudPullNow`/`cloudEnsureReconciled` lanzan), ni push (`cloud push`/`cloud pull` y `history --restore`, este
  antes de cualquier petición, salen con exit 1; las escrituras de los comandos y los borrados se quedan en local
  con «Not synced to NoteFlow Cloud» / «Not deleted on NoteFlow Cloud»), ni `bindCliCloudToAccount`: la puerta va
  antes, así el cursor y las bases de la cuenta anterior siguen intactos y `cloud logout` cancela sin perder nada.
  `cloud login` a otra cuenta guarda la sesión, activa `cliCloud.enabled` y explica, sin reset ni pull (exit 0).
- **Adopción estricta** (`adoptCloudOrigin`, mismo orden que la de GitHub): settings legible → borrar
  `cli-cloud-state.json` y vaciar el almacén de bases de esa cuenta, propagando errores → **una** escritura de
  settings con `cliCloud = cliCloudReset(…)` y `syncOrigin.cloud = {userId, email, notesDir}`; rechaza si
  `cliAccount` cambió entretanto.
- **Resolver:** `cloud login --merge` (solo en el paso `--code` o interactivo), `noteflow origin merge` (con
  Cloud activo en el CLI) o `cloud logout`. `cloud status --json` lo muestra en `cloud.origin`.
- Residual: si falla la escritura de settings tras borrar `cli-cloud-state.json`, el origen sigue siendo el
  anterior y la puerta cerrada, pero `basesBootstrapped: true` queda sin bases (las subidas de esas notas caen a
  la regla de fechas hasta el siguiente pull que las fije).
- Residual (divergencia aceptada con la app): sin `syncOrigin.cloud` todavía, un `cloud login` a otra cuenta
  **bajo override** deja la puerta abierta y `bindCliCloudToAccount` reescribe `cliCloud.userId`; al volver al dir
  por defecto (sin `cloudSync.userId` de la app) la cuenta nueva se adopta sin preguntar. La app cierra su caso
  grabando al dueño que se va como origen del dir por defecto antes del reset; el CLI no persiste esa siembra.

## Subidas y journal mínimo (`pendingUpserts`)

- El CLI no tiene cola de reintentos (cada subida es síncrona dentro del comando), pero recuerda las **fallidas**
  en `cliCloud.pendingUpserts` (`nextPendingUpserts`): las escrituras de los comandos, `cloud push` y la re-subida
  del pull añaden lo que no llegó y lo quitan al subir. Motivo: la siguiente subida correcta de otra nota mueve
  `lastSync` por encima de la edición fallida, y sin el registro el pull la borraría con una lápida.
- Las escrituras de los comandos pasan por el ciclo NoteWrite (`.agents/context/cli/core.md` § "Escrituras del
  CLI: NoteWrite"): suben solo lo que escribió el comando, apuntado en `pendingUpserts` **antes** de cualquier
  petición, y antes se apunta cada versión en `sent`.
- **Subidas condicionadas** (`cloudPushFile`): la v2 con la base de lo que el disco tiene (sin base: `0` para un
  JSON de raíz o un `agent.md`, `null` para el resto; un `agent.md` sobre una lápida sube encima de su `seq`);
  404/`PGRST202` → la 0011 el resto de la invocación y, si tampoco, upsert directo (cada fallback avisa una vez).
  Una subida stale se informa con `STALE_UPLOAD_HINT` («a newer version is on NoteFlow Cloud — run 'noteflow
  pull', then 'noteflow push'»), no como fallo; no mueve `lastSync` y queda en `pendingUpserts`.
- **`forceUpserts`** (⊆ `pendingUpserts`): los ficheros de una carpeta conservada sobre una lápida, apuntados en
  la misma escritura que avanza `pullSeq`; se suben forzados hasta que llegan (si no, un reintento condicionado
  quedaría stale para siempre). Salen al subir bien, al reconciliar la carpeta y al cambiar de cuenta.
- **Qué sube `noteflow push`** (`cloudFilesToUpload`): lo pendiente y, con base, lo que difiere de ella; sin
  base, siempre. Salvo lo que otro comando está enviando (`sayInFlightElsewhere`) y las notas con filas en el
  retry set (`dirsPendingRetry`: pueden estar a medio aplicar, y subirlas mandaría la sección vieja con el
  `updated` nuevo). Las carpetas con un borrado de sección por hacer van como escritura (borrado primero).
- Un 403 en un upsert corta el push con el mensaje de suscripción. Los borrados son lápidas con fallback a
  `DELETE` físico en 403; el listado de `noteflow delete` (`cloudListRemotePaths`) pagina por keyset como la app.
- Al empezar se descartan las entradas cuyo fichero local ya no existe.

## Pull del CLI

- **Puerta de pull inicial:** sin `pullSeq`, `pullCursor` ni `lastSync`, la primera subida ejecuta antes un pull
  («First Cloud reconcile…»): un disco viejo no machaca un remoto más nuevo.
- Pull incremental idéntico al de la app (`planPullQuery`, `nextPullSeq`, regla de secciones sueltas, borrado de
  una carpeta solo si todo sigue en su base), paridad en `tests/cli/cloudInterop.test.ts`. `cloud status --json`
  expone `pullSeq`.
- **Lápida del ancla** con alguna subida pendiente bajo `<dir>/` → la nota no se borra y se re-sube entera. Toda
  la carpeta se marca pendiente **en la misma escritura que avanza `pullSeq`**, sobre la lista leída en ese
  momento (para no perder fallos de otro proceso del CLI): si la re-subida se interrumpe, la lápida ya no vuelve
  a llegar y solo ese registro protege la carpeta. Lápida de una sección suelta pendiente → se salta.
- **No replicado:** la regla «todas stale ⇒ borrar» (`'lost'`) de la app; `pendingUpserts` no distingue subidas
  rechazadas de fallidas, así que siempre conserva. Tampoco aplica `force` a la lápida de una sección con subida
  pendiente: `noteflow push` la re-sube condicionada y puede quedar stale.
- Cuando el pull aplica una carpeta o deja una sección igual al servidor, quita esas entradas de `pendingUpserts`
  (`dropReconciledPending`, en la escritura que avanza `pullSeq`).
- **Retry set** en `cliCloud.pullRetry`, con las mismas funciones puras y topes que la app.
- **Metadatos:** la misma decisión que la app (`planCloudMetadataRow`); sin base, copia del JSON local a
  `<dir de ajustes del CLI>/cloud-metadata-backups/<ISO>/` y unión por `id` prefiriendo lo remoto. Los comandos
  `group …`/`folder …` suben al momento, bajo el lock de cada fichero.
- **Copias de conflicto** (carpetas sin base de ancla): mismas reglas con `pendingUpserts` (idioma según
  `settings.language`); la copia sube con `cloudPushFile` y se imprime `Conflict: local changes kept as "…"`. Una
  sección fusionada con marcas imprime `Merged with conflicts: "…" — both versions kept, look for the ⚠️
  markers`. Dedupe: al crear la copia la carpeta pasa a `reconciledDirs`.
- Tests de paridad: `tests/cli/syncState.test.ts` (guards), `tests/cli/cloudConditional.test.ts` (subidas
  condicionadas, retry set, cambio de cuenta), `tests/cli/conflictCopy.test.ts`.

## Fusión en tres vías en el CLI

Mismo diseño que la app (`.agents/context/cloud/pull.md` § "Fusión en tres vías por fichero"):

- **Bases** del almacén compartido con la app (`cloudStore(userId)`; `cli-cloud-state.json` queda como copia
  para un CLI anterior). Los cambios se acumulan en memoria (`setCliCloudBase`) y `flushCliCloudBases` los aplica
  **condicionados a la base que el proceso vio** (`applyBaseMoves` bajo el lock del almacén): una base más vieja
  no pisa la que otro proceso acaba de guardar. En el pull el flush va antes de la escritura que avanza `pullSeq`
  (si falla, el pull no avanza); en las subidas es best-effort con aviso. `refreshCliCloudBases` olvida lo leído
  al empezar cada operación (un `noteflow run` vive horas).
- **Código compartido:** la fusión de secciones y de `agent.md`, la de `note.md` (`mergeAnchorTexts`,
  `settleAnchorUpload`), la de metadatos y el almacén de bases van **generados** desde `electron/`
  (`scripts/gen-cli-section-merge.cjs`). El resto son **espejos puros a mano** (comentario «Pure mirror of …»):
  `hashForBase`, `classifyBaseUpsert`, `planFileReconcile`, `planThreeWayDir` (+ `planLegacySection`,
  `keepAliveSections`, `agentDocWithLineStates`), `sectionDeletesAwaited`, `revivedChanges`/`revivedSettledBy`,
  `filesNeedingCatchUp`, `needsBasesBootstrap`, `planPullQuery`, `synthesizeBootstrapBases`,
  `parseBootstrapPending`/`nextBootstrapPending`, `buildConflictCopy` y `planCloudMetadataRow`. Al cambiar uno en
  la app hay que cambiar su espejo; `tests/cli/cloudThreeWay.test.ts` compara `planThreeWayDir` en una rejilla de
  variantes local × remota.
- **El CLI no tiene librería YAML:** lee el `note.md` como bloques de texto (como `anchorMerge.ts`); lo que no
  entiende con seguridad es **ilegible** y, en conflicto, va a copia de la carpeta entera, nunca a una fusión que
  pierda una sección o un `aiHidden`.
- **Journal = `pendingUpserts`:** en `planThreeWayDir` son a la vez los pendientes y los stale (el CLI no tiene
  drain: lo que deba subir lo sube el propio pull); `inFlightHashes` = sus versiones de `sent`. Lo que el plan
  manda subir se apunta en la escritura que avanza `pullSeq` y se sube después; las entradas pendientes de la
  carpeta que el lote no tocó también se suben ahí (secciones antes que el `note.md`).
- **Pull** (`cloudPullNow` → `cloudReconcileDirThreeWay`): como la app, bajo el lock de la nota. Una carpeta
  cifrada aquí que aún no ha subido, con el `note.md` remoto en claro, se deja como está (su cifrado gana,
  `.agents/context/sync.md` § "La edición gana al borrado"); una sección en claro suelta junto a un `note.md`
  cifrado no se escribe.
- **Bootstrap** (`needsBasesBootstrap(cliCloud)`): `cloudEnsureReconciled` lo trata como la puerta de pull
  inicial, antes de la primera subida tras actualizar («One-time Cloud sync upgrade…»). Lo mismo cuando el
  almacén se leyó del `.bak` (`checkCloudStateCopy` quita `basesBootstrapped`).

## Residuales del CLI

- Sin flag `conflictCopied`: un aplicado que falla a medias tras crear una copia puede copiar otra vez en el
  reintento; un CLI matado antes de la escritura final también.
- Un `note.md` con YAML que el lector de bloques no entiende va a copia de la carpeta entera (la app fusionaría
  algunos de esos casos).
- Las subidas de los comandos sin bootstrap y **sin red** se quedan apuntadas; el bootstrap corre en el
  siguiente comando con red.
- Pruebas extremo a extremo (servidor en memoria con la semántica de 0011/0014, cripto y ficheros reales):
  `tests/cli/cloudThreeWayPull.test.ts`; la convivencia con la app sobre el mismo almacén:
  `tests/cli/cloudAppBases.test.ts` y `tests/sync/sharedBasesCases.test.ts`.
