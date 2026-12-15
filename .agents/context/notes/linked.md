# Notas vinculadas

Abrir un archivo de texto existente (README de un proyecto, un doc de Docusaurus/Astro, un `config.json`, un
`.yaml`, un script, un log) como nota y editarlo **sin importarlo ni copiarlo**: los cambios van al archivo
original (y a su historial de Git) y los cambios externos al archivo aparecen en la nota. UX en
`.agents/skills/noteflow-features/references/notes.md` § "Notas vinculadas".

- [Modelo y dónde vive cada cosa](#modelo-y-dónde-vive-cada-cosa)
- [Invariantes de escritura](#invariantes-de-escritura)
- [Solo rutas concedidas por el usuario](#solo-rutas-concedidas-por-el-usuario)
- [Solo archivos de texto y límite de tamaño](#solo-archivos-de-texto-y-límite-de-tamaño)
- [Markdown vs texto plano](#markdown-vs-texto-plano)
- [Conservación del fuente en Modo markdown](#conservación-del-fuente-en-modo-markdown)
- [Cambios externos y eco](#cambios-externos-y-eco)
- [Estados](#estados)
- [Cambios sin escribir y borradores](#cambios-sin-escribir-y-borradores)
- [Conflictos](#conflictos)
- [Imágenes](#imágenes)
- [Copiar una vinculada a una nota normal](#copiar-una-vinculada-a-una-nota-normal)
- [Orden manual: los ids lnk: nunca se sincronizan](#orden-manual-los-ids-lnk-nunca-se-sincronizan)
- [Abrir desde el sistema (notas temporales)](#abrir-desde-el-sistema-notas-temporales)
- [Limitaciones conocidas](#limitaciones-conocidas)

## Modelo y dónde vive cada cosa

Una nota vinculada es un `Note` normal del store con `linked: LinkedNoteState`, id con prefijo `lnk:` (`:`
nunca aparece en un id nanoid, así que no colisiona) y **una sola sección** (`id: 'body'`, nombre = nombre del
archivo) cuyo contenido es el cuerpo del archivo; `filePath` = ruta del archivo, `raw` = `''`. Así sale en
sidebar, grupos/carpetas, favoritos, archivadas, búsqueda, paneles, ventana de sección, sticky, cerebro y chat
sin código aparte.

Los metadatos (título-alias, group/folder, favorited, archived, isRawMode, aiHidden, created/updated, huella
`known`) viven **solo** en el registro local de `userData` (`linked-notes.json`): nada en el archivo ni en el
dir de notas, así que ningún sync (GitHub/Cloud), export, import, CLI ni el watcher del dir de notas las ve,
**por construcción**. En otros equipos los contadores de grupo cuentan solo las notas presentes.

Dónde vive el código:

- **Main, puro (testeado):** `electron/linkedNotesLogic.ts` — saneo del registro, normalización de rutas
  (`linkedPathKey`: resuelta + minúsculas en Windows/macOS), texto vs binario, split/reensamblado byte-exacto
  del archivo, decisiones de huella (`decideDiskEvent`, `decideWrite`), imágenes y temporales.
  `electron/openWithArgs.ts`: qué argumentos de un lanzamiento son archivos a abrir.
- **Main, IO:** `electron/linkedNotes.ts` — registro, caché `userData/linked-notes-cache/<id>.md`, borradores
  `<id>.draft.json`, watchers, escritura atómica, `assets/`. **Toda lectura de un archivo vinculado es
  asíncrona** y las lecturas/escrituras de una nota van en serie (`serial`). Motivo: una unidad de red caída
  no debe colgar el main al arrancar, al enfocar ni al escribir. Canales `linked:*` en
  `.agents/context/architecture.md` § "Canales IPC".
- **Renderer:** `src/lib/linkedNotes.ts` (wire → nota, Markdown vs texto plano, `findLinkedNoteByPath`,
  `decideLinkedReload`/`mergeLinkedWire`), `src/lib/linkedMarkdown.ts` (conservar el fuente), la rama
  `applyLinkedUpdate` y las acciones `syncLinkedNote`/`linkFiles`/`relocateLinkedNote`/`unlinkNote`/
  `resolveLinkedConflict` en `notesStore.ts`, y la UI en `src/components/LinkedNote/`.

## Invariantes de escritura

- **Nunca se borra ni se mueve el archivo vinculado.** "Borrar nota" = desvincular (`deleteNote` →
  `unlinkNote` → `linked:unlink`, que solo quita la entrada del registro y su caché). Las tools del agente
  (`delete_note`), la multiselección de la vista de contenido, la paleta y el menú contextual pasan por ahí; la
  poda de notas vacías y el autoborrado de temporales de 24 h nunca las tocan (`pruneEmptyNote` las salta).
  Defensa en main: `refuseLinkedTarget` hace que `applyNoteWrite`/`applyNoteDelete`/`fs:read-note-dir`
  rechacen una ruta registrada, un id `lnk:` o un basename `.md` (las carpetas de nota nunca acaban en `.md`).
  No se rechazan otras extensiones: una carpeta migrada de una nota v1 puede llevar un punto (`notas.2023`), y
  como no se puede vincular nada dentro del dir de notas (`insideNotesDir`), un basename suelto nunca alcanza
  el archivo vinculado.
- **Nunca se escribe sin comprobar la huella.** El renderer envía `linked:write(id, body, baseHash)`; main
  relee el archivo, compara el sha256 de sus bytes con `baseHash` (`decideWrite`) y si difiere **no escribe**:
  devuelve `conflict` con la versión del disco. La ruta destino sale del registro (por id), nunca del renderer.
- **Escritura atómica y fiel:** tmp en la misma carpeta (`.<nombre>.<rand>.noteflow-tmp`, que se borra ante
  cualquier fallo: nunca queda en el proyecto del usuario) + rename sobre el destino real (`realpath`: un
  symlink se escribe a través, no se reemplaza), conservando el modo POSIX. En Windows, si otro programa tiene
  el archivo bloqueado y el rename falla (EPERM/EBUSY/EACCES), se escribe en sitio (ya comprobada la huella).
  Se conservan BOM, EOL (el dominante si se mezclaban), presencia del salto final y el **frontmatter byte a
  byte** (Markdown). Si los bytes resultantes son idénticos, no se escribe. Ventana residual asumida: un cambio
  externo entre la relectura y el rename (milisegundos) se perdería.
- **Nada de metadatos de NoteFlow en el archivo**, nunca.
- **Solo se escribe cuando el usuario edita.** Abrir no guarda (el editor no emite `onUpdate` al montar y el
  sync externo inicial da `same`); cambiar de modo es solo metadato del registro. Al pasar a Modo texto con la
  nota limpia, el store sustituye el contenido por el **texto exacto del disco** (`diskBody`) para editar byte
  a byte.
- **IA local sí, sync no:** entran en el índice semántico local (`.agents/context/ai.md`), también las de
  texto plano, salvo las temporales. Motivo de no excluir el texto plano: un config o un script del proyecto es
  contexto útil para el chat; si mete ruido, el usuario usa "Ocultar de la IA" (`aiHidden` local). Las
  alarmas nunca se recogen de notas vinculadas (`alarmsOf`). Deshacer del chat no aplica (no hay snapshot:
  `readDiskNote` solo lee carpetas).

## Solo rutas concedidas por el usuario

Como se puede vincular (y luego reescribir) cualquier archivo de texto, main **no** vincula lo que el renderer
le pida. Motivo: un renderer comprometido (XSS) podría vincular `.git/config`, `~/.ssh/authorized_keys`, un
`.bashrc` o el perfil de PowerShell y reescribirlo (ejecución de código). `linked:link` y `linked:relocate`
solo aceptan rutas que main haya **concedido** (`createLinkGrants` en `linkedNotesLogic.ts`): cada concesión
es de **un solo uso** (se consume al validar, también si luego falla) y caduca a los 5 min
(`LINK_GRANT_TTL_MS`: el aviso del primer vínculo puede quedar abierto entre el drop y el vínculo). Sin
concesión → `notGranted`, también para un `.md`. Solo conceden:

- el **selector nativo** (`linked:pick-files`, para vincular y para "Volver a localizar…");
- un **drop real desde el SO**: el preload, en su mundo aislado, escucha `drop` en captura en `window`
  (registrado antes que cualquier listener de la página), exige `e.isTrusted` y saca las rutas con
  `webUtils.getPathForFile` (un `File` construido por la página no tiene ruta) → `linked:grant-drop` (`send`,
  no expuesto en `window.noteflow`);
- **main a sí mismo** en "Abrir con NoteFlow" (§ "Abrir desde el sistema (notas temporales)").

Volver a vincular un archivo ya desvinculado exige elegirlo de nuevo. En e2e no hay hook de test: el diálogo se
simula parcheando `dialog.showOpenDialog` en main y el drop con CDP `Input.dispatchDragEvent` (eventos
`isTrusted`; `dragOperationsMask` debe incluir *link*, el `dropEffect` del host).

Decisión: `.agents/decisions/notes-linked-granted-paths.md`

## Solo archivos de texto y límite de tamaño

Al vincular (`validateLinkTarget` → `sniffLinkTarget`) se rechaza un archivo con un byte NUL (`binary`:
imágenes, PDF, Office, UTF-16…) o que no es UTF-8 válido (`invalidUtf8`): entero si cabe en el límite; si es
mayor, solo sus primeros 8 KB (y uno de texto se vincula en `tooLarge`). Al leer (`decodeLinkedBytes`) un NUL
en **cualquier** parte da el estado `error` `binary` (solo lectura con el último contenido legible): un
archivo vinculado que pasa a ser binario no se reescribe nunca. Un archivo que no se puede leer al vincular no
se rechaza (sale como `unreadable`). El registro no filtra por extensión. El selector nativo ofrece "All files"
(por defecto) y "Markdown" (primero al relocalizar una vinculada Markdown). Soltar archivos desde el SO vincula
todo lo que no sea imagen (las imágenes van al editor); main decide si es texto.

**Límite: 2 MB** (`MAX_LINKED_FILE_BYTES`), también para texto plano y logs. Un archivo mayor se vincula en
solo lectura (`tooLarge`). Decisión: `.agents/decisions/notes-linked-size-limit.md`

## Markdown vs texto plano

El tipo sale de la extensión de la ruta registrada (`isMarkdownPath` en main, `isMarkdownFilePath` /
`isPlainTextLinked` en el renderer): `.md`/`.markdown` es Markdown; **cualquier otro archivo es texto plano**:

- **Siempre en Modo texto:** main lo fuerza en `toWire`, el renderer en `linkedNoteFromWire` (aunque el
  registro diga `false`) y `applyLinkedUpdate` no deja quitarlo; `sectionShowsRaw(note, section)` es lo que
  leen editor, sticky y previews. No hay toggle (Ctrl+M / Ctrl+Shift+E no hacen nada, sin opción en menús), así
  que nunca se monta el editor rich (ni barra de formato, menú `/` ni fragmentos). El textarea muestra el texto
  tal cual (sin el marcador `[image]`) en monoespaciada.
- **Sin frontmatter** (`splitMarkdownFile(text, bom, false)`): un `.yaml` que empieza por `---` conserva la
  cabecera en el cuerpo editable.
- **Sin etiquetas** (`linkedTagsOf`: `#` en un `.py` o un `.yaml` es un comentario), tampoco para las tools
  del agente (`asDiskNote` en `main.ts`).
- **Sin imágenes:** no se pegan ni arrastran, y main rechaza `linked:save-asset` (`notMarkdown`), `nflinked:` y
  `linked:asset-data-uri` si la nota registrada no es Markdown.
- **Previews** en `<pre>` como texto de React: nada del archivo se interpreta como HTML ni Markdown. El panel
  de la vista de contenido lo edita en su textarea, byte a byte.
- **Título por defecto** = nombre del archivo **con** extensión (`config.json`); en Markdown, sin ella. Icono
  por tipo en `LinkedFileIcon`.
- **Tools del agente:** `list_notes`/`get_note` lo marcan como "plain-text file, NOT Markdown" para que el
  modelo conserve el formato exacto al editar con `update_section`.

En Markdown, el editor usa el **esquema plano** (`schemaExtensions({ plain: true })` en
`editorExtensions.ts`): sin Underline (`++`), Highlight (`==`), kanban, relaciones de sección ni pickers de
tarea 📅⏰🔺, y `htmlFromMarkdown(md, { plain: true })` **tampoco interpreta** esa sintaxis al leer, así que
el round-trip la conserva literal. Motivo: es sintaxis propia de NoteFlow que no existe en el archivo del
usuario. El Link acepta cualquier esquema salvo `javascript:`/`vbscript:`/`data:` (con la allowlist de TipTap
un `vscode://…` perdía la URL al guardar). Toolbar, menú `/` (solo fragmentos), paste y fragmentos siguen al
esquema. Los previews usan `linkedPreviewOptions` (plano + imágenes resueltas).

## Conservación del fuente en Modo markdown

El editor guarda su propia serialización (`*` → `-`, `__x__` → `**x**`…). Antes de escribir,
`preserveUnchangedBlocks` (`src/lib/linkedMarkdown.ts`) pone de vuelta el fuente original de cada bloque de
nivel superior cuyo render no cambió (diff de bloques por render) y **solo acepta el resultado si se renderiza
exactamente como lo que tiene el editor**; si no, escribe la serialización del editor (corrección primero).
Así un cambio en un bloque reescribe solo ese bloque (diffs de Git pequeños). El normalizador lo registra
`Editor.tsx` (`setLinkedNormalizer`, con el esquema plano real).

- **Listas:** un bloque de lista cambiado se empareja con la lista original a la que sustituye y
  `refineListBlock` conserva la línea original de cada ítem cuyo render no cambió; los ítems nuevos o
  editados toman la sangría y la viñeta de sus hermanos originales del mismo nivel (`restyleListLine`).
  Motivo: que en CommonMark (GitHub, Docusaurus) aniden igual que en NoteFlow. Tras el marcador va siempre
  **un** espacio: NoteFlow lee los espacios de más como texto, así que copiar el hueco cambiaría el texto.
  (`1)` no es lista para el parser de NoteFlow.)
- **Líneas en blanco de los bordes del cuerpo** (`withBlankEdges`; p. ej. la que separa el frontmatter del
  título) no se renderizan, así que **siempre** se conservan las del archivo, también en el texto de reserva
  del editor y en "Keep my version" / la "Mine" de Comparar…

## Cambios externos y eco

- Un `fs.watch` por **carpeta padre**, no por archivo. Motivo: editores y `git checkout` guardan con rename
  atómico. Filtrado por nombre (sin distinguir mayúsculas en Windows/macOS), debounce 200 ms.
- El eco de nuestras escrituras se descarta **por hash de contenido**, no por ventana de tiempo.
- Un cambio real actualiza huella y caché y hace broadcast de `notes-updated` con la **ruta del archivo** (sin
  `senderId`). En el renderer `syncNote` la identifica **por registro, no por extensión**
  (`findLinkedNoteByPath`, mismas reglas de mayúsculas que `linkedPathKey`) → `syncLinkedNote`; si no es
  vinculada ni carpeta de nota, pregunta a main (`linked:get`), así llega también un archivo recién vinculado
  en otra ventana.
- `syncLinkedNote` decide con `mergeLinkedWire`: `apply` si la nota no tiene nada propio fuera del disco,
  `adopt` si el disco ya tiene lo que muestra, `keep` (huella conocida, o archivo ausente/ilegible) y
  `conflict` si hay debounce pendiente, contenido distinto de `syncedContent` o ya había conflicto. El editor
  aplica el contenido nuevo por `.agents/context/desktop/navigation.md` § "Sync de contenido externo en los
  editores".
- `loadNotes` conserva la copia del store de las vinculadas y re-sincroniza las que main ve distintas. Al
  enfocar la ventana principal, `linked:recheck` re-lee todos y el renderer re-sincroniza las notas con
  cambios sin escribir (eso reintenta la escritura aunque main no viera cambio de estado).

## Estados

`checking` (al arrancar main carga registro y caché de forma síncrona y lee los archivos en segundo plano: la
nota se ve con la caché, en solo lectura), `ok`, `missing` (caché en solo lectura, "Volver a localizar…"; si
reaparece en la misma ruta vuelve a `ok`), `readonly` (sin `W_OK`), `error` (`tooLarge`, `invalidUtf8`,
`binary`, `loneCr`, `unreadable`: solo lectura) y `conflict` (del renderer). El editor (rich y textarea) se
monta en solo lectura en cuanto `status !== 'ok'`.

Watchers: se vigila la carpeta de cada archivo leído y la de un archivo ausente **si la carpeta existe**
(comprobado de forma asíncrona en `rewatch`), para que un archivo que reaparece vuelva a `ok` sin esperar al
foco. Una carpeta que no existe o no responde no se vigila (`fs.watch` sobre una unidad caída podría
bloquear); `recheck` lo reintenta. `rewatch` lleva un **contador de generación**: solo la llamada más reciente
cierra watchers o abre los de carpetas sondeadas, con el registro tal como está al acabar; así una llamada
vieja y lenta nunca cierra lo que abrió una nueva ni recrea el watcher de una carpeta desvinculada.

## Cambios sin escribir y borradores

- **Sucia** = contenido distinto de `syncedContent`, o un conflicto abierto (`isLinkedDirty`). Una edición que
  llega cuando el archivo no se puede escribir (conflicto o `status !== 'ok'`; p. ej. el último guardado con
  debounce que el editor vacía al remontarse en solo lectura) **no se descarta**: queda sucia en el store, la
  cabecera dice "Unsaved changes" (nunca "Up to date") y el icono del sidebar pasa a ámbar.
- **Reintento:** cuando el archivo vuelve a poder escribirse (`syncLinkedNote` o el re-chequeo al enfocar),
  `retryLinkedWrite` escribe en la cola de la nota **con la comprobación de huella normal**; no lo hace
  mientras un editor tenga un guardado pendiente. Si termina cuando la nota ya fue reemplazada en el store,
  aplica igualmente el resultado (hash base, `diskBody`, `syncedContent`, estado): la ventana ignora el
  broadcast de su propia escritura y sin eso la siguiente edición daría un falso conflicto.
- **Borrador** en `userData/linked-notes-cache/<id>.draft.json` (`{body, baseHash}`, `linked:set-draft`;
  `null` lo borra). Main solo lo borra por su cuenta cuando una escritura escribe su mismo contenido
  (`consumeDraft`). Cada `syncLinkedNote` reenvía el borrador si el de main no coincide con el de esta ventana:
  **con dos ventanas sucias en la misma nota, gana el último borrador enviado**. Al arrancar,
  `linkedNoteFromWire` lo restaura como contenido sucio: si su `baseHash` es el hash actual del disco se
  reintenta la escritura; si no, entra en conflicto. El borrador **nunca** se escribe en el archivo por sí
  solo: siempre pasa por `linked:write` con la huella. `mergeLinkedWire` lo ignora (en una ventana que ya
  tiene la nota manda su propio contenido).
- **Volver a localizar** con cambios sin escribir los conserva sobre el hash viejo: contra un archivo distinto
  salen como conflicto; si es el mismo archivo movido con los mismos bytes, se escriben sin conflicto.
- **"Discard my changes"** (con cambios sin escribir y sin conflicto; `discardLinkedChanges`) vuelve al último
  contenido conocido del archivo (`diskBody`). Una escritura rechazada guarda la causa en `linked.error`
  (`tooLarge`, `invalidUtf8`/`binary`/`unreadable` o `writeFailed`). En `tooLarge` el editor queda en solo
  lectura y descartar es la salida. Motivo: no seguir escribiendo contra un límite que la escritura rechazaría
  igualmente.
- **Casos límite asumidos:** (a) con dos ventanas sucias, si una descarta borra el borrador común; si la otra
  está en conflicto y se cierra la app sin tocarla, sus cambios se pierden. (b) Si la ventana se cierra justo
  tras una escritura correcta con conservación de bloques, antes de enviar `null`, el borrador (serialización
  del editor ≠ texto escrito) no se consume y al reiniciar da un falso conflicto, sin pérdida de datos.

## Conflictos

Nunca se sobrescribe en silencio: con `linked.conflict` no se escribe nada (las ediciones siguen en memoria y
en el borrador). Banner con **Recargar** (toma el disco), **Conservar mi versión** (confirm; escribe sobre la
versión del disco que el usuario ha visto: si cambió otra vez, nuevo conflicto; `linkedKeepMineBody` conserva
las líneas en blanco de los bordes del disco en Markdown) y **Comparar…** (`LinkedConflictModal`: diff lado a
lado y un resultado combinado editable, que se escribe tal cual). `resolveLinkedConflict` corre en la cola de
la nota tras vaciar los debounces.

## Imágenes

Solo vinculadas Markdown. Pegadas o arrastradas → `linked:save-asset` las copia a `assets/` junto al `.md`
(nombre único `<slug>-YYYYMMDD-HHMMSS[-n].<ext>`) y se enlazan con ruta **relativa**. Las relativas que ya
tenga el archivo se muestran resueltas sin reescribir el markdown, vía `nflinked://n/<id>/<src codificado en
UN segmento>` (así `../` sobrevive a la normalización de URL). Main (`resolveLinkedAsset`) sirve solo
**archivos de imagen** (por extensión, también la del destino resuelto) relativos a la carpeta del `.md` de
una nota registrada, que **pueden subir de carpeta** (`../img/x.png`, habitual en docs de proyecto). Rechaza
esquemas, unidades, rutas absolutas y UNC, cualquier `:` (flujos alternativos de NTFS) y NUL, comprobado
**antes y después** de decodificar `%xx`. El esquema es `standard` + `secure`, sin `supportFetchAPI` (solo lo
carga `<img>`); la CSP `img-src` incluye `nflinked:`.

## Copiar una vinculada a una nota normal

Duplicar y "Save as template" (`linkedSectionsForCopy`):

- **Markdown:** cada imagen relativa pasa a data URI (las notas normales guardan las imágenes en línea) vía
  `linked:asset-data-uri` → `assetDataUri`: mismas comprobaciones que `nflinked:`, máximo 10 MB por imagen, y
  el `src` pedido tiene que aparecer como imagen en el cuerpo (último leído, caché o borrador). Es **defensa en
  profundidad, no una frontera de seguridad**: un renderer comprometido puede meter antes cualquier `src` en el
  cuerpo. Una frontera real exigiría acotar `../` (p. ej. a la raíz del repo), decisión de producto
  pendiente. El renderer (`inlineLinkedImages`) pide las imágenes de una en una, cada `src` una vez, con tope
  total de 25 MB; pasado el tope o si falla, la ruta se queda. Reconoce `![alt](src)`, con título entre
  comillas y `![alt](<src con espacios>)` (mismo análisis en main, `markdownImageSrcs`); el título se descarta
  porque el parser de NoteFlow lo tomaría como parte del `src`.
- **Texto plano:** la copia es una nota en Modo texto cuyo contenido es **un bloque de código** con el
  lenguaje de la extensión (`plainTextAsCodeBlock` + `codeLanguageOf`), con una valla más larga que cualquier
  racha de backticks del contenido. Decisión: `.agents/decisions/notes-linked-plaintext-copy.md`

## Orden manual: los ids lnk: nunca se sincronizan

`note-order:set` pasa por `splitLinkedOrder`: a `note-order.json` solo van los ids normales, y la lista
completa (mezclada) de cada contexto con alguna vinculada se guarda en el registro local (`order`).
`note-order:get` las recombina (`mergeLinkedOrder`): la lista sincronizada manda en el orden de las normales
(otro equipo puede haberlas reordenado) y cada vinculada va justo detrás de la normal que la precedía
localmente (al principio si no tenía; si esa ya no está, detrás de la anterior presente). Los ids `lnk:` que
una build previa escribiera en el fichero se mueven al orden local en el siguiente `get`
(`adoptLinkedIdsFromSynced`). Desvincular quita el id del orden local.

## Abrir desde el sistema (notas temporales)

El SO puede abrir un archivo con NoteFlow ("Abrir con", doble clic si el usuario la eligió como
predeterminada, `NoteFlow x.md` en una terminal). Registro en el SO: `.md`, `.markdown` y `.txt`
(`.agents/context/release/builder.md` § "Asociaciones de archivo"); NoteFlow nunca se pone como predeterminada
sola. Un `.noteflow` no se vincula: se importa (`.agents/context/notes/import.md` § "Abrir un .noteflow desde
el sistema"). Estas vinculadas **temporales** (`transient`, como la pestaña de vista previa de VS Code) no tienen nada
que ver con las notas temporales de 24 h (`expiresAt`).

### Recepción y vinculación (main)

- Windows/Linux: `process.argv` del primer arranque y `argv` + `workingDirectory` de `second-instance`; macOS:
  `app.on('open-file')`, registrado al cargar el módulo (puede llegar antes de `ready`).
- La extracción es pura y testeada (`electron/openWithArgs.ts`): quita el exe, los switches (también `/x` en
  Windows), en dev/e2e el primer posicional (la ruta de la app; Chromium pone los switches **antes** de los
  posicionales en el argv reenviado), `execPath` y `getAppPath()`; convierte `file://` (el `.desktop` de Linux
  lanza con `%U`), resuelve relativas contra el `cwd` del segundo proceso y se queda con archivos regulares
  existentes, deduplicados, como mucho 50. **Cualquier extensión:** "Abrir con → Elegir otra aplicación"
  permite abrir un `.json` o un `.log`; un binario lo rechaza `link` y sale en el aviso de errores.
- Las rutas se encolan (`queueOpenFiles`) hasta que `linkedNotes.init` ha cargado el registro;
  `processOpenFiles` (en serie) las deduplica (`uniqueOpenPaths`; motivo: el mismo archivo puede llegar dos
  veces —argv + `second-instance`, o un doble clic durante un arranque lento— y la segunda copia encontraría
  su concesión ya consumida → falso `notGranted`), las concede y las vincula con `transient: true`. Uno ya
  vinculado se abre tal cual (una permanente sigue permanente).
- Ids y errores van a la cola `openRequests` y se avisa a la ventana principal (`linked:open-requested`); el
  renderer los **toma** con `linked:take-open-requests` al montar —tras la primera `loadNotes`, para que el
  layout restaurado no los pise— y en cada aviso, así nada se pierde si llegan antes de que exista la ventana.
  **Ningún canal acepta rutas del renderer.** Sin el aviso del primer vínculo. Errores → modal "Some files
  could not be opened".
- **Durante la salida:** un `second-instance` con `isQuitting` relanza tras salir con el argv
  (`absolutizeFileArgs`: el proceso relanzado arranca en nuestro directorio); `open-file` relanza con
  `[execPath, ruta]`. Límites: **una sola vez por salida** (un segundo archivo se pierde) y en **AppImage** el
  relanzamiento no lleva args (el helper `/bin/sh` del updater hace `exec` sin argumentos), así que un archivo
  abierto justo mientras la app se cierra se pierde.

### Dónde se abre

`openNotesFromSystem` + `openInActivePane` (`paneUtils.ts`, testeada): el primero **sustituye la nota del
panel activo** (una temporal que estuviera ahí se descarta), los siguientes se abren al lado hasta 3 paneles;
los demás quedan en la barra lateral, sin abrir. Cierra las vistas a pantalla completa. `second-instance` y
`open-file` llaman a `revealMainWindow`.

### Cuándo se descarta

Lo decide la ventana principal (`transientNotesToDiscard` en `src/lib/linkedNotes.ts`) y main tiene la última
palabra (`canDiscardTransient`). Descartar = `unlink` (registro + caché + borrador); nunca se toca el archivo.
Se descarta cuando se cumplen **todas**:

1. sigue siendo temporal;
2. **ya se mostró** desde que llegó (en un panel, o en una sticky/ventana de sección que main avisa que la
   soltó: `linked:transient-released`). Una que nunca se mostró se queda hasta que se abra y se cierre, o
   hasta el siguiente arranque;
3. **no está en ningún panel** de la ventana principal (abrir la vista de contenido/nota/cerebro no la
   cierra: el panel sigue en el layout);
4. **nada sin guardar**: sin guardado pendiente (`hasPendingEdits` tras `flushPendingEdits`), sin
   `isLinkedDirty` en el renderer y sin borrador en main (cubre el de otra ventana);
5. ninguna sticky ni ventana de sección la muestra (`isNoteOpenInOtherWindow`).

El renderer re-evalúa (diferido con `setTimeout(0)`) en cada cambio de `openPanes` o `notes` y en cada
`transient-released`; `discardTransientNote` va en la cola de la nota y vuelve a comprobar que no se reabrió;
main la desvincula en la cola `serial` (para que una escritura en vuelo deje antes su borrador). Una petición
rechazada no se repite hasta que la nota cambie. Así una temporal con cambios sin escribir **no se descarta**
al cerrarla: sigue en la barra lateral hasta que se resuelva.

**Carrera asumida:** si una sticky o ventana de sección se cierra justo cuando su última escritura falla, su
borrador no llega a main, la ventana principal la ve limpia y la temporal se descarta con esa edición perdida
(misma pérdida que en una permanente, más el desvínculo; el archivo queda intacto).

Al arrancar, `dropTransientRecords` quita del registro (y del orden local) las temporales **sin borrador** y
borra su caché; las que tienen borrador se conservan, todavía temporales.

### Pasa a permanente

Con "Keep in NoteFlow" (`linked:keep`) y, por decisión, con cualquier acción de **organizar**: renombrar el
título-alias, mover a grupo/carpeta, favorito, archivar (`updateMeta` lo quita si cambia alguno) y arrastrarla
en el orden manual (`keepLinkedNote` antes). Motivo: organizarla demuestra que el usuario la quiere conservar.
**No** la hacen permanente: editar, cambiar de modo, "Ocultar de la IA", abrirla en sticky/ventana/al lado,
duplicarla, relocalizarla ni "Mostrar en la carpeta".

Mientras es temporal: sin sitio en el orden manual (`splitNoteOrder` descarta su id) y **no se indexa** para
la IA (`aiNote` devuelve `null`; al descartarla no se llama a `onRemoved` porque nunca entró); al hacerse
permanente se indexa. Las tools del agente sí la ven: es la nota que el usuario tiene abierta. En la UI: título
en cursiva + etiqueta "temporary" y botón "Keep in NoteFlow" en la cabecera y en la barra compacta de la
sticky.

## Limitaciones conocidas

- **EOL mezclados** se normalizan al dominante en la primera edición.
- **CR sueltos** (`\r` sin `\n`): un textarea los devuelve como `\n` en su `value` (comprobado, también
  controlado por React), así que la primera edición en Modo texto los reescribiría todos. En **texto plano** el
  archivo se abre en solo lectura (`hasLoneCr` → `error` `loneCr`; `writeBody` también lo rechaza). En
  **Markdown** se acepta: la primera edición en Modo texto los convierte al EOL del archivo.
- El **hard link** de un archivo se rompe con el rename atómico (inodo nuevo).
- Un `---` inicial seguido de un bloque YAML-like se trata como frontmatter (oculto, preservado).
- Sin resaltado de sintaxis en texto plano; los binarios no se vinculan.
- Duplicar texto plano con sus propias vallas de código: el parser de NoteFlow solo entiende vallas de
  exactamente tres backticks, así que esa copia en Modo markdown se ve imperfecta (en Modo texto y en GitHub
  es correcta).
- Al copiar una vinculada, las imágenes **por referencia** (`![alt][ref]`) y las de título entre paréntesis
  no se convierten (se quedan con su ruta). En el editor de la vinculada una imagen con título no se muestra,
  aunque se conserva tal cual en el archivo.
- La AppImage no registra asociaciones de archivo por sí misma (solo si una herramienta de integración instala
  su `.desktop`).
