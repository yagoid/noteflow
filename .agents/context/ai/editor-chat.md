# Chat en el editor

## Chat en el editor (sidebar flotante + ventana despegada)
El mismo chat del cerebro, accesible desde el editor. Piezas: `AiPanel/AiChatButton.tsx` (botón),
`AiPanel/AiChatSidebar.tsx` (panel), `AiPanel/ChatContextBar.tsx` + `lib/chatContext.ts` (contexto,
tests en `tests/lib/chatContext.test.ts`), `AiPanel/AiChatWindowApp.tsx` (ventana), `AiPanel/ChatMoreMenu.tsx`
(menú ⋯ de la ventana despegada; el sidebar ya no lo usa), `AiPanel/useChatEditorTarget.ts`; en main
`electron/ai/chatContext.ts` y `electron/ai/chatUndo.ts` (puros, tests en
`tests/electron/chatContext.test.ts` / `chatUndo.test.ts`).
- **Botón = lengüeta** (variante «A · Pestaña» del prototipo del 2026-12-09, **ajustada por el usuario ese
  mismo día** tras probarla: la lengüeta sube a la fila del título y el panel vuelve a colgar bajo la
  cabecera; aspecto en la skill `.agents/skills/noteflow-features/references/brain-ai.md` § Chat en el editor, estilos en
  `AiPanel/aiChatTab.css`, solo tokens de tema). `AiChatButton` pinta un **wrapper ancla**
  (`.ai-chat-anchor`, `data-ai-chat-anchor` + `aiChatAnchorRef`, `pointer-events: none`) que el call site
  estira a **toda la cabecera** (`className="absolute right-0 top-0 bottom-0"`): la banda título + fecha
  entre la fila de pestañas y la toolbar de formato, o la cabecera de la nota cifrada bloqueada hasta su
  `border-b`. Dentro, pegada a la derecha, la lengüeta `.ai-chat-tab` (14 × 32 px; +8 px en
  `:hover`/`:focus-visible`, creciendo hacia la izquierda; `::before` invisible amplía la zona de clic sin
  ensanchar lo visible) va **centrada en la fila del título**, a la altura de la barra de cola de agentes
  (botones de 28 px): las dos cabeceras tienen `pt-3` y una línea de 28 px en esa fila, así que el
  `padding-top: 10px` del ancla la centra en 26 px (si cambian ese padding o esa línea, hay que tocarlo).
  Solo en el panel único o el **más a la derecha** del split (prop `aiChatButton` de `NoteEditor`).
  Reserva: el wrapper `relative` de las filas título + fecha lleva `pr-3` (+ el `px-4` de las filas =
  28 px: 14 px libres junto a la lengüeta en reposo, 6 px con hover; la barra de agentes queda fuera); en
  la nota cifrada la cabecera lleva `pr-7` (mismos 28 px). Estados: `--open` (panel abierto y no
  despegado: 20 px, fondo `bg-1` = el del panel, estrella **rellena** en acento, `aria-pressed`, label
  `sidebar.close`; pulsarla pliega — es la **única** forma de plegarlo), `--replying`
  (`streaming && !sidebarOpen && !detached`: filete `accent` de 2 px que late 1,4 s, estrella en acento,
  label `sidebar.openReplying`; sin animación con `prefers-reduced-motion`) y `--detached` (20 px,
  `ArrowUpRight` 11 px, `aria-pressed`; enfoca la ventana con `ai:chat-window-focus`). La lengüeta está
  siempre visible en la cabecera. Es el **ancla** de posición (`aiChatAnchor.ts`, mismo patrón que
  `sidebarAnchor.ts`).
