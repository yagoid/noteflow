# Notas vinculadas

## Notas vinculadas (archivos de texto externos editados en su sitio)

Abrir un archivo de texto existente (README de un proyecto, un doc de Docusaurus/Astro… o un `config.json`,
un `.yaml`, un script, un log) como nota y editarlo **sin importarlo ni copiarlo**: los cambios van al
archivo original (y a su historial de Git) y los cambios externos al archivo aparecen en la nota. UX en la
skill `.agents/skills/noteflow-features/references/notes.md` § "Notas vinculadas".

**Markdown vs texto plano.** El tipo sale de la extensión de la ruta registrada (`isMarkdownPath` en main,
`isMarkdownFilePath` / `isPlainTextLinked` en el renderer): `.md`/`.markdown` es una vinculada **Markdown**
(todo lo de abajo: editor Markdown plano, frontmatter oculto, etiquetas, imágenes); **cualquier otro archivo
de texto es texto plano**:
- **Siempre en Modo texto** (`isRawMode`): main lo fuerza en `toWire` y el renderer en `linkedNoteFromWire`
  (aunque el registro diga `false`); `applyLinkedUpdate` no deja quitarlo; `sectionShowsRaw(note, section)` es
  lo que leen editor, sticky y previews. No hay toggle (Ctrl+M / Ctrl+Shift+E no hacen nada, sin opción en el
  menú ⋯ ni en la barra de selección de la vista de nota), así que nunca se monta el editor rich y con él
  desaparecen barra de formato, menú `/` y fragmentos. El textarea muestra el texto **tal cual** (sin el
  marcador `[image]` de los data URI: `rawSectionDisplayText` no se aplica), en monoespaciada.
- **Sin frontmatter** (`splitLinkedFile` → `splitMarkdownFile(text, bom, false)`): un `.yaml` que empieza por
  `---` conserva la cabecera en el cuerpo editable. BOM, EOL y salto final se conservan igual que en Markdown.
- **Sin etiquetas** (`linkedTagsOf`: `#` en un `.py` o un `.yaml` es un comentario), tampoco para las tools del
  agente (`asDiskNote` en `main.ts`).
- **Sin imágenes:** no se pegan/arrastran (ni al textarea), y main rechaza `linked:save-asset`
  (`notMarkdown`), `nflinked:` y `linked:asset-data-uri` si la nota registrada no es Markdown.
- **Previews** (hover, vista de nota, panel de la vista de contenido, tarjeta del cerebro): como está en Modo
  texto, `SectionCardContent` / `SectionPreviewPane` lo muestran en `<pre>` (texto de React, escapado: nada del
  archivo se interpreta como HTML ni como Markdown). El panel de la vista de contenido, con el archivo
  escribible, lo edita en su textarea (`SectionPaneEditor`: byte a byte, monoespaciada).
- **Título por defecto** = nombre del archivo **con** su extensión (`config.json`); en Markdown, sin ella.
- **Icono** por tipo (`LinkedFileIcon`): `FileSymlink` para Markdown, `FileCode` para el resto (barra lateral,
  cabecera y barra compacta de la sticky).
- **Tools del agente:** `list_notes`/`get_note` lo marcan como "plain-text file, NOT Markdown" para que el
  modelo conserve el formato exacto al editar con `update_section`.

**Solo archivos de texto.** Al vincular (`validateLinkTarget` → `sniffLinkTarget`) se rechaza con mensaje un
archivo con un byte NUL (`binary`: imágenes, PDF, Office, UTF-16…) o que no es UTF-8 válido (`invalidUtf8`):
si cabe en el límite se comprueba entero; si es mayor, solo sus primeros 8 KB (`LINKED_SNIFF_BYTES`; uno
de texto se vincula y queda en `tooLarge`). Al leer (`decodeLinkedBytes`) un NUL en **cualquier** parte da
el estado `error` `binary` (solo lectura, con el último contenido legible): un archivo vinculado que pasa a
ser binario no se reescribe nunca. Un archivo que no se puede leer al vincular no se rechaza (sale como
`unreadable`). `LinkError`: `invalidPath` (no es ruta absoluta; sustituye al `notMarkdown` de la primera
versión), `notGranted` (ver "Solo rutas concedidas"), `binary`, `invalidUtf8`, `notFound`, `notAFile`,
`insideNotesDir`, `alreadyLinked`. El registro
(`sanitizeLinkedRegistry`) ya no filtra por extensión: los registros de la versión anterior (solo `.md`)
siguen valiendo tal cual. El selector nativo ofrece "All files" (primero, por defecto) y "Markdown"; al
"Volver a localizar…" una vinculada Markdown, "Markdown" va primero. Soltar archivos desde el SO vincula
**todo lo que no sea imagen** (las imágenes siguen yendo al editor); main decide si es texto.

