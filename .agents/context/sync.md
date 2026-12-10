# NoteFlow — Sincronización (GitHub y lo común con NoteFlow Cloud)

> Lo común a GitHub y NoteFlow Cloud, a la app y al CLI — la base única por disco, la fusión por ítems, la
> regla «la edición gana al borrado», los metadatos de raíz, la coordinación app ↔ CLI, lo que es distinto a
> propósito, lo que queda sin cubrir y el arnés de pruebas — está en § "Modelo del sync: una base por disco,
> fusión por ítems". El motor de Cloud, en `.agents/context/cloud/overview.md` § 4.

## Modelo del sync: una base por disco, fusión por ítems (CLI 2.27.0, 2026-11)

Rediseño de la auditoría de sync de 2026-11 (etapas 1–8 y pasada de producción P1–P3). Vale igual para
GitHub y NoteFlow Cloud, para la app y para el CLI, salvo donde se dice. Sustituye a lo de antes, que ya
**no existe**: bases separadas por proceso (el CLI con sus propias cachés y los parches para adoptar las
de la app: `adoptAppBases`/`appShas`, `adoptAppCloudBases`/`floors`, `holdAppSyncedUploads`,
`readDesktopCloudState`, `cliSyncState.ts`, `cloudBaseStore.ts`), versiones propias en memoria
(`ownVersions`/`adoptOwnVersion`, `scheduledSaves`, `unconfirmedUploads`, `catchUpHandouts`), el salto del
catch-up en vivo cuando el CLI sincronizaba solo (`cliSyncsBackend`), la fusión por líneas (diff3 en
`mergeSectionText`, `merge3` en el renderer, `pickAgentTaskLine`/`settleAgentTaskHunk`/`settleAgentTaskEdit`
para las líneas de tarea) y la copia de conflicto de GitHub para una sección borrada allí y editada aquí.

### La base y el almacén compartido (`electron/baseStore.ts`, `electron/diskBases.ts`)

- **Qué es una base.** `base[rel]` = la versión del remoto de la que **desciende el fichero de este
  disco** (GitHub: `{sha}` del blob; Cloud: `{seq, hash}`, con `hash` = `hashForBase`, que en un `note.md`
  ignora los `updated`). Es un hecho del disco, no de cada proceso: la app, cada comando del CLI y un build
  de desarrollo sobre el mismo dir de notas leen y mueven **la misma**. `baseStore.ts` es lógica pura sin
  imports, generada también dentro de `cli/noteflow.js` (`scripts/gen-cli-section-merge.cjs`); el lado de
  disco es `diskBases.ts` en la app y la sección "Shared bases" del CLI.
- **Dónde.** `<dir de ajustes del CLI>/sync-bases/<clave>/state.json` (+ `.bak`). El dir de ajustes del CLI
  es `%APPDATA%\noteflow` o `$XDG_CONFIG_HOME|~/.config/noteflow`, **también para la app** (incluido macOS y
  `npm run dev`; `syncBasesRoot()`). `<clave>` = 32 hex del sha-256 de `[dir de notas, backend, owner/repo
  en minúsculas | userId]` (`baseStoreKeyText`; el dir, sin mayúsculas en win32/darwin). El dir de notas es
  el real (`storeNotesDir`: `realpath` del dir o, si aún no existe, de su antecesor más cercano más el
  resto tal cual, para que la clave no cambie al crearlo; igual en el CLI). Otro `NOTEFLOW_NOTES_DIR` →
  otro almacén. Un repo renombrado o transferido con el mismo `repoId` encuentra el almacén de su nombre
  anterior.
- **Formato** (`BaseState`, `version: 1`): `{backend, notesDir, remote, repoId?, files: {rel: base},
  sent: {rel: [{hash, at, stamp?}]}, legacy: {fichero: {sig, entries?}}, restored?: true, revived?: {rel:
  {at, anchor}}}`.
- **Textos de las bases** (para fusionar a tres vías). GitHub: `sync-bases/<clave>/content/<sha del blob>`,
  solo de ficheros de nota de ≤ 2 MB que ya tenían base; si falta, se pide el blob por sha a GitHub (es
  inmutable). Cloud: `userData/cloud-base-content/<sha-256>` (la app) y
  `<dir de ajustes del CLI>/cli-cloud-base-content/<sha-256>` (el CLI); cada proceso escribe en el suyo y lee
  los dos (`contentDirs`). Desde P1 se guardan también los de `note.md` (sin los sellos `updated`) y los de
  los JSON de raíz. La poda (`pruneContent`) solo quita lo que ninguna base referencia, nunca un texto de
  menos de 10 min (un proceso guarda el texto **antes** que la base que lo apunta) ni nada si no se conoce
  ninguna base.
- **Invariantes** (cabecera de `baseStore.ts`):
  - **I1** La base se mueve solo cuando el disco ya tiene esa versión (o una descendiente): tras escribir
    el disco en un pull o una fusión, o al confirmarse la subida de lo que el disco tenía.
  - **I2** Fichero a fichero, al confirmarse **cada** subida (no al final del comando ni del pull).
  - **I3** Planificar (leer disco + base) y aplicar (escribir disco, después mover la base) van bajo el
    **lock de la nota** (`agentLock.ts`, el mismo que usa el CLI), en todos los procesos. Nunca se espera
    red con el lock: se lee la red fuera y se replanifica dentro.
  - **I4** Una base que se movió después de leer un listado no se usa con ese listado (la carpeta se
    aplaza: `readListingBases`/`listing.movedUnder` en el pull de GitHub de la app; en el CLI la base viaja
    con el texto que leyó, `snap.at`). Caso real F17: una sección que el CLI aún subía volvía a su texto
    anterior.
  - **I5** Base conocida cuyo texto no se puede leer → aplazar. Sin base → dos vías (se conserva todo).
- **Escrituras.** Solo leer-modificar-escribir bajo el lock del almacén (`:sync-bases-<clave>` en
  `agent-locks/`); sin él, `update`/`reset` lanzan **`BaseStoreBusyError`** y no escriben nada. La app espera
  el lock 60 ms (`STORE_LOCK_WAIT_MS`); si no lo tiene, conserva sus cambios en su vista (`BaseView`) y
  reintenta cada 300 ms sin bloquear (`saveBases`): como mucho queda por detrás del disco — eso se fusiona,
  nunca se pisa. El CLI espera hasta 30 s (`STATE_LOCK_WAIT_MS`). Cada movimiento es condicional
  (`applyBaseMoves`: solo si la base sigue siendo la que el proceso vio; si otro proceso la movió, la suya
  es más nueva y se queda; en Cloud una `seq` mayor gana siempre). Escritura atómica, con `.bak` como
  mucho una vez por minuto. Coste: cada movimiento reescribe el `state.json` entero (~12–14 ms con 6.000
  bases; dos escrituras por fichero subido).