- **Sidebar:** `aside` absoluto en la fila de contenido de `App`, **hermano de `<main>`** (como el sidebar
  flotante de notas: sus drops no llegan al "soltar nota → split"), `z-30`, estilo TOC (`bg-surface-1`,
  borde, `rounded-xl`, sombra). Cuelga 6 px por debajo del ancla (= del borde inferior de la cabecera,
  porque el ancla la ocupa entera: nunca tapa la lengüeta, el título ni la barra de agentes) con el borde
  derecho a `max(EDGE, distancia al borde derecho del ancla)` — con el ancla pegada al borde, `EDGE` =
  12 px; bottom 12 px. Re-mide con rAF en `ResizeObserver` de la fila, montaje/
  desmontaje del ancla, `resize` y un intervalo de 500 ms mientras está visible (la fila del título se
  mueve sin resize: banner de "sección borrada", scroll horizontal del split). Ancho 300–640 px
  arrastrando el borde izquierdo, persistido en `localStorage` (`noteflow-ai-chat-width`). **Animación**
  de plegar/desplegar: entra y sale deslizándose por el borde derecho (`transform: translateX`, 220 ms
  `ease`, los mismos valores que el dock/undock del sidebar de notas en `SidebarShell`; transform y no
  width para no re-maquetar la conversación en cada frame; `none` al estar dentro, por los `fixed`
  descendientes). `closing` lo mantiene montado durante la salida y `entered` cambia un frame pintado
  después de montar; ambos se resetean en render al cambiar `shown`, así que reabrir a mitad invierte el
  deslizamiento sin desmontar. Durante la salida la posición queda congelada (el bucle de medida solo
  corre con `shown` y mide el ancla, que no se transforma). Como el sidebar de notas, no trata aparte
  `prefers-reduced-motion`. **Plegado en
  cada arranque** (`aiChatStore.sidebarOpen`, no se persiste). Solo se pinta en la vista de editor (no
  cerebro/overviews) y si el ancla está en pantalla; la conversación vive en el store, así que ocultarlo
  o cambiar de nota no la toca (mensajes, borrador, streaming).
- **Conversación compartida con el cerebro:** mismo `aiChatStore` (historial, hilo activo) y mismo
  `ChatView`, envuelto en `EditorChatView` (compartido con la ventana despegada: es la única fuente de
  lo que distingue al chat del editor del del cerebro) en variante `compact` con `renderHeader` (cabecera propia: sin texto de título — `sidebar.title` queda solo como aria-label y título de la ventana aparte —,
  selector de modelo y tres botones de icono a la vista — Historial (activo mientras el overlay está
  abierto, `historyOpen`), Nuevo chat y Abrir en ventana aparte), `contextBar`, `withContext` y
  `showSuggestions={false}`: el chat del editor (sidebar **y** ventana despegada) **no muestra los chips de
  sugerencias** (ni los starters del chat vacío ni los de seguimiento; el marcador del LLM se sigue
  quitando del texto con `splitSuggestions`). Solo el cerebro los muestra: por eso siguen vivos
  `buildStarterSuggestions`, `aiChatStore.suggestions` y su paso por el handoff (la conversación vuelve a
  la principal y el cerebro puede enseñar los de seguimiento). El cerebro sigue igual: sin
  barra de contexto ni `context` en el payload, y es el único que consume `pendingPrompt` ("Ask AI" de la
  paleta; `autoSendPendingPrompt`). Sin IA configurada: tarjeta con botón a **Ajustes → IA** (evento
  `noteflow:open-ai-settings`, lo atiende `TitleBar`).
- **Contexto (barra sobre el composer):** conjunto acumulable `context = {allNotes, items}` con items
  `{kind:'section', noteId, sectionId} | {kind:'note', noteId}`. Botones "Sección: X" / "Nota: Y" (lo que
  muestra el panel activo **ahora**, `editorTarget`) añaden/quitan su item (activos si ya está); "Todas
  las notas" es un toggle. Lo añadido de otras notas queda como chip con ✕. Notas cifradas y secciones
  `aiHidden` no se pueden añadir (botón deshabilitado con tooltip); una nota entera manda solo sus
  secciones visibles. **Default de un chat nuevo = la sección abierta, y la SIGUE**: mientras el chat no
  tenga mensajes y el usuario no haya tocado la barra (`contextPinned` false), cada cambio de
  `editorTarget` re-siembra el default (`contextAfterTargetChange`) — así la nota restaurada al arrancar
  no deja un chip viejo si luego se abre otra sección. Añadir/quitar/toggle o enviar el primer mensaje lo
  **congela** (`contextPinned` true) y rige la lógica acumulable; `newChat`/`openSession`/borrar la
  sesión activa vuelven al default sin congelar. El estado vacío del chat compacto usa su propio texto
  (`chat.emptyHintCompact`; el del cerebro habla de iluminar notas). `editorTarget` lo calcula
  la ventana principal (`useSyncChatEditorTarget`: suscripción al `notesStore`, panel activo +
  `getActiveSectionTarget`) y lo reenvía a main en cada cambio (`ai:chat-window-editor-target`).