**Solo rutas concedidas por el usuario (seguridad del IPC).** Como se puede vincular — y luego reescribir —
cualquier archivo de texto, main **no** vincula lo que el renderer le pida: un renderer comprometido (XSS)
podría vincular `.git/config`, `~/.ssh/authorized_keys`, un `.bashrc` o el perfil de PowerShell y reescribirlo
(ejecución de código). `linked:link` y `linked:relocate` solo aceptan rutas que main haya **concedido**
(`linkedNotes.grantLinkPaths` → `createLinkGrants` en `linkedNotesLogic.ts`, testeado): cada concesión es de
**un solo uso** (se consume al validar, también si luego falla) y caduca a los **5 min**
(`LINK_GRANT_TTL_MS`: el aviso del primer vínculo puede quedar abierto entre el drop y el vínculo), con clave
`linkedPathKey` (mismas reglas de mayúsculas/normalización que el registro). Sin concesión → `notGranted`,
también para un `.md`. Solo conceden:
- el **selector nativo**: `linked:pick-files` concede lo que devuelve el diálogo (vincular y "Volver a
  localizar…");
- un **drop real desde el SO**: el preload, en su mundo aislado, escucha `drop` en captura en `window`
  (registrado antes que cualquier listener de la página), exige `e.isTrusted` y saca las rutas con
  `webUtils.getPathForFile` (un `File` construido por la página no tiene ruta) → `linked:grant-drop` (`send`,
  no expuesto en `window.noteflow`). El renderer después llama a `linked:link` como siempre;
- **main a sí mismo** — "Abrir con NoteFlow" (argv / `second-instance` / `open-file`): main concede y
  vincula él mismo (`processOpenFiles` → `grantLinkPaths` + `link(…, { transient: true })`); el renderer solo
  recibe ids de notas ya vinculadas (ver "Abrir desde el sistema / notas temporales").
Volver a vincular un archivo ya desvinculado exige elegirlo de nuevo. En tests e2e el diálogo se simula
parcheando `dialog.showOpenDialog` en main y el drop real con CDP `Input.dispatchDragEvent` (eventos
`isTrusted`; `dragOperationsMask` debe incluir *link*, que es el `dropEffect` del host); no hay hook de test.

**Límite de tamaño: se mantiene en 2 MB** (`MAX_LINKED_FILE_BYTES`) también para texto plano y logs. El
store guarda varias copias del cuerpo (contenido, `diskBody`, `syncedContent`, borrador), el buscador lo
indexa y el índice semántico local lo trocea y lo embebe entero en cada cambio: con logs de 5 MB que crecen
sin parar eso se dispara. Un archivo mayor se vincula igualmente en solo lectura (`tooLarge`).

**Duplicar / "Save as template" de texto plano** (`linkedSectionsForCopy`): la copia es una nota normal en
Modo texto cuyo contenido es **un bloque de código** con el lenguaje de la extensión (`plainTextAsCodeBlock`
+ `codeLanguageOf`: ```` ```json ````, `yml`→`yaml`, `py`→`python`…; `.txt`/`.log` sin lenguaje), no el texto
suelto: si el usuario pasa la copia a Modo markdown, un `.json` o un `.py` sueltos se renderizarían como
párrafos destrozados. La valla es más larga que cualquier racha de backticks al inicio de una línea del
contenido (CommonMark). Límite conocido: el parser propio de NoteFlow solo entiende vallas de exactamente
tres backticks, así que esa copia concreta (contenido con sus propias vallas) en Modo markdown se vería
imperfecta; en Modo texto (como se crea) y en GitHub es correcta.

**Abrir desde el sistema / notas temporales ("Abrir con NoteFlow").** El SO puede abrir un archivo con
NoteFlow (Explorador/Finder → "Abrir con", doble clic si el usuario la eligió como predeterminada, `NoteFlow
x.md` en una terminal). Registro en el SO: `.md`, `.markdown` y `.txt` (ver `release.md` § "Asociaciones de
archivo"); NoteFlow nunca se pone como predeterminada por sí sola. (No confundir estas notas vinculadas
**temporales** —`transient`, como la pestaña de vista previa de VS Code— con las notas temporales de 24 h
—`expiresAt`, autoborrado—: son mecanismos distintos.)
- **Recepción (main).** Windows/Linux: `process.argv` del primer arranque y el `argv` + `workingDirectory` de
  `second-instance`; macOS: `app.on('open-file')`, registrado al cargar el módulo (puede llegar antes de
  `ready`), con `preventDefault`. La extracción es pura y testeada (`electron/openWithArgs.ts`,
  `tests/electron/openWithArgs.test.ts`): quita `argv[0]` (el exe), los switches (`-x`, `--x`, `--x=y`; en
  Windows también `/x`, como Chromium), en dev/e2e (`process.defaultApp`, `electron <app> …`) el primer
  posicional (la ruta de la app; Chromium pone los switches **antes** de los posicionales en el argv reenviado),
  las rutas excluidas (`process.execPath`, `app.getAppPath()`), convierte `file://` en ruta (el `.desktop` de
  Linux lanza con `%U`) y descarta otras URL, resuelve las relativas contra el `cwd` (el `workingDirectory`
  del segundo proceso) y se queda con **archivos regulares existentes** (sin directorios), deduplicados y como
  mucho 50. **Cualquier extensión** (decisión): el SO solo registra `.md/.markdown/.txt`, pero "Abrir con → Elegir
  otra aplicación" permite abrir un `.json` o un `.log`, y una vinculada admite cualquier texto; un binario lo
  rechaza `link` (`binary`) y sale en el aviso de errores.
- **Vinculación (main).** Las rutas se encolan (`queueOpenFiles`) hasta que `linkedNotes.init` ha cargado el
  registro; `processOpenFiles` (en serie) las deduplica (`uniqueOpenPaths`, testeada: el mismo archivo
  puede encolarse dos veces —argv + `second-instance`, o un doble clic repetido durante un arranque lento— y la
  segunda copia encontraría su concesión de un solo uso ya consumida → falso `notGranted`), las **concede**
  (`grantLinkPaths`) y las vincula con
  `link(paths, undefined, { transient: true })`: un archivo nuevo entra como **temporal**; uno ya vinculado
  se abre tal cual (una permanente sigue permanente). Los ids (en el orden en que se abrieron) y los errores
  van a una cola `openRequests` y se avisa a la ventana principal (`linked:open-requested`); el renderer los
  **toma** con `linked:take-open-requests` (solo la ventana principal) al montar —tras la primera `loadNotes`
  (`notesFirstLoaded`), para que el layout restaurado no los pise— y en cada aviso, así que nada se pierde si
  llegan antes de que la ventana exista. El renderer nunca pide "vincula esta ruta": ningún canal nuevo acepta
  rutas. `second-instance` y `open-file` además llaman a `revealMainWindow` (restaurar + rebote de foco en
  Windows). **Sin el aviso del primer vínculo** (`LinkedNotesHost` no pasa por `start`). Errores (binario, no
  UTF-8, dentro del dir de notas…) → modal "Some files could not be opened".
- **Dónde se abre** (`openNotesFromSystem` en el store, `openInActivePane` en `paneUtils.ts`, testeada): el
  primero **sustituye la nota del panel activo** (mismo `paneId`, el resto del split se queda; una temporal que
  estuviera ahí se cierra → se descarta), los siguientes se abren al lado (`openInSplit`) hasta 3 paneles en
  total; los demás quedan en la barra lateral marcados como temporales, sin abrir. Cierra las vistas a pantalla
  completa (contenido, nota, cerebro).
- **Durante la salida.** Un `second-instance` con `isQuitting` relanza tras salir (`relaunchAfterQuit`) con
  el argv, y `absolutizeFileArgs` convierte en absolutas las rutas relativas que sean archivos (el proceso
  relanzado arranca en NUESTRO directorio); el relanzado las recibe en su `process.argv`. `open-file` durante la
  salida relanza con `[execPath, ruta]`. Límites: es **una sola vez por salida** (un segundo archivo en la misma
  salida se pierde) y en **AppImage** el relanzamiento no lleva args (`relaunchAppImageAfterExit`: el helper
  `/bin/sh` del updater hace `exec` del AppImage sin argumentos), así que un archivo abierto justo mientras la
  app se cierra **se pierde** (la app arranca sin él). Caso raro: la AppImage no registra asociaciones por sí
  misma (solo si una herramienta de integración instala su `.desktop`).
- **Modelo.** `transient: true` en el registro (`LinkedNoteRecord`, `sanitizeLinkedRegistry` solo lo conserva
  si es `true`; los registros sin el campo son permanentes) → `LinkedNoteWire.transient` →
  `LinkedNoteState.transient` (`linkedNoteFromWire`; `mergeLinkedWire` y `loadNotes` siguen a main). Nunca se
  toca el archivo por ser temporal: descartar = `unlink` (registro + caché + borrador).
- **Cuándo se descarta exactamente.** Lo decide la ventana principal (`LinkedNotesHost`, función pura
  `transientNotesToDiscard` en `src/lib/linkedNotes.ts`, testeada) y main tiene la última palabra
  (`canDiscardTransient` en `linkedNotesLogic.ts`, testeada). Se descarta cuando se cumplen **todas**:
  1. sigue siendo temporal;
  2. **ya se mostró** desde que llegó: estuvo en un panel de la ventana principal, o en una sticky / ventana de
     sección que main avisa que la soltó (`linked:transient-released`, al cerrarse esa ventana o al cambiar la
     de sección a otra nota). Una que nunca se mostró (las sobrantes de una apertura múltiple, o una conservada
     al arrancar por tener borrador) se queda hasta que se abra y se cierre, o hasta el siguiente arranque;
  3. **no está en ningún panel** de la ventana principal (abrir otra nota en ese panel, cerrar el panel,
     `setActiveNote` que colapsa el split…). Abrir la vista de contenido/nota/cerebro NO la cierra (el panel
     sigue en el layout);
  4. **nada sin guardar**: sin guardado pendiente en un editor (`hasPendingEdits`, tras `flushPendingEdits`),
     sin contenido distinto del archivo ni conflicto (`isLinkedDirty`) — en el renderer —, y sin borrador en
     userData — en main (cubre el borrador que dejó otra ventana);
  5. ninguna sticky ni ventana de sección la muestra (`isNoteOpenInOtherWindow`: `stickyNoteIds` +
     `sectionWindows` en main).
  El renderer re-evalúa (diferido con `setTimeout(0)`) en cada cambio de `openPanes` o `notes` y en cada
  `linked:transient-released`; `discardTransientNote` va en la cola de escrituras de la nota y vuelve a
  comprobar que no se reabrió; main (`linked:discard-transient` → `discardTransient`, en la cola `serial` de la
  nota para que una escritura en vuelo deje antes su borrador) desvincula. Una petición rechazada por main no se
  repite hasta que la nota cambie o llegue otro `transient-released`. Así, una temporal con cambios sin escribir
  (conflicto, archivo de solo lectura o ausente, escritura fallida) **no se descarta** al cerrarla: sigue en la
  barra lateral (temporal + icono ámbar) hasta que se resuelva y se vuelva a cerrar, o hasta que un reintento
  automático la deje limpia (entonces se descarta, con los cambios ya escritos).
  **Carrera estrecha asumida:** si una sticky o ventana de sección se cierra justo cuando su última escritura
  falla (conflicto o archivo de solo lectura), el borrador lo iba a enviar ese renderer, que ya no existe: main
  no ve borrador, la ventana principal (que no tiene esa edición) la ve limpia y la temporal **se descarta**, y
  esa edición se pierde. Es la misma pérdida que ya existe para una vinculada permanente en ese caso (su
  borrador tampoco llega), con la diferencia de que aquí además se desvincula (el archivo sigue intacto, con
  su versión del disco).
- **Al salir / reiniciar.** No se hace nada al salir; al arrancar, `linkedNotes.init` (`dropTransientRecords`,
  testeada) quita del registro —y del orden local— las temporales **sin borrador** y borra su caché (los archivos
  no se tocan). Las que tienen borrador se conservan, todavía temporales: al cargarse salen sucias o en conflicto
  (modelo de borradores normal).
- **Pasa a permanente** con "Keep in NoteFlow" / "Mantener en NoteFlow" (`linked:keep` → `keep`, síncrono; en
  la cabecera `LinkedNoteHeader` y en la barra compacta de la sticky) y, por decisión, con cualquier acción de
  **organizar**: renombrar el título-alias, mover a un grupo/carpeta, favorito y archivar (`updateMeta` lo
  quita si cambia alguno de esos campos; el store sigue a `wire.transient` en `applyLinkedUpdate`/`archiveNote`),
  y **arrastrarla en el orden manual** (barra lateral y vista de contenido llaman antes a `keepLinkedNote`).
  **No** la hacen permanente: editar el contenido, cambiar de modo, "Ocultar de la IA", abrirla en sticky,
  ventana de sección o al lado, duplicarla (la copia es una nota normal), "Volver a localizar…" ni "Mostrar en
  la carpeta".
- **Mientras es temporal:** sin sitio en el orden manual (`splitNoteOrder` descarta sus ids; se colocan por el
  orden por defecto), y no puede estar en grupos/carpetas/favoritos/archivadas (entrar en uno la hace permanente).
  **IA:** no se indexa (`aiNote` devuelve `null`, `aiNotes()` la omite, `indexChanged` no avisa, y al
  descartarla no se llama a `onRemoved` porque nunca entró); al hacerse permanente se indexa (`keep` /
  `updateMeta` → `onIndexChange`). Las tools del agente (`list_notes`/`get_note`) sí la ven: es la nota que el
  usuario tiene abierta.
- **UI.** Barra lateral: título en cursiva + etiqueta "temporary"/"temporal" (tooltip con la explicación).
  Cabecera: "· Temporary" en cursiva + botón "Keep in NoteFlow" (se encoge a su icono en un panel estrecho);
  barra compacta de la sticky: "· Temporary" + botón con icono `Pin`.

**Dónde vive cada cosa**
- **Main, puro (testeado):** `electron/linkedNotesLogic.ts` (`tests/electron/linkedNotesLogic.test.ts`) —
  saneo del registro, normalización/dedupe de rutas (`linkedPathKey`: resuelta + minúsculas en Windows/macOS),
  texto vs binario (`decodeLinkedBytes`, `sniffLinkedBytes`), split/reensamblado byte-exacto del archivo
  (`splitLinkedFile`/`splitMarkdownFile`/`assembleMarkdownFile`: BOM, EOL dominante, salto final, frontmatter
  YAML solo en Markdown), decisiones de huella (`decideDiskEvent`, `decideWrite`),
  nombre de imagen en `assets/` y resolución de rutas relativas de imágenes, y las temporales
  (`canDiscardTransient`, `dropTransientRecords`). `electron/openWithArgs.ts`
  (`tests/electron/openWithArgs.test.ts`): qué argumentos de un lanzamiento son archivos a abrir.
- **Main, IO:** `electron/linkedNotes.ts` (`tests/electron/linkedNotes.test.ts`, con ficheros reales) —
  registro en memoria + `userData/linked-notes.json` (con el orden manual local), caché del último
  contenido en `userData/linked-notes-cache/<id>.md`, borradores `<id>.draft.json`, watchers, escritura
  atómica, `assets/`. **Toda lectura de un archivo vinculado es asíncrona** (`fs.promises`) y las
  lecturas/escrituras de una nota van en serie (`serial`): una unidad de red caída no cuelga el main al
  arrancar, al enfocar ni al escribir. Canales `linked:*` en `main.ts` (ver `architecture.md`) + esquema
  `nflinked:` para las imágenes.
- **Renderer:** `src/lib/linkedNotes.ts` (puro: wire → nota del store, Markdown vs texto plano
  (`isPlainTextLinked`, `sectionShowsRaw`, `linkedTagsOf`), identificar una ruta de `notes-updated`
  (`findLinkedNoteByPath`), decisión de recarga `decideLinkedReload`/`mergeLinkedWire`, URL de imágenes, bloque
  de código para copiar texto plano; `tests/lib/linkedNotes.test.ts`),
  `src/lib/linkedMarkdown.ts` (puro: conservar el fuente de los bloques no tocados;
  `tests/lib/linkedMarkdown.test.ts`), rama `applyLinkedUpdate` + acciones `syncLinkedNote` /
  `linkFiles` / `relocateLinkedNote` / `unlinkNote` / `resolveLinkedConflict` en `notesStore.ts`, y la UI
  en `src/components/LinkedNote/` (`LinkedNotesHost` — selector, aviso del primer vínculo, drop desde el
  SO, re-chequeo al enfocar —, `LinkedNoteHeader` + `LinkedNoteCompactBar`, `LinkedConflictModal`,
  `LinkedFileIcon`).

**Modelo.** Una nota vinculada es un `Note` normal del store con `linked: LinkedNoteState`, id con prefijo
`lnk:` (`:` nunca aparece en un id nanoid, así que no colisiona) y **una sola sección** (`id: 'body'`,
nombre = nombre del archivo) cuyo contenido es el cuerpo del archivo (el frontmatter de un Markdown se oculta).
`filePath` = ruta del archivo (no una carpeta), `raw` = `''`. Así sale en sidebar, grupos/carpetas,
favoritos, archivadas, búsqueda, paneles, ventana de sección, sticky, cerebro y chat sin código aparte. Los
metadatos (título-alias, group/folder, favorited, archived, isRawMode, aiHidden, created/updated, huella
`known`) viven SOLO en el registro de `userData`: nada en el `.md` ni en el dir de notas, así que ningún
sync (GitHub/Cloud), export, import, CLI ni el watcher del dir de notas las ve **por construcción**.

**Invariantes**
- **Nunca se borra ni se mueve el archivo vinculado.** "Borrar nota" = desvincular (`deleteNote` →
  `unlinkNote` → `linked:unlink`, que solo quita la entrada del registro y su caché; confirm propio que dice
  que el archivo no se toca). Las tools del agente (`delete_note` → `ctx.linked.unlink`), la multiselección de
  la vista de contenido, la paleta y el menú contextual pasan por ahí; la poda de notas vacías y el
  autoborrado de temporales nunca las tocan (no tienen `expiresAt`; `pruneEmptyNote` las salta). Defensa en
  main: `refuseLinkedTarget` hace que `applyNoteWrite`/`applyNoteDelete`/`fs:read-note-dir` rechacen una
  ruta registrada (la identificación robusta, sea cual sea la extensión), un id `lnk:` o un basename `.md`
  (las carpetas de nota nunca acaban en `.md`) — reducida a su basename podría nombrar una entrada del dir
  de notas. **No** se rechazan otras extensiones: una carpeta migrada de una nota v1 conserva el nombre de su
  archivo, que puede llevar un punto (`notas.2023`), y como no se puede vincular nada dentro del dir de notas
  (`insideNotesDir`) un basename suelto nunca alcanza el archivo vinculado.
- **Nunca se escribe sin comprobar la huella.** El renderer envía `linked:write(id, body, baseHash)`; main
  relee el archivo, compara el sha256 de sus bytes con `baseHash` (`decideWrite`) y si difiere **no escribe**:
  devuelve `conflict` con la versión del disco. La ruta destino sale del registro (por id), no del
  renderer; `linked:save-asset` solo escribe en `assets/` junto al `.md` registrado. Lo que puede ENTRAR al
  registro es solo una ruta **concedida** por una acción del usuario (selector nativo o drop real desde el SO;
  ver "Solo rutas concedidas por el usuario") que además sea un archivo de **texto** (sin NUL, UTF-8 válido),
  existente y fuera del dir de notas: el renderer no puede escribir rutas arbitrarias directamente ni vincular
  por su cuenta un `.bashrc` o un `.git/config` para luego editarlo.
- **Escritura atómica y fiel:** tmp en la misma carpeta (`.<nombre>.<rand>.noteflow-tmp`, que se borra ante
  CUALQUIER fallo al escribirlo o renombrarlo: nunca queda en el proyecto del usuario) + rename sobre el
  destino real (`realpath`: un symlink se escribe a través, no se reemplaza), conservando el modo POSIX. En
  Windows, si otro programa tiene el archivo abierto con bloqueo y el rename falla (EPERM/EBUSY/EACCES), se
  escribe en sitio (ya comprobada la huella). Se conservan BOM, EOL (el dominante si el archivo los mezclaba
  — solo cambia al editar), presencia del salto final y el **frontmatter byte a byte** (Markdown). Si los bytes
  resultantes son idénticos, no se escribe. Ventana residual asumida: un cambio externo entre la relectura y
  el rename (milisegundos, dentro de la cola serie de la nota) se perdería.
- **Nada de metadatos de NoteFlow en el archivo**, nunca.
- **Solo se escribe cuando el usuario edita.** Abrir no guarda (el editor no emite `onUpdate` al montar y el
  sync externo inicial da `same`); cambiar de modo es solo metadato (`isRawMode` en el registro; en texto
  plano no hay cambio de modo). Al pasar a Modo texto con la nota limpia, el store sustituye el contenido por el **texto exacto del disco**
  (`diskBody`) para editar byte a byte.
- **Conservación del fuente en Modo markdown** (`preserveUnchangedBlocks`): el editor guarda su propia
  serialización (`*` → `-`, `__x__` → `**x**`…); antes de escribir, el store pone de vuelta el fuente original
  de cada bloque de nivel superior cuyo render no cambió (diff de bloques por render con
  `diffSequences`, separadores originales entre bloques originales contiguos) y **solo acepta el resultado si
  se renderiza exactamente como lo que tiene el editor**; si no, escribe la serialización del editor
  (corrección primero). El normalizador lo registra `Editor.tsx` (`setLinkedNormalizer`, con el esquema
  plano real); caché de renders por bloque. Un cambio en un bloque reescribe solo ese bloque (diffs de Git
  pequeños); el bloque editado sí sale con la sintaxis de NoteFlow, salvo en **listas**: un bloque de lista
  cambiado se empareja con la lista original a la que sustituye (la k-ésima lista de cada lado dentro del
  mismo hunk) y `refineListBlock` conserva la línea original de cada ítem cuyo render no cambió (diff por
  líneas contra la versión del editor del original, cuando esta va línea a línea con él) y escribe los ítems
  nuevos o editados con el estilo de sus hermanos originales del mismo nivel (`restyleListLine`: el nivel k es
  la k-ésima sangría de la lista original; toma su sangría y su viñeta, `*`/`+` en vez de `-`), para que en
  CommonMark (GitHub, Docusaurus) aniden igual que en NoteFlow: `*   foo` / `    *   bar` + un hijo nuevo →
  `    * baz` (columna de bar), `1. foo` / `   - bar` + hijo → `   - baz`; un nivel más hondo que cualquiera
  original va en la columna de contenido del anterior. Tras el marcador va siempre UN espacio: NoteFlow lee
  los espacios de más como texto (el `*   foo` original es el texto "  foo"), así que copiar el hueco
  cambiaría el texto. Solo si el bloque resultante se renderiza igual que el del editor. (`1)` no es lista para el parser de NoteFlow, así que no
  aplica.) Las **líneas en blanco del principio y del final del cuerpo** (`withBlankEdges`; p. ej. la que
  separa el frontmatter del título) no se renderizan, así que **siempre** se conservan las del archivo, también
  cuando cambia el primer o el último bloque y en el texto de reserva del editor. En un conflicto, "Keep my
  version" y la "Mine" de Comparar… (punto de partida del resultado combinado) llevan las del disco; el
  combinado se escribe tal cual lo deja el usuario.
- **No sync / no index fuera de lo local:** sí entran en el índice semántico local (ver `ai.md`), también
  las de texto plano (`aiNotes()` las lista todas, sin mirar la extensión) — salvo las **temporales** (abiertas
  desde el sistema y no mantenidas), que no se indexan hasta que pasan a permanentes. Por defecto no se cambia: un
  config o un script del proyecto también es contexto útil para el chat; si un `.json` o un log mete ruido,
  el usuario lo saca con "Ocultar de la IA" (`aiHidden` del registro local, como en cualquier vinculada).

**Modo markdown sin extras (sintaxis propia desactivada).** `schemaExtensions({ plain: true })`
(`editorExtensions.ts`) quita Underline (`++`), Highlight (`==`), KanbanBoard y SectionRelation (y usa el
`Document` sin grupo `topBlock`); `DeadlineTaskItem` con `plain` no muestra los pickers 📅⏰🔺; el Link acepta
cualquier esquema salvo `javascript:`/`vbscript:`/`data:` (con la allowlist de TipTap un `vscode://…` perdía la
URL al guardar). `htmlFromMarkdown(md, { plain: true })` **tampoco interpreta** esa sintaxis al leer: kanban,
`++`/`==`, anotaciones de tarea y pills de relación quedan como texto (un estado de módulo como `quoteDepth`;
`inlineToHtml(s, { plain })`), así que el round-trip las conserva literales. Toolbar (botones según el
esquema), menú `/` (`SlashCommands` con `plain`: solo fragmentos), paste de markdown y fragmentos
(`snippetSlice` lee en plano si el esquema no tiene `underline`) siguen al esquema. Las alarmas nunca se
recogen de notas vinculadas (`alarmsOf` en el store). Los previews (vista de nota, hover, panel de la vista
de contenido) usan `linkedPreviewOptions` (plano + imágenes resueltas).

**Imágenes** (solo vinculadas Markdown). Pegadas/arrastradas en una vinculada → `linked:save-asset` las copia a `assets/` junto al `.md`
(crea la carpeta; nombre único `<slug>-YYYYMMDD-HHMMSS[-n].<ext>`) y se enlazan con ruta **relativa**
(`assets/x.png`), en rich y en Modo texto. Las relativas que ya tenga el archivo se muestran resueltas
respecto a su carpeta sin reescribir el markdown: el NodeView de imagen (`ResizableImage`, opción
`displaySrc`) y los previews (`htmlFromMarkdown(..., { imageSrc })`, nunca en el editor) usan
`nflinked://n/<id>/<src codificado en UN segmento>` (así `../` sobrevive a la normalización de URL). Main
(`protocol.handle` → `resolveLinkedAsset`) sirve solo **archivos de imagen** (por extensión, también la del
destino resuelto) cuya ruta es **relativa a la carpeta del `.md`** de una nota registrada y **puede subir de
carpeta** (`../img/x.png`, habitual en docs de proyecto). Rechaza esquemas, unidades (`C:`, `C:foo`), rutas
absolutas y UNC (`/x`, `\x`, `//host`, `\\host`), cualquier `:` (flujos alternativos de NTFS) y bytes NUL,
comprobado **antes y después** de decodificar `%xx` (`%2Fetc%2Fa.png`, `C%3A%5Ca.png`). El esquema es
`standard` + `secure`, sin `supportFetchAPI` (solo lo carga `<img>`); CSP `img-src` incluye `nflinked:`.

**Cambios externos y eco.** Un `fs.watch` por **carpeta padre** (no por archivo: editores y `git checkout`
guardan con rename atómico), filtrado por nombre (sin distinguir mayúsculas en Windows/macOS), debounce
200 ms. El eco de nuestras escrituras se descarta **por hash de contenido** (el runtime ya tiene el hash
escrito → `changed` false), no por ventana de tiempo. Un cambio real actualiza la huella y la caché y hace
broadcast de `notes-updated` con la **ruta del archivo** (sin `senderId`); en el renderer `syncNote` la
identifica **por registro, no por extensión**: si una nota vinculada del store tiene esa ruta
(`findLinkedNoteByPath`: separadores unificados y sin distinguir mayúsculas en Windows/macOS, como
`linkedPathKey` en main) va a `syncLinkedNote`; si no, se intenta como carpeta de nota y, si no lo es
(`fs:read-note-dir` rechaza las rutas vinculadas y devuelve `null`), pregunta a main (`linked:get`) — así llega
también un archivo recién vinculado en otra ventana. `syncLinkedNote`, en la cola de la nota, decide con `mergeLinkedWire`: `apply` si la nota no tiene nada propio fuera del disco, `adopt` si el
disco ya tiene lo que muestra, `keep` (huella conocida, o archivo ausente/ilegible) y `conflict` si hay
debounce pendiente, contenido distinto de `syncedContent` o ya había conflicto. El editor aplica el contenido
nuevo por el camino de "Sync de contenido externo en los editores". `loadNotes` (recarga completa) conserva la
copia del store de las vinculadas y re-sincroniza las que main ve distintas. Al enfocar la ventana principal,
`linked:recheck` re-lee todos (solo lectura ↔ escribible, desaparecido ↔ de vuelta) y, al terminar, el
renderer re-sincroniza las notas con cambios sin escribir (eso reintenta la escritura aunque main no viera
cambio de estado).

**Estados.** `checking` (al arrancar, main carga el registro y la caché de forma síncrona —userData, disco
local— y lee los archivos en segundo plano sin hacer esperar a las ventanas: hasta que llega la lectura la nota
se ve con el contenido de la caché, en solo lectura, "Checking the file…"); `ok`; `missing` (movido/borrado:
contenido de la caché en **solo lectura**, "Volver a localizar…"; si reaparece en la misma ruta vuelve a
`ok`); `readonly` (sin permiso de escritura —`access W_OK`—: solo lectura); `error` (`tooLarge` > 2 MB,
`invalidUtf8`, `binary` —un byte NUL—, `loneCr` —ver abajo—, `unreadable`: solo lectura); y `conflict` (estado del renderer). Se vigila (`fs.watch`) la
carpeta de cada archivo leído en la última comprobación y también la de un archivo ausente (o que ni se pudo
consultar) **si la carpeta existe**, comprobado de forma asíncrona en `rewatch` — así un archivo que reaparece en
la misma ruta vuelve a `ok` sin esperar al foco. Una carpeta que no existe o no responde no se vigila (`fs.watch`
sobre una unidad caída podría bloquear); `recheck` lo reintenta. Mientras está en `checking` no se vigila.
`rewatch` abre al momento las carpetas ya conocidas (un sondeo lento no las retrasa) y lleva un **contador de
generación**: solo la llamada más reciente cierra watchers o abre los de carpetas sondeadas, y lo hace con el
registro tal como está al acabar sus sondeos (una llamada vieja y lenta nunca cierra lo que abrió una nueva ni
recrea el watcher de una carpeta ya desvinculada). El editor (rich y textarea) se monta en solo lectura en
cuanto `status !== 'ok'`.

**Copiar una vinculada a una nota normal** (Duplicate, "Save as template"; el texto plano va como bloque de
código, ver arriba): en una Markdown, `linkedSectionsForCopy` convierte cada
imagen con ruta relativa en un data URI (las notas normales guardan las imágenes en línea), con
`linked:asset-data-uri` → `assetDataUri` en main: las mismas comprobaciones que `nflinked:` (solo imágenes, solo
rutas relativas al `.md` registrado), máximo 10 MB por imagen y, además, el `src` pedido tiene que aparecer de
verdad como imagen en el cuerpo de esa nota (el último leído o el de la caché, o su borrador). Como `../` está
permitido, esto evita que un fallo del propio código saque imágenes que la nota no muestra; es **defensa en
profundidad, no una frontera de seguridad**: un renderer comprometido puede meter antes cualquier `src` en el
cuerpo (`linked:write`) o en el borrador. Una frontera real exigiría acotar `../` (p. ej. a la raíz del repo del
`.md`), decisión de producto pendiente. El renderer
(`inlineLinkedImages`) pide las imágenes **de una en una**, cada `src` distinto una sola vez, con un tope total de
25 MB (decodificados): pasado el tope, las restantes se quedan con su ruta. Reconoce `![alt](src)`,
`![alt](src "título")` / `'título'` y `![alt](<src con espacios>)` (el mismo análisis en main, `markdownImageSrcs`,
y en el renderer); el título se descarta porque las notas normales no lo admiten (su parser lo tomaría como parte
del `src`). Si no se puede, la ruta se queda como estaba.

**Cambios sin escribir (nota "sucia") y borradores.** Sucia = contenido distinto de `syncedContent`, o un
conflicto abierto (`isLinkedDirty`). Una edición que llega cuando el archivo no se puede escribir (en conflicto
o con `status !== 'ok'`; p. ej. el último guardado con debounce que el editor vacía al remontarse en solo
lectura porque cambia su `key`, también en la sticky) **no se descarta**: queda en el store como sucia. La
cabecera dice entonces "Unsaved changes" (nunca "Up to date"; en solo lectura, "Read-only · Unsaved changes")
con un aviso, y el icono del sidebar pasa a ámbar. Cuando el archivo vuelve a poder escribirse (`syncLinkedNote`
tras un evento, o el re-chequeo al enfocar), `retryLinkedWrite` lo escribe en la cola de la nota **con la
comprobación de huella normal** (si el disco cambió entretanto → conflicto); no lo hace mientras un editor
tenga un guardado pendiente. Mientras la nota está sucia, el renderer guarda un **borrador** en
`userData/linked-notes-cache/<id>.draft.json` (`{body, baseHash}`, vía `linked:set-draft`; `null` lo borra al
quedar sincronizada). Main solo lo borra por su cuenta cuando una escritura **consume** el borrador (escribe
su mismo contenido, `consumeDraft`); una escritura de otra cosa (el agente, otra ventana, un "Keep my version"
en otra ventana) lo deja. Además, cada `syncLinkedNote` compara el borrador que main tiene (`wire.draft`) con el
que esta ventana necesita y, si no coinciden (desapareció o es de otra ventana), lo vuelve a enviar: **con dos
ventanas con cambios sin escribir en la misma nota, gana el último borrador enviado**. Al arrancar o recargar
la ventana, `linkedNoteFromWire` restaura el borrador como contenido sucio: si su `baseHash` es el hash actual
del disco se reintenta la escritura; si no (el archivo cambió desde entonces, o el borrador no tenía base),
entra en conflicto. El borrador **nunca** se escribe en el `.md` por sí solo: siempre pasa por `linked:write`
con la huella. `mergeLinkedWire` ignora el borrador (en una ventana que ya tiene la nota manda su propio
contenido). **Volver a localizar** con cambios sin escribir los conserva: main no borra el borrador y el
renderer rehace la nota con ellos sobre el hash viejo, así que contra un archivo distinto salen como conflicto y el
usuario elige (banner / Comparar…); si es el mismo archivo movido con los mismos bytes, el hash coincide y
`retryLinkedWrite` los escribe sin conflicto (equivale a un guardado normal sobre la misma base). Casos límite
asumidos: (a) si con dos ventanas sucias una descarta ("Discard my changes"), borra el borrador común; la otra lo
reenvía en su próxima edición o `syncLinkedNote`, pero si está en conflicto y se cierra la app sin tocarla, sus
cambios se pierden; (b) si la ventana se cierra justo tras una escritura correcta en Modo markdown con
conservación de bloques, antes de enviar `null`, el borrador (serialización del editor ≠ texto escrito) no se
consume y al reiniciar da un falso conflicto, sin pérdida de datos (se resuelve con Reload/Compare). Si `retryLinkedWrite` termina cuando la nota ya fue reemplazada en el store,
aplica igualmente el resultado (hash base, `diskBody`, `syncedContent`, estado): la propia ventana ignora el
broadcast de su escritura, y sin eso la siguiente edición daría un falso conflicto.

**Salida para cambios que el archivo no acepta.** Una escritura rechazada guarda la causa real en
`linked.error` (`tooLarge` si el resultado pasaría de 2 MB, `invalidUtf8`/`binary`/`unreadable`, o `writeFailed` para
cualquier otro fallo) y el aviso la muestra. Con cambios sin escribir y sin conflicto, la cabecera (y la barra
compacta de la sticky) ofrece **"Discard my changes"** (confirm; `discardLinkedChanges`): la nota vuelve al
último contenido conocido del archivo (`diskBody`: el del disco, o el de la caché si falta) y se re-sincroniza.
En `tooLarge` el editor queda en solo lectura y esta acción es la salida (decisión: no se permite editar para
recortar, para no seguir escribiendo contra un límite que la escritura rechazaría igualmente).

**Conflictos — nunca sobrescribir en silencio.** Con `linked.conflict` no se escribe nada (las ediciones
siguen en memoria y en el borrador de userData). Banner con **Recargar** (toma el disco), **Conservar mi versión** (confirm; escribe
sobre la versión del disco que el usuario ha visto — si cambió OTRA vez, nuevo conflicto; `linkedKeepMineBody`:
en Markdown con las líneas en blanco de los bordes del disco, en texto plano exactamente el texto de la nota) y **Comparar…**
(`LinkedConflictModal`: diff lado a lado "En disco" / "Mía" — la mía ya con el fuente conservado — y pestaña
para editar un resultado combinado y guardarlo). `resolveLinkedConflict` corre en la cola de la nota tras
vaciar los debounces.

**Orden manual: los ids `lnk:` nunca se sincronizan.** `note-order:set` pasa por
`linkedNotes.splitNoteOrder` (`splitLinkedOrder`): a `note-order.json` solo van los ids normales, y la lista
COMPLETA (mezclada) de cada contexto que contiene alguna vinculada se guarda en el registro local
(`linked-notes.json` → `order`). `note-order:get` las recombina (`mergeLinkedOrder`): la lista sincronizada
manda en el orden de las notas normales (otro equipo puede haberlas reordenado) y cada vinculada se coloca justo
detrás de la nota normal que la precedía localmente (al principio si no tenía ninguna; si esa nota ya no está,
detrás de la anterior que siga presente). Así el orden mezclado vinculadas + normales sigue funcionando en este
equipo y los demás nunca ven el id. Los ids `lnk:` que una build previa llegara a escribir en el fichero se
mueven al orden local y el fichero se limpia en el siguiente `note-order:get` (`adoptLinkedIdsFromSynced`).
Desvincular quita el id del orden local. Group/folder de una vinculada también son locales (registro); en otros
equipos los contadores de grupo cuentan solo las notas presentes.

**Limitaciones conocidas.** Deshacer del chat no aplica a notas vinculadas (no hay snapshot: `readDiskNote`
solo lee carpetas). Un archivo con EOL mezclados se normaliza al EOL dominante en la primera edición.
**CR sueltos** (`\r` sin `\n`, saltos de Mac antiguos): un textarea los devuelve como `\n` en su `value`
(comprobado en la app: `"a\rb\r\nc"` → `"a\nb\nc"`, también en el textarea controlado de React), así que la
primera edición en Modo texto los reescribiría todos. En **texto plano** el archivo se abre en solo lectura
(`hasLoneCr` → estado `error` `loneCr`, con su contenido y su hash: se ve, se recarga si cambia fuera, y
`writeBody` también lo rechaza; la cabecera dice "Read-only file", tono ámbar). En **Markdown** no se cambia
nada: un `\r` suelto se queda en el cuerpo; la primera edición en Modo texto los convierte todos en el EOL
del archivo, y en Modo markdown pueden cambiar en los bloques que el editor reescriba (los no tocados conservan
su fuente). Caso raro en un `.md`; aceptado. Sin
resaltado de sintaxis en el texto plano (textarea), y los binarios (PDF, imágenes, Office) no se vinculan. El
hard link de un archivo se rompe con el rename atómico (se escribe un inodo nuevo). Un `---` inicial seguido
de un bloque YAML-like se trata como frontmatter (oculto, preservado). Al copiar una vinculada a una nota normal,
las imágenes **por referencia** (`![alt][ref]` + `[ref]: ruta`) y las de título entre paréntesis
(`![alt](src (título))`) no se convierten: se quedan con su ruta (rota fuera de la carpeta del `.md`). En el
editor de la vinculada, una imagen con título no se muestra (el parser de NoteFlow toma el título como parte de
la ruta), aunque se conserva tal cual en el archivo.