- **Lecturas.** `read()` relee el fichero solo si cambió (firma mtime + tamaño + inodo). Fuera del lock de
  nota vale una lectura de hace ≤ 50 ms (`RECENT_READ_MS`); dentro, siempre en fresco (`lockedState()`).
  Los ficheros de versiones anteriores se vuelven a mirar como mucho cada 2 s. Un error de E/S (el EBUSY
  de Windows mientras otro proceso reemplaza el fichero) es **`BaseStoreUnavailableError`**, no corrupción:
  se usa la lectura anterior, marcada `stale` (`basesFresh()` false), y con ella **no se decide nada
  destructivo** (ni borrar ni pisar el disco: esa carpeta espera al siguiente pull); sin lectura anterior,
  el error sube. El CLI (`snapNote`) reintenta 8 × 100 ms y, si sigue sin poder leer, no sube nada (lo
  escrito queda pendiente): `Sync postponed: … — run 'noteflow push' to retry`. Solo «se leyó y no es un
  estado» es corrupto: se aparta como `state.json.corrupt-<ms>` y se usa el `.bak`, con `restored: true`.
- **`restored`** (bases sacadas del `.bak`, que puede no tener las últimas): no autorizan borrados locales
  (GitHub: una carpeta ausente del remoto vuelve a subir, `restoreRemoteDir`); en Cloud obligan a
  reconstruir las bases por contenido (bootstrap) antes de subir; un JSON de raíz con base sin texto se
  aplaza hasta 3 pulls. La marca se quita tras un pull completo sin errores.
- **`sent`** (registro persistente de envíos). Antes de cada PUT/RPC de una versión que el disco tiene se
  apunta `{hash, at, stamp?}` (`stamp` = `updated_at` de la fila de Cloud). Confirmada → base, y sale con
  las anteriores. Rechazo limpio (4xx, `stale`) → sale. Duda (corte, timeout, 5xx, respuesta ilegible,
  proceso muerto) → se queda (hasta 16 por fichero, 7 días). Una versión del remoto que está en `sent` es
  **propia**: pasa a ser la base sin fusión (I1: el disco desciende de ella). Si el almacén está ocupado,
  los cambios de `sent` esperan en la vista y van con el siguiente guardado (`BaseView.push`, hasta 500).
  Por cliente:
  - **App, GitHub** (`adoptSentVersion`): solo para ficheros cuyo blob listado no es su base y que tienen
    algo en `sent` (lectura de `sent` una vez por pull). Si el disco no es ni esa versión ni la base,
    adopta. Si el disco **volvió a la base** (A → B enviado → A otra vez aquí), esos bytes pueden ser el
    cambio de otro dispositivo: solo adopta si el commit más reciente de la ruta
    (`GET /commits?path=…&per_page=1`, la única petición extra, solo entonces) cae entre 3 s antes y 120 s
    después del envío, en hora del servidor (cabecera `Date`); si no se puede preguntar, la carpeta se
    aplaza.
  - **CLI, GitHub** (`adoptGithubSent`): en el caso A → B → A **no** adopta (lo toma por un cambio de otro:
    a lo sumo una fusión de más). Diferencia consciente con la app.
  - **Cloud, app y CLI** (`ownEchoHashes`): una fila propia se reconoce por hash **y** `updated_at`: las
    subidas en la red ahora mismo (en memoria) y las de `sent` con `stamp`; una de `sent` no cuenta si el
    disco ya es esa versión.
- **`revived`** (desde P2). Secciones que este disco **volvió a escribir sobre un borrado** hecho en otro
  sitio (la edición ganó: `keep-local`), con la base del `note.md` de la carpeta en ese momento (`anchor`:
  su sha o su `seq`). Es la prueba de que la edición ganó: una vez subida, su versión es una base normal y
  un `note.md` que la deja de listar pasaría por un borrado en camino. Se pone al reconciliar la carpeta
  (`revivedChanges`); se quita cuando se reconcilia **o aterriza la subida propia** de un `note.md`
  posterior (otra base que `anchor`) que la lista (`revivedSettledBy`, nunca con un `note.md` cifrado),
  cuando el fichero ya no está, o a los 30 días. Un cliente anterior que reescriba el almacén la pierde
  (solo se pierde la prueba).
- **Los ficheros de estado de antes** (`sync-state.json` y `cloud-sync-state.json` de la app,
  `cli-github-state.json` y `cli-cloud-state.json` del CLI) **se siguen escribiendo**, cada uno por su
  proceso, con una copia de las bases y `sharedBases: true` (espejo para una app o un CLI anteriores) y con
  el diario de ese proceso. **Importación** (`importLegacy`): en el primer uso, y cada vez que uno cambia
  sin nosotros (una versión vieja escribió y su escritura quitó `sharedBases`), por fichero: si coinciden →
  esa; una sola fuente → esa; si difieren → la que el disco es exactamente; si no, en Cloud la `seq` menor
  (a lo sumo una fusión) y en GitHub ninguna. Lo que escribió esta versión (`sharedBases`) no es fuente
  fiable: tras perder el almacén solo cuentan sus entradas que el disco es exactamente. Un fichero del CLI
  sin `notesDir` es del dir por defecto; de otro dir, solo lo que coincide con el disco.
- **Reset.** Otra cuenta, otro repo o notas sustituidas (adopción de origen con reseteo, cambio de
  cuenta): `reset()` + `forgetStoresOfDir` (los almacenes de ese dir y backend, salvo el vivo).
  Desconectar GitHub (app: `disconnectGitHub`; CLI: `logout`, o `login` a otro repo) olvida los de GitHub
  de ese dir. Cerrar sesión de Cloud **no** los borra (apagar Cloud conserva el estado para la misma
  cuenta); los vacía el primer uso con **otra** cuenta (`resetCloudSyncState` en la app,
  `clearCliCloudBases` en el CLI).

### El diario de pendientes (uno por proceso)

- **App:** `ops` de `sync-state.json` / `cloud-sync-state.json` (`upsert`, `delete`, `deleteDir`; flags
  `stale`, `force` — solo Cloud —, `conflictCopied`, `recovered`). Ficheros atómicos con `.bak`
  (`electron/syncStateFile.ts`, igual en el CLI); un estado leído del `.bak` no aporta borrados pendientes
  (`journalDropDeletes`: pudieron hacerse y deshacerse en otro sitio) y en Cloud quita
  `basesBootstrapped` (se reconstruyen las bases por contenido).
