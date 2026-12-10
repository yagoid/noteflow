# Tareas con agentes: `agent.md` en el sync

Cómo viajan las tareas con agentes por GitHub y NoteFlow Cloud, en la app y en el CLI. El formato de la
línea y de `agent.md` está en `.agents/context/agent-tasks/format.md`; el modelo general del sync (base
única, fusión por ítems, la edición gana al borrado), en `.agents/context/sync.md`.

- [`agent.md` en el sync](#agentmd-en-el-sync-tareas-para-agentes)
- [La línea de una tarea de agente en la fusión, y las escrituras de `noteflow task`](#la-línea-de-una-tarea-de-agente-en-la-fusión-y-las-escrituras-de-noteflow-task)
- [Límites conocidos](#límites-conocidos)

## `agent.md` en el sync (tareas para agentes)

`agent.md` lo escriben sobre todo **otras máquinas** (el CLI de un agente). No es una sección, pero sube y
baja como una porque los dos backends enumeran `<dir>/*.md` (`listLocalSyncPaths`,
`flushPendingLocalChanges`, `readLocalNoteFiles`, el espejo) y los planificadores trabajan por fichero.
**Toda excepción cortocircuita por nombre** (`isAgentFilePath` / `AGENT_MD`, `electron/agentTasks.ts`):
una nota sin `agent.md` se sincroniza exactamente igual que si la función no existiera. Las reglas son
espejo de las del CLI (`.agents/context/cli/core.md`). Tests de los planificadores:
`tests/electron/agentTasksSync.test.ts`.

La petición firmada de «Run en otro equipo» viaja en el bloque de la tarea, así que llega igual por los dos
backends sin nada propio; el anfitrión mira tras cada pull. Con un anfitrión activo y GitHub, el autosync
sin foco baja de 5 min a 60 s (`githubAutoSyncDelayMs`); Cloud no lo necesita (Realtime). Detalle:
`.agents/context/agent-tasks/remote.md`.

### Nunca entra en el índice

`mergeAnchorTexts` (y su `withKeptSections`) y `relistAnchorSections` solo añaden entradas que **ya lista**
alguno de los dos anchors: aunque `agent.md` esté en disco, conservado o restaurado, no aparece en
`sections:` (fijado con tests).

### Subida

- Sube con `schedulePush('<dir>/agent.md')` cuando main lo escribe (`writeAgentFile`), y en los catch-ups
  como cualquier `.md`.
- Un `agent.md` (o una sección) que escribió **otro proceso** (el CLI de un agente en esta máquina) sube con
  el catch-up en vivo (`.agents/context/sync/edge-cases.md` § "Catch-up en vivo de cambios externos") si el
  sync de la app está activo y difiere de su base (lo que el CLI ya subió es igual a la base, que comparten;
  lo que un comando está enviando espera a que acabe); sin base (nuevo) sube igual, sin depender de la
  compuerta de carpeta. Motivo: sin esto, la línea `🤖id:running` que escribió el CLI se quedaba en local
  con la app abierta y el servidor seguía en `queued` hasta reiniciar.
- Con la app **cerrada**, lo sube el catch-up tras el primer pull al arrancar: con base, si difiere de ella;
  sin base, solo si el `updated` de `note.md` es posterior al último sync (un cambio que solo toca
  `agent.md` espera a la siguiente escritura de la nota).

### Pull de GitHub

- *Refresco de la misma versión* (`planSectionRefresh`): `agent.md` se trata como **listado** aunque el
  anchor no lo liste (el filtro `isListedLocally` existe para no bajar secciones huérfanas de otra
  migración). Sin eso, un `agent.md` subido en un commit propio no bajaba nunca.
- *Carpeta entera* (los dos bucles que borran los `.md` locales que GitHub no tiene:
  `resolveRemoteDirConflict` y el pull normal): un `agent.md` local **se queda** salvo que se hubiera
  **borrado allí** (`agentFileDeletedRemotely`: tenía base y el local no ha cambiado desde ella). En el
  camino de conflicto además se vuelve a subir (`schedulePushUnguarded`); en el pull normal no, porque ese
  camino también corre con GitHub como espejo de Cloud: lo sube su op pendiente o su siguiente escritura.
- *Fusión de un conflicto* (`planGithubDirMerge`): `agent.md` se fusiona **por bloques** (`mergeAgentDoc`,
  `electron/sectionMerge.ts`: bloque a bloque por id y clave a clave, nunca con marcas ⚠️). Borrado en GitHub
  y cambiado aquí → se queda y vuelve a subir (la edición gana). Borrado en GitHub y sin tocar aquí → se
  borra. Borrado aquí y cambiado en GitHub → vuelve la versión remota.
- *Camino histórico (no fusionable)*: `agent.md` no cuenta como candidato a copia de conflicto.

### Pull de Cloud

- Tres vías (`planThreeWayDir`): `agent.md` con `mergeAgentDoc`, las secciones con `mergeSectionText`.
- Si la fusión de `agent.md` **falla** (nota cifrada, error del merge), `reconcileDirThreeWay` filtra su
  copia (`userFacingSectionFiles`) y **la versión local se pisa con la del servidor, sin copia**. Se acepta:
  el estado de cada tarea vive en su línea; se pierde el informe o progreso local no subido.
- Caminos sin base: un `agent.md` con subida pendiente no dispara por sí solo una copia de conflicto de la
  carpeta (`preserveConflictCopy` lo saca de los candidatos).
- Cloud no borra ficheros locales "que el remoto no tiene": solo aplica tombstones, así que un `agent.md`
  sin subir nunca corre peligro ahí.

### El estado de un bloque es el de su línea, también al fusionar

La línea y el bloque se fusionan cada uno con su base (la de `agent.md` a menudo no existe), así que la
fusión de `agent.md` podría quedarse con el `state` de un bloque viejo mientras la línea dice otro. Tres
sitios, con su regla:

- **Fusión de una carpeta** (paso 3b de `planThreeWayDir`: pull de Cloud y fusión de GitHub, app y CLI):
  termina con `agentDocWithLineStates` (espejo en `src/lib/` y en el CLI). Cada bloque toma el estado de la
  **primera línea de tarea** con su id en las secciones ya fusionadas (lo local sin subir incluido); un
  bloque sin línea conserva el suyo; si cambia algo, se escribe y sube. **No reescribe** un `agent.md` con
  marcas `> ⚠` o con un id en dos bloques: `parseAgentDoc` se queda con el primer gemelo y la reescritura
  perdería el informe del otro, y lo subiría a todos.
- **Pull de GitHub de la app que escribe una carpeta tal cual** (sin fusionar: la de GitHub más nueva, la
  puesta al día de la misma versión, el fast-forward y el camino histórico): termina con el mismo paso
  (`alignPulledAgentDoc`, bajo el lock de la nota) y sube lo que cambie. Así se repara también un `agent.md`
  desalineado que trae un escritor sin el paso 3b (una edición en github.com, un cliente viejo). El pull de
  GitHub del CLI pasa toda carpeta cambiada por la fusión (`planGithubPullDir` → `merge`) y lo sube el
  siguiente `noteflow push`.
- **Subida de una escritura del CLI** (`planNoteWrite`): **no** usa `agentDocWithLineStates`. Allí las
  secciones que el comando no toca son las del remoto, que pueden no llevar un cambio local sin subir (la
  app acaba de marcar otra tarea): copiar su estado lo revertiría. Regla de tres vías: un bloque toma el
  estado de la línea remota **solo si el remoto cambió esa línea desde la base y este lado no**. Test en
  `tests/cli/agentTasks.test.ts` («keeps its block state … (66041)»).

### Un `agent.md` sin base se fusiona, nunca se elige por fechas

- En `planThreeWayDir`, para `agent.md` un `keep` sin base (la regla histórica `planLegacySection`: el
  `updated` local más nuevo gana) pasa a `conflict`: se fusionan los bloques de los dos
  (`mergeAgentDoc(null, …)`) y se sube sobre el `seq` del remoto. Motivo: si no, la subida sin base pisaba
  la fila del servidor y perdía el claim de otra máquina.
- En la **subida** a Cloud (app y CLI: `uploadFileRow` / `cloudPushFile`) un `agent.md` sin base va con
  `baseSeq` 0 («que no haya ninguno»), no con `null` (regla de fechas): si allí ya hay uno, sale `stale` y el
  pull lo fusiona.
- Si lo que hay es una **lápida** (se descartaron todas las tareas de la nota), sube encima sobre su `seq`
  (`settleAgentOverTombstone`; en el CLI, `cloudPushFile`), y `planThreeWayDir` da a un fichero local que
  gana a una lápida (`keep-local`) la `seq` de la lápida como base aunque no tuviera base. Sin eso, la
  subida con 0 se rechazaría para siempre.

### Dos claims de una tarea en una fusión: gana uno entero

Si los dos lados cambiaron el claim de un bloque desde la base (su identidad, `agentClaimId`: token `claim` +
`machine`, o `startedAt` + `machine` en bloques sin token o con un token que no casa), las claves del claim
(`CLAIM_KEYS`: `startedAt`, `machine`, `cwd`, `claim`, `agent`, `model`, `effort`, `run`, `desktopSession`,
`gitBranch`, `gitStartHead`) salen todas del que empezó más tarde (a igualdad, el token mayor), igual en la
app, el CLI y en cualquier orden de los lados. La máquina que
pierde lo ve al confirmar su claim leyendo el remoto y no trabaja.

### Conflictos solo en `agent.md` no se anuncian

El aviso "merged with conflicts" (GitHub: `mergeGithubConflictDir`; Cloud: `reconcileDirThreeWay`) se
calcula con `userFacingSectionFiles`: si el único fichero con marcas `> ⚠` es `agent.md`, no hay aviso (el
usuario no ve ese fichero). El lector las resuelve de forma determinista (`parseAgentDoc`: clave repetida →
gana la última) y se limpian en la siguiente escritura canónica (CLI o `agent-tasks:maintain`).

### Borrado remoto, nunca a ciegas

Es la regla de todo fichero de nota (`.agents/context/sync.md` § "La edición gana al borrado"), no algo
propio de `agent.md`; importa aquí porque otra máquina puede haber subido un `agent.md` con más bloques.

- **Cloud** (`removeRemoteNoteFile` → `deleteRowIfHeldHere`): solo se borra una fila que este disco tuvo
  (`deletableRow`), con compare-and-swap sobre su `seq`. Si allí hay otra versión, la op queda `stale`
  (`remoteEditBeatsDelete`) hasta que el pull la trae.
- Para que un borrado pendiente no esconda la fila que no pudo borrar: si en el pull llega una fila de
  `agent.md` que el borrado condicionado no habría podido quitar (`agentDeleteYieldsToRow`: tombstone, sin
  base, o `seq` mayor que la base), la op **se retira** y la fila se aplica.
- **GitHub** (`planConditionalDelete`): se borra si GitHub sigue en la base o en lo que el disco tenía al
  borrar; si no, la op queda `stale` y el pull restaura la versión remota.
- **Espejo a GitHub con Cloud activo** (`mirrorPlan.ts`): `agent.md` es un fichero más (se sube si cambió y
  se borra del espejo si la nota ya no lo tiene, `isMirrorDeletable`).

## La línea de una tarea de agente en la fusión, y las escrituras de `noteflow task`

La línea de la tarea es un ítem con su marcador como atributo (`.agents/context/sync.md` § "La fusión de una
sección, por ítems"): dos versiones de la misma tarea dan **una** línea — de dos estados cambiados, el más
avanzado; si solo un lado lo cambió, el de ese lado; marcador frente a ninguno, el marcador salvo que la base
diga que un lado lo quitó; texto editado en un lado y estado en el otro, los dos. No hay reglas aparte para
la línea de agente. La app y el CLI comparten una sola base, así que una subida del CLI no deja a la app con
una base vieja.

- **`report`/`ask`/`finish`/`fail` con el id en dos líneas** (`agentPullIfRepeated`): lo puede dejar una
  fusión de un cliente anterior o una edición a mano. Si el id está en más de una línea de una misma nota,
  hacen **un** pull antes de resolver la tarea (`agentPullFirst`: solo con backend, nunca con `--no-pull`;
  un fallo es un aviso), porque el remoto puede tenerla ya resuelta; si sigue repetida, error. Con el id en
  una sola línea no hacen pull. Test: `tests/cli/agentRun.test.ts` § "the id on two lines here".
- **Las escrituras de `noteflow task`** siguen el ciclo NoteWrite (`.agents/context/cli/core.md` §
  "Escrituras del CLI: NoteWrite"): suben solo lo que escribió el comando y, si el remoto se movió,
  **rehacen la operación de la tarea** sobre la versión de allí con sus precondiciones (si allí la tarea ya
  no existe o su estado no la permite, el comando falla y deshace lo suyo). La línea y su bloque se tratan
  como **una** operación.
- **Bases entre procesos del CLI:** todos los procesos del CLI y la app escriben el mismo almacén de bases,
  cada movimiento condicionado a la base que el proceso vio (`flushCliCloudBases` → `applyBaseMoves`), así
  que una base más vieja no pisa la que otro proceso acaba de guardar. `refreshCliCloudBases` olvida al
  empezar cada operación las bases que el proceso leyó antes (un `noteflow run` vive horas), salvo que aún
  tenga cambios propios sin guardar.

## Límites conocidos

1. Una copia de conflicto de **carpeta entera** copia `agent.md` y las secciones con sus marcadores: los ids
   quedan en dos notas (el CLI lo detecta: `.agents/context/agent-tasks/cli-task.md` § "Ids, reparación y huérfanos").
2. Cloud, nota **nueva** en este dispositivo cuyo `agent.md` llegó en un pull anterior al de su anchor: el
   pull de carpeta entera solo pide las secciones **listadas**, así que ese `agent.md` no baja hasta su
   siguiente cambio remoto. Se aceptó para no añadir una petición por nota a las notas sin `agent.md`.
3. GitHub sin bases (primera conexión): `agent.md` sigue la regla de la carpeta, *último en escribir gana*
   por `updated`.
4. Los caminos de `githubSync.ts`/`cloudSync.ts` que ejecutan estos planes (disco + red) no tienen test
   propio; lo testeado son los planificadores y los helpers puros.
