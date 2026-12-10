# Tareas con agentes: `agent.md` en el sync

## `agent.md` en el sync (tareas para agentes)

> «Run en otro equipo» (2026-12-02): la petición firmada viaja en el bloque de la tarea de `agent.md`
> (`runOn`/`runVia`/`runAt`/`runSig`, `note-format.md`), así que llega igual por GitHub y por Cloud, sin
> nada propio de ningún backend; el anfitrión mira tras cada pull. Con un anfitrión activo y GitHub, el
> autosync sin foco baja de 5 min a 60 s (`githubAutoSyncDelayMs`); Cloud no lo necesita (Realtime).
> Detalle: `.agents/context/agent-tasks/remote.md` § "Tareas con agentes: ejecutar desde otro dispositivo".

`agent.md` es el fichero **reservado** de una carpeta de nota con los informes de las tareas encargadas a
agentes (`.agents/context/agent-tasks/format.md` § "Tareas para agentes"). Lo escriben sobre todo **otras máquinas** (el CLI de
un agente). **No es una sección**: ningún `note.md` lo lista. Sube y baja como un fichero de sección
porque los dos backends enumeran `<dir>/*.md` (`listLocalSyncPaths`, `flushPendingLocalChanges`,
`readLocalNoteFiles`, el espejo) y los planificadores trabajan por fichero. Lo específico — **toda
excepción cortocircuita por nombre** (`isAgentFilePath` / `AGENT_MD`, `electron/agentTasks.ts`): una nota
sin `agent.md` se sincroniza exactamente igual que antes. Espejo de las reglas del CLI (`patterns.md`
§ CLI). Tests: `tests/electron/agentTasksSync.test.ts` (planificadores puros).

- **Nunca entra en el índice.** `mergeAnchorTexts` (y su `withKeptSections`) / `relistAnchorSections` solo
  añaden entradas que **ya lista** alguno de los dos anchors: aunque `agent.md` esté en disco, "conservado
  local" o "restaurado", no aparece en `sections:` (fijado con tests). El lector tampoco lo sintetiza como
  sección (`note-format.md`).
- **Sube** con `schedulePush('<dir>/agent.md')` cuando main lo escribe (`agent-tasks:dismiss` /
  `maintain`, vía `writeAgentFile` de `electron/agentTasksFile.ts`), y en los catch-ups como cualquier
  `.md`.
- **Un `agent.md` (o una sección) que escribió otro proceso** — el CLI de un agente en esta máquina —
  sube con el **catch-up en vivo** (`.agents/context/sync/edge-cases.md` § "Catch-up en vivo de cambios externos", arriba) unos segundos
  después, si el sync de la app está activo y difiere de su base (lo que el CLI ya subió es igual a su
  base, que es la misma para los dos; lo que un comando está enviando espera a que acabe). Sin base
  (`agent.md` nuevo) sube igual: no depende de la compuerta de carpeta. Con la app
  **cerrada**, lo sube el catch-up de después del primer pull al arrancar (`flushPendingLocalChanges`):
  con base, si difiere de ella; sin base, solo si el `updated` de `note.md` es posterior al último sync
  (un cambio que solo toca `agent.md` no abre esa compuerta: espera a la siguiente escritura de la nota).
  Hasta el 2026-11-21 no había catch-up en vivo, y este punto decía que «el estado de la tarea sí viaja
  (va en la línea)»: era falso con la app abierta — la línea `🤖id:running` que escribió el CLI se quedaba
  en local, y el servidor seguía en `queued` hasta reiniciar la app.
- **Pull de GitHub:**
  - *Refresco de la misma versión* (`planSectionRefresh`): `agent.md` se trata como **listado** aunque el
    anchor no lo liste (el filtro `isListedLocally` existe para no bajar secciones huérfanas de otra
    migración). Sin eso, un `agent.md` subido aparte (commit propio) no bajaba nunca mientras el anchor
    estuviera ya reconciliado.
  - *Carpeta entera* — los dos bucles que borran los `.md` locales que GitHub no tiene
    (`resolveRemoteDirConflict`, camino histórico, y el pull normal): un `agent.md` local **se queda**
    salvo que se hubiera **borrado allí** (`agentFileDeletedRemotely`: tenía base —sha cacheado— y el
    local no ha cambiado desde ella). En el camino de conflicto, además, se vuelve a subir
    (`schedulePushUnguarded`: sus ops se acaban de completar con las de la carpeta). En el pull normal no
    se sube desde ahí (ese camino también corre con GitHub como espejo de Cloud): lo sube su op pendiente
    o su siguiente escritura.
  - *Fusión de un conflicto* (`planGithubDirMerge`): `agent.md` se fusiona **por bloques** (`mergeAgentDoc`,
    `electron/sectionMerge.ts`: bloque a bloque por id y clave a clave, nunca con marcas ⚠️) — no línea a
    línea como una sección (eso era antes de la fusión por ítems).
    **Borrado en GitHub y cambiado aquí** → se queda y vuelve a subir (la edición gana, como con una
    sección; `agent.md` nunca se lista en el `note.md`). Borrado en GitHub y sin tocar aquí → se borra.
    Borrado aquí y cambiado en GitHub → vuelve la versión remota.
  - *Camino histórico (no fusionable)*: `agent.md` no cuenta como candidato a copia de conflicto.