- **CLI con Cloud:** `cliCloud.pendingUpserts` / `forceUpserts` / `pendingDirDeletes` de su `settings.json`.
- **CLI con GitHub** (desde la etapa 3): `cli-github-state.json` → `pendingUpserts`, `pendingDeletes`
  (sección → blob que se puede borrar) y `pendingDirDeletes` (nota → `{ruta: blob}` de lo que queda por
  borrar). Los drena el siguiente comando que escriba esa nota (`withPendingFiles`), `noteflow push` y
  `noteflow pull`.
- **Lo que un proceso deja pendiente lo termina el otro** (auditoría F1):
  - **App ← CLI:** las subidas pendientes del CLI (`pendingUpserts` de los dos backends) las toma también la
    app en cada drenaje de su diario (`retrySyncJournal`, en cada ciclo y al arrancar:
    `takeOverCliLeftovers` + la regla pura `cliLeftoversToTakeOver` de `liveCatchUpLogic.ts`). Así el último
    informe de un agente cuyo comando falló por la red no espera a un `noteflow` que nadie va a ejecutar. Las
    apunta como `upsert` propios y las sube condicionadas a la base compartida (si el remoto se movió, el op
    queda `stale` y lo fusiona el pull). Solo ficheros de carpeta de nota, en disco, distintos de su base o sin
    ella, que la app no tenga ya en su diario, y **nunca** de una nota con un comando del CLI enviando ahora
    (`.sending` vivo). Un `note.md` de Cloud cuyo hash base dice «igual» puede diferir en sus `updated`: antes
    de tomarlo se lee su fila y, si ya tiene ese texto exacto, no se sube (una vez por texto y sesión; si no
    se puede leer, espera al siguiente ciclo). El diario del CLI no se toca: el siguiente comando encuentra
    el fichero en su base y lo quita. Los borrados pendientes del CLI (`pendingDeletes`, `pendingDirDeletes`)
    no los toma la app: los respeta y los termina el CLI (un borrado de sección sí acaba hecho, porque el
    `note.md` tomado espera a él: «borrar primero»).
  - **CLI ← app:** solo `noteflow push`, que sube todo lo que difiere de su base. `noteflow pull` y las
    escrituras no suben lo pendiente de la app («Nothing else does», `drainGithubPending`); la app lo drena en
    cada ciclo y al arrancar.
- `noteflow delete` apunta el borrado remoto **antes** de borrar la carpeta (`pendingDirDeletes`, los dos
  backends): la app lo lee (abajo) y el siguiente `push`/`pull` lo retoma.

### La fusión de una sección, por ítems (`electron/sectionMerge.ts`)

- **Una sola fuente**, pura y sin imports: la usan el proceso main (pull de Cloud, fusión de GitHub), el
  renderer (`src/lib/contentMerge.ts`) y el CLI, que la lleva transpilada entre
  `// <generated electron/sectionMerge.ts …>` y `// </generated>`. El mismo script
  (`scripts/gen-cli-section-merge.cjs`; `--check` y `tests/cli/sectionMergeGenerated.test.ts` fallan si el
  bloque del CLI no es el de la fuente) genera también `anchorMerge.ts`, `metadataMerge.ts` y
  `baseStore.ts`. Vectores para validar el port del móvil: `tests/sync/vectors/section-merge.json`.
- **Modelo:** una sección es una secuencia de bloques (un ítem de lista con sus líneas de continuación,
  una línea suelta, un título, una tabla, una valla de código, un dibujo, un bloque ⚠️ existente)
  separados por líneas en blanco. Cada bloque de la base se busca en los dos lados (por su id 🤖, su
  texto o una edición clara de él) y entonces: **pertenencia** (añadido en un lado → se queda; borrado en
  uno → se va, salvo que el otro lo cambiara: la edición gana al borrado); **atributos** de un ítem
  (sangría, viñeta, número de una lista numerada, casilla, marcador 🤖, fecha 📅, alarma ⏰, importancia 🔺 y
  texto, cada uno una fusión de tres vías: marcar una tarea y editarla en el otro lado nunca chocan); **orden** a tres vías por cada par de bloques. Solo el mismo texto escrito
  distinto en los dos lados es conflicto, y entre marcas ⚠️ va **solo ese bloque**, con el id 🤖 en su
  primera versión.
- **Garantías** (tests en `tests/sync/sectionMerge*.test.ts`): no se pierde texto de ningún lado (hay
  además una red detrás del algoritmo); mismo resultado con los lados intercambiados, salvo las
  etiquetas; volver a fusionar el resultado con cualquiera de los lados da el resultado. Coste acotado
  (más de 1.000 diferencias en el centro de un diff: no se alinea).
- **Un bloque ⚠️ existente es opaco**: ni se parte ni se anida; si un lado lo resolvió y el otro no lo
  tocó, gana la resolución. Se reconocen las marcas EN/ES y las de clientes viejos, y se toleran bloques
  anidados o sueltos heredados sin perder texto.
- **Etiquetas de las marcas:** las de main (`sync.conflictMarkers` de `electron/i18n.ts`, con el equipo
  que fusiona y la hora; el CLI nombra `hostname (CLI)`) o, en el renderer, las de
  `editor.conflictMarkers` («version that was being edited» / «version already saved», sin hora). La
  línea de cierre es la misma en los dos.
- **Tablas:** fila a fila por su texto; una fila editada en los dos lados, celda a celda; nunca marcas
  dentro de una tabla (el conflicto envuelve la tabla entera). Sin base, una tabla cambiada en los dos
  lados no se fusiona por filas (caso abierto `table-two-way-without-a-base`). **Vallas de código:** por
  líneas, y solo si el resultado sigue siendo una valla cerrada. **Dibujos** (`.agents/context/editor/drawing.md` § dibujo):
  atributos del marcador; escena elemento a elemento por `id`; fuente Mermaid por líneas; un choque deja
  **las dos versiones enteras** del dibujo entre marcas (cada una sigue siendo un dibujo). Dos dibujos
  creados en el mismo punto quedan como dos bloques. **Kanban**: por sus marcadores, con pruebas.
- **Línea de una tarea de agente:** el marcador 🤖 es un atributo más del ítem. Dos estados distintos
  del mismo id → el más avanzado (`queued` < `running` < `waiting` < `interrupted` < `review` < `failed`
  < `done`, `tieMarker`); marcador frente a ninguno → gana el marcador, salvo que la base diga que un lado
  lo quitó (un `task dismiss` con base se respeta); texto cambiado en un lado y estado en el otro → una
  línea con los dos. Ya no hay reglas aparte para la línea de una tarea.
- **`agent.md`** se fusiona por bloques con `mergeAgentDoc` (§ "`agent.md` en el sync").

### `note.md`, por campos (`electron/anchorMerge.ts`)

