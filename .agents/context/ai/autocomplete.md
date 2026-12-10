# Autocompletado con IA en el editor

## Autocompletado con IA en el editor (texto fantasma)
Continuación corta del texto en el cursor, pintada atenuada; **Tab** la inserta. Piezas: main
`electron/ai/autocomplete.ts` (petición + lógica pura, tests en `tests/electron/autocomplete.test.ts`)
y sus handlers en `main.ts`; renderer `components/Editor/AiGhostText.ts` (extensión TipTap),
`stores/aiAutocompleteStore.ts` y `lib/aiAutocomplete.ts` (reglas puras, tests en
`tests/lib/aiAutocomplete.test.ts`); UI del ajuste en `Settings/AiPanel.tsx` (`AutocompleteRow`).
- **Solo con el plan NoteFlow AI, independiente del proveedor del chat.** No pasa por
  `settings.aiLlm` ni por `llm/`: main llama directo a **`POST <AI_PROXY_URL>/autocomplete`** con el
  access token de la cuenta (`account.getAccessTokenResult`; 401 → `invalidateAccessToken(token)`) y
  body `{before, after?, title?, section?, sections?}`. **Prompt, modelo, `max_tokens` y temperatura
  los fija el servidor** (el cliente no elige modelo); el proxy aplica además un **techo propio** al
  autocompletado (30 % de la asignación mensual). Respuesta: SSE estilo `chat.completion.chunk`.
  Contexto enviado: hasta 1500 caracteres antes del cursor y 200 después (texto plano de la sección
  abierta) **más el contexto de la nota** (solo nombres, ver el punto siguiente).
- **Contexto de la nota (`title`, `section`, `sections`):** el título de la nota, el nombre de la
  sección activa y los nombres de las **demás** secciones. Con solo los 1500 caracteres el modelo no
  sabía de qué iba la nota ni a qué se refería una mención a otra sección; medido contra la ruta real
  `/autocomplete` en producción (2026-11-18, 13 casos × 3): **21/39 aciertos sin el bloque, 31/39
  con él** (referencias al título 3/9 → 5/9, a otras secciones 4/9 → 9/9, dato lejano 5/12 → 8/12),
  sin respuestas vacías, por ~60 tokens de entrada más (+4 % de coste; cifras en `monetization.md`
  § Autocompletado). **Decisión: el contexto se queda en 1500 caracteres** — con 3000 más
  título/secciones salió 30/39 (por la ruta del chat) a un 25 % más de coste: mejora dentro del
  ruido. Lo calcula la función pura
  **`autocompleteNoteContext(title, sections, activeSectionId)`** (`lib/aiAutocomplete.ts`, con
  test): nombres en el orden de la nota, sin vacíos, sin repetidos y sin el de la sección activa.
  **Privacidad: el nombre de una sección `aiHidden` no sale nunca** — ni en `sections` ni como
  `section` (ahí el autocompletado tampoco corre) —; de una sección oculta no viaja ni el contenido
  ni el nombre. `NoteEditor` lo pasa a `Editor` por la prop `aiNoteContext` y la extensión lo lee
  **en vivo al pedir** (opción `getNoteContext` de `AiGhostText`, vía ref: renombrar la nota o una
  sección aplica a la siguiente petición sin remontar el editor). Main no confía en lo que llega por
  IPC: `noteContextFields` (pura, en `electron/ai/autocomplete.ts`) deja solo strings, recorta
  (título 200, sección 120, 30 nombres de 80 — los mismos topes que el proxy, para que el body quede
  muy por debajo de sus 32 KiB) y **omite los campos vacíos**, así que una nota sin nada de eso manda
  el body de siempre. El saneado de verdad (una línea, sin `<`/`>`) lo hace el proxy
  (`.agents/context/monetization/managed-ai.md` § Autocompletado). Contra un proxy que aún no conozca los campos no pasa nada:
  los ignora.
- **Ajuste: `settings.aiAutocomplete.enabled`, LOCAL (`settings.json` de `userData`), apagado por
  defecto.** Es una decisión de privacidad por dispositivo (activa el envío de texto mientras se
  escribe), por eso no va en `ui-settings.json`. IPC `ai:autocomplete-get` / `ai:autocomplete-set` →
  `{enabled, available}` (`available` = `isManagedAiUsable(getAccountStatus())`: sesión + entitlement
  `ai` o entitlements aún desconocidas — el proxy es el juez). Main emite **`ai:autocomplete-changed`**
  a todas las ventanas al cambiar el ajuste y en cada cambio de estado de la cuenta
  (`handleAutocompleteAccountChange`, desde `handleAccountStatusChanged`); `aiAutocompleteStore` lo
  refleja (carga perezosa con el primer editor de la ventana o al abrir Ajustes → IA), así que
  activar/desactivar aplica a los editores abiertos sin recargar (al apagar: se cancela lo que haya
  en vuelo y se borra la sugerencia visible).