- **El estado de un bloque es el de su línea, también al fusionar** (2026-11-26). La línea y el bloque se
  fusionan cada uno por su lado (la sección con su base; `agent.md` con la suya, que a menudo no existe: un
  bloque que un comando creó reflejando una línea vieja no tiene base), así que la fusión de `agent.md` podía
  quedarse con el `state` de un bloque viejo mientras la línea decía otro. Dos sitios, dos reglas:
  - **Fusión de una carpeta** (paso 3b de `planThreeWayDir`: pull de Cloud y fusión de GitHub, app y CLI):
    termina con `agentDocWithLineStates` (`electron/agentTasks.ts`, espejo en `src/lib/` y en el CLI): cada
    bloque toma el estado de la **primera línea de tarea** que lleva su id en las secciones con las que acaba
    la carpeta (la misma regla que `reconcileAgentBlocks` aplica al escribir); un bloque sin línea conserva el
    suyo. Aquí las secciones ya son las fusionadas (lo local sin subir incluido). Si eso cambia `agent.md`, se
    escribe y sube. **No reescribe** un `agent.md` con marcas `> ⚠` o con un id en dos bloques (lo que dejaba la
    fusión por líneas del móvil viejo o de un cliente anterior): `parseAgentDoc` se queda con el primer
    gemelo y la reescritura perdería el informe del otro — y lo subiría a todos.
  - **Pull de GitHub de la app que escribe una carpeta tal cual** (sin fusionar: la de GitHub más nueva, la
    puesta al día de secciones de la misma versión, el fast-forward y el camino histórico): termina con el
    mismo paso (`alignPulledAgentDoc`, bajo el lock de la nota) y sube lo que cambie sobre la versión recién
    bajada, como hace el pull de Cloud, que pasa todas las carpetas por `planThreeWayDir`. Así un `agent.md`
    desalineado con sus líneas que trae el pull (un escritor sin el paso 3b: el móvil, una edición en
    github.com, un `agent.md` viejo que subió un comando) se repara también en GitHub (F2, 2026-11-27). El
    pull de GitHub del CLI ya lo hacía: toda carpeta que cambió en GitHub pasa por la fusión
    (`planGithubPullDir` → `merge`), sin subirlo (lo sube el siguiente `noteflow push`).
  - **Subida de una escritura del CLI** (`planNoteWrite`): **no** usa `agentDocWithLineStates`. Allí las
    secciones que el comando no toca son las del remoto, que pueden no llevar un cambio local aún sin subir
    (la app acaba de marcar otra tarea): copiar su estado **revertiría** ese cambio (66041). Regla de tres
    vías, como la de la línea: un bloque toma el estado de la línea remota **solo si el remoto cambió esa línea
    desde la base y este lado no**; si la cambió este lado, se queda el del bloque. Fijado en
    `tests/cli/agentTasks.test.ts` («keeps its block state … (66041)»).
- **Un `agent.md` sin base que difiere del remoto se fusiona, nunca se elige por fechas** (2026-11-26):
  en `planThreeWayDir`, la regla histórica sin base (`planLegacySection`: el `updated` local más nuevo →
  `keep`) dejaba el local en pie y su subida sin base pisaba la fila del servidor por la regla de fechas
  (perdía el `startedAt`/`machine` de un claim de otra máquina). Para `agent.md`, `keep` sin base pasa a
  `conflict`: los bloques de los dos (`mergeAgentDoc(null, …)`) y sube sobre el `seq` del remoto. Y en la
  **subida** (Cloud, app y CLI: `uploadFileRow` / `cloudPushFile`) un `agent.md` sin base va con
  `baseSeq` 0 («que no haya ninguno»), no con `null` (regla de fechas): si allí ya hay uno, sale `stale` y el
  pull lo fusiona bloque a bloque (revisión 2 de P3). Si lo que hay es una **lápida** (se descartaron todas
  las tareas de la nota), sube encima, sobre su `seq` (`settleAgentOverTombstone`; en el CLI,
  `cloudPushFile`), y `planThreeWayDir` da a un fichero local que gana a una lápida (`keep-local`) la `seq`
  de la lápida como base **aunque no tuviera base** (revisión 3 de P3: antes se quedaba sin base y la
  subida con 0 se rechazaba para siempre).