- **`mergeAnchorTexts`** (lo llama `mergeAnchors` de `cloudSyncLogic.ts`, que le pasa el texto de la base
  comprobado contra su hash). Con base, campo a campo: título, grupo, carpeta, favorito, archivado, caducidad,
  `localOnly`, cifrado, etiquetas como conjunto, secciones por fichero (nombre, modo, `aiHidden`, sus
  campos y el orden), claves desconocidas a tres vías (una que la versión no conoce nunca se quita). Choque
  real de un campo: gana el lado con `updated` mayor (empate: un orden propio, el mismo en todos los
  dispositivos). Sin base y cambiados los dos: el remoto más lo que solo tiene lo local (secciones en disco,
  etiquetas, favorito, `aiHidden`). Un resultado que no es exactamente un lado lleva el `updated` mayor
  + 1 ms: cualquier dispositivo que fusione esos dos escribe los mismos bytes, y fusionar otra vez no
  cambia nada. `whole` = no se puede fusionar (ilegible, o cifrado con contenidos distintos en los dos
  lados) → copia de la carpeta entera.
- Lee el frontmatter como bloques de texto, sin librería YAML: lo que nadie tocó conserva su texto exacto
  (una fusión nunca reformatea la nota) y lo que no entiende con seguridad es ilegible, nunca mal leído. Va
  generado en el CLI: app y CLI escriben los mismos bytes.
- **Solo sellos** (`anchorOnlyStamps`): todo guardado reescribe `updated`, así que dos dispositivos que
  tocan secciones distintas siempre tienen dos `note.md` distintos. Si el único cambio son los `updated`, un
  rechazo **no** dispara la resolución de la carpeta: `settleAnchorUpload` dice `done` (el remoto ya es lo
  que debe haber) o `upload` (el `updated` máximo, encima de la versión recién leída); `holds` false = el
  remoto cambió otra cosa, así que el disco se queda como está, con su base, y lo trae el siguiente pull.
  Nunca es «solo sellos» un `note.md` que deja una sección que este disco borró mientras el `note.md`
  remoto se movió (`ownSectionDeletions`: va a la fusión), ni uno que deja de listar una sección editada
  allí. Cifrar aquí sobre un `note.md` en claro allí (de una base en claro) sube siempre, cambiara allí lo
  que cambiara (`settleAnchorUpload`; abajo, regla 7).
- **Ninguna sección con fichero queda sin listar** (una huérfana que la siguiente escritura de la carpeta
  borraría): una sección que lista un solo lado sigue listada mientras su fichero esté en disco (o sea una
  adición en camino), y las que el plan deja en disco (`keptLocalSectionFiles`) o vuelve a escribir desde
  el remoto (`restoredRemoteSectionFiles`) se listan siempre; `relistAnchorSections` lo garantiza al final.

### La edición gana al borrado (P2)

Una regla única en GitHub y Cloud, app y CLI: se conserva lo que quien borra no había visto, y una sección
conservada sigue listada.

1. **Borrar primero, `note.md` después.** Un `note.md` que deja de listar una sección no sube mientras esa
   sección tenga base en este disco y falte de él (`sectionDeletesAwaited`, `cloudSyncLogic.ts`, espejo a
   mano en el CLI): antes va el borrado del fichero, condicionado a su base. **La base hace de diario**: si
   no hay borrado apuntado (lo hizo otro proceso, se perdió la respuesta o el diario) se apunta entonces.
   App: la subida del `note.md` devuelve `'held'` y su op espera al drain. CLI: `withPendingFiles` añade
   esos borrados a la escritura y `takeToRemote` borra/sube las secciones antes que el `note.md`; si un
   borrado falla, el `note.md` espera (`it waits for the deletion of a section that could not be done`).
   El orden inverso (`sectionDeleteWaitsForAnchor`) queda solo para notas cifradas.
2. **Una sección viva sigue listada.** Si el `note.md` remoto deja de listar una sección que aquí está en
   disco y listada, y su fichero sigue vivo allí **con prueba de que una edición ganó** (su versión allí no
   es la base de aquí, o tiene marca `revived`), la fusión la mantiene listada (`keepAliveSections`; en el
   fast-forward de GitHub, `dropsLiveSection` manda la carpeta a la fusión). Una escritura del CLI que sube
   su `note.md` sobre ese remoto también la deja listada (`liveSectionsThere`, misma prueba y solo con el
   fichero vivo allí; C2-R10: antes la quitaba y la sección quedaba invisible). Sin prueba, una sección sin
   cambios junto a un `note.md` que la quita es un borrado en camino y se borra.
3. **Quien borra comprueba.** App (`dropsSectionBackThere`, GitHub y Cloud): antes de subir un `note.md`
   que deja una sección que listaba el `note.md` de su base, mira si su fichero volvió a existir allí (una
   edición le ganó al borrado ya confirmado). CLI: `takeToRemote` (`cameBack`/`anyBack`) mira solo los
   borrados de su propia escritura — si uno vuelve a estar allí, se juzgan otra vez él y el `note.md` —, y al
   rehacer el `note.md` sobre el remoto (`patchAnchor`) no deja de listar una sección que allí sigue viva
   (`aliveThere`). Entonces no sube (`stale` / `RemoteChangedError`): el pull trae la
   sección y la vuelve a listar.
4. **GitHub hace lo mismo que Cloud:** una sección borrada en GitHub y editada aquí ya no va a una copia;
   se conserva (`keep-local`) y se vuelve a listar. Una subida de la app de un fichero con base que GitHub
   ya no tiene (404) se retiene para el pull (antes lo recreaba sin listar). En el CLI, `upsertRemoteFile`
   distingue `goneThere` (borrado allí y sin cambios aquí: el borrado se respeta, `noteflow push` ya no
   resucita notas ni secciones borradas en otro lado) de `conflict` / `noteGone` (cambiado aquí: la
   edición gana; si se borró la nota entera, vuelve entera).
5. **Cloud:** un borrado de sección rechazado (`remoteEditBeatsDelete`) queda `stale` en el diario hasta
   el pull, que lo completa al aplicar la fila (cada pull decide los borrados `stale`,
   `settleStaleDeletes`). La puesta al día (`flushPendingLocalChanges`) sube un fichero conservado sobre una
   lápida si ningún diario (de la app o del CLI, `cliCloudPending`) tiene su subida: un diario perdido.
6. **Borrar una nota: todo o nada.** GitHub no sigue borrando secciones si falla el DELETE del `note.md`;
   si alguien repone el `note.md` a mitad, se reponen las secciones ya borradas (con el texto leído antes
   de borrar y, en Cloud, condicionado a la lápida). Un `deleteDir` sobre una nota cambiada allí no borra
   nada y la nota vuelve en el siguiente pull. Y al revés: una nota borrada en otro dispositivo mientras
   aquí había una edición sin subir **vuelve en su sitio, entera**, en los dos backends (en Cloud, también
   cuando el servidor ya había rechazado esa subida contra la lápida — la op `'lost'` de
   `planAnchorTombstone` —: antes se guardaba como copia de conflicto y la nota seguía borrada). Si todo
   lo de aquí es su base (el servidor ya lo tenía: quien borró lo vio), el borrado se aplica sin copia.
