# NoteFlow Cloud: cliente CLI

## Cliente CLI (headless) — implementado

`cli/noteflow.js` incluye su propio cliente Cloud (grupo `noteflow cloud
login|logout|status|setup|push|pull`), sin dependencias (webcrypto + `fetch` de Node ≥18):

- **Sesión propia:** `settings.cliAccount = {email, userId, refreshToken}` (base64 plano, mismo
  trade-off que el token de GitHub del CLI; `chmod 0600` best-effort en POSIX). **Nunca comparte
  `settings.account`** con la app: GoTrue rota el refresh token en cada uso y compartir sesión los
  deslogearía mutuamente. El token rotado se persiste **antes** de usar el access token; un 400/401
  del refresh borra `cliAccount` ("Session expired"). Un access token por invocación (proceso
  one-shot, sin single-flight). Además del login interactivo hay uno **en dos pasos sin stdin**
  para agentes (`cloud login <email> --send-code` y luego `--code <código>`, v2.6.0; detalle en
  `.agents/context/cli/core.md` § CLI). La única lectura de `settings.account` es la pista `desktopApp` de
  `status --json` (solo presencia de la sesión + email en claro, nunca el token).
- **Estado propio:** `settings.cliCloud = {enabled, pullSeq, lastSync, userId, pendingUpserts, forceUpserts,
  pendingDirDeletes, pullRetry, basesBootstrapped, basesBootstrapPending}` (más un `pullCursor` legado hasta
  el primer pull por seq; `heldUpserts`, de CLI 2.26, ya no se usa y se quita; las bases por fichero son las
  del almacén compartido con la app, ver "Fusión en tres vías" abajo) — cursor/lastSync del CLI, independientes de
  `settings.cloudSync` (cada cliente reconcilia por su cuenta). `userId` es el **dueño** de ese
  cursor y sobrevive al `logout` (que borra `cliAccount` pero conserva cursor/lastSync/userId): un
  re-login con la **misma** cuenta retoma incremental; con **otra** cuenta `cliCloudForUser`
  descarta `pullSeq`/`pullCursor`/`lastSync`/`pendingUpserts`/`forceUpserts`/`pendingDirDeletes`/`pullRetry` y los flags de bootstrap (y `bindCliCloudToAccount` vacía las bases de esa cuenta: `clearCliCloudBases`) → el siguiente pull es completo (un watermark ajeno
  saltaría, por `seq > pullSeq`, todas las filas de la cuenta nueva por debajo de él). Se aplica en `cloud login` (antes del pull automático) y al inicio de todo pull/reconcile
  Cloud (`bindCliCloudToAccount`).
  - **Dueño desconocido** (estado de antes de guardar `userId`): en `cloud login` se toma como dueño
    el `userId` de la sesión anterior si seguía abierta (re-login sin logout) → reinicia solo si es
    otra cuenta. Si no hay sesión anterior (o en un pull con sesión ya activa) se **adopta** la
    cuenta actual **sin** reiniciar. Motivo: reiniciar no es gratis — sin ningún estado el pull filtra
    `deleted=eq.false`, pierde los tombstones antiguos (las notas borradas en otro sitio se quedan en
    disco) y el siguiente push las **resucita** en remoto (upsert `merge-duplicates` con
    `deleted=false`). Adoptar solo falla para quien cambió de cuenta antes de esta regla, y el coste
    es esconder notas antiguas (intactas en remoto), no destruir datos. Nada más queda ligado a la cuenta en disco: la DEK, las claves por
  nota y el access token viven solo en memoria del proceso. La app de escritorio hace el mismo
  reinicio con `settings.cloudSync.userId` (ver "Dueño de la cuenta" en "Sync engine").