- **UI (Ajustes → IA → "Your notes and AI", fila "Autocomplete" con pastilla "Beta"):** texto de
  ayuda (envío del texto cercano al cursor, del título de la nota y de los nombres de sus secciones;
  nunca en notas cifradas ni secciones ocultas a la IA),
  toggle, y sin plan usable la línea "Requires an active NoteFlow AI plan" con el toggle
  deshabilitado (si quedó activo de antes sí se puede **apagar**). Con el ajuste activo y plan: barra
  + "N% of this month's autocomplete allowance used" (`autocompleteUsagePercent`), del campo
  `autocomplete: {used, limit}` de `GET /usage` (IPC `ai:llm-usage`; `parseAutocompleteUsage`: si el
  proxy no lo manda o viene mal formado → desconocido, la barra no se pinta). Al agotarlo, texto de
  aviso en amarillo.
- **Flujo (`ai:complete`, invoke `{requestId, before, after, title?, section?, sections?}`):** main comprueba, en este orden, el
  ajuste (`disabled`), el plan (`unavailable`) y el bloqueo temporal (`unavailable` + `retryAt`) —
  **defensa en profundidad: con el ajuste apagado no sale nada aunque el renderer pida** —; pide el
  token y streamea. Cada vez que cambia el texto limpio acumulado lo manda al remitente por el evento
  **`ai:complete-partial`** (`{requestId, text}`: el texto **completo** hasta ahora, no un delta) y
  resuelve con `{ok: true, text}` (final) o `{ok: false, reason, retryAt?}`. `ai:complete-cancel`
  aborta por `requestId` (las peticiones en vuelo se guardan por `<id del webContents>:<requestId>` y
  se abortan si su ventana se destruye); un **timeout de 20 s** cuenta como fallo transitorio (backoff
  de 1 min), no como cancelación. **Los fallos son silenciosos** (no hay
  strings de error: por eso `electron/i18n.ts` no tiene claves de esto); como mucho un
  `console.warn('[Autocomplete] request failed: …')`, y ni eso para 404/405.
- **Backoff (`autocompleteBackoffMs`, puro):** 429 con `autocomplete_quota_exceeded` o
  `monthly_quota_exceeded` → **30 min** sin pedir; **404/405** (proxy sin la ruta) → **no se
  reintenta en la sesión** (`Infinity`); 403 → 10 min + `refreshEntitlements()`; red / 5xx / 429 sin
  código de cuota / sin token → 1 min; 401, 400 y 413 → sin pausa. El bloqueo vive en memoria en main
  (`autocompleteBlockedUntil`; se pierde al reiniciar) y un cambio de identidad o de entitlement `ai`
  borra los bloqueos **temporales** (no el de ruta inexistente). El renderer recibe el `retryAt` y deja
  de armar peticiones hasta entonces (`aiAutocompleteStore.blockedUntil`; cualquier
  `ai:autocomplete-changed` lo pone a 0 y main vuelve a decidir).