7. **Cifrar contra un cambio (el cifrado gana).** Nunca quedan secciones en claro junto a un `note.md`
   cifrado en el remoto, y nunca se pierde texto: lo que no puede ir dentro del cifrado se guarda como nota
   aparte **sin cifrar** («(unencrypted copy …)», aviso `unencryptedCopies` en la tarjeta del botón de sync).
   GitHub y Cloud, igual:
   - **Quien cifra:** su `note.md` cifrado sube sobre el `note.md` en claro de allí **cambiara lo que
     cambiara** (sellos, secciones borradas, renombradas o nuevas, título: `settleAnchorUpload`; con base en
     claro conocida). Lo que allí cambió de los campos que un `note.md` cifrado guarda en claro (título,
     etiquetas, archivada, favorita, grupo, carpeta, caducidad, `localOnly`) se lleva al cifrado
     (`encryptedOverPlain`, sello = el mayor + 1 ms); un cambio de sus secciones (borrar, renombrar, reordenar)
     cede (no se puede meter en un cifrado que este lado no lee; no hay texto que perder). Sus borrados de secciones **y de `agent.md`**
     esperan a que el `note.md` cifrado esté arriba (`sectionDeleteWaitsForAnchor`) y van condicionados a lo
     que cifró: uno que encuentra otra versión allí la guarda aparte y la borra
     (`recoverSectionOfEncryptedNote`). Si el pull llega antes que esa subida, no resuelve la carpeta (la
     resolución pondría el cifrado en una copia): Cloud (`planThreeWayDir` con `encryptionWins`,
     `encryptsOver`) sube el cifrado encima de esa versión; GitHub rearma la subida y deja la carpeta
     (`incomplete`), solo si esa subida va a subir (`planRefusedAnchorUpload` → `upload`, la misma decisión). Si aun así el cifrado pierde (la base que no se puede leer, la nota cifrada distinta en
     los dos lados), `agent.md` vuelve con el resto.
   - **Secciones sueltas (`strays`):** una sección en claro allí junto al `note.md` cifrado de aquí que este
     disco nunca tuvo (ni fichero, ni base, ni borrado apuntado: una sección creada en otro dispositivo, o
     escrita de nuevo sobre un borrado) no se baja junto al cifrado: el pull apunta su borrado, el drain lo
     ve rechazado (este disco nunca tuvo esa versión) y la guarda aparte. Cloud: `plan.strays`; GitHub: el
     pull, con el `note.md` local cifrado igual al de allí. Solo la ve así quien cifró (otro dispositivo
     tiene esas secciones en disco y con base hasta que llega su borrado).
     Las que **lista el `note.md` en claro sobre el que sube el cifrado** (la sección creada allí justo antes)
     no esperan a ese pull: quien cifra las **lee antes de subir** su `note.md` cifrado y, en cuanto sube, las
     guarda aparte **con el nombre que tenían** y apunta su borrado con esa versión ya recuperada
     (`readStraysOfEncryption` + `keepStraysApart`; GitHub en `upsertRemoteFileNow`, Cloud en
     `settleStaleAnchor` y, si el pull llega antes, en el ejecutor de `plan.strays` con el `note.md` de allí en
     claro). Antes se leían solo en la recuperación, después de que el cifrado estuviera arriba, y otro
     dispositivo que ve el `note.md` cifrado puede borrarlas antes como restos del cifrado (el modelo del móvil
     nuevo lo hace con la sección que acaba de crear): el texto se perdía (F5, `encryptionCrossing.test.ts`).
     Una versión escrita encima mientras tanto la recupera el borrado condicionado, con su propia copia.
   - **Quien edita:** cuando el `note.md` de allí pasa a estar cifrado (desde una base en claro: no si es este
     lado el que quita la contraseña) y aquí hay secciones en claro **sin
     subir** (`unsentSections`: distintas de su base conocida o, sin ella, con subida en el journal; no las que
     el servidor ya tiene igual), la carpeta pasa entera a la versión cifrada y lo
     de aquí va a la copia (la de conflicto, en claro); nunca se vuelve a subir en claro junto al cifrado
     (antes Cloud la re-subía sobre la lápida, «la edición gana al borrado», y el modelo del móvil nuevo la
     borraba una y otra vez). Sin nada sin subir, sus secciones en claro ceden (se aplican las lápidas). Abierto:
     un cambio de título hecho aquí que llega después del cifrado no se lleva al `note.md` cifrado (copia de
     conflicto; `encryptionCrossing.test.ts` lo fija).
   - **Quien quita la contraseña** (el orden inverso al de cifrar): mientras su `note.md` en claro no haya
     subido —su base sigue siendo la cifrada—, las secciones de esa nota no suben (`awaitsDecryptedAnchor`,
     `'held'`, GitHub y Cloud); en cuanto sube el `note.md`, salen las retenidas (`sendHeldFiles`, desde
     `deletePlainSections`). Si no, con un corte de red en la subida del `note.md`, las secciones llegarían
     antes, quien cifró las tomaría por sueltas y la nota descifrada quedaría vacía, con su texto en copias. El
     `noteflow push` del CLI (que no descifra, pero sube lo que la app dejó en disco) hace lo mismo
     (`decryptedFolders`): el `note.md` de esa nota primero y el resto solo si subió. La recuperación de una
     suelta (`recoverSectionOfEncryptedNote`) lee la sección **antes** que el `note.md` de allí: con ese orden,
     un `note.md` aún cifrado garantiza que la sección no es de un descifrado.
   - **Límite: la estructura cede ante el cifrado.** El motor de sync no tiene la contraseña (vive en el
     editor), así que no puede meter en el cifrado lo que cambió allí de las secciones: una sección **nueva**
     de allí va a una copia sin cifrar (su texto no se pierde; con su nombre si el `note.md` en claro que la
     listaba se leyó al subir el cifrado, si no «Note»), y un **renombre o un cambio de orden** de
     secciones hecho allí se pierde sin copia ni aviso. Solo los campos en claro (título, etiquetas, grupo…)
     se llevan. El oráculo del arnés acepta la sección en una copia si la copia la lista con su id o su nombre
     (`encryptionCrossing.test.ts`, «F3-2» y «F5»).
   - **CLI:** no toca una nota cifrada aquí que aún no ha subido, ni en Cloud (`cloudApplyThreeWay`) ni en
     el `noteflow pull` de GitHub (antes le aplicaba la regla histórica de `updated:` y pisaba el cifrado);
     tampoco escribe en disco una sección suelta junto a un `note.md` cifrado.