- **Origen del dir de notas (CLI 2.14.0):** identidad `{kind:'cloud', userId: cliAccount.userId,
  email}` frente a `settings.syncOrigin.cloud` (compartido con la app en Windows; espejo puro y regla
  en `.agents/context/sync/provider.md` § "El CLI con GitHub" y § "Origen del dir de notas"). Sin `syncOrigin.cloud` el origen
  se **siembra** con el dueño previo (`cloudOriginSeed`: `settings.cloudSync.userId` de la app, si no
  `cliCloud.userId`, si no —en `cloud login`— el `userId` de la sesión anterior, el mismo
  `presumedOwner` de `cliCloudForUser`) y se persiste antes de decidir; sin ninguno se adopta la cuenta
  que entra. Regla de `notesDir` (en `.agents/context/sync/provider.md` § "El CLI con GitHub"): un registro de otro dir de
  notas no se usa ni se reescribe y, con `NOTEFLOW_NOTES_DIR` distinto del dir por defecto, **no** se
  siembra ni se escribe nada (el estado Cloud de settings es del dir por defecto). ⚠️ Residual (solo en
  el CLI — divergencia conocida y aceptada con la app): sin `syncOrigin.cloud` todavía (settings
  anteriores a CLI 2.14.0), un `cloud login` a otra cuenta **bajo override** deja la puerta abierta y
  `bindCliCloudToAccount` reescribe `cliCloud.userId` con la cuenta nueva: se pierde la fuente de la
  siembra y, al volver al dir por defecto (sin `cloudSync.userId` de la app), la cuenta nueva se adopta
  sin preguntar. Estrecho (cambio de cuenta bajo override antes de que ningún sync del dir por defecto
  haya escrito el registro). La app cierra su caso equivalente grabando al dueño que se va como origen
  **del dir por defecto** antes del reset, también desde un override (`bindCloudSyncToAccount`; `sync.md`
  § "Un registro por dir de notas"); el CLI no persiste esa siembra antes de su bind. Otra cuenta + notas
  sincronizables ⇒ puerta cerrada (`evaluateCloudOrigin`): ni pull
  (`cloudPullNow`/`cloudEnsureReconciled` lanzan), ni push (`cmdCloudPush`/`cmdCloudPull` y `history
  --restore` —este antes de cualquier petición; listar, `--show` y `--dry-run` sí— salen con exit 1; `syncPushNoteFiles` y los borrados se quedan en local con `Not synced to
  NoteFlow Cloud` / `Not deleted on NoteFlow Cloud`) y, sobre todo, **ni `bindCliCloudToAccount`**: la
  puerta va antes, así el cursor y las bases de la cuenta anterior siguen intactos y `cloud logout`
  cancela sin perder nada. `cloud login` a otra cuenta (`finishCloudLogin`) guarda la sesión, activa
  `cliCloud.enabled`, informa de las claves y **no** hace ni el reseteo ni el pull: explica y sale con 0.
  Adopción estricta (`adoptCloudOrigin`, mismo orden que la de GitHub): settings legible → borrar
  `cli-cloud-state.json` y vaciar el almacén de bases de esa cuenta, propagando errores (los textos de
  base quedan sin referencias y la poda de un pull los limpia) → **una** escritura de settings con `cliCloud =
  cliCloudReset(…)` (el reseteo de `cliCloudForUser` al cambiar de cuenta, extraído) y `syncOrigin.cloud
  = {userId, email, notesDir}`; rechaza si `cliAccount` cambió entretanto. ⚠️ Residual: si falla esa
  escritura de settings tras borrar `cli-cloud-state.json`, el origen sigue siendo el anterior y la puerta
  cerrada, pero `cliCloud.basesBootstrapped: true` queda sin bases (sin bootstrap, las subidas de esas
  notas caen a la regla por timestamp hasta el siguiente pull que las fije). Resolver: `cloud login
  --merge` (solo en el paso `--code` o interactivo; con `--send-code` es error),
  `noteflow origin merge` (con Cloud activo en el CLI) o `cloud logout`. `cloud status --json` lo
  muestra en `cloud.origin`.
- **DEK por invocación, jamás cacheada en disco** (ni la passphrase): managed → `cloud-keys/unlock`
  en cada run; e2ee → passphrase de `NOTEFLOW_CLOUD_PASSPHRASE` o prompt interactivo con eco oculto
  (un input de 30 chars normalizados del alfabeto se trata como recovery code). En e2ee la máquina
  no debe custodiar la clave — ese es el contrato del modo privado en una caja headless.