- **Backend (`ai:chat` con `context`):** `buildChatContext(query, context)`. **Sin `context`** (cerebro) =
  RAG de siempre. **Con `context`:** perfil siempre; los items se leen de disco (`readDiskNote` +
  `chatContext.buildContextBlocks`: sin cifradas ni `aiHidden`, `stripBase64`, cap ~12k chars por item y
  ~40k en total con marca de truncado, cada bloque con `note_id`/`section_id`); una línea con la
  nota/sección abierta (`describeOpenNote`; nunca nombra una sección oculta ni lee una cifrada) para que
  "esta nota" funcione aunque no esté en contexto; y **el RAG (`aiIndex.search` + vecinos) SOLO si
  `allNotes`** (saltando lo ya compartido). El system prompt (`chatContextGuide`) explica el alcance, que
  puede editar con las tools usando esos ids sin buscarlos, que `update_section` reemplaza la sección
  entera y que no reescriba una sección truncada. Las **tools siguen libres**. `sanitizeContextRequest`
  valida el payload (máx. 30 items).
- **Flush antes de leer:** al empezar cada `ai:chat` (y cada undo) main pide a la ventana principal que
  escriba sus guardados con debounce (`ai:flush-edits` → `settleNoteWrites()` → `ai:flush-edits-done`,
  máx. 1,5 s), así el modelo lee la versión actual. Las ediciones de la IA llegan al editor por el
  broadcast `notes-updated` sin senderId → `syncNote` → sync de contenido externo (aplica o fusiona sin
  pisar lo tecleado; ver `patterns.md`).