- **Dos claims de una tarea en una fusión: gana uno entero** (`mergeAgentDoc`, revisión 2 de P3): si los dos
  lados cambiaron el claim del bloque desde la base (su identidad, `agentClaimId`: token `claim` + `machine`,
  o `startedAt` + `machine` en bloques sin token o con un token que ya no casa con ellos), las claves del claim (`CLAIM_KEYS`: `startedAt`, `machine`, `cwd`,
  `claim`, `agent`, `model`, `effort`, `run`, `desktopSession`, `gitBranch`, `gitStartHead`) salen todas del
  que empezó más tarde (a igualdad, el token mayor) — igual en la app, el CLI y cualquier orden de los lados.
  La máquina que pierde lo ve al confirmar su claim leyendo el remoto (`.agents/context/cli/core.md` § CLI) y no trabaja.
- **Pull de Cloud:**
  - Tres vías (`planThreeWayDir`): `agent.md` con `mergeAgentDoc`, las secciones con `mergeSectionText`. Si su fusión **falla** (nota cifrada, error
    del merge) el planificador pide copia de `agent.md`; `reconcileDirThreeWay` la filtra
    (`userFacingSectionFiles`): **la versión local de `agent.md` se pisa con la del servidor, sin copia**
    (se acepta: el estado de cada tarea vive en su línea; lo que se pierde es el informe/progreso local no
    subido de ese fichero).
  - Caminos sin base (carpeta entera más nueva / sección a sección): un `agent.md` con subida pendiente no
    dispara por sí solo una copia de conflicto de la carpeta (`preserveConflictCopy` lo saca de los
    candidatos).
  - Cloud no borra ficheros locales "que el remoto no tiene": solo aplica tombstones, así que un
    `agent.md` aún sin subir nunca corre peligro ahí.
- **Conflictos solo en `agent.md`: no se anuncian.** El aviso "merged with conflicts" (GitHub:
  `mergeGithubConflictDir`; Cloud: `reconcileDirThreeWay`) se calcula con `userFacingSectionFiles`: si el
  único fichero con marcas `> ⚠` es `agent.md`, no hay aviso (el usuario no ve ese fichero). El lector
  las resuelve solo y de forma determinista (`parseAgentDoc`: clave repetida → gana la última, la versión
  ya sincronizada) y se limpian en la siguiente escritura canónica (CLI, o `agent-tasks:maintain`).
- **Borrado remoto — nunca a ciegas** (otra máquina puede haber subido un `agent.md` con más bloques). Es la
  regla de todo fichero de nota desde las etapas 1 y P2, no algo propio de `agent.md`:
  - **Cloud** (`removeRemoteNoteFile` → `deleteRowIfHeldHere`, para secciones y `agent.md`, desde
    `scheduleDelete` y desde el drenaje del journal): solo se borra una fila que este disco tuvo
    (`deletableRow`: la de la `seq` de la base, una con el contenido de la base o de lo que el disco tenía
    al borrar — `SyncJournalOp.disk` —, o una versión propia), con compare-and-swap sobre su `seq`
    (`PATCH files?path_key=eq.<k>&seq=eq.<seq>` con `Prefer: return=representation`; mismo fallback 403 →
    `DELETE` físico **con la misma condición** y las mismas reglas de entitlement, `planRemoteDelete`).
    Borrada → se olvida la base (el nombre puede volver). Si el fichero volvió a este disco, o allí hay otra
    versión → `changed`: no se borra nada y la op queda `stale` (`remoteEditBeatsDelete`) hasta que el pull
    trae esa versión.
  - Para que un borrado pendiente no esconda la fila que no pudo borrar: en el pull, si hay un `delete`
    pendiente de `agent.md` y llega una fila suya que el borrado condicionado no habría podido quitar
    (`agentDeleteYieldsToRow`: tombstone, sin base, o `seq` mayor que la base), la op **se retira** y la
    fila se aplica como cualquiera — una edición remota gana a un borrado local.
  - **GitHub**: `planConditionalDelete` — se borra si GitHub sigue en la base o en lo que el disco tenía
    al borrar; si no (cambió allí, o la base es desconocida y no es lo que había aquí) la op queda `stale` y
    el pull restaura la versión remota.