### Metadatos de raíz con base (P1)

`groups.json`, `folders.json`, `note-order.json`, `section-colors.json`, `templates.json`,
`snippets.json`, `ui-settings.json`:
- **Base y tres vías en los dos backends.** GitHub los condiciona desde la etapa 4 y Cloud desde P1: la
  base va en el almacén compartido (sha, o `seq` + hash, y su texto), la subida va condicionada a ella
  (sin base, en Cloud, `p_base_seq = 0`) y un cambio de los dos lados se fusiona con `mergeMetadata`
  (`electron/metadataMerge.ts`, generado en el CLI): por `id` en los arrays de entradas, por clave en los
  mapas, `note-order.json` por contexto; de un choque real gana el remoto, y una edición gana a un
  borrado. Una entrada borrada en un lado no resucita.
- **Decisión de una fila** (`planCloudMetadataRow` en Cloud, `planGithubMetadataPull` en los dos;
  `electron/githubMetadata.ts`, espejos en el CLI): fila no más nueva que la base → nada (un eco propio);
  igual al disco o versión propia (`sent`) → base; con base y editado aquí → tres vías con el texto de la
  base; base sin texto y fichero distinto de ella: con una subida pendiente, unión **ganando lo local** en
  los choques; con el almacén restaurado, aplazar (hasta `METADATA_DEFER_PULLS` = 3 pulls, luego la regla
  sin base); si no, la regla sin base. **Sin base**: el primer reconcile de siempre (copia de lo local en
  los backups de metadatos y unión por `id` prefiriendo el remoto), salvo que haya una subida pendiente
  (una edición de antes de tener bases): unión ganando lo local. Cuando lo local gana un choque sin texto
  de base, o se pierde un reordenado remoto, la versión remota se guarda también en los backups
  (`<fichero>.remote.json`): `userData/github-metadata-backups/<ISO>/`,
  `userData/cloud-metadata-backups/<ISO>/` o los del dir de ajustes del CLI.
- **Lo que otro proceso cambió** (el CLI sin red, un editor) y no está en camino lo sube el pull de la
  app sobre su base, en los dos backends; el pull de GitHub del CLI lo deja para el `push` (lo avisa).
- **Escrituras.** Los comandos `group create/delete` y `folder create/rename/delete` del CLI suben **al
  momento** (`syncMetadataWrite`; antes solo escribían el disco) y, si no pueden, lo dejan pendiente con
  `run 'noteflow push' to retry`; leen, cambian y escriben bajo el lock de cada fichero
  (`withMetadataFiles`), de forma atómica. La app escribe `groups.json`, `folders.json` y `note-order.json`
  con `writeRootMetadata` (`main.ts`): atómico, bajo el lock del fichero (espera asíncrona en orden, hasta
  10 s; si sigue ocupado, escribe sin él y lo avisa en consola) y apuntando el hash para el watcher.
- **El watcher distingue el eco por contenido** (`groupsMetadataChanged`, `notesWatchFilter.ts`): una
  escritura del CLI en esos tres ficheros siempre llega al renderer (`groups-updated`), por pronto que caiga
  tras un guardado de la app; antes una ventana ciega de 1,5 s la tiraba y la siguiente acción de grupos de
  la app la deshacía.

### Coordinación de la app y el CLI en el mismo equipo

- **Lock de nota.** La app toma el lock por carpeta (`withNoteLockNow`/`takeNoteLock` de `diskBases.ts`,
  sobre `agentLock.ts`) en la parte síncrona de cada pull y fusión, **sin esperar**: ocupado → la carpeta
  queda para el siguiente ciclo (`incomplete`; en Cloud, al retry set). Una carpeta nueva en local (un primer
  pull de miles) no lo toma: se recomprueba antes de escribir. El CLI lo toma al leer una nota
  (`snapNote`), al escribirla y al asentar el disco tras subir (`settleNoteWrite`).
- **Un pull a la vez en la app**, por backend (`runningPull`/`queuedPull`: el manual o el de conflicto que
  llega mientras corre otro espera a que acabe, y quien pida entretanto comparte el siguiente). Cada 25
  carpetas el pull cede el turno al bucle de eventos (`setImmediate`): un pull de GitHub de 300 notas sin
  cambios bloquea ~10 ms (`tests/sync/pullCost.test.ts` lo vigila por llamadas a disco).
- **Envíos en curso del CLI** (`<agent-locks>/<carpeta>.<token>.sending`, `{pid, host, at, files,
  unsent?}`): cada comando que escribe una nota lo crea antes de escribir y lo quita al acabar su sync. No es
  un lock (nadie espera): la app no sube en vivo esos ficheros mientras tanto (`cliSending` → `retry`), y
  `noteflow push` y los demás comandos no los drenan por él. Caduca a los 5 min o si su proceso murió.
- **Diario del CLI que lee la app:** `cliPendingDirDeletes` (borrados de nota que `noteflow delete` dejó a
  medias): el pull de la app no vuelve a bajar esa carpeta mientras el remoto siga **exactamente** en las
  versiones que el CLI borra (`cliDeletionStands`); con cualquier otra versión allí, alguien la escribió
  después: la edición gana y la nota vuelve. `cliCloudPending`: la puesta al día de Cloud no sube un fichero
  conservado sobre una lápida cuya subida tiene pendiente el CLI, y el pull conserva lo que el CLI no ha
  subido (`applyRowKeepingUnsent`). Las subidas
  pendientes del CLI (`cliCloudPending`, `cliGithubPending`) las toma el drenaje del diario de la app (arriba,
  § "El diario de pendientes"). El owner/repo de `cli-github-state.json` se compara sin distinguir
  mayúsculas, como la clave del almacén.
- **Diario de la app que lee el CLI:** `desktopPendingOps`. Lo usan `cloudFilesToUpload` (qué sube el CLI a
  Cloud) y `touch`, y el **pull de GitHub del CLI** no vuelve a bajar una carpeta que la app borró aquí y cuyo
  `deleteDir` sigue pendiente (no `stale`), mientras GitHub la tenga sin cambios desde la base o en las
  versiones que la app borró (`op.disk`; `remoteDirChangesSinceBase`). Es el espejo de `cliPendingDirDeletes`.
  Si la app no vuelve a abrirse, esa nota queda oculta en este disco mientras GitHub siga igual (lo pretendido,
  como el borrado a medias del CLI para la app). `desktopPendingOps` comprueba el dir de notas pero no el repo.
  El pull de Cloud del CLI no lo necesita: es incremental por `seq`, y una fila nueva de la nota es una
  edición que gana al borrado (salvo la primera reconciliación del CLI, que lo lista todo).
