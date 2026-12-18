# Autocompletado con IA en el editor

- [Estado: inactivo, a la espera de proveedor](#estado-inactivo-a-la-espera-de-proveedor)
- [Qué se envía y privacidad](#qué-se-envía-y-privacidad)
- [Ajuste y disponibilidad](#ajuste-y-disponibilidad)
- [Flujo y backoff](#flujo-y-backoff)
- [Contrato del servidor retirado](#contrato-del-servidor-retirado)
- [Limpieza de la sugerencia](#limpieza-de-la-sugerencia)
- [Renderer: cuándo se pide](#renderer-cuándo-se-pide)
- [Estado de verificación](#estado-de-verificación)

Continuación corta del texto en el cursor, pintada atenuada; Tab la inserta. Main:
`electron/ai/autocomplete.ts` (petición y lógica pura, tests en `tests/electron/autocomplete.test.ts`)
y sus handlers en `electron/main.ts`. Renderer: `src/components/Editor/AiGhostText.ts` (extensión
TipTap), `src/stores/aiAutocompleteStore.ts` y `src/lib/aiAutocomplete.ts` (reglas puras, tests en
`tests/lib/aiAutocomplete.test.ts`).

## Estado: inactivo, a la espera de proveedor

Corría solo sobre el plan NoteFlow AI (`POST <ai-proxy>/autocomplete`, con el access token de la
cuenta), que se retiró (`.agents/decisions/monetization-ai-retired.md`). Se conserva para conectarlo
a los proveedores del usuario (key propia, suscripción, modelo local):

- `ai:autocomplete-get` / `-set` devuelven `available: false` siempre, así que el editor nunca pide y
  la fila de Ajustes → IA está **oculta** (no deshabilitada). `ai:complete` responde `unavailable`
  sin red. `settings.aiAutocomplete.enabled` se conserva en disco tal cual.
- Lo que hay que portar al cliente al conectarlo es lo que hacía el servidor
  (§ "Contrato del servidor retirado"). Al hacerlo, `available` pasa a depender del proveedor
  elegido, y la fila de Ajustes reaparece sola.
- `completeText` habla con `<baseUrl>/autocomplete` en el SSE de OpenAI; un proveedor BYO necesitará
  una petición de chat normal con el prompt y los topes del contrato. El backoff
  (`autocompleteBackoffMs`) conoce los códigos de cuota del proxy: revisarlo para el proveedor nuevo.

## Qué se envía y privacidad

- Hasta 1500 caracteres antes del cursor y 200 después (texto plano de la sección abierta), el
  título de la nota, el nombre de la sección activa y los nombres de las demás secciones.
  Decisión: `.agents/decisions/ai-autocomplete-context.md`.
- `autocompleteNoteContext(title, sections, activeSectionId)` calcula los nombres: en el orden de la
  nota, sin vacíos, sin repetidos y sin el de la sección activa. **El nombre de una sección `aiHidden`
  no sale nunca**, ni en `sections` ni como `section` (ahí el autocompletado tampoco corre).
- La extensión lee ese contexto **en vivo al pedir** (opción `getNoteContext` vía ref): renombrar
  aplica a la siguiente petición sin remontar el editor.
- Main no confía en lo que llega por IPC: `noteContextFields` deja solo strings, recorta a topes
  fijos y omite los campos vacíos.

## Ajuste y disponibilidad

- `settings.aiAutocomplete.enabled`, **local** (`settings.json` de `userData`) y apagado por defecto.
  Es una decisión de privacidad por dispositivo (activa el envío de texto mientras se escribe), por
  eso no va en `ui-settings.json`.
- `ai:autocomplete-get` / `-set` → `{enabled, available}`. Main emite `ai:autocomplete-changed` a
  todas las ventanas al cambiar el ajuste; activar o desactivar aplica a los editores abiertos sin
  recargar.
- La fila de Ajustes → IA → «Your notes and AI» solo se pinta con `available`.

## Flujo y backoff

Así funcionaba con el proxy, y es el contrato de IPC que conserva el renderer:

- `ai:complete` comprueba el ajuste (`disabled`), la disponibilidad (`unavailable`) y el bloqueo
  temporal (`unavailable` + `retryAt`). Defensa en profundidad: con el ajuste apagado no sale nada
  aunque el renderer pida.
- Streamea y emite `ai:complete-partial` con el texto limpio **completo** hasta ahora (no un delta);
  resuelve `{ok: true, text}` o `{ok: false, reason, retryAt?}`. `ai:complete-cancel` aborta por
  `requestId`. Un timeout de 20 s cuenta como fallo transitorio, no como cancelación.
- **Los fallos son silenciosos:** no hay textos de error; como mucho un `console.warn`.
- **Backoff** (`autocompleteBackoffMs`, puro): 429 de cuota → 30 min; 404/405 → no se reintenta en
  la sesión; 403 → 10 min; red, 5xx o 429 sin código de cuota → 1 min; 401, 400 y 413 → sin pausa.
  El renderer deja de pedir hasta `retryAt`; cualquier `ai:autocomplete-changed` lo resetea.

## Contrato del servidor retirado

El servidor fijaba prompt, modelo y parámetros; el cliente solo mandaba el texto y los nombres. El
código está en supabase/functions/ai-proxy/logic.ts del commit `884af56c` (último que lo contiene:
`AUTOCOMPLETE_SYSTEM_PROMPT`, `buildAutocompleteUserMessage`, `buildAutocompleteBody`,
`trimAutocompleteContext`, `sanitizeAutocompleteAbout`). Lo esencial para portarlo:

- **Mensaje:** la nota en `<note>` con `<CURSOR/>` en el cursor y, aparte, la línea en curso hasta el
  cursor en `<line>`. Repetir la línea mantiene al modelo en la palabra a medias y en su idioma en
  notas con idiomas mezclados. Si hay nombres, va delante `<about>` con `Title:`, `Section:` y
  `Other sections:` (solo las líneas con valor).
- **Prompt:** continuar solo el resto de la frase o del ítem en curso, sin empezar otra; en el idioma
  de `<line>`; sin repetir texto ya escrito, sin comentarios, comillas ni markdown; sin invadir el
  texto tras el cursor; primer carácter `+` o `_` (§ "Espacio inicial: protocolo de marcador"), con
  cinco ejemplos en inglés y español que son parte de que el modelo cumpla.
- **Parámetros:** razonamiento desactivado (`reasoning: {effort: 'none'}`: con razonamiento Haiku
  agotaba los tokens y devolvía vacío), `max_tokens` 96 (por encima del tope de 40 palabras),
  temperatura 0,2, stream. Modelo: `anthropic/claude-haiku-5.5`.
- **Topes:** `before` recortado a sus últimos 2.000 caracteres y `after` a sus primeros 300, sin
  partir un par sustituto; body de más de 32 KiB rechazado.
- **Saneado de `<about>`:** cada nombre en una sola línea, sin caracteres de control ni de formato
  Unicode, **sin `<` ni `>`** (un nombre no debe poder abrir ni cerrar las etiquetas), recortado
  (título 200, sección 120, como mucho 30 secciones de 80); un tipo incorrecto se ignora, nunca es
  error.
- Coste medido con notas largas: ~0,00013 USD por sugerencia con Haiku.

## Limpieza de la sugerencia

`cleanSuggestion(before, raw, finishReason, {partial?})`, pura.

- Primera línea solamente; quita `<CURSOR/>`, el marcador de respuesta y un **eco** del final de la
  línea actual (sufijo más largo que empiece en límite de palabra y sea prefijo de la respuesta).
- **Una frase como mucho** (`firstSentence`). Un `.` solo cierra frase (`periodEndsSentence`) si lo
  precede una palabra de ≥ 3 letras, un dígito o un cierre, no es un tratamiento (Sr, Dra, Mr…) y lo
  que sigue empieza en mayúscula o en una apertura (`¿ ¡ " « (`): así «p. ej.», «etc. para», «3.5» o
  «Sra. García» no cortan. Limitación: una frase que acaba en una palabra de 1–2 letras («Lo vi yo.
  Luego») no se reconoce como cerrada.
- Tope de 40 palabras (`AUTOCOMPLETE_MAX_WORDS`, por debajo de los `max_tokens` del servidor). Si algo la
  corta (el tope o `finish_reason === 'length'`) se recorta al último límite de cláusula (`naturalEnd`)
  o a la última palabra entera; una respuesta que terminó sola no se recorta.
- **Con `partial`** (stream abierto) devuelve solo lo seguro de pintar: retiene la última palabra
  hasta que empieza la siguiente y nada mientras la respuesta aún pueda ser un eco o antes de conocer
  el marcador. El texto puede encogerse una vez al final (corte en puntuación): el final manda.

### Espacio inicial: protocolo de marcador

El espacio inicial del modelo no es fiable (Haiku no lo manda nunca), así que el prompt le obliga a
empezar con un carácter (`REPLY_MARKER`): `+` = termina la palabra a medias (se une sin espacio);
`_` = palabra nueva (un espacio delante, salvo antes de puntuación de cierre). Este contrato une el
cliente con el prompt (§ "Contrato del servidor retirado"): cambiar uno exige cambiar el otro.

- Si `before` acaba en espacio o salto, o está vacío, nunca se añade espacio.
- Solo cuenta el primer carácter no blanco; se quitan el marcador y los espacios que le sigan. El eco
  se busca después de quitar el marcador.
- Salvaguardas: un `+` sin palabra a la que pegarse se trata como `_`; con `_` el eco solo se quita si
  termina en límite de palabra.
- Limitación: una respuesta sin marcador que empiece de verdad por `+` o `_` pierde ese carácter.

### Respaldo sin marcador

Si el modelo se salta el marcador (`finishesLastWord`): se pone espacio si el
texto acaba en letra, dígito o cierre y la respuesta empieza por letra, **salvo** que el fragmento
final + la primera palabra de la respuesta ya aparezca antes como palabra entera y el fragmento solo
no. Nunca se une con fragmentos de una letra ni si la respuesta empieza en mayúscula; nunca espacio
antes de puntuación de cierre. Limitación: una palabra a medias que no aparezca antes en el contexto
se separa con espacio.

## Renderer: cuándo se pide

`AiGhostText` (prioridad 1000) se registra siempre en `Editor.tsx` y queda inerte con el ajuste
apagado o con `available` en `false` (hoy, siempre). La sugerencia es un widget decoration (`span.nf-ai-ghost`), nunca texto del documento.

- **Solo el tecleo arma la petición:** transacción que cambia el doc, no es undo/redo, pegado, drop,
  sync de contenido externo ni del propio plugin, **y** viene de `handleTextInput`. Así insertar un
  snippet, un comando `/`, marcar un checkbox o borrar no piden, aceptar con Tab no encadena otra
  petición, y una edición del chat o de otro dispositivo tampoco. Pausa: `AUTOCOMPLETE_PAUSE_MS`.
- Una sola petición en vuelo por editor: cualquier cambio de doc o de selección la cancela. Un solo
  listener IPC de `ai:complete-partial` por ventana.
- **Tab** (sin modificadores, con sugerencia visible) inserta como paso de undo propio
  (`dispatchOwnUndoStep` de `tableOps.ts`), así Ctrl+Z quita solo la sugerencia. Sus fórmulas `$…$` completas entran como
  nodos, también la que el usuario dejó a medias (`formulasInInserted`): como texto se guardarían `\$x$`.
  **Esc** descarta;
  teclear lo que la sugerencia empieza diciendo conserva el resto (`remainingSuggestion`).

### Exclusiones

No se pide con: selección no vacía; cursor que no esté al final de un párrafo no vacío; dentro de
`codeBlock` o `table`; menos de 20 caracteres antes (`hasEnoughContext`); texto que acaba de cerrar
una frase (`endsSentence`: adivinar una frase nueva entera casi siempre es ruido); menú `/` abierto;
composición IME; editor sin foco o no editable. Y el contenido que la IA no debe ver, vía la prop
`aiAutocomplete` de `Editor` (`NoteEditor` pasa `!isLinked && !note.encryption &&
!activeSection?.aiHidden`): **notas cifradas, secciones `aiHidden` y notas vinculadas**. Solo existe
en el modo markdown y en `NoteEditor` (las sticky no lo activan).

### Tab sin sugerencia

En un párrafo normal Tab no tiene función y el navegador saca el foco del editor; con el
autocompletado es fácil pulsarlo justo cuando la sugerencia desaparece y seguir tecleando fuera. Por
eso, con el autocompletado activo (sin contar el bloqueo por cuota), un Tab sin modificadores en un
párrafo normal (`inPlainParagraph`: hijo del documento o dentro de una cita) **se consume sin hacer
nada**. Shift+Tab no se toca. No aplica en listas, tareas, tablas, código, encabezados, kanban
seleccionado, menú `/` ni IME; con el autocompletado apagado Tab se comporta como siempre.

## Estado de verificación

Con el proxy se probó de extremo a extremo en la app real: texto fantasma, Tab/Esc, deshacer, tecleo
coincidente, exclusiones, apagar y encender en vivo y Tab en párrafo. Sin probar a mano: el contexto
de la nota en la app real, notas cifradas, secciones `aiHidden`, tablas, IME y stickies. Fallo
residual conocido con Haiku: «presu» → `+uesto` en ~1 de cada 3 (el modelo se come una letra; no
tiene arreglo en el prompt).