- **`cloud setup` = solo managed** (deposita la DEK en la Edge Function; 409 si ya hay claves); el
  setup e2ee (recovery code una vez) es exclusivo de la app de escritorio.
- **Crypto y mapeo = puertos 1:1 de `cloudCrypto.ts`/`cloudSyncLogic.ts`** (params idénticos;
  espejo `CLOUD_METADATA_FILES` con los **7** json de raíz — el `METADATA_FILES` de GitHub del CLI
  tiene 5, sin `templates.json` ni `snippets.json`; también espeja `CLOUD_MERGEABLE_METADATA`, sin test que lo compare). Interop verificada por round-trip contra los módulos compilados
  de `dist-electron/`. Cuando se importa como módulo (`require`), el CLI exporta esas funciones
  puras para tests.
- **Prioridad Cloud sobre GitHub** (espejo de `syncProvider.ts`): con `cliCloud.enabled` + sesión,
  `noteflow push/pull/status` y el sync automático por comando (`syncPushNoteFiles`, borrados)
  van a Cloud y NO tocan GitHub. Borrados = tombstones `PATCH deleted=true` con fallback a `DELETE`
  físico en 403; un 403 en un upsert corta el push completo con el mensaje de suscripción. El
  listado de `noteflow delete` (`cloudListRemotePaths`) pagina por keyset igual que la app
  (`collectSeqPages`, paridad en `tests/cli/cloudInterop.test.ts`).