- **Catch-up en vivo** (abajo): ya no depende de que el CLI sincronice solo; con la base compartida, lo que
  el CLI ya subió es igual a su base y no sube otra vez.

### Las escrituras del CLI

Cada comando del CLI sube **solo los ficheros que escribió** y, si el remoto se movió, rehace su
operación sobre la versión de allí (ítem a ítem, campo a campo, o la operación de la tarea); después asienta
el disco bajo el lock de la nota sin pisar lo que la app escribió entretanto. Ciclo, reglas y mensajes en
`.agents/context/cli/core.md` § CLI "Escrituras del CLI: NoteWrite".

### Lo que es distinto a propósito

- **App y CLI:**
  - Reversión A → B → A con una versión enviada sin respuesta: la app adopta con la ventana de fechas del
    commit; el CLI no adopta nunca (arriba, `sent`).
  - El pull de GitHub del CLI no aplica borrados remotos (avisa); el de la app sí, con la regla de las bases.
  - Lo pendiente del otro: la app toma en cada ciclo las subidas pendientes del CLI; el CLI solo sube lo
    pendiente de la app con `noteflow push`. Los dos respetan el borrado de nota pendiente del otro.
  - El CLI añade los borrados de sección a la escritura en vez de retener el `note.md` (mismo efecto:
    borrado primero).
  - Esperas: la app espera 60 ms el lock del almacén y nunca el de una nota (salta la carpeta); el CLI, 30 s
    y 10 s (y falla sin escribir).
  - Solo el CLI: `goneThere`, el borrado de nota apuntado antes de borrar, los `.sending`, el claim de una
    tarea confirmado leyendo el remoto.
- **GitHub y Cloud:**
  - GitHub mantiene el camino histórico de la carpeta sin base (LWW por `updated:` del `note.md`); Cloud,
    las ramas sin base de ancla y el bootstrap de bases por contenido.
  - Cloud borra con lápidas y resucita subiendo encima de ellas; GitHub, por ausencia del tree con la regla
    de las bases y aplazando una carpeta que el tree trae a medias (60 s sin cambios → vuelve a subir lo que
    falta).
  - Textos de base: GitHub puede pedir el blob por sha; Cloud solo tiene los guardados.
  - `dropsLiveSection` (fast-forward) y el corte tras fallar el DELETE de `note.md` son de GitHub; la
    reposición de secciones de una nota repuesta a mitad de su borrado es igual en los dos.
  - `agent.md` sin base sube con `p_base_seq = 0` solo en Cloud (en GitHub una subida sin base ya no pisa un
    fichero que existe).

### Lo que queda sin cubrir

- **Casos fijados abiertos** (`tests/sync/fullCases.test.ts`, `KNOWN`): `table-two-way-without-a-base` (Cloud: tabla sin base entera a un
  bloque ⚠️), `ask-half-up-then-finished-elsewhere` (un `ask` cuya línea subió y cuyo bloque espera, con
  la tarea cerrada en otra máquina: error sin poder deshacer la línea) y
  `fail-held-while-this-computer-dismisses` («Synced» de más).
- `restore()` del CLI (reponer una nota borrada en el remoto) sube sin `sent`: a lo sumo un bloque ⚠️ de
  más.
- El coste de mover una base (reescribe el `state.json` entero).
- Metadatos: entre una escritura del CLI y la recarga del renderer quedan ~150 ms + IPC en los que una
  acción de grupos de la app parte del array viejo; el pull de metadatos de GitHub de la app escribe sin
  lock ni atomicidad; `writeRootMetadata` escribe sin lock si sigue ocupado a los 10 s.
- Un CLI anterior a 2.27.0 que reclame una tarea cuyo bloque ya lleva `claim` deja una identidad mezclada
  (`.agents/context/agent-tasks/format.md` § `claim`); con CLIs viejos no hay dos agentes, pero esa identidad no sirve.
- Casos sin estado o compartidos aplazados por decisión del usuario: configuración de solo lectura,
  contenedor sin estado, dir de notas en red, dos usuarios del sistema sobre el mismo dir.
- **El móvil** (`yagoid/noteflow-mobile`) portó el motor nuevo en `ca61aa9` (2026-12-02): fusión por ítems
  (`sectionMerge`/`anchorMerge` literales; `mergeDifferential.test.ts` comprueba que su `mergeSectionText` da
  lo mismo que la de la app) en Cloud y GitHub; en GitHub fusiona fichero a fichero en vez de la copia de
  nota entera (con base por sha; sin base, copia solo si la fusión perdería un campo local); `note.md` campo a
  campo; `keepAliveSections` y marcas `revived` persistidas; subidas retenidas; borra la sección antes que
  el `note.md` que la quita; no borra ni resube secciones en claro junto a un cifrado hecho en otro
  dispositivo; y alinea `agent.md` tras cada fusión (paso 3b). Las bases compartidas por disco no le
  aplican (no tiene un CLI al lado). Móviles sin actualizar siguen con el motor viejo
  (fusión por líneas, copia de nota entera en GitHub, `note.md` antes que el borrado del fichero).
- No probado: la app Electron real con procesos reales del CLI y el lock ocupado (los tests lo simulan en
  el mismo proceso), y la prueba real con la cuenta de pruebas tras P1–P3.

### Pruebas: el arnés de sync (`tests/sync/`)

- **Qué es:** procesos simulados con su disco, reloj y red (compuertas y fallos por petición, cortes de
  disco), GitHub y Cloud simulados, un PC = el motor real de la app + el CLI real por `main()` sobre el
  mismo disco, y dos modelos del móvil: `MobileNew` (`harness/mobileNew.ts`, el móvil de hoy, con el motor
  del escritorio; **por defecto**) y `Mobile` (`harness/mobile.ts`, el motor viejo, solo donde un test pide
  `phone: 'old'` para reproducir un móvil sin actualizar y su orden de escrituras). Las firmas de marcas o
  copias de conflicto que deja el móvil acaban en `phone-new` o `phone-old`. Un oráculo comprueba tras cada
  secuencia que nada que nadie borró a propósito se pierde, que no hay resurrecciones, duplicados,
  secciones sin listar, «Synced» falsos ni pendientes en reposo, y que GitHub y Cloud acaban igual.
- **Corto** (con `npm test`): casos fijos (`cases.test.ts`, `fullCases.test.ts` con su `KNOWN`: al
  arreglarse uno su test falla hasta poner `[]`), semillas fijadas, procesos reales del CLI
  (`cliProcesses.test.ts`, contra un servidor local), coste del pull (`pullCost.test.ts`), almacén de bases
  (`baseStore.test.ts`, `sharedBases*.test.ts`, también con estados reales de versiones anteriores).