- **Espejo a GitHub con Cloud activo** (`mirrorPlan.ts`): `agent.md` es un fichero más de la carpeta — se
  sube si cambió y se borra del espejo si la nota ya no lo tiene (`isMirrorDeletable`).
- **Límites conocidos:** (1) una copia de conflicto de **carpeta entera** copia `agent.md` y las secciones
  con sus marcadores → los ids quedan en dos notas (el CLI lo detecta: `patterns.md` "Id repetido").
  (2) Cloud, nota **nueva** en este dispositivo cuyo `agent.md` llegó en un pull anterior al de su anchor
  (carrera entre subidas de otra máquina): el pull de carpeta entera solo va a buscar las secciones
  **listadas**, así que ese `agent.md` no baja hasta su siguiente cambio remoto (no se añadió una petición
  extra por nota para no cambiar el pull de las notas sin `agent.md`). (3) GitHub: `agent.md` sigue la
  regla de la carpeta cuando no hay bases (primera conexión): *último en escribir gana* por `updated`.
  (4) Los caminos de `githubSync.ts`/`cloudSync.ts` que ejecutan estos planes (disco + red) no tienen test
  propio: están cubiertos por lectura; lo testeado son los planificadores y los helpers puros.

## La línea de una tarea de agente en la fusión, y las escrituras de `noteflow task`

Caso que lo motivó (2026-11-21): un agente hizo `task start` → `report` → `finish` con Cloud mientras la
app, abierta sobre el mismo dir de notas, sincronizaba con su propio almacén de bases; varias subidas
salieron `stale` y la fusión por líneas dejó la línea de la tarea **dos veces** entre marcas ⚠️, con lo
que `resolveAgentTask` fallaba ("Task id … is on 2 lines"). Desde la etapa 2 eso no puede pasar por la
fusión: la línea es un ítem con su marcador como atributo (`.agents/context/sync.md` § "La fusión de una sección, por ítems"), así
que dos estados de la misma tarea dan **una** línea (el estado más avanzado si los dos lo cambiaron, el
del lado que lo cambió si solo uno), y el texto editado en un lado con el estado cambiado en el otro dan
una línea con los dos. Las reglas aparte que había para esto (`pickAgentTaskLine`, `settleAgentTaskHunk`,
`settleAgentTaskEdit`, `AGENT_STATE_RANK`) se retiraron. Y desde la etapa 7 la app y el CLI tienen una
sola base, así que una subida del CLI ya no deja a la app con una base vieja.

- **`report`/`ask`/`finish`/`fail` con el id en dos líneas** (`agentPullIfRepeated`, CLI v2.24.1): lo
  puede dejar todavía una fusión de un cliente anterior (el móvil, un CLI viejo) o una edición a mano.
  Antes de resolver la tarea, si su id está en más de una línea de **una misma nota**, hacen **un** pull
  (`agentPullFirst`: solo con backend de sync, nunca con `--no-pull`, un fallo es un aviso) — el remoto
  puede tenerla ya resuelta — y siguen con lo que deje; si sigue repetida, el error de siempre. Con el id
  en una sola línea no hacen pull. Tests: `tests/cli/agentRun.test.ts` § "the id on two lines here".
- **Las escrituras de `noteflow task`** son escrituras del CLI como las demás (ciclo NoteWrite, `patterns.md`
  § CLI): suben solo lo que escribió el comando y, si el remoto se movió, **rehacen la operación de la
  tarea** sobre la versión de allí (con sus precondiciones: si allí la tarea ya no existe o su estado no
  deja hacerla, el comando falla y deshace lo suyo). Sustituye a la «cura» de antes (`healStale` →
  `cloudHealStaleUploads`: un pull completo y un reintento), que solo existía en Cloud. La línea y su
  bloque de `agent.md` se tratan como **una** operación (§ "`agent.md` en el sync" y `.agents/context/cli/core.md` § CLI).
- **Bases entre procesos del CLI:** todos los procesos del CLI y la app escriben el mismo almacén, cada
  movimiento condicionado a la base que el proceso vio (`flushCliCloudBases` → `applyBaseMoves`); una base
  más vieja ya no puede pisar la que otro proceso acaba de guardar (el intercalado de 2026-11-22, dos
  tareas en paralelo curando su `stale` con un pull). `refreshCliCloudBases` olvida al empezar cada
  operación las bases que el proceso leyó antes (un `noteflow run` vive horas), salvo que aún tenga cambios
  propios sin guardar.