- **`cleanSuggestion(before, raw, finishReason, {partial?})` (pura):** primera línea solamente; quita
  la marca `<CURSOR/>`, el **marcador de respuesta** (`+`/`_`, ver abajo) y un **eco** del final de la línea actual (sufijo más largo que empiece en
  límite de palabra y sea prefijo de la respuesta); arregla el espacio inicial; si `finish_reason ===
  'length'` recorta a la última palabra entera; **una frase como mucho** (`firstSentence`: corta tras
  el primer `!`/`?`/`…`/`...` seguido de espacio y más texto; un `.` suelto —con o sin comillas de
  cierre detrás— solo cierra frase (`periodEndsSentence`) si **lo precede** una palabra de ≥ 3 letras,
  un dígito o un cierre de comilla/paréntesis, **no es un tratamiento** (`Sr|Sra|Srta|Sres|Dr|Dra|Dña|
  Mr|Mrs|Ms|Prof|Profa`, sin distinguir mayúsculas) **y lo que sigue empieza en mayúscula o en una
  apertura** (`¿ ¡ " “ « (`) — así "p. ej.", "etc. para", "pág. 12", "aprox. tres", "Sra. García" y
  "3.5" no cortan, y `voy.» Luego` sí; un punto al inicio de la respuesta se juzga por la palabra que
  dejó el usuario. **Limitación conocida:** una frase que acaba en una palabra de 1-2 letras ("Lo vi
  yo. Luego") no se reconoce como cerrada y la sugerencia sigue hasta el siguiente final); tope de seguridad de
  **40 palabras** (`AUTOCOMPLETE_MAX_WORDS`, por debajo de los 96 `max_tokens` del proxy). **Si algo
  la corta** (el tope de palabras o `finish_reason === 'length'`) se recorta al **último límite de
  cláusula** (`naturalEnd`: `, ; : . ! ? …` con ≥ 4 palabras antes; el punto de una abreviatura no
  cuenta, misma regla `periodEndsSentence`), o a la última palabra entera si
  no hay; una respuesta que terminó sola no se recorta (hasta 2026-11-21 el tope era 12 palabras /
  48 tokens con un prompt de "3 a 10 palabras", y las frases largas salían cortadas a medias). **Con `partial`** (stream abierto) devuelve
  solo lo seguro de pintar: retiene la última palabra hasta que empieza la siguiente (o llega un salto
  de línea) y no devuelve nada mientras la respuesta aún podría ser un eco, ni antes de conocer el
  marcador y tener texto detrás. Al pasar de 40 palabras (o al cortarla los tokens) el
  texto puede **encogerse una vez** (corte en puntuación): el final manda.
- **Espacio inicial y mitad de palabra — protocolo de marcador (`REPLY_MARKER`):** el espacio
  inicial del modelo no es fiable (Haiku no lo manda nunca), así que el prompt del proxy
  (`AUTOCOMPLETE_SYSTEM_PROMPT`, ver `monetization.md`) le obliga a empezar la respuesta con un
  carácter: **`+`** = termina la palabra a medias → se une **sin espacio**; **`_`** = palabra nueva →
  **un espacio delante**, salvo antes de puntuación de cierre. Si `before` ya acaba en espacio/salto
  o está vacío, nunca se añade espacio (con cualquiera de los dos). `cleanSuggestion` solo mira el
  **primer carácter no blanco** de la respuesta; quita el marcador y los espacios que le sigan (a
  veces llega `"_ el orden"`); un `+`/`_` más adelante es texto; una respuesta que se queda solo en
  el marcador es vacía. El eco se busca después de quitar el marcador (`"+tomates"` tras "toma" →
  "tes"). Dos salvaguardas: un **`+` sin palabra a la que pegarse** (`before` no acaba en letra ni
  dígito: "Hola." + `+Luego`) se trata como `_` → "Hola. Luego"; y **con `_` el eco solo se quita
  si termina en límite de palabra** ("Compré la" + `_lavadora` → " lavadora", no "vadora"; con `+`
  sí se corta dentro de la palabra, que es justo terminarla). **Limitación:** una respuesta **sin**
  marcador que empiece de verdad por `+` o `_` (proxy antiguo, p. ej. `_cursiva_`) pierde ese
  carácter, porque se lee como marcador.
- **Respaldo sin marcador (heurística, `finishesLastWord`):** con un proxy antiguo o si el modelo
  se salta el marcador, la respuesta no permite distinguir los dos casos (a veces sobra el espacio:
  "dentis" → " ta mañana"; a veces falta: "voy" → "al dentista"). Regla: si el texto acaba en
  letra/dígito/puntuación de cierre y la respuesta empieza por letra, **se pone un espacio** (caso
  normal: el usuario paró tras una palabra entera) **salvo evidencia en el propio texto** de que
  estaba a media palabra: el fragmento final + la primera palabra de la respuesta ("dentis" + "ta")
  ya aparece antes como palabra entera **y** el fragmento solo ("dentis") no. Nunca se une con
  fragmentos de una letra (a/y/o/e…) ni si la respuesta empieza en mayúscula. Además: nunca espacio
  antes de puntuación de cierre (`, . ; : ! ? ) ]`), y tras un eco se respeta lo que queda tal cual.
  **Limitación conocida (solo del respaldo):** una palabra a medias que no aparezca antes en los
  1500 caracteres de contexto se separa con espacio.
- **Renderer (`AiGhostText`, prioridad 1000, registrada siempre en `Editor.tsx`; inerte con el ajuste
  apagado):** estado del plugin `{ghost, typed}`. `typed` sube con cada transacción que **parece
  tecleo** (`isTyping`: cambia el doc y no es undo/redo —`isHistoryTransaction`—, ni pegado/drop
  —meta `uiEvent`—, ni sync de contenido externo —`preventUpdate` / `addToHistory: false`—, ni una
  transacción del propio plugin) **y además** viene de texto tecleado: el plugin marca
  `handleTextInput` (ProseMirror aplica el texto de forma síncrona justo después, también cuando lo
  toma una input rule o el autocierre de paréntesis), de modo que insertar un snippet, ejecutar un
  comando `/` o marcar un checkbox **no** arman petición (no pasan por `handleTextInput`); borrar
  (Backspace) tampoco. Solo eso arma el temporizador de **400 ms** (`AUTOCOMPLETE_PAUSE_MS`). Por eso **aceptar con Tab no encadena otra petición** (su transacción
  lleva el meta del plugin) y una edición del chat o de otro dispositivo tampoco dispara. Una sola
  petición en vuelo por editor: cualquier cambio de doc o de selección la cancela. La sugerencia es
  un **widget decoration** (`span.nf-ai-ghost`, estilos en `index.css`: color `--text-muted`, sin
  estilos inline), nunca texto del documento. **Tab** (sin modificadores, solo con sugerencia
  visible) inserta como **paso de undo propio** (`dispatchOwnUndoStep` de `tableOps.ts`: cierra el
  grupo de historial antes y después, así un Ctrl+Z quita solo la sugerencia aunque se tecleara justo
  antes); **Esc** descarta; teclear lo que la sugerencia
  empieza diciendo conserva el resto (`remainingSuggestion`); cualquier otra edición o movimiento la
  borra. Un solo listener IPC de `ai:complete-partial` por ventana (mapa `requestId → handler`).
- **Exclusiones (no se pide):** selección no vacía; cursor que no esté al **final de un párrafo** no
  vacío; dentro de `codeBlock` o `table`; menos de 20 caracteres antes del cursor
  (`hasEnoughContext`); texto que **acaba de cerrar una frase** (`endsSentence`, `lib/aiAutocomplete.ts`:
  termina en `.`, `…`/`...`, `?` o `!`, con o sin comillas/paréntesis de cierre y espacios detrás —
  adivinar una frase nueva entera es casi siempre ruido y gasta una petición; tras "3." tampoco se pide,
  y "3.5" no acaba en punto; `:` y `,` no cuentan porque lo que sigue continúa la frase); menú `/` abierto (`SuggestionPluginKey` activo); composición IME
  (`view.composing`); editor sin foco o no editable; y el contenido que la IA no debe ver, vía la prop
  `aiAutocomplete` de `Editor` (`NoteEditor` la pasa como `!isLinked && !note.encryption &&
  !activeSection?.aiHidden`, leída en vivo): **notas cifradas, secciones `aiHidden` y notas
  vinculadas**. Solo existe en el **Modo markdown** (el modo texto no usa TipTap) y solo en
  `NoteEditor` (las sticky no pasan la prop → `false`).
- **Tab sin sugerencia (no se escapa del editor):** en un párrafo normal Tab no tiene función y el
  navegador saca el foco del editor (a un botón de la barra); con el autocompletado es fácil
  pulsarlo justo cuando la sugerencia acaba de desaparecer y seguir tecleando fuera. Por eso, con el
  autocompletado **activo** (`enabled` + `available` + `isAllowed()`; el bloqueo temporal por cuota
  no cuenta), un Tab **sin modificadores** con el cursor o la selección en un **párrafo normal**
  (`inPlainParagraph`: hijo directo del documento o dentro de una cita —`blockquote`—, donde también
  hay sugerencias) **se consume sin hacer nada**: desde un párrafo, Tab ya no sale del editor;
  **Shift+Tab sí** (no se toca: sigue siendo la salida por teclado hacia atrás). No aplica dentro
  de ítems de lista/tarea, tablas, bloques de código, encabezados ni con el kanban seleccionado
  (ahí Tab sigue como siempre), ni con el menú `/` abierto, ni durante una composición IME. Con el
  autocompletado apagado (o contenido no permitido a la IA) Tab se comporta
  exactamente como antes.
- **Convivencia con otras teclas:** fuera de ese caso, sin sugerencia visible el plugin no toca
  Tab/Esc (listas, celdas de tabla, menú `/` — que no usa Tab —; los snippets se insertan desde su
  botón/modal, sin Tab). No se pide con el menú `/` abierto, y `AutoCloseBrackets` deja el cursor
  antes del `)` (no es final de párrafo → no se pide).
- **Estado de verificación (2026-11-17):** el servidor (ruta `/autocomplete` + campo `autocomplete`
  de `/usage`) está **desplegado en producción** con el prompt de marcador (mediciones de coste y
  calidad en `.agents/context/monetization/managed-ai.md` § Autocompletado). **Probado en la app real** (perfil dev) de extremo
  a extremo: texto fantasma, Tab/Esc, undo, tecleo coincidente, exclusiones (mitad de párrafo,
  Backspace, menú `/`, bloque de código, checkbox), apagar/encender en vivo, Tab en párrafo que ya
  no escapa y sangrado en listas. El **contexto de la nota** (`title` / `section` / `sections`,
  2026-11-18) tiene el proxy con el bloque `<about>` **desplegado en producción** y medido contra la
  ruta real, pero **aún no se ha probado en la app real**. **Sin probar a mano:** notas cifradas, secciones `aiHidden`,
  tablas, IME, stickies y el borrado de cuenta con la tabla nueva. **Fallo residual conocido:**
  "presu" → `+uesto` en ~1 de cada 3 (el modelo se come una letra; no tiene arreglo en el prompt).