- **Dibujos y la IA** (`electron/drawingText.ts`, espejo de `src/lib/drawing/drawingCollapse.ts`; formato en
  `.agents/context/editor/drawing.md` § «Bloque de dibujo»). Ni el modelo ni los embeddings ven nunca el JSON de una escena:
  `collapseDrawings(texto, 'marker')` sustituye cada bloque `excalidraw` por una línea numerada
  `[drawing #n: etiqueta · etiqueta ; A → B]` en `stripNoise` (índice semántico, `aiWorker.ts`), en
  `chatContext.stripBase64` (contexto del chat), en el `stripBase64` de `tools.ts` (`get_note`,
  `search_notes`) y en el de `main.ts`. Se colapsa ANTES de quitar el base64, para que una imagen guardada
  dentro de una escena se vaya con ella. Los bloques **Mermaid** se ven tal cual (son texto, pequeño y
  editable). **Escritura:** `restoreStrippedImages` devuelve a cada línea `[drawing #n…]` del contenido
  nuevo el bloque que el colapso numeró así en el original — **por número**, no por posición, y sea cual sea el resumen que
  deje el modelo, y **esté donde esté en la línea** (un ítem de lista, una cita, en mitad de una frase: el
  dibujo vuelve como bloque propio en ese punto; dentro de una **fila de tabla o de un tablero kanban** se
  coloca justo DESPUÉS de la tabla / tablero para no partirlos) —. El marcador se reconoce con
  mayúsculas, espacios de más o de menos y corchetes escapados (`[Drawing #1]`, `[drawing#2]`,
  `\[drawing #1\]`), y al sacarlo de una línea no quedan restos (ni `##` ni viñetas huérfanas; solo se
  ajusta el hueco del propio marcador; el resto de la línea conserva sus espacios y su sangría). **Los
  números saltan los que el usuario ya usa:** si la sección contiene un texto con forma de marcador
  («see [Drawing #1] of the spec»), ese número no se asigna a ninguna escena (`sceneNumbering`: 1, 2, 3…
  saltando los ocupados; colapso y restauración numeran desde la misma sección). Así un texto del usuario
  nunca se toma por un dibujo y `restore(original, collapse(original))` es siempre `original` (test de
  propiedad). Un dibujo de escena **nunca se pierde** al reescribir:
  si el modelo omite su marcador (o solo lo escribe dentro de un fence) se **conserva al final de la
  sección** (cerrando antes un fence que el modelo dejara abierto, para que no quede dentro del código) — el modelo no puede recrearlo; borrarlo es cosa del usuario. Solo se tocan marcadores de
  dibujos que la sección original tiene de verdad: un número sin dibujo es texto del usuario y se queda;
  uno repetido se descarta; en una sección sin dibujos no se toca nada. Las imágenes (que sí se pierden
  si el modelo las omite) se emparejan solo contra las imágenes markdown `![alt](data:…)` del texto ya
  colapsado: el `dataURL` de un bloque de dibujo inválido no ocupa el hueco de la siguiente imagen. `aiHidden` y notas cifradas, sin cambios. El modelo
  sabe crear dibujos por `DRAWING_HOWTO` (`tools.ts`): va en la descripción de `add_section`, en la de
  `update_section` (conservar los marcadores) y en la guía de contexto del chat — marcador + fence
  `mermaid` + cierre, en líneas propias y sin indentar; flowchart / sequence / class / ER / state quedan
  editables; no puede modificar un dibujo hecho a mano. **Color** (`DRAWING_COLORS`, dentro de
  `DRAWING_HOWTO`): se le pide siempre, con significado y paleta clara + texto oscuro (la vista previa
  oscura invierte, así que se lee en ambos temas). Solo se le enseña lo que sobrevive a
  `mermaid-to-excalidraw` 2.2.2 (comprobado convirtiendo cada caso): flowchart / state / ER → `classDef` +
  `class A,B x`; class → `style A …` (un `classDef` antes de `cssClass` se ignora); sequence → `box rgb(…)`
  (con hex se ignora; un `classDef` no parsea y rompe el dibujo). Tampoco parsean `class A, B x` con espacio en un
  flowchart (en state y ER sí) ni `style List~T~ …` (va el nombre sin genérico). Se pierden `linkStyle` y los temas
  `%%{init}%%`, y `style` sobre un subgraph pinta su etiqueta con el color del borde. Al subir la versión
  del paquete, volver a comprobarlo. Tests: `tests/electron/drawingAi.test.ts` y la
  paridad en `tests/lib/drawingCollapse.test.ts`.
- **Imágenes en `update_section`:** el modelo solo ve `[image]`; `restoreStrippedImages` (en `tools.ts`)
  devuelve los data URIs originales a los `![alt]([image])` del contenido nuevo **emparejando por
  posición** (n-ésimo placeholder ← n-ésima imagen del original): si el modelo reordena o quita imágenes,
  puede caer la imagen equivocada en un hueco. Los placeholders que sobran (más que imágenes había) se
  **eliminan** en vez de guardarse como imagen rota. `get_note` marca ahora el truncado a 6000 chars por
  sección.
- **Deshacer por edición:** tools en `chatUndo.UNDOABLE_TOOLS` (`create_note`, `update_note`,
  `add_section`, `update_section`, `rename_section`). **No** las de grupo/carpeta ni **`delete_note` /
  `delete_section`**: ya piden confirmación, y restaurar lo borrado chocaría con el borrado remoto que
  dejaron en el journal de sync (`scheduleDeleteDir` / `scheduleDelete`): un borrado pendiente
  (`retrySyncJournal`) o en vuelo (`deleteRemoteDirNow`) podría volver a borrar en remoto —y luego en
  local vía pull— lo restaurado. Main guarda **en memoria** (sesión de app, máx. 200, por `toolCallId`) la nota antes y después de
  la tool (si algo cambió) y añade `undoable: true` al `ai:chat-tool-result`; la fila de actividad
  (`ToolActivityRow`, también en el cerebro) muestra "Deshacer" (deshabilitado mientras hay streaming).
  **Undo a 3 vías** (base = `after`, theirs = disco actual, target = `before`): solo se revierte **lo
  que cambió esa tool**; todo lo demás se queda como está ahora en disco (ediciones del usuario en
  otras secciones, secciones que añadió o borró después, título…). Por partes: cada sección por id
  (cambiada por la tool → vuelve la versión `before`; añadida por la tool → se quita; sin tocar → la
  actual), y cada campo de nota (`title`, `archived`, `favorited`, `group`+`folder` como una
  unidad, `expiresAt`) solo si la tool lo cambió. Los **`tags` no se fusionan**: son derivados (el
  renderer los recalcula del contenido en cada escritura y las tools no los tocan), así que se
  **recalculan del contenido fusionado** (`extractTags` de `llm/tools.ts`, espejo del de
  `noteUtils.ts`); en una nota cifrada se conservan los actuales. El orden de secciones es el actual.
  El `dir` está congelado desde la creación, así que mover de grupo/carpeta no mueve ficheros. Si la
  nota no se puede releer justo tras la tool (`after` nulo) **no se guarda snapshot** (sin base no hay
  merge).
  `ai:chat-undo(toolCallId, force?)`: primero `undoBlock` — **nunca** (ni con `force`) si tendría que
  re-crear la carpeta de la nota o el fichero de una sección **que la tool cambió o quitó** y ya no
  está en disco (`conflict`: se borró después y puede quedar un borrado remoto pendiente para esa
  clave, mismo motivo que arriba; una sección que la tool quitó también se bloquea, por conservador:
  su borrado remoto lo encoló la propia escritura de la tool — las tools deshacibles no quitan
  secciones, en la práctica no ocurre). Borrar después una sección que la tool **no** tocó no bloquea:
  sigue borrada. Tampoco corre si la nota se cifró/descifró después de la edición (`encryption`:
  restaurar escribiría p. ej. una copia descifrada sobre la nota cifrada); la UI lo explica y quita el
  botón. Con la nota cifrada en before/after/actual (la tool solo puede cambiar campos de nota, p. ej.
  `update_note` → grupo) se revierten esos campos y se conserva el `encryption` actual (ciphertext
  incluido). Después, `hasUndoConflict`: devuelve `modified` (la UI pide confirmación y reintenta con
  `force`) **solo** si algo que cambió la tool se cambió otra vez después (por el usuario o por otra
  tool posterior); ediciones ajenas no cuentan. Con `force`, las partes en conflicto vuelven a
  `before` y el resto de ediciones del usuario sobreviven igual. `planUndo` escribe el resultado de
  `mergeUndo` (note.md con `updated` nuevo + solo las secciones que difieren del disco; `deleteFiles`
  solo las que el merge quita) con `applyNoteWrite` durable, `noop` si no queda nada que revertir, o
  borra la nota con `applyNoteDelete` si la creó la tool (ahí cualquier cambio posterior es conflicto y
  la confirmación avisa de que se borrará la nota entera). La fila pasa a "Deshecho"
  (`ChatToolActivity.undo: 'done'`, se persiste). `ai:chats-load` quita el `undo: 'available'` de las
  filas cuyo snapshot ya no existe (tras reiniciar) → sin botón.
- **Ventana despegada ("se muda"):** botón "Open in a separate window" de la cabecera del sidebar
  (deshabilitado con streaming o confirmación pendiente, con tooltip `sidebar.detachBusy`) → `aiChatStore.detachChat()` serializa `ChatHandoff` (messages,
  activeSessionId, draft, context, contextPinned, suggestions, pendingAttachments, `takenAt`) → `ai:chat-window-open`
  → main crea `createChatWindow()` (frameless, opaca como la de sección, `#ai-chat` → rama `chat` de
  `App.tsx`, rol de store `'section'`; bounds en `settings.json → aiChatWindow.bounds`, descartando la
  posición si ya no cae en ninguna pantalla) → la ventana pide el estado (`ai:chat-window-get-state`, que
  incluye el último `editorTarget`). Barra de título propia: zona de arrastre, ⋯ (Volver a la ventana
  principal / Nuevo chat / Historial), chincheta (`setAlwaysOnTop`, desactivada al abrir) y cerrar.
  Mientras está despegada (`aiChatStore.detached` en la principal): el sidebar se pliega, el botón del
  editor enfoca la ventana y la pestaña chat del cerebro muestra un placeholder con "Mostrar ventana" /
  "Traer aquí" (`ai:chat-window-recall`) — **un solo renderer escribe `ai-chats.json`**. **Vuelta:**
  cualquier cierre (botón, Volver, Alt+F4, recall) pasa por `close` en main → `ai:chat-window-request-close`
  → la ventana cancela el streaming si lo hay y manda su estado (`ai:chat-window-return`) → main lo
  reenvía a la principal (`ai:chat-window-returned`) y destruye la ventana; si el renderer no contesta en
  2,5 s se cierra igual con `null`. La principal recarga las sesiones del disco, abre el sidebar e
  importa el estado. **Handoff nulo o viejo:** la copia que la principal congeló al despegar (o el handoff
  de despegue que main vuelve a servir a una ventana recargada tras un crash) no tiene los turnos hechos
  en la ventana, que ya están en `ai-chats.json`; si se importara tal cual, el siguiente `persist()` los
  pisaría. `lib/chatHandoff.reconcileHandoff` (tests en `tests/lib/chatHandoff.test.ts`) hace que gane la
  sesión guardada (`activeSessionId`) cuando su `updatedAt` es posterior a `takenAt`, o siempre si la
  copia no tiene `takenAt` (la congelada de la principal con handoff nulo); borrador y contexto se
  conservan. Abrir una nota o los ajustes de IA desde la ventana va por `ai:chat-window-command` → main
  enfoca la principal y se lo reenvía. **"Ask AI"** de la paleta con el chat despegado no abre el
  cerebro: `openAiPanel` lo manda por `ai:chat-window-ask` → main enfoca la ventana → `askInNewChat`
  (chat nuevo con "Todas las notas" activado, el alcance del "Ask AI" del cerebro; sin proveedor, queda
  como borrador). Si la principal se destruye, la de chat también; tras una recarga de la principal,
  `ai:chat-window-is-open` restaura el `detached`.