- **Journal mínimo (`cliCloud.pendingUpserts`):** el CLI no tiene cola de reintentos (cada subida
  es síncrona dentro del comando), pero sí recuerda las subidas **fallidas**: `syncPushNoteFiles`,
  `cloud push` y la re-subida del pull añaden los relPaths que no llegaron al servidor y los quitan
  cuando suben bien (`nextPendingUpserts`, puro). Hace falta porque el hueco B existe igual: la
  siguiente subida OK de **otra** nota mueve `lastSync` por encima de la edición fallida (y eso se
  mantiene: no avanzar `lastSync` reabriría el bug de resurrección que ese bump evita). En el pull:
  - tombstone del **ancla** con alguna subida pendiente bajo `<dir>/` (`pendingUnderDir`, espejo de
    `shouldDeletionRuleSkipDir`) → la nota **no** se borra y, tras guardar el cursor, se re-sube la
    carpeta entera (resurrección intencionada, como la app); si la re-subida falla, se informa
    ("Run 'noteflow push' to retry") y sigue pendiente. **Toda la carpeta se marca pendiente en la
    MISMA escritura que avanza `pullSeq`** (sobre la lista leída en ese momento, no la del inicio del
    pull, para no perder fallos que registre otro proceso del CLI): si la re-subida se interrumpe
    (Ctrl-C, cuelgue), el tombstone ya no vuelve a llegar y solo ese registro mantiene la carpeta
    protegida y hace que `noteflow push` la re-suba entera — espejo de `requeueDirForUpload` de la
    app, que la apunta en el journal antes de guardar `pullSeq`;
  - tombstone de una **sección suelta** pendiente (`isPendingUpsert`, espejo de `hasPendingUpsert`) →
    se salta;
  - **subidas condicionadas** (ver también "Fusión en tres vías" abajo): las filas de nota van primero
    por la v2 (`cloud_upsert_file_v2`, con la base del fichero), 404/`PGRST202` → la 0011
    (`cloud_upsert_file`) el resto de la invocación y, si tampoco existe, upsert directo (cada
    fallback avisa una vez por invocación); la re-subida de la carpeta conservada tras un tombstone va
    **forzada**; una subida
    rechazada (stale) se informa como `not uploaded: a newer version is on NoteFlow Cloud — run
    'noteflow pull', then 'noteflow push'` (`STALE_UPLOAD_HINT`, el mismo remedio que el aviso de
    GitHub; no como fallo), no bumpea `lastSync` y queda en `pendingUpserts`. Cuando el
    pull aplica una carpeta **entera** (y pide también sus secciones listadas con subida pendiente)
    o deja una sección igual al servidor, quita esas entradas de `pendingUpserts`
    (`dropReconciledPending`, en la misma escritura que avanza `pullSeq`);
  - **retry set** (`cliCloud.pullRetry`, mismas funciones puras que la app: `mergeRetryRows`,
    `nextPullRetry` con los mismos topes, `countDroppedRetries`), escrito con `pullSeq`. `noteflow push`
    **se salta** las notas con filas en el retry set (`dirsPendingRetry`: pueden estar a medio
    aplicar, ancla nueva + sección vieja; subirlas mandaría la sección vieja con el `updated` nuevo) y
    lo avisa — espejo de los upserts que la app marca stale antes de aplicar;
  - **subida forzada persistida** (`cliCloud.forceUpserts` ⊆ `pendingUpserts`): los ficheros de una
    carpeta conservada tras un tombstone se apuntan en la misma escritura que avanza `pullSeq`; la
    re-subida del pull, `noteflow push` y la subida por comando los suben **forzados** hasta que
    llegan (si no, una re-subida fallida se reintentaría condicionada y quedaría stale para siempre).
    Sale al subir bien, al reconciliar la carpeta y al cambiar de cuenta;
  - **metadatos (paridad de I7 y P1):** la misma decisión que la app (`planCloudMetadataRow`, espejo):
    base en el almacén compartido, subida condicionada, tres vías con el texto de la base; sin base, el
    primer reconcile (copia del json local a `<dir de ajustes del CLI>/cloud-metadata-backups/<ISO>/` y
    unión por `id` prefiriendo lo remoto); con una subida pendiente, unión ganando lo local. Los comandos
    `group …`/`folder …` suben al momento (`syncMetadataWrite`), bajo el lock de cada fichero;
  - **no replicado:** la regla "todas stale ⇒ borrar" del tombstone del ancla — `pendingUpserts` del
    CLI no distingue subidas rechazadas (stale) de fallidas, así que conserva la carpeta como antes;
  - al empezar se descartan las entradas cuyo fichero local ya no existe (no protegen nada).
  `noteflow push` es el reintento (sube lo pendiente + lo que difiere de su base, ver abajo, y limpia
  lo que llega). Se borra al cambiar de cuenta
  (`cliCloudForUser`, como `pullSeq`). Paridad con los guards de la app en
  `tests/cli/syncState.test.ts`; la de subidas condicionadas, retry set y cambio de cuenta en
  `tests/cli/cloudConditional.test.ts`.