- **Largo:** `npm run test:sync:long -- --seeds N --from S --jobs 8 [--gen classic|full]
  [--phone new|old|mix|none] [--strict]` (`scripts/sync-fuzz.cjs`; informe en el temporal; `--phone` por
  defecto `new`, `mix` = viejo y nuevo a medias por semilla). `--strict` falla también con una diferencia
  entre GitHub y Cloud.

### Límites conocidos (auditoría de sync, diseño B, diciembre de 2026)

Esta sección resume lo que la auditoría midió y **decidió no arreglar**. El criterio fue arreglar lo real que es viable que ocurra en el uso normal (1–2 PCs, agentes con el CLI en el mismo PC, móvil, GitHub o Cloud). Lo que queda necesita coincidencias de milisegundos, perder el estado de sync o choques concurrentes poco frecuentes. Cada caso está fijado como test en `tests/sync/clasif-c{1,2,3}.test.ts` con la firma de hoy: si un cambio lo arregla, el test lo dice. Las cifras de medida están al final.

**Pueden perder un cambio o duplicar una línea (viabilidad baja)**
- **Fusión sin base tras perder el estado de sync (Cloud).** Se funde a dos vías y la copia vieja local de líneas que solo cambió otro dispositivo puede ganar: marcadores, casillas, orden, tablas o un claim de agente. GitHub recupera la base del blob y lo hace mejor. Los dos conservan el texto.
- **Mover una línea en un lado y escribir en ella en el otro.** Quedan dos copias sin marcas (el «duplicado silencioso» del emparejado por posición).
- **Editar una línea que en el remoto ya está dentro de un bloque ⚠️.** Puede quedar un bloque dentro de otro.
- **Un `task dismiss` retenido mientras otro dispositivo termina y reempieza otra tarea de la sección (GitHub).** La app sube luego la tarea en `review` encima del claim nuevo.
- **Renombrar un grupo justo entre que `noteflow pull` escribe `groups.json` y guarda sus bases.** El nombre nuevo queda solo en la copia de seguridad.

**Estructura a medias (viabilidad baja; el texto se conserva)**
- **Un borrado de nota que pierde contra una edición** puede dejar a medias el cambio de estructura propio: una sección listada sin fichero, o un fichero sin listar.
- **Un comando del CLI en vuelo mientras el mismo PC borra la nota o la sección.** Puede quedar media nota.
- **El borrado de nota del CLI de Cloud** no repone las secciones si `note.md` vuelve a mitad (la app y el CLI de GitHub sí).
- **GitHub: la nota borrada vuelve** en casos de borrado a medias por la red, dos escrituras del CLI a la vez o un listado atrasado. También si un `note.md` que solo cambió de fecha compite con el borrado (Cloud lo hace bien).

**Cifrado**
- **La estructura cede ante el cifrado.** Véase la regla 7 de arriba. Un renombre o un cambio de orden hecho en otro dispositivo mientras se cifra se pierde sin aviso. Las secciones en claro editadas o creadas durante el cruce van a una «copia sin cifrar». La copia lleva el nombre de la sección si quien cifra la leyó antes de subir el cifrado; si no, se llama «Note».
- **Quien cifra lee las secciones nuevas de allí antes de subir el cifrado.** Hay dos casos en los que, si otro dispositivo borra esa sección justo después de llegar el cifrado, su texto puede perderse (viabilidad baja; antes de este arreglo pasaba siempre):
  - **Falla esa lectura por red.** El cifrado sube igual y la sección solo se recupera en el pull siguiente. En GitHub, `getRemoteFile` se traga el error; en Cloud, la lectura devuelve `[]`.
  - **Se pierde la respuesta de la subida cifrada.** Lo leído se descarta.
- **GitHub: `noteflow push` deshace un cifrado de la app que aún no ha subido** si el `note.md` remoto cambió, aunque solo sea el título. Escribe en disco la versión en claro y manda el cifrado a una copia de conflicto. El guardián de `noteflow pull` no cubre `push`. Cloud no lo hace. No se pierde texto, pero la nota queda en claro hasta que se vuelve a cifrar. Viabilidad media-baja: hace falta un `noteflow push` justo en la ventana entre cifrar y subir.
- **Móvil sin actualizar:** si el cifrado le llega antes que su propio `note.md`, un móvil anterior a `ca61aa9` puede borrar del remoto una sección suya ya subida antes de que quien cifra la recupere. El móvil de hoy ya no borra en el remoto secciones en claro junto a un cifrado que no hizo él.

**Tareas de agentes y mensajes del CLI (cosmético o de contabilidad)**
- **`report` y `ask` concurrentes en el mismo PC sobre la misma tarea:** uno de los dos puede pisar al otro.
- **Un `task start` rechazado** sobre una línea que ya estaba `running` sin bloque.
- **El CLI dice «Synced» en casos en los que lo suyo llega más tarde** con la subida de la app, o en los que la sección se borró mientras el comando esperaba.
- **Un `section delete` rechazado** deja un pendiente rancio que se limpia con `pull`+`push`.
- **CLI de Cloud:** tras un borrado de nota rechazado, vuelve a subir ficheros sin cambios (versiones de más).
- **Lo que la app deja pendiente** solo lo termina `noteflow push`. Una nota con un borrado pendiente de la app queda oculta en el CLI hasta abrir la app.

**Móvil**
Lo que el arnés pedía a la app móvil (`keepAliveSections`, `revived` y `ownSectionDeletions`; el paso 3b; la
fusión por ítems con `mergeAgentDoc`/`agentClaimId`; no volver a subir en claro una sección junto a una nota
cifrada) lo portó el móvil en `ca61aa9` (ver «El móvil» arriba). El arnés lo modela por defecto
(`MobileNew`); los fallos que solo daba el motor viejo quedan para móviles sin actualizar. Ojo: `MobileNew` es
un modelo propio y pequeño del diseño, no el código del móvil, y se queda corto respecto a lo portado: no tiene
`keepAliveSections` ni marcas `revived`, ni el paso 3b (`agentDocWithLineStates`). Una firma `phone-new` en
torno a borrados de sección o a `agent.md` puede ser un límite del modelo; antes de darla por fallo del móvil
real, contrástala con su código.

**Medida (campaña de 10.000 semillas, generador `full`, sobre el código final)**
- Cuántas secuencias violan algún invariante: 0,7–1,4 % según backend y móvil.
- La mayoría son choques reales en los que el sistema conserva los dos lados, pero el oráculo exige más.
- Lo que solo convergía con `pull`+`push` manual bajó de 150–470 a 19–43 secuencias por variante.
- No todas las firmas de la última campaña están clasificadas.

Para medirlo de nuevo: § «Pruebas: el arnés de sync» (`npm run test:sync:long -- --gen full --phone none|new`;
`new` es el móvil de hoy y el valor por defecto).
