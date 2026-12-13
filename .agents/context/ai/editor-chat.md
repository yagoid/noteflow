# Chat en el editor

- [Piezas](#piezas)
- [Lengüeta y sidebar](#lengüeta-y-sidebar)
- [Conversación compartida con el cerebro](#conversación-compartida-con-el-cerebro)
- [Contexto (barra sobre el composer)](#contexto-barra-sobre-el-composer)
- [Backend del contexto](#backend-del-contexto)
- [Dibujos y la IA](#dibujos-y-la-ia)
- [Imágenes en `update_section`](#imágenes-en-update_section)
- [Deshacer por edición](#deshacer-por-edición)
- [Ventana despegada](#ventana-despegada)

## Piezas

El mismo chat del cerebro, accesible desde el editor. Renderer en `src/components/AiPanel/`
(`AiChatButton.tsx`, `AiChatSidebar.tsx`, `ChatContextBar.tsx`, `AiChatWindowApp.tsx`,
`useChatEditorTarget.ts`) y `src/lib/chatContext.ts`; main en `electron/ai/chatContext.ts` y
`electron/ai/chatUndo.ts` (puros, con tests en `tests/electron/`). Aspecto en la skill:
`.agents/skills/noteflow-features/references/brain-ai.md`.

## Lengüeta y sidebar

### Lengüeta

- `AiChatButton` pinta un ancla (`aiChatAnchor.ts`, mismo patrón que `sidebarAnchor.ts`) que el call
  site estira a **toda la cabecera** de la nota (o de la nota cifrada bloqueada), y dentro una
  lengüeta pegada a la derecha, centrada en la fila del título. El centrado depende del `pt-3` de esa
  fila y de su línea, `--title-line`, que el ancla lee en su `padding-top` (`AiPanel/aiChatTab.css`,
  solo tokens de tema). La pone el bloque del título (`.note-title-block` en `src/index.css`): el título
  mide lo que un H1 al tamaño de letra del editor y su línea nunca baja de 28 px, la de los botones de la
  barra de agentes. La nota cifrada bloqueada no la pone: su título es fijo y vale el defecto, 28 px.
- **No se va con el scroll.** En Modo markdown el título va dentro del scroller del editor
  (`.agents/context/editor/editing.md` § "Editor: cabecera de la nota (título que se va con el scroll)"),
  así que la lengüeta no está en el bloque del título sino encima de la esquina superior derecha del
  panel, con el alto del bloque (`onHeaderHeight` del `Editor`) y su propio `--editor-font-size`
  (`.note-head-tab`). Motivo: si se fuera con el título, el ancla saldría de pantalla y el sidebar, que
  solo se muestra con el ancla visible, desaparecería al bajar. El scrollbar de ese editor empieza bajo la
  lengüeta (`.note-ai-tab`). En Modo texto la cabecera es fija y la lengüeta sigue dentro del bloque.
- Solo se pinta en el panel único o en el **más a la derecha** del split (prop `aiChatButton` de
  `NoteEditor`). Las filas de título y fecha reservan su hueco (`pr-3` en Modo texto, `pr-2` sobre el
  scroller, que ya está 4 px hacia dentro; `pr-7` en la nota cifrada).
- Pulsarla es la **única** forma de plegar el sidebar. Estados: abierto, respondiendo con el sidebar
  plegado (filete que late, sin animación con `prefers-reduced-motion`) y despegado (enfoca la ventana
  con `ai:chat-window-focus`).

### Sidebar

- Es un `aside` absoluto **hermano de `<main>`** en la fila de contenido de `App`, como el sidebar
  flotante de notas: así sus drops no llegan al «soltar nota → split».
- Cuelga bajo el ancla, que ocupa el bloque del título en reposo: nunca tapa la lengüeta, el título ni la
  barra de agentes; con el título ya ido, queda a la misma altura. Se re-mide con rAF en `ResizeObserver`, al montar o desmontar el ancla, en `resize` y con
  un intervalo de 500 ms mientras está visible, porque la fila del título se mueve sin resize (banner
  de sección borrada, scroll horizontal del split).
- Ancho arrastrable persistido en `localStorage['noteflow-ai-chat-width']`.
- Entra y sale deslizándose con `transform` (mismos valores que el sidebar de notas en
  `SidebarShell`), no con `width`, para no re-maquetar la conversación en cada fotograma. `closing` lo
  mantiene montado durante la salida y `entered` cambia un fotograma después de montar; reabrir a
  mitad invierte el deslizamiento sin desmontar.
- Plegado en cada arranque (`aiChatStore.sidebarOpen` no se persiste). Solo en la vista de editor y con
  el ancla en pantalla; ocultarlo o cambiar de nota no toca la conversación, que vive en el store.

## Conversación compartida con el cerebro

- Mismo `aiChatStore` y mismo `ChatView`, envuelto en `EditorChatView` (compartido con la ventana
  despegada: es la única fuente de lo que distingue al chat del editor del del cerebro).
- El chat del editor (sidebar y ventana) **no muestra chips de sugerencias**; el marcador del LLM se
  quita igual con `splitSuggestions`. Solo el cerebro los muestra, por eso siguen vivos
  `buildStarterSuggestions`, `aiChatStore.suggestions` y su paso por el handoff.
- El cerebro no tiene barra de contexto ni manda `context`, y es el único que consume `pendingPrompt`.
- Sin IA configurada: tarjeta con botón a Ajustes → IA (evento `noteflow:open-ai-settings`, lo atiende
  `TitleBar`).

## Contexto (barra sobre el composer)

- `context = {allNotes, items}`, con items de sección o de nota entera. Los botones añaden o quitan
  lo que muestra el panel activo ahora (`editorTarget`); «Todas las notas» es un toggle. Notas
  cifradas y secciones `aiHidden` no se pueden añadir; una nota entera manda solo sus secciones
  visibles.
- **El default de un chat nuevo es la sección abierta, y la sigue:** mientras el chat no tenga
  mensajes y el usuario no haya tocado la barra (`contextPinned` false), cada cambio de `editorTarget`
  re-siembra el default (`contextAfterTargetChange`). Motivo: la nota restaurada al arrancar no debe
  dejar un chip viejo. Tocar la barra o enviar el primer mensaje lo congela; `newChat`, `openSession`
  y borrar la sesión activa vuelven al default.
- `editorTarget` lo calcula la ventana principal (`useSyncChatEditorTarget`) y lo reenvía a main en
  cada cambio (`ai:chat-window-editor-target`) para la ventana despegada.

## Backend del contexto

`buildChatContext(query, context)` en `electron/main.ts`. Sin `context` (el cerebro) es el RAG de
siempre. Con `context`:

- El perfil siempre; los items se leen de disco (`chatContext.buildContextBlocks`: sin cifradas ni
  `aiHidden`, sin base64, máx. ~12k caracteres por item y ~40k en total con marca de truncado, cada
  bloque con `note_id`/`section_id`).
- Una línea con la nota y sección abiertas (`describeOpenNote`) para que «esta nota» funcione aunque
  no esté en contexto; nunca nombra una sección oculta ni lee una cifrada.
- El RAG **solo si `allNotes`**, saltando lo ya compartido.
- El system prompt (`chatContextGuide`) explica el alcance, que puede editar con esos ids sin
  buscarlos, que `update_section` reemplaza la sección entera y que no reescriba una sección
  truncada. Las tools siguen libres. `sanitizeContextRequest` valida el payload (máx. 30 items).

### Flush antes de leer

Al empezar cada `ai:chat` (y cada deshacer) main pide a la ventana principal que escriba sus guardados
con debounce (`ai:flush-edits` → `settleNoteWrites()` → `ai:flush-edits-done`, máx. 1,5 s), para que
el modelo lea la versión actual. Las ediciones de la IA vuelven al editor por el broadcast
`notes-updated` sin senderId y se aplican o fusionan sin pisar lo tecleado
(`.agents/context/desktop/navigation.md` § "Sync de contenido externo en los editores").

## Dibujos y la IA

Formato del bloque en `.agents/context/editor/drawing.md`. Código en `electron/drawingText.ts`, espejo
de `src/lib/drawing/drawingCollapse.ts` (paridad en `tests/lib/drawingCollapse.test.ts`; tests de IA
en `tests/electron/drawingAi.test.ts`).

### Lectura: el marcador

- Ni el modelo ni los embeddings ven nunca el JSON de una escena: `collapseDrawings(texto, 'marker')`
  sustituye cada bloque `excalidraw` por una línea numerada `[drawing #n: etiqueta · etiqueta ; A → B]`
  en `stripNoise` (índice), en `chatContext.stripBase64` (contexto del chat), en el `stripBase64` de
  `tools.ts` (`get_note`, `search_notes`) y en el de `electron/main.ts`.
- Se colapsa **antes** de quitar el base64, para que una imagen guardada dentro de una escena se vaya
  con ella. Los bloques Mermaid se ven tal cual.
- Los números saltan los que el usuario ya usa como texto con forma de marcador (`sceneNumbering`):
  así un texto del usuario nunca se toma por un dibujo y `restore(original, collapse(original))` es
  siempre `original` (test de propiedad).

### Escritura: restaurar los dibujos

- `restoreStrippedImages` devuelve a cada marcador del contenido nuevo el bloque que el colapso numeró
  así en el original: **por número**, no por posición, sea cual sea el resumen que deje el modelo y
  esté donde esté en la línea (el dibujo vuelve como bloque propio en ese punto; dentro de una fila de
  tabla o de un tablero kanban va justo después, para no partirlos). Tolera mayúsculas, espacios y
  corchetes escapados, y al sacar el marcador no deja restos en la línea.
- **Un dibujo nunca se pierde al reescribir:** si el modelo omite su marcador (o solo lo escribe
  dentro de un fence) se conserva al final de la sección, cerrando antes un fence abierto. El modelo
  no puede recrearlo; borrarlo es cosa del usuario.
- Solo se tocan marcadores de dibujos que la sección original tiene: un número sin dibujo es texto del
  usuario y se queda; uno repetido se descarta; en una sección sin dibujos no se toca nada.

### Crear dibujos: `DRAWING_HOWTO`

El modelo crea dibujos con un fence `mermaid` tras el marcador (instrucciones en `DRAWING_HOWTO` de
`tools.ts`, en las descripciones de `add_section` y `update_section` y en la guía de contexto); no
puede modificar un dibujo hecho a mano. `DRAWING_COLORS` pide color con significado, paleta clara y
texto oscuro (la vista previa oscura invierte). Solo se le enseña lo que sobrevive a
`mermaid-to-excalidraw` 2.2.2, comprobado convirtiendo cada caso:

- flowchart, state y ER → `classDef` + `class A,B x` (en flowchart sin espacio tras la coma);
  class → `style A …` (sin genérico en el nombre); sequence → `box rgb(…)` (con hex se ignora y un
  `classDef` rompe el dibujo).
- Se pierden `linkStyle` y los temas `%%{init}%%`; `style` sobre un subgraph pinta su etiqueta con el
  color del borde.
- Al subir la versión del paquete, volver a comprobarlo.

## Imágenes en `update_section`

El modelo solo ve `[image]`; `restoreStrippedImages` (`tools.ts`) devuelve los data URIs a los
`![alt]([image])` del contenido nuevo **por posición** (n-ésimo hueco ← n-ésima imagen del original).
Trampa: si el modelo reordena o quita imágenes, puede caer la imagen equivocada en un hueco. Los
huecos que sobran se eliminan en vez de guardarse como imagen rota. Las imágenes se emparejan solo
contra las imágenes markdown del texto ya colapsado: el `dataURL` de un bloque de dibujo inválido no
ocupa el hueco de la siguiente. `get_note` marca el truncado a 6000 caracteres por sección.

## Deshacer por edición

Tools deshacibles: `chatUndo.UNDOABLE_TOOLS` (`create_note`, `update_note`, `add_section`,
`update_section`, `rename_section`).

- **No** las de grupo o carpeta ni `delete_note`/`delete_section`: ya piden confirmación, y restaurar
  lo borrado chocaría con el borrado remoto que dejaron en el journal de sync (`scheduleDeleteDir` /
  `scheduleDelete`): un borrado pendiente o en vuelo podría volver a borrar en remoto, y luego en
  local vía pull, lo restaurado.
- Main guarda **en memoria** (sesión de app, máx. 200, por `toolCallId`) la nota antes y después de la
  tool y marca `undoable: true` en `ai:chat-tool-result`. Si la nota no se puede releer justo tras la
  tool no se guarda snapshot (sin base no hay merge). Tras reiniciar, `ai:chats-load` quita el botón.
- **Deshacer a 3 vías** (base = después, theirs = disco actual, target = antes): solo se revierte lo
  que cambió esa tool; lo demás queda como está en disco. Por secciones (por id) y por campos de nota
  (`group`+`folder` como una unidad). Los `tags` no se fusionan: se recalculan del contenido fusionado
  (`extractTags` de `llm/tools.ts`, espejo del de `noteUtils.ts`); en una nota cifrada se conservan.
- `ai:chat-undo(toolCallId, force?)` primero comprueba `undoBlock`: **nunca** (ni con `force`) si
  tendría que re-crear la carpeta de la nota o el fichero de una sección que la tool cambió o quitó y
  ya no está en disco (mismo motivo del borrado remoto pendiente), ni si la nota se cifró o descifró
  después (`encryption`: restauraría una copia descifrada sobre la cifrada).
- Después, `hasUndoConflict` devuelve `modified` (la UI pide confirmación y reintenta con `force`)
  solo si algo que cambió la tool se cambió otra vez después; ediciones ajenas no cuentan. Si la tool
  creó la nota, deshacer la borra (`applyNoteDelete`) y cualquier cambio posterior es conflicto.

## Ventana despegada

- «Open in a separate window» (deshabilitado con streaming o confirmación pendiente) serializa un
  `ChatHandoff` → `ai:chat-window-open` → main crea `createChatWindow()` (rama `chat` de `App.tsx`,
  rol de store `'section'`; bounds en `settings.json → aiChatWindow.bounds`, descartando la posición
  si ya no cae en ninguna pantalla) → la ventana pide el estado con `ai:chat-window-get-state`.
- Mientras está despegada (`aiChatStore.detached`), el sidebar se pliega, la lengüeta enfoca la
  ventana y la pestaña de chat del cerebro ofrece «Traer aquí». **Un solo renderer escribe
  `ai-chats.json`.**
- **Vuelta:** cualquier cierre pasa por `close` en main → `ai:chat-window-request-close` → la ventana
  cancela el streaming y manda su estado (`ai:chat-window-return`) → main lo reenvía a la principal
  (`ai:chat-window-returned`) y destruye la ventana; si no contesta en 2,5 s se cierra con `null`.
- **Handoff nulo o viejo:** la copia congelada al despegar no tiene los turnos hechos en la ventana,
  que ya están en `ai-chats.json`; importada tal cual, el siguiente `persist()` los pisaría.
  `lib/chatHandoff.reconcileHandoff` (test en `tests/lib/chatHandoff.test.ts`) hace ganar a la sesión
  guardada cuando su `updatedAt` es posterior a `takenAt`, o siempre si la copia no tiene `takenAt`.
- Abrir una nota o los ajustes desde la ventana va por `ai:chat-window-command` (main enfoca la
  principal). «Ask AI» de la paleta con el chat despegado va por `ai:chat-window-ask` → `askInNewChat`
  (chat nuevo con «Todas las notas»). Si la principal se destruye, la de chat también; tras recargar
  la principal, `ai:chat-window-is-open` restaura `detached`.