- **Fusión en tres vías por fichero (paridad con la app, 2026-11-04; bases compartidas desde CLI
  2.27.0).** Mismo diseño que "Fusión en tres vías por fichero" del Sync engine, con estas piezas propias
  del CLI:
  - **Bases** `{seq, hash}` por relPath: las del **almacén compartido con la app**
    (`<dir de ajustes del CLI>/sync-bases/<clave>/state.json`, `cloudStore(userId)`; `sync.md` § "Modelo del
    sync"). `cli-cloud-state.json` (`{userId, notesDir, sharedBases: true, bases}`) queda como **copia** para un
    CLI anterior. Los cambios se acumulan en memoria (`setCliCloudBase`) y `flushCliCloudBases` los aplica
    sobre el almacén **condicionados a la base que el proceso vio** (`applyBaseMoves` bajo el lock del
    almacén): una base más vieja ya no puede pisar la que otro proceso acaba de guardar. En el pull el flush
    va **antes** del `patchCliCloud` que avanza `pullSeq` (si falla, el pull no avanza nada); en las subidas
    es best-effort con aviso. `refreshCliCloudBases` olvida lo leído antes al empezar cada operación (un
    `noteflow run` vive horas). Textos de base: `cli-cloud-base-content/<hash>` (escribe ahí y lee también
    el `cloud-base-content/` de la app). Cambio de cuenta: `clearCliCloudBases` vacía el almacén de esa
    cuenta, borra `cli-cloud-state.json` y `cli-cloud-base-content/`, y `cliCloudForUser` quita
    `basesBootstrapped`/`basesBootstrapPending`. Con la app y el CLI en el mismo disco ya no hace falta la
    «base adoptada de la app» (`adoptAppCloudBases`, `floors`, `holdAppSyncedUploads`/`heldUpserts`,
    `readDesktopCloudState`, CLI 2.26.0), retirada en la etapa 7.
  - **Código compartido:** la fusión de secciones (`mergeSectionText`/`mergeAgentDoc`), la de `note.md`
    (`mergeAnchorTexts`, `settleAnchorUpload`), la de metadatos (`mergeMetadata`) y el almacén de bases
    (`baseStore.ts`) van **generados** desde `electron/` (`scripts/gen-cli-section-merge.cjs`); el resto son
    espejos puros a mano (comentario "Pure mirror of …", exportados para tests): `hashForBase`,
    `classifyBaseUpsert`, `planFileReconcile`, `planThreeWayDir` (+ `planLegacySection`, `keepAliveSections`,
    `agentDocWithLineStates`), `sectionDeletesAwaited`, `revivedChanges`/`revivedSettledBy`,
    `filesNeedingCatchUp`, `needsBasesBootstrap`, `planPullQuery(c, {bootstrapBases})`,
    `synthesizeBootstrapBases`, `parseBootstrapPending`/`nextBootstrapPending`, `buildConflictCopy` con
    `onlySections`, `planCloudMetadataRow`. **El CLI no tiene librería YAML**: el `note.md` se lee como
    bloques de texto (lo mismo que `anchorMerge.ts`); lo que no entiende con seguridad es **ilegible** (en
    conflicto, copia de la carpeta entera; nunca una fusión que pierda una sección o un `aiHidden`).
    Paridad en `tests/cli/cloudThreeWay.test.ts` (rejilla de variantes local×remota comparando el
    `planThreeWayDir` del CLI con el de la app).
  - **Journal = `pendingUpserts`.** En `planThreeWayDir`: `pendingUpserts` = sus entradas bajo la
    carpeta **y** `staleUpserts` = las mismas (el CLI no tiene drain: lo que deba subir lo sube el propio
    pull); `inFlightHashes` = sus versiones de `sent`. `settle` → `reconciledPaths` (`dropReconciledPending`,
    tras aplicar la carpeta sin error); `upload` → se apuntan en `pendingUpserts` (y las forzadas en
    `forceUpserts`) en la **misma** escritura que avanza `pullSeq` y se suben después con `cloudPushFile`; lo
    que llega sale de las listas, lo `stale` queda con el mensaje de siempre. `cmdCloudPull` imprime, tras su
    `Done: N pulled, D deleted, E errors`, `Uploaded N files with pending local changes` si subió algo.
    **Drain del pull:** las entradas pendientes de la carpeta que el lote no tocó también se suben ahí
    (secciones antes que el `note.md`).
  - **Pull (`cloudPullNow` → `cloudReconcileDirThreeWay`):** rama de tres vías cuando la carpeta existe en
    local y su `note.md` tiene base (o hay contexto de bootstrap), **después** de la lápida del ancla (la
    carpeta solo se borra si todo en ella sigue en su base; si no, o con una subida pendiente, se conserva y
    vuelve a subir encima de las lápidas — el CLI no tiene el caso `lost` de la app) y de "carpeta local
    inexistente". Pide antes de escribir las secciones listadas por el ancla remota que faltan en disco —
    fallo → `abortPull` —; copia primero (red de seguridad: solo las secciones no fusionables, o la carpeta
    entera si las anclas no se pueden fusionar; `Conflict: local changes kept as "…"`, y la sube), borrados,
    escrituras (secciones primero, por ítems; `note.md` el último; todo bajo el lock de la nota), bases; con
    marcas imprime `Merged with conflicts: "<título>" — both versions kept, look for the ⚠️ markers`. Una
    carpeta cifrada aquí que aún no ha subido, con el `note.md` remoto en claro (cambiara lo que cambiara),
    se deja como está (es de la app: su cifrado gana, `sync.md` § "La edición gana al borrado" → 7); una
    sección en claro suelta junto a un `note.md` cifrado no se escribe en disco.
  - **Subidas:** `cloudPushFile` usa la v2 con la base de lo que el disco tiene (sin base: `0` para un JSON de
    raíz o un `agent.md`, `null` para el resto; un `agent.md` sobre una lápida sube encima de su `seq`;
    número → nueva base con el hash de lo subido; `null` → `stale`; fallback 0011 → base borrada; forzadas,
    upsert directo). Antes de cada subida se apunta en `sent` y, si el resultado es dudoso, se queda. **Qué
    sube `noteflow push`** (`cloudFilesToUpload`): lo pendiente y, con base, lo que difiere de ella;
    sin base, siempre (`(N unchanged since the last sync)`), salvo lo que otro comando está enviando
    (`sayInFlightElsewhere`) y las notas en el retry set; las carpetas con un borrado de sección por hacer van
    como escritura (borrado primero); y los JSON de raíz, reconciliados contra su fila como en la app (P1).
    **Las escrituras de los comandos** pasan por el ciclo NoteWrite (`.agents/context/cli/core.md` § CLI): suben solo lo que
    escribió el comando, apuntado en `pendingUpserts` **antes** de cualquier petición.
  - **Bootstrap** (`needsBasesBootstrap(cliCloud)`, flag `cliCloud.basesBootstrapped` en la misma
    escritura que `pullSeq`; carpetas fallidas en `cliCloud.basesBootstrapPending`, mismos helpers
    puros): `cloudEnsureReconciled` lo trata como la **puerta de pull inicial** — antes de la primera
    subida (comando o `noteflow push`) tras actualizar, corre ese pull completo (`One-time Cloud sync
    upgrade: reconciling every note file by file…`). Lo mismo cuando el almacén se leyó del `.bak`
    (`checkCloudStateCopy` quita `basesBootstrapped`).
  - **Residuales del CLI:** sin flag `conflictCopied`, un aplicado que falla a medias tras crear una copia
    (red de seguridad) puede **copiar otra vez** en el reintento. Un `note.md` con YAML que el lector de
    bloques no entiende es ilegible → en conflicto, copia de la carpeta entera (la app fusionaría algunos de
    esos casos). Las subidas por comando sin bootstrap y **sin red** se quedan apuntadas y el bootstrap corre
    en el siguiente comando con red. Escenarios extremo a extremo (servidor en memoria con la semántica de
    0011/0014 tras un mock de `fetch`, cripto y ficheros reales) en `tests/cli/cloudThreeWayPull.test.ts`;
    la convivencia con la app sobre el mismo almacén, en `tests/cli/cloudAppBases.test.ts` y
    `tests/sync/sharedBasesCases.test.ts`.
- **Gate de pull inicial:** sin `pullSeq`, `pullCursor` ni `lastSync` (nunca reconciliado), el
  primer push ejecuta antes un pull automático ("First Cloud reconcile…") — un disco viejo no machaca
  un remoto más nuevo. Pull incremental idéntico al de la app (keyset por `seq` con los mismos tres
  modos de `planPullQuery`, ancla decide en las carpetas sin base, regla de secciones sueltas, borrado
  de una carpeta solo si todo sigue en su base + los guards de `pendingUpserts`, ver "Journal mínimo" —,
  watermark = `nextPullSeq`); paridad fijada en `tests/cli/cloudInterop.test.ts`.
  `noteflow cloud status --json` expone `pullSeq` (y `pullCursor`, legado, `null` tras el primer pull
  por seq).
- **Pull tras `cloud login`:** solo con claves **managed** (la DEK se desbloquea sin prompt) el login
  encadena un `cmdCloudPull()` best-effort — un fallo se reporta (`Run 'noteflow pull' to retry`)
  sin invalidar la sesión ya guardada; `--no-pull` lo omite. Con **e2ee** o sin claves no hay pull
  (pediría la passphrase en mitad del login).
