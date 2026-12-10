# CLI companion (`cli/noteflow.js`)

- [CLI companion (`cli/noteflow.js`)](#cli-companion-clinoteflowjs)
- [Resolución de notas y frontmatter](#resolución-de-notas-y-frontmatter)
- [Escrituras del CLI: NoteWrite](#escrituras-del-cli-notewrite)
- [Superficie de comandos](#superficie-de-comandos)
- [Versionado, skill y proceso](#versionado-skill-y-proceso)
- [Escrituras estrictas y shims de Windows](#escrituras-estrictas-y-shims-de-windows)

## CLI companion (`cli/noteflow.js`)
Node.js standalone (sin deps de Electron) que opera directamente sobre los `.md`. Comandos:
`add`, `new`, `list`, `get`, `read`, `set`, `path`, `touch`, `delete`, `rename`, `move`, `sections`
(= `section list`), `section add/rename/delete`, `favorite` (alias `pin`), `archive`, `groups`, `group create/delete`,
`folders`, `folder create/rename/delete`, `login` (también en dos pasos: `--no-wait`/`--finish`),
`logout`, `push`, `pull`/`update`, `status`,
`cloud login/logout/status/setup/push/pull` (cliente NoteFlow Cloud headless — ver
`.agents/context/cloud/overview.md` § 4 "Cliente CLI (headless)"; con sesión Cloud activa, `push`/`pull`/`status` y el
sync automático van a Cloud en vez de a GitHub), `history` (historial de versiones de Cloud, abajo),
`task list/queue/next/start/report/ask/finish/fail/show/dismiss` (tareas para agentes, abajo),
`migrate`, `self-update`.
Todo se direcciona **por nombre** (título de nota + nombre de sección), no por id: el nombre de carpeta o el id solo sirven para distinguir títulos repetidos (los títulos
tampoco son únicos: ver "Resolución de nota por título" abajo); los nombres de
sección **no son únicos** → se desambiguan con un sufijo 1-based `#n` (p. ej. `Tasks#2`). La
resolución de sección (`matchSectionOrNull`) es única para todos los comandos: **nombre exacto**
(case-insensitive) + `#n`, y varios homónimos sin `#n` **fallan en vez de adivinar**. La coincidencia
**laxa** (`looseSectionMatches`: subcadena y, si no hay ninguna, `fuzzySectionMatches` — sin acentos
ni mayúsculas, tokens y stopwords fuera) es opt-in con `{ loose: true }` y **solo** la activan `read`
y `path` —de lectura—: gana si el candidato es único y se avisa por **stderr** para no ensuciar el
stdout verbatim. Los que escriben o destruyen **no** la usan (bug real: `set <nota> EN` sobrescribió
`Comentario` porque `"comentario".includes("en")`). **Desde v2.5.0, `set` y `add --section` son
estrictos:** sin match exacto **fallan** (exit 1, nada escrito; `failUnknownSection`) con
`Did you mean "…"?` + `Existing: …` — antes creaban la sección y un typo (`Improvement` por
`Improvements`) dejaba secciones basura. Las sugerencias (`sectionSuggestions`) son los candidatos
laxos y después los parecidos por ortografía (`editDistance`, distancia OSA ≤1 para ≤4 letras, ≤2
para más; nada por ortografía con <3 letras) — **solo se sugieren**, nunca se usan. Con `--json` el
error sale **además en stdout** como `{ error, code: "section_not_found", note, section, sections,
suggestions }` (con el de nota inexistente, `note_not_found` — ver "Resolución de nota por título" abajo —,
son los únicos errores del CLI en JSON: la vía de autocorrección de un agente); `--dry-run`
lo reproduce. **`--create`** = "crea lo que falte" (en `add`, nota de `--title` y/o sección; en
`set`, solo la sección — la nota tiene que existir); al crear con parecidas lo avisa por stderr
(`similarSectionsNote`: `Note: no section named "EN" — created it. Similar existing: …`; `would
create` con `--dry-run`). `section add` siempre crea (admite homónimos). `section rename`/`delete`
fallan sin match exacto con la lista de secciones y un `Did you mean: …?` (`resolveSection`), nunca
actúan sobre el candidato. ⚠️ En `cmdAdd` el default implícito `Note` (sin `--section`) va por una
rama aparte: exacto-o-crear **sin** `--create`, **sin** aviso de parecidas (sería ruido en cada
append a la nota diaria con `Meeting Notes`) ni parseo de `#n`/salida por homónimos — no unificar las
dos ramas. Una nota que se crea en ese mismo comando (diaria auto-creada o `--title` + `--create`)
crea su sección sin más.
**Modo de las secciones nuevas (v2.5.0): modo markdown** (`isRawMode` no se escribe en `note.md`;
mismo default que `defaultSections()` de la app y las tools `create_note`/`add_section` del agente) en `add`/`set`/`new`/`section add`; `--raw`
fuerza modo texto; `--markdown` y `--rich` (alias histórico, se mantiene) son el default explícito.
Las secciones existentes nunca cambian de modo. `migrate` (v1→v2) crea la `Note` de una nota v1 solo
con cuerpo en modo markdown, igual que `parseLegacyNoteRaw` del escritorio (antes el CLI la ponía en
modo texto).

## Resolución de notas y frontmatter

**Resolución de nota por título (v2.15.0).** `matchNotesByTitle` (pura; `findNoteByTitle` la aplica a
`loadAllNotes()`), en este orden: (1) **todas** las notas cuyo título es exactamente la consulta
(sin distinguir mayúsculas) — los títulos **no son únicos** (la app permite varias `Untitled`), así
que pueden ser varias; (2) la nota cuyo **nombre de carpeta** (`dirname`, `<slug>-<id>`, con o sin
`/` final, sin distinguir mayúsculas — tal como lo imprimen `list` y "Multiple matches") o cuyo `id`
es la consulta; (3) las que contienen la consulta. Varias coincidencias —parciales **o del mismo
título**— son siempre el error `Multiple matches — be more specific:` (`failIfAmbiguousNote`, exit 1,
nada escrito), que lista `título [archived]  (dirname/)` y termina con `To pick one, pass its folder
name (in parentheses) instead of the title.`: **nunca se elige una** (antes `notes.find` devolvía la
primera homónima en silencio, y `get --json` la primera de cualquier lista ambigua). Todos los
comandos pasan por `resolveNote` (se quitaron las seis copias del bloque en `get`/`delete`/`favorite`/
`archive`/`rename`/`sections`); `add --title` usa `findNoteByTitle` + `failIfAmbiguousNote` porque con
`--create` cero coincidencias no es un error. Decisiones:
- **El título exacto va antes que el nombre de carpeta** (regla documentada "el título exacto gana",
  sin excepciones); solo una nota titulada igual que el `dirname` o el `id` de otra tapa a esa otra, y
  sigue siendo alcanzable por su título o su otro identificador.
- **Las archivadas cuentan** para la ambigüedad y se resuelven como cualquiera (el CLI las lee, las
  escribe y `archive` es un toggle: hay que poder resolverlas para desarchivarlas); el listado las
  marca `[archived]`. Las **cifradas** siguen fuera (`readNoteFolder` las descarta).
- **La nota diaria nunca falla por ambigua:** `findTodayNote` toma la más reciente por `updated:`
  entre las candidatas (ahora también entre varias con el título exacto de hoy).
- **`new` y `rename` permiten el duplicado y avisan** por stderr (`duplicateTitleNote`: `Note: another
  note is already titled "X" — the title alone is now ambiguous; use the folder name to tell them
  apart (this one: <dirname>)`). `add --title X --create` no puede duplicar: solo crea con cero
  coincidencias (ni exacta, ni carpeta, ni parcial).
- **Nota inexistente → sugerencias** (`failUnknownNote` → `noteSuggestions`, hasta 3 títulos, mismo
  criterio que las secciones): títulos con todas las palabras de la consulta (sin acentos/mayúsculas/
  stopwords: `reunion` → `Reunión de equipo`), títulos a ≤1-2 erratas de la consulta entera
  (`editDistance`, `maxNameEdits`), y títulos donde cada palabra de la consulta es una errata de una
  suya. Mensajes: `No note found: "resetas". Did you mean "Recetas"?` (sin parecidas, el de siempre,
  `No note found: "x"`) y, en `add --title`, `Note "X" not found. Did you mean "Y"? Pass --create …`.
  Con `--json` sale además en stdout `{ error, code: "note_not_found", note, suggestions }` (usa el
  global `jsonMode`, así vale para todo comando con `--json`).
Tests: `tests/cli/noteResolution.test.ts`.

**Lector/escritor de escalares YAML (v2.15.0).** El CLI no usa js-yaml: escribe con `q()` (escalar
entre comillas dobles) y lee con `unquote()`, que son **inversos exactos** y coinciden con lo que
lee/escribe js-yaml en la app. Antes `unquote` solo quitaba las comillas exteriores, así que cada
lectura+escritura duplicaba las barras de un título o nombre de sección con `"` o `\`
(`"a/b: \"c\""` → `"a/b: \\\"c\\\""` → …) y la nota dejaba de encontrarse por su título. `unquote`
deshace **todos** los escapes de comillas dobles de YAML 1.2 (los que js-yaml puede emitir: `\\ \" \/
\0 \a \b \t \n \v \f \r \e \N \_ \L \P`, espacio/tab escapados y `\xXX`, `\uXXXX`, `\UXXXXXXXX`), `''`
→ `'` en comillas simples, ignora un comentario tras la comilla de cierre y deja tal cual lo que no
entiende (escape desconocido; valor mal cerrado → regla antigua de quitar las comillas exteriores).
`q()` escapa además los caracteres de control y separadores de línea (`\n`, `\r`, `\t`, `\xXX`,
`\uXXXX`): un salto de línea crudo rompía el lector por líneas y js-yaml rechaza los demás. Los
espejos textuales de fusión de anclas (`yamlScalarValue` → `anchorTitle`, `fmStringList`,
`sectionItemFile`) usan el mismo `unquote` (antes `JSON.parse` con caída al `unquote` roto: solo
cambia para escapes que JSON no conoce, ahora como js-yaml). De paso: `tags` en lista de bloque (como
la escribe js-yaml: `tags:` + `  - item`) se leía como vacía y el CLI la reescribía `tags: []`; ahora
se lee, y la lista en flujo se parte por las comas **fuera** de comillas. Las notas ya corrompidas no
se reparan (no se puede saber el título original). Tests: `tests/cli/yamlScalarRoundTrip.test.ts`.

**Claves de frontmatter que el CLI conserva (v2.15.0).** Toda escritura del CLI regenera `note.md`
entero con `serializeNoteMd` a partir de lo que guardó `parseNoteYaml`, así que una clave que el lector
lee pero el escritor no emite se destruye en silencio. Pasaba con `expiresAt` (la nota temporal se
volvía permanente con cualquier `add`/`set`/`touch`/`rename`/…) y con el `pinned` heredado (se perdía
el favorito); ahora se escriben `expiresAt` (misma posición que la app) y `favorited` si
`favorited ?? pinned`. Auditadas las demás claves que escribe la app (`id`, `title`, `tags`, `created`,
`updated`, `formatVersion`, `sections[]` con `id`/`name`/`file`/`isRawMode`/`aiHidden`/`created` (y
`updated` desde v2.16.0),
`archived`, `favorited`, `group`, `folder`, `localOnly`): ya se conservaban; `encryption` no aplica (el
CLI no lee ni escribe notas cifradas). No hay conservación genérica de claves desconocidas a propósito:
eran dos claves escalares, la app tampoco conserva las que no conoce, y el test de paridad obliga a
añadir cada clave nueva (ver `note-format.md`). Tests: `tests/cli/frontmatterPreservation.test.ts`.

**`updated` por sección (v2.16.0).** `serializeNoteMd` escribe el `updated` de cada sección (tras
`created`; `parseNoteYaml` ya lo leía como clave genérica). Lo estampa `editSection(sec, { name?,
content? }, now)` solo si el valor cambia: `set`, `add` (sección existente), `section rename` y
`history --restore`; las secciones nuevas (`new`, `add`/`set --create`, `section add`, nota creada por
`add`) nacen con `updated` = `created`. `touch` estampa con su mtime las secciones cuyo `.md` es más
reciente que el `note.md` en más de 2 s (`sectionsEditedOutside`, pura). El hash del ancla de Cloud/GitHub
(`anchorWithoutUpdated`) ignora también estos sellos, como la app. Reglas y razones en `note-format.md`
"`updated` por sección". Tests: `tests/cli/sectionUpdated.test.ts`, `tests/cli/cloudThreeWay.test.ts`.

**`--json` y sync (v2.15.0).** `new --json` volvía antes de `syncPushNoteFiles` y la nota creada se
quedaba solo en local; ahora sincroniza como sin `--json` y como `add`/`set --json`: stdout lleva solo
el documento JSON y las líneas de sync van a stderr (`out()` con `jsonMode`). Era el único comando con
ese `return` temprano (`delete --json` ya seguía hasta el borrado remoto; los `return` tras `jsonOut` de
`add`/`set`/`history --restore` son de `--dry-run` o "sin cambios"). Desde CLI 2.27.0 (P1) los comandos
`group create/delete` y `folder create/rename/delete` también suben al momento lo que escriben
(`syncMetadataWrite`, los dos backends; antes solo escribían `groups.json`/`folders.json` y esperaban al
siguiente `push`): leen, cambian y escriben bajo el lock de cada fichero (`withMetadataFiles`; ocupado →
exit 1 sin escribir), de forma atómica, y suben condicionado a la base, fusionando a tres vías si el remoto se
movió (GitHub: hasta 3 rondas, `githubSendMetadata`). Si no pueden subir: `Sync failed … — run 'noteflow
push' to retry` (queda pendiente); en GitHub, si sigue moviéndose, `<fichero> not uploaded: it keeps
changing on GitHub — run 'noteflow push' to retry`. Nunca «Synced» sin haber subido. Tests:
`tests/cli/cloudThreeWayPull.test.ts`, `tests/cli/metadataWrites.test.ts`, `tests/sync/metadataSync.test.ts`.

## Escrituras del CLI: NoteWrite

**Escrituras del CLI: NoteWrite (etapas 3+5 y 7; CLI 2.27.0).** Sección "What a command wrote" de
`cli/noteflow.js`. Un **NoteWrite** es lo que **un** comando cambió en **una** carpeta de nota:
`{dirname, snap, files: {f: {snap, before, written, whole?, pending?, shared?}}, redo?, lineOf?, claim?}`.
**Solo sube eso**: ni la carpeta entera ni lo que el disco tenga de otro (un guardado de la app aún en su
debounce). Antes, un comando resolvía y subía más de lo que tocó (la carpeta entera en GitHub; todas las
notas en la cura de Cloud) y la app y el CLI se pisaban las bases.
- **Lectura** (`snapNote`, bajo el lock de la nota): los textos de la carpeta y **las bases de las que
  vienen** (`snap.at`, leídas del almacén compartido antes que los textos y repetido mientras se muevan). La
  base viaja con el texto: nada lee una base en otro sitio (una que otro proceso movió entretanto es más
  nueva que el texto). Si el almacén no se puede leer (8 × 100 ms), el comando no sube nada: `Sync
  postponed: … — run 'noteflow push' to retry`.
- **Disco:** `noteTransaction` (todo comando que no es `task`) relee bajo el lock, aplica el cambio y
  escribe **solo las secciones que cambian** (+ `note.md` con el `updated` nuevo, salvo `keepStamps`: un
  `touch` sin nada editado sobre un guardado ya subido hace un momento no lo cambia; + `agent.md` si sus
  huérfanos lo piden). `applyAgentWrite` para `task`. `landNoteTexts` escribe `note.md` primero (quien lea
  entre medias ve el `updated` nuevo con el texto viejo, nunca al revés), de forma atómica, y no toca los
  `.md` que no son de la nota (antes `writeNoteFolder` reescribía todas las secciones y borraba los `.md`
  sueltos; ya no existe). `journalNoteWrite` apunta antes los ficheros como pendientes (Cloud:
  `cliCloud.pendingUpserts`; GitHub: `cli-github-state.json` → `pendingUpserts`) y crea la marca
  `<agent-locks>/<carpeta>.<token>.sending` (`{pid, host, at, files}`), que la app y los demás comandos
  respetan (`sync.md` § "Coordinación de la app y el CLI").
- **Pendientes:** `withPendingFiles` añade lo que un comando anterior no pudo subir de esa nota (no lo que
  otro comando vivo está enviando: es suyo) y los **borrados de sección** que el remoto aún no ha confirmado
  (`sectionDeletesAwaited`: borrar primero, `note.md` después).
- **Subida** (`takeToRemote`, fichero a fichero y siempre condicionada a la versión de la que salió):
  1. Si nada de lo que juzga el comando se movió allí (`note.md`, la línea de su tarea), sube lo escrito
     (`uploadOrder`: secciones, `agent.md`, `note.md` al final; en un claim, el bloque antes que la línea).
  2. Si algo se movió, lee los ficheros de la nota allí y **rehace el cambio** sobre esa versión
     (`planNoteWrite`): la operación de la tarea con sus precondiciones (`redoNoteWrite`), ítem a ítem para
     un texto (`patchNoteText`) y campo a campo para `note.md` (`anchorChange`); y la sube sobre ella, hasta
     `WRITE_ATTEMPTS` (14) con una espera creciente y aleatoria (`writeRetryMs`: hasta 2 s por el factor aleatorio de 0,5–1,5, es decir, hasta ~3 s) para que varios
     agentes sobre una nota se turnen. Una sección que otro proceso de este equipo ya subió en una versión
     que lleva este cambio (la base del disco es la de allí, el disco la tiene tal cual y no es lo que escribió
     el comando: se escribió después, bajo el lock) no se vuelve a subir (`upFromHere`, la regla de `upHere`):
     una línea añadida y cambiada entretanto por el otro iría dos veces (C1-P8). *Límite conocido:* si esa
     versión la escribió en el disco el camino histórico del pull de GitHub (nota no fusionable: el remoto
     entero y lo local a una copia de conflicto), el cambio del comando no está en ella; no se sube a la nota y
     queda solo en la copia de conflicto. No se pierde. El `note.md` que sube deja
     listada una sección que el remoto ya no lista si una edición le ganó al borrado y su fichero **está vivo
     allí** (`liveSectionsThere`, la regla de `keepAliveSections`: marca `revived`, su versión allí no es la
     base de aquí o, en Cloud, su fila es más nueva que ese `note.md`; C2-R10). Nunca lista una sección cuyo
     fichero aún no ha subido (la app sube las secciones antes que el `note.md`): esa queda listada en el disco
     al asentar y sube con el `note.md` de la app. Una tarea cuyo id ya no está allí, o cuyo estado allí no deja hacer el
     comando, no se sube: el comando falla y deshace aquí lo suyo (`rejected`). Una nota cifrada allí no
     recibe nada en claro. Una nota borrada allí vuelve entera si aquí cambió (`restoreDeletedNote`); si aquí
     también se borró, no hay nada que subir.
  3. Un borrado de sección que no se puede hacer deja el `note.md` esperando (`it waits for the deletion of a
     section that could not be done`).
- **Asentar el disco** (`settleNoteWrite`, bajo el lock de la nota, desde lo que el disco tiene
  **entonces**): cada fichero subido pasa a ser `merge(base, disco, subido)` y su base, la versión subida —
  solo si el disco aún la tiene (I1). Lo que el disco tenga de más es de la app y no se sube desde aquí. Si el
  disco sigue en la base sobre la que se subió, toma lo subido tal cual (`settledOverText`: un `start` repetido
  no deshace un `finish` pendiente al fusionar su propia escritura anterior como cambio local). Una **sección**
  que subió como el cambio del comando rehecho limpio sobre el remoto (`patchNoteText` sin choques: `patched`)
  se asienta con `settledPatchText`: el ancestro no es ninguna base sino **ese mismo cambio hecho sobre la
  versión de la que desciende el disco** (la que el comando leyó o, si otro proceso la sincronizó después, la
  que la subida pisó), y el resultado es `merge(ese ancestro, disco, subido)`. Desde una base, el cambio del
  comando estaría en los dos lados y en sitios distintos (un movimiento, un bloque ⚠️ que la app ya resolvió y
  no había subido) y la fusión deshacía lo de la app (C1-P7, `cli-settle-over-an-app-move`). Solo si el cambio
  se hizo igual en los dos: lo que otros pusieron allí, aplicado a ese ancestro, debe dar justo lo subido (la
  fusión empareja por posición y a veces casa una línea con otra en un lado y no en el otro); si no, la regla
  de antes. El resto de la
  carpeta: un fichero sin cambios aquí toma el del remoto; uno que `note.md` lista y falta, baja; uno con
  cambios no se toca (ni disco, ni base, ni remoto). Un cierre que se rehace sobre otra escritura rehace también
  lo que ya había subido: la línea y el bloque nunca discrepan. Un `agent.md` que queda fusionado (lo subido
  más lo que el disco tiene de más) toma los estados de las líneas de las secciones que este asentamiento
  acaba de asentar (paso 3b, `agentDocWithLineStates`; no de todo el disco, que puede tener aún una línea
  vieja de la app): el comando escribió sus bloques desde las líneas de su disco, y una línea que la app aún
  no había sincronizado podía ser vieja; tomada como cambio del disco, ese estado viejo quedaba pendiente y un
  `pull` posterior lo subía encima del bueno (C3-R5).
- **Lo que ya subió entero no se deshace ni da error** (`doneWhole`, salvo un claim: ver "La línea y el bloque,
  una sola operación").
- **Mensajes** (`syncedLine` y compañía; la skill dice qué hacer con cada uno): `Synced to …` solo si no
  queda nada pendiente de esa nota; `Uploaded to … — still on its way from another noteflow command: <ficheros>`
  (o `Nothing sent to … — …`): otro comando de este equipo tiene esos ficheros en camino y los subirá él;
  `… — deleted here meanwhile by another noteflow command, not sent: …`; `Sync failed: … — run 'noteflow push'
  to retry` / `Cloud sync failed: …` (queda pendiente); `N file(s) not uploaded: they keep changing on GitHub
  — run 'noteflow pull', then 'noteflow push'` / `… a newer version is on NoteFlow Cloud — …` (agotó los
  intentos); `The note had been deleted on … — uploaded again, whole, with your changes`; `The note was
  deleted meanwhile, here and on …: nothing left to upload`. `noteflow push`, además, `N file(s) left to
  another noteflow command that is sending them now: …` y `<dir>/: deleting what was deleted here first`.
- **Imágenes y dibujos del informe** (CLI 2.31.0, tarea 998tg; `embedAgentReportFiles`, puro salvo que
  lee ficheros, test en `tests/cli/agentReportFiles.test.ts`): `task finish` incrusta los ficheros
  **locales** a los que apunta el markdown del informe, antes del lock y de cualquier escritura. La ruta
  es relativa al fichero de `--file`, o al directorio de trabajo con `--stdin`/`--summary`; también vale
  una absoluta o un `file:`.
  - `![alt](captura.png|jpg|jpeg|gif|webp|svg)` pasa a `![alt](data:<tipo>;base64,…)`. El tipo sale de
    los primeros bytes (el SVG, de la extensión si el contenido tiene `<svg`), conserva `{width=N}` y deja
    el `alt` como lo escribió el agente.
  - `![](x.excalidraw)` o `![](x.mmd|.mermaid)`, **solos en su línea**, pasan a un bloque de dibujo en
    columna 0 con líneas en blanco alrededor (`agentReportDrawingBlock`). Si venían sangrados (bajo un
    ítem de lista) también salen en columna 0: la app no lee un marcador sangrado, y el bloque cierra la
    lista.
    - Excalidraw: el documento en **una línea** dentro del fence `excalidraw`, la forma de «documento
      entero» que el lector tolerante de la app acepta (`parseSceneBody`). Lleva los elementos no
      borrados, solo los `files` que usan, y del `appState` lo que guarda el formato. Se rechaza si no es
      `type: excalidraw`, si su `version` es > 2, si un elemento no tiene id o tipo, si hay ids repetidos,
      si una imagen que se usa no tiene `dataURL` `data:` y `mimeType` (lo que exige `sceneFromDocument` de
      la app) o si no hay nada dibujado (`agentReportExcalidrawBody`).
    - Mermaid: el fuente tal cual, con un fence más largo que cualquier línea de backticks que contenga.
  - No se tocan URLs (`http:`, `data:`, `nflinked:`…), anclas, extensiones que no son de imagen ni nada
    dentro de un bloque o un *code span* de código.
  - Errores, con exit 1 sin escribir nada:
    - un fichero que no existe;
    - un fichero que no es la imagen que dice su extensión;
    - un dibujo metido en una línea de texto;
    - más de **1 MB** de ficheros entre todos (`AGENT_REPORT_FILES_MAX`; en base64, unos 1,4 MB en
      `agent.md`; el mensaje pide recortar o pasar a JPEG/WebP).
  - **Por qué inline y con tope:** el formato v2 no guarda imágenes como ficheros, y `agent.md` viaja
    entero en cada sync de su nota (GitHub y Cloud por igual: es un fichero de nota más). Con imágenes de
    varios MB, cada `task report` de otra tarea de esa nota resubiría todo. Además, la base que GitHub
    guarda en local tiene un tope de 2 MB por texto (`KEPT_TEXT_MAX`).
  - La salida de `finish` lo cuenta (`report saved (with 1 image and 1 drawing)`).
  - `task show` en texto acorta cada `data:` a `data:<tipo>;base64,… (<tamaño>)` y una escena Excalidraw
    a una línea (`agentReportForTerminal`). `--json` da el informe entero.
  - El briefing de `task start` lo propone en una regla, con ejemplos, cuando el cambio es visual o
    difícil de explicar.
  - El prompt de la app (`agentPrompt.ts` y su espejo en el CLI) **no** se tocó: todo agente pasa por
    `task start`, y repetirlo ahí obligaba a mover los dos espejos y sus tests.
- **Informes conservados** (`keepRefusedReport`): un `task finish` rechazado (la tarea se cerró, se
  devolvió o se borró, aquí o en otra máquina) no pierde su informe: se guarda en el bloque de su tarea
  (`> Report of a refused finish · <equipo> · <fecha>`, sin tocar la línea ni el estado; hasta 3 por bloque)
  o, si no hay bloque o ya tiene 3, en `<dir de ajustes del CLI>/agent-reports/<id>-<fecha>-<aleatorio>.md`
  (0600), y lo dice (`A copy of the report was saved to …`).
- Tests: `tests/sync/cliWrites.test.ts`, `tests/sync/cliWritesConcurrent.test.ts`,
  `tests/sync/taskRestartWhileClosing.test.ts`, `tests/sync/cliProcesses.test.ts` (procesos reales a la
  vez contra un servidor local).

## Superficie de comandos

**Superficie de comandos (v2.15.0).** Un **comando desconocido** ya no vuelca la ayuda en stdout:
`unknownCommandError` (pura; `KNOWN_COMMANDS` = primeras palabras de `COMMAND_FLAGS` + alias + `help`/
`version`) da `Unknown command: lsit. Did you mean 'list'?` (el más cercano por `editDistance`, misma
tolerancia que los nombres) + `Run 'noteflow help' for the list of commands`, todo por stderr, exit 1,
y se comprueba **antes** de validar los flags; `noteflow` sin argumentos sigue mostrando la ayuda.
**`sections` y `section list` son el mismo comando** (`cmdSections`) y aceptan `--json`: array de `{
id, name, lines, mode: "markdown" | "text", isRawMode, aiHidden }` (mismos nombres que
`get`/`read`/`path --json` y que `note.md`). Los recuentos de líneas pasan por `linesLabel` (`1 line` /
`N lines`). **Aviso de app abierta** (`warnIfDesktopRunning`): solo si el dir de notas del CLI es el
por defecto (`desktopAppSharesNotesDir` = `sameNotesDir(NOTES_DIR, DEFAULT_NOTES_DIR)`) — la app
instalada siempre usa el por defecto (`NOTEFLOW_NOTES_DIR || defaultNotesDir()`), así que con un
override (tests, scripts) el aviso era falso; una app lanzada a mano con el mismo override no se
detecta (la lista de procesos no enseña su entorno). `NOTEFLOW_NO_APP_CHECK` lo sigue silenciando.
Tests: `tests/cli/commandSurface.test.ts`.

**`noteflow history` (v2.13.0, solo NoteFlow Cloud).** `noteflow history <título> [sección]
[--section s] [--show <n> | --restore <n> [--force] [--dry-run]] [--json]` (`cmdHistory`): lista las
versiones de una sección que guarda el servidor (`file_versions`, ver `.agents/context/cloud/overview.md` § 4
"Historial de versiones"), de la más reciente (1) a la más antigua, sin la actual; `--show n` la
imprime verbatim; `--restore n` la restaura. La sección va por **nombre exacto** (como `set`; se puede
omitir si la nota tiene una sola). Decisiones:
- **Antes de restaurar se captura** el contenido actual: si la fila viva de Cloud difiere del disco o
  hay pendientes en la nota, primero `syncPushNoteFiles` (subida **condicionada**) y recomprueba;
  luego `POST rpc/cloud_snapshot_file`; vuelve a leer la nota y exige que el fichero siga igual; y solo
  entonces escribe y sube (condicionado) como una edición normal (bumpea `updated:`).
- **Si la captura falla** (404 `PGRST202`, 403 `42501`, `false` con la sección local no vacía, subida
  `stale`, Cloud más nuevo, cambio en disco durante la RPC, red) **no restaura** (exit 1 y el motivo)
  salvo con `--force`. `--dry-run` no hace ningún POST. `--json` de `--restore` lleva `snapshot: true
  | false | "skipped"`.
- Las versiones `size 0` / `content_ct` vacío son marcas de borrado: se listan (`deleted`), no se
  muestran ni se restauran. `reason` `manual` = "saved before a restore".
- **Los índices se desplazan** cuando Cloud guarda una versión nueva (también al restaurar): no hay
  restaurar por id. La skill del CLI pide comprobar con `--show` justo antes de `--restore`.
- Notas con contraseña y `localOnly` → error explicativo; sin sesión de Cloud → error que manda a
  `noteflow cloud login`. Tests: `tests/cli/cloudHistory.test.ts`.

## Versionado, skill y proceso

**Versionado del CLI y su skill — siempre la misma versión.** `CLI_VERSION` (`cli/noteflow.js`), el
marcador `// v` de su cabecera y el `version:` del frontmatter de `cli/noteflow-cli/SKILL.md` llevan
**el mismo número**, y se suben juntos: cambio de comportamiento del CLI → semver del CLI (minor/major) en
los tres sitios; cambio solo de redacción de la skill → patch en los tres. (La skill ya no trae un ejemplo
de salida de `noteflow version` desde v2.6.0; si se vuelve a añadir, entra en el mismo bump.)
**Independiente de la versión del escritorio** (`package.json`): el CLI tiene canal propio
(`self-update` baja `noteflow.js` —y refresca la skill instalada— de `main` sin release de la app), así
que no van a la par. `self-update` compara el fichero entero, no la versión.
Pensado para
agentes de IA: **`read`** imprime contenido raw apto para pipe (vs `get`, decorado para humanos) y
**`set`** sobrescribe una sección (vs `add`, que solo añade al final). Como el CLI no tiene
find-replace, para **ediciones parciales** existe la vía sin round-trip: **`path`** imprime la ruta
absoluta del `.md` de una sección (o del dir de la nota) para que el agente lo edite con sus propias
herramientas, y **`touch`** cierra el ciclo — relee la nota de disco bajo su lock, da a las secciones
editadas a mano su `updated` y bumpea el de `note.md` (salvo que nada se editara y la nota ya esté subida
desde hace un momento: `keepStamps`), y sube las secciones editadas a mano y lo que difiera de su última
versión sincronizada — no un guardado que la app esté a punto de subir ella misma (`desktopPendingOps`).
Ya no borra los `.md` sueltos de la carpeta. El
detalle de cada comando vive en **`noteflow help <comando>`** (`cmdHelp`).

**Criterio de la skill `cli/noteflow-cli/SKILL.md` (~300 líneas, desde 2026-11).** La lee un agente
cualquiera en el equipo de un usuario final, sin el repo ni `.agents/context/` (la app y el instalador
headless la copian solos a los dirs de skills de los agentes, ver "Auto-instalación de la skill" abajo). Recoge **solo lo que el CLI no avisa por sí solo** —fallos silenciosos (sync
con exit 0, `set` reemplaza, truncado de `noteflow.cmd`, `touch` obligatorio y que borra `.md`
sueltos, app abierta pisando grupos/carpetas, `--force`, `pull` de GitHub sin borrados…), modelo mental,
chuleta de una línea por comando, checklist y protocolos de sync—; lo que el CLI ya bloquea con un
error autocorregible (`Did you mean`, flag desconocido, uso incorrecto) se resume en "lee el error".
Detalle útil que no sea un riesgo → a `cmdHelp`, no a la skill (las pruebas con modelos pequeños
mostraron que fallan por olvidar reglas enterradas en un fichero largo). Antes de quitar un aviso,
rastrea con `git log -S` por qué se añadió.

**Salida del proceso: nunca `process.exit()`.** En Windows (visto con Node 24) un `process.exit()`
con un socket keep-alive de `fetch`/`https` aún abierto aborta a veces con la aserción de libuv
`!(handle->flags & UV_HANDLE_CLOSING)` (`libuv/src/win/async.c`) y exit **127** en vez de 1 (reproducido:
casi siempre tras una respuesta HTTP completa con keep-alive). Todo error pasa por `exit(code)`:
fija `process.exitCode` y lanza un `CliExit` que sube hasta el handler de `main()`, y Node sale **de
forma natural** al vaciarse el event loop (los sockets keep-alive ociosos están `unref`, no hay
espera). Como `process.exit`, `exit()` no retorna; ⚠️ un `try/catch` que lo envuelva se lo
tragaría → mantener `exit()` fuera de bloques `try`. Un comando que otro invoca como paso
**best-effort** lanza `Error` en vez de llamar a `exit()` (el handler de `main()` lo convierte en
`Error: …` + exit 1, idéntico a `err()+exit(1)`): así `cmdPull` puede usarse tras `login` y un fallo
del pull no parece un login fallido (el llamador lo captura y re-lanza solo los `CliExit`). Dos redes en el handler de `main()`: un
`setTimeout(process.exit, 3000).unref()` (solo se arma tras un error; actúa si un handle suelto mantiene vivo el loop, p. ej. en Windows un pipe de stdin que el padre deja abierto tras un prompt) y un
`beforeExit` que, si el loop se vacía con `main()` aún pendiente (una promesa que nunca se resuelve),
lo reporta como error con exit 1 en vez del exit 0 silencioso.

**Prompts interactivos.** Todos (`promptLine`, `promptHidden`, `confirm`) pasan por
`readPromptLine()`, que resuelve `''` con una línea vacía y **`null` si stdin está cerrado** (EOF de
un pipe, Ctrl+D, o Ctrl+C que cierra el readline): `rl.question()` nunca llama a su callback en EOF,
así que antes la promesa quedaba colgada y el CLI terminaba en silencio con exit 0. `promptUntil()`
re-pregunta ante vacío/formato inválido (5 intentos) y lo usa `cloud login` para email y código OTP
(de 6 a 10 dígitos —la longitud la fija GoTrue; el proyecto envía 8—, se ignoran espacios/guiones; solo un código bien formado gasta un `/verify`, con hasta 3
intentos en total ante `otp_expired` sin reenviar el email). `confirm()` con stdin cerrado = "N" + aviso de
`--yes`. Readline es **uno por prompt**: con stdin por pipe, las líneas que ya leyó un prompt se
pierden al cerrarlo — el CLI no soporta responder a varios prompts por pipe (para scripts:
`--yes`, `NOTEFLOW_CLOUD_PASSPHRASE`).

## Escrituras estrictas y shims de Windows

**Escrituras estrictas: nada de fallos silenciosos (v2.8.0).** Pruebas con un modelo pequeño
siguiendo la skill destaparon casos que "salían bien" con un resultado equivocado; el criterio es
**arreglarlo en el CLI** (error con exit 1 antes de escribir) en vez de avisarlo en la skill:
- **`login owner/repo`:** el argumento es `repo` u `owner/repo` (`parseRepoSpec`: nombres
  `[A-Za-z0-9._-]+`, como mucho una `/`), validado **antes** de pedir el device code (también con
  `--no-wait` y `--finish`). Tras `GET /user`, un owner distinto (sin distinguir mayúsculas) de
  `user.login` → exit 1 **antes** de `ensureRepo` y de `writeSettings` (`loginOwnerError`): el CLI
  solo sincroniza repos de su propia cuenta. Antes `ensureRepo(…, "ana/notas")` fallaba el GET y
  creaba un repo con nombre equivocado. El owner viaja en el pendiente (`owner?`) y
  `resolveFinishRepo` lo compara. Por eso, para conectar un repo **existente** (caso (b) de la
  skill: el mismo que usa la app) se pasa `owner/repo`: con solo el nombre, autorizar con otra
  cuenta haría que `ensureRepo` reciba un 404 y cree `<otra>/<repo>` con exit 0. Sin repo o solo
  el nombre queda para un repo nuevo (caso (a)). Tests en `tests/cli/loginRepoSpec.test.ts`.
- **`ensureRepo` solo crea ante un 404** (`githubRequest` adjunta `status` al error); red, 401 o
  5xx se propagan y el login falla, en vez de crear un repo nuevo y apuntar el sync a él.
- **`add --title`** resuelve como `resolveNote` (`failIfAmbiguousNote`): exacto gana, parcial único
  vale, varios → exit 1 listándolos, **también con `--create`** (sin ninguna coincidencia,
  `--create` crea la nota como siempre). Antes escribía en la primera coincidencia.
- **`add --group/--folder` inexistente** → exit 1 antes de escribir, también con `--dry-run`
  (`resolveGroupPlacement`, compartida con `new`; mismos mensajes que `move`). Antes avisaba,
  escribía sin agrupar y salía con 0. La nota y el grupo se resuelven **antes** de leer el
  contenido (como `set`). Cambiar de grupo sin `--folder` limpia `note.folder` (como `move`; antes
  quedaba apuntando a una carpeta del grupo anterior); el mismo grupo sin `--folder` la conserva.
- **Flags por comando** (`COMMAND_FLAGS` + `unsupportedFlagError`, validado en `main()` tras
  `parseFlags`): un flag conocido que el comando no lee → `Flag --dry-run is not supported by
  'delete'`, exit 1, sin ejecutar nada (antes `delete X --yes --dry-run` borraba de verdad).
  Global solo `--yes` (inocuo donde no hay prompt). `--json` solo en los comandos que emiten JSON
  (`list get read path new add set delete groups folders group create folder create status
  cloud status`, y `login` solo con `--no-wait` vía `loginFlagsError`): en los demás `jsonMode`
  mandaba el texto a stderr y dejaba stdout vacío con exit 0.
  ⚠️ Al añadir un flag a un comando, añádelo a la tabla o se rechazará; los comandos/subcomandos
  desconocidos no se validan (sale su propio error de uso).
- **Ayuda y salidas** (CLI 2.24.2): `noteflow <comando> [sub] --help` (o `-h`, salvo como valor de un
  flag de valor) imprime la ayuda de ese comando y no ejecuta nada (`helpRequested`, antes «Unknown flag:
  --help»); `help <tema>` que no es tema ni comando → exit 1 con el comando más parecido; un comando sin
  página propia (`logout`) → la ayuda general. `run --dry-run --json` da `{ error, code }` en stdout en
  **todo** fallo: los de uso con `code: "usage"` y, red en `main()`, el error de un helper compartido que
  solo iba a stderr con `run_failed` (`lastErrorText`/`jsonOutCount`). `login --finish` con el código
  caducado ya salía con 1 (no se reproduce; hay test con un GitHub que responde `expired_token`).
- **Entradas de `add`/`set`** (CLI 2.24.2): una sola fuente de contenido (texto, `--text`, `--file`,
  `--stdin`: dos → exit 1, `contentSourceError`; antes `--text` ganaba en silencio). Sin fuente y con
  stdin que no es terminal, se lee solo si llega algo en 2 s (`IMPLICIT_STDIN_WAIT_MS`; si no, exit 1 y
  se suelta stdin): el shell de un agente deja stdin abierto y mudo y `add` se colgaba. `--stdin`
  explícito espera lo que haga falta. `--tag` es repetible (`REPEATABLE_FLAGS`, `tagsOf`: `add` añade
  todos; `list` filtra por todos). `group create --color` acepta el nombre exacto de la paleta (con o sin
  `--`, sin mayúsculas) o un hex `#rgb`/`#rrggbb` (normalizado como `normalizeGroupColor`); otro valor →
  exit 1 con la lista, nada creado (`parseGroupColor`; antes caía en `accent` o tomaba el primer color que
  contenía el texto). Sin `--section`, `add` escribe en la única sección de la nota, si no en la llamada
  `Note` o `Nota` (`defaultAddSection`: la app en español llama `Nota` a la primera sección) y solo si no
  hay ninguna crea `Note`.
- **Notas cifradas:** nombrarlas da «is password-protected» (exit 1; `--json` → `code: "note_encrypted"`,
  `failEncryptedNote` desde `failUnknownNote`) en vez de «No note found», y `add --title … --create` no crea
  otra con su título. `origin` en texto dice `GitHub:  not connected · origin none` (antes «connected to not
  connected — OK»).
- **`--file`/`--stdin` en UTF-16** (`decodeInputBuffer`, en `resolveSetContent` → `add` y `set`):
  se leen como bytes; BOM `FF FE`/`FE FF` → se decodifica UTF-16 LE/BE (lo que escribe el `>` de
  PowerShell 5.1); sin BOM pero con NUL en ≥30% de las unidades de una paridad (`looksLikeUtf16`)
  → exit 1 sugiriendo `| noteflow set … --stdin` u `Out-File -Encoding utf8`. Antes se guardaba
  basura con exit 0. Tests en `tests/cli/strictWrites.test.ts`.

**Shims de Windows (`cli/noteflow.cmd`, `cli/noteflow.ps1`).** PowerShell prefiere el `.ps1` sobre el
`.cmd`, así que el `.ps1` carga con dos rarezas de PS 5.1: (1) en una **tubería** PowerShell se queda
con stdin y node vería EOF → el shim lanza node vía `ProcessStartInfo` y le escribe `$input` como
**bytes UTF-8** (`$input | & node` re-codifica y convierte los no-ASCII en `?`); redirige también
stdout/stderr y reemite stdout por el pipeline de PS (con un handle heredado, `$x = … | noteflow …`
y `> out.json` saldrían vacíos; el stderr de esa rama va a consola y no lo captura `2>&1`). (2) PS
5.1 decodifica la salida del hijo con la **codepage OEM** (`Consideración` → `Consideraci├│n`) → fija
`[Console]::OutputEncoding` a UTF-8 mientras dura la llamada y la restaura al salir. El `--json` ya
era inmune (escapa a `\uXXXX`); esto arregla el texto plano de `read`/`get`/`path`.
⚠️ `self-update` descarga `noteflow.js` (y refresca la skill ya instalada, ver abajo) pero **no** los
shims, así que los shims viejos siguen instalados hasta
actualizar la app → `resolveSetContent()` detecta el caso "stdin vacío en win32" y explica la salida
(`--file`, `noteflow.cmd`, o actualizar).
