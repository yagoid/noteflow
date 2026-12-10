# NoteFlow — Formato de nota y cifrado

- [Formato de archivos de nota (v2 — carpeta por nota)](#formato-de-archivos-de-nota-v2--carpeta-por-nota)
- [Claves de `note.md`](#claves-de-notemd)
- [Cuerpo de sección](#cuerpo-de-sección)
- [Migración v1 → v2](#migración-v1--v2)
- [Cifrado de notas](#cifrado-de-notas)

El formato en disco es el contrato entre la app de escritorio, el CLI y el móvil: lo que describe este
documento (claves, ficheros, orden, escapes, compatibilidad) se conserva aunque también se lea en el
código.

## Formato de archivos de nota (v2 — carpeta por nota)

Cada nota es un **directorio** `<slug>-<id>/` dentro del dir de notas. Dentro: `note.md` (**solo
frontmatter**: metadatos + índice de secciones) y **un `.md` por sección** (`<sectionId>.md`, markdown
puro sin frontmatter, editable con cualquier editor y con diffs de git limpios). Marcador de versión del
formato: `<notesDir>/.noteflow-format` (contenido `2`).

**Tres espejos** que hay que cambiar a la vez: `src/lib/noteUtils.ts` (`parseNoteFolder` /
`serializeNoteFolder` / `buildNoteWritePayload`, la fuente de verdad), `electron/noteFormat.ts` (main y
worker) y `cli/noteflow.js`. El móvil (`noteflow-mobile/src/core/noteUtils.ts`) lee y escribe el mismo
formato: un cambio de formato se porta también allí.

```
mi-nota-abc12345/
  note.md       ← ancla de metadatos (solo frontmatter)
  sec001.md     ← cuerpo de la sección "Note"
  sec002.md     ← cuerpo de la sección "Tasks"
```

`note.md`:
```markdown
---
id: abc12345
title: "Mi nota"
tags: [javascript, react]
created: 2026-01-01T00:00:00.000Z
updated: 2026-01-02T00:00:00.000Z   # timestamp CANÓNICO de la nota (orden, UI; desempata choques de campos)
formatVersion: 2
group: grp001        # opcional — id de NoteGroup
folder: fld001       # opcional — id de NoteFolder (requiere group)
expiresAt: 2026-01-03T00:00:00.000Z   # opcional — nota temporal (autoborrado)
sections:
  - id: sec001
    name: Note
    file: sec001.md
    isRawMode: true   # true = modo texto (se muestra tal cual); false/ausente = modo markdown. El .md guarda markdown en ambos
    aiHidden: true    # opcional — la IA nunca ve esta sección (índice, chat RAG, tools)
  - id: sec002
    name: Tasks
    file: sec002.md
    created: "2026-01-05T10:00:00.000Z"   # opcional — creación de ESTA sección
    updated: "2026-01-06T09:30:00.000Z"   # opcional — última edición (contenido/nombre) de ESTA sección
archived: true    # solo presente si true
favorited: true   # solo presente si true
localOnly: true   # solo presente si true — la nota nunca se sincroniza
---
```

Notas **cifradas**: la carpeta contiene **solo `note.md`** (sin secciones en claro) y el frontmatter
lleva el bloque `encryption` (§ "Cifrado de notas"):
```yaml
encryption:
  alg: aes-256-gcm+pbkdf2
  salt: <base64url>
  iv: <base64url>
  ciphertext: <base64url>
  iterations: 310000   # omitido si es el default
  hashAlg: SHA-256     # omitido si es el default
```

### Nombre de carpeta

`noteDirname(id, title)` → `<slug>-<id>`, o solo `<id>` si el slug queda vacío. Slug: título en
minúsculas → transliteración de acentos (`normalize('NFD')` y fuera U+0300–U+036F: `Reunión 12 nov` →
`reunion-12-nov`) → fuera todo lo que no sea `[a-z0-9\s-]` → trim → espacios a `-` → primeros 40
caracteres. Las letras sin descomposición (`ß`, `ø`…) se descartan. La misma regla en los tres espejos
(paridad en `tests/cli/commandSurface.test.ts`); la tool `create_note` de la IA usa
`noteFormat.noteDirname`.

El nombre se **congela al crear**: cambiar el título no renombra la carpeta y hay carpetas antiguas con
slugs que ya no coinciden con la regla (acentos descartados en lugar de transliterados). Nada depende de
que el slug coincida con el título: la identidad es el `id`. Decisión:
`.agents/decisions/note-format-frozen-folder-name.md`.

### Escalares YAML en el CLI

El CLI no usa js-yaml: escribe título, nombres de sección y tags entre comillas dobles (`q()`) y los lee
con `unquote()`, inversos exactos y compatibles con js-yaml en los dos sentidos para escalares de una
línea. Un título con `"` o `\` es válido en los tres clientes. Limitación: un título con salto de línea,
que la app escribe como bloque `|-`, el CLI no lo lee bien. Escapes soportados en
`.agents/context/cli/core.md` § "Frontmatter".

### En memoria

El `Note` va hidratado (`sections[].content`); `Note.filePath` es el **directorio** y `Note.raw` el
contenido de `note.md`.

## Claves de `note.md`

### Regla al añadir una clave a `note.md`

Ni la app (`serializeNoteFolder` escribe una lista fija) ni el CLI (reescribe el fichero entero desde lo
que guardó su lector) conservan claves desconocidas. Toda clave nueva se añade a los tres espejos,
incluido `serializeNoteMd` del CLI, y a `tests/cli/frontmatterPreservation.test.ts`, que escribe una nota
con todas las claves opcionales con el serializador de la app, le pasa los comandos de escritura del CLI
y compara con el parser de la app. Una clave que un espejo pierde al guardar se pierde para siempre en
esa nota.

### Título y sección por defecto

Título por defecto: `DD/MM/YYYY`. La sección por defecto va en modo markdown (sin `isRawMode`). **No des
por hecho que la primera sección se llama `Note`:** una nota nueva creada desde la app la nombra en el
idioma de la interfaz (`Note` / `Nota`, `src/i18n/sectionNames.ts`); las lecturas de notas antiguas, el
CLI, la tool `create_note` de la IA y la importación de `.txt`/`.md` usan `Note`. El CLI crea sus
secciones en modo markdown y `--raw` las pone en modo texto. La `Note` de una nota v1 de solo cuerpo sale
en modo markdown tanto en el migrador del escritorio como en `noteflow migrate`.

### `created` por sección

Opcional, ISO 8601, misma clave en escritorio, CLI y móvil. Se escribe solo si existe y se conserva en el
round-trip (también dentro del payload cifrado, que es el JSON del array `sections`).

- Se asigna `now` al **crear** una sección (pestaña nueva, duplicar —la copia es nueva—, `section
  add`/`set`/`add` del CLI, tools `create_note`/`add_section`). Las secciones iniciales de una nota nueva
  (vacía, plantilla, duplicar nota, perfil IA, import) llevan el mismo valor que `note.created`. Al
  **regenerar** el perfil de IA sobre una nota existente, las secciones nuevas llevan la hora de la
  regeneración.
- Las plantillas (`templates.json`) no lo guardan.
- **Nunca se rellena** al parsear notas antiguas ni en la migración, y no se reescriben ficheros para
  backfill: la UI cae a `firstValidDate(section.created, note.created)` (`src/lib/dateUtils.ts`); un
  valor no parseable también cae a `note.created`.

### `updated` por sección

Opcional, ISO 8601, misma clave en escritorio, CLI y móvil, junto a `created` en la entrada del índice:
hora del **último cambio de contenido o nombre de esa sección**. Se conserva en el round-trip de los tres
espejos (también cifrado). **`note.updated` sigue siendo el timestamp canónico** de la nota (se escribe,
se sube y se ordena por él; en el sync decide sin base y desempata un choque real de un campo de
`note.md`). El de sección es solo informativo.

- **Se estampa (`now`)** cuando cambia `content` o `name` de esa sección y solo de esa. No lo mueven
  `isRawMode` (cambiar el modo de vista no es editar; si el editor reescribe después un markdown distinto,
  eso sí lo estampa), `aiHidden`, el orden ni un re-guardado idéntico (el editor puede emitir el mismo
  markdown al montar).
- **Al nacer** vale lo mismo que su `created`; una copia (duplicar sección o nota) no hereda el
  `updated` del original. En el import de otras apps la sección lleva `created` = el de la nota externa y
  `updated` = la hora del import.
- **Escritores:**
  - Renderer: un único embudo, `applyNoteUpdate` de `notesStore`, que llama a `stampSectionEdits`
    (`src/lib/sectionUtils.ts`, compara por id con la versión anterior). Una sección restaurada sin
    sellos (deshacer el borrado de una antigua) queda sin sello.
  - Agente IA: `withSectionEdit` en `electron/ai/llm/tools.ts`, solo si el valor cambia. El deshacer del
    chat restaura la sección con su `updated` anterior, y el sello no cuenta como cambio en
    `noteFingerprint`/`sectionKey`.
  - CLI: `editSection` (`set`, `add`, `section rename`, `history --restore`) y `touch`, que estampa con su
    mtime las secciones cuyo `.md` es más reciente que el `note.md` en más de 2 s (editadas a mano tras
    `noteflow path`; todo escritor de NoteFlow guarda ambos a la vez). Una edición externa sin `touch` no
    lo estampa.
  - Las notas vinculadas no lo llevan (la UI cae a `note.updated`, que es el mtime del fichero).
- Las plantillas no lo guardan. **Nunca se rellena** ni se reescriben ficheros por migración: la UI cae
  con `sectionEditedDate(section, note)` (`src/lib/dateUtils.ts`).
- **Sync:** el ancla se compara **sin sus sellos `updated:`**, el de primer nivel y los de sección (líneas
  `    updated:` con 4 espacios; `anchorWithoutUpdated`, con espejo en el CLI y en el móvil). Motivo: sin
  esto, editar secciones distintas en dos dispositivos cambiaría el `note.md` en los dos lados y la
  fusión del ancla lo tomaría por un cambio real. La fusión por campos (`mergeAnchorTexts`) se queda con
  el sello más tardío de cada sección. Ver `.agents/context/sync.md` § "`note.md`, por campos".

### `localOnly`

Clave de primer nivel, solo presente si `true`; también en notas cifradas, fuera del bloque
`encryption`. La nota no sale nunca de este dispositivo: ningún camino de sync de GitHub, Cloud ni el CLI
la sube, la journala ni la borra en remoto (`.agents/context/sync/edge-cases.md` § "Notas solo-locales"). Hoy solo la lleva la nota de
bienvenida (`electron/welcomeNote.ts`) y no hay UI para ponerla ni quitarla. Si un espejo la perdiera al
guardar, la nota empezaría a sincronizarse. *Duplicate* crea una nota normal; exportar la conserva, así
que una nota solo-local importada en otro equipo sigue siéndolo.

### `expiresAt`

Clave de primer nivel, ISO 8601 (nota temporal con autoborrado). Solo la escribe la app, después de
`folder` y antes de `localOnly`. Los tres espejos la conservan; el CLI no tiene comando para ella pero
`serializeNoteMd` la reescribe tal cual (entre comillas, como `created`). Si un escritor la pierde, la
nota temporal pasa a ser permanente sin aviso.

### `pinned`

Nombre antiguo de `favorited`: los tres espejos leen `favorited ?? pinned` y escriben solo `favorited`.

### Otras reglas

- Las tags se extraen del contenido con `#nombre` (`extractTags`).
- `NOTEFLOW_NOTES_DIR` (env) redirige el dir de notas en la app y el CLI.
- Los parsers toleran BOM UTF-8 (lo añaden editores como Notepad).
- Las **notas vinculadas** (un archivo de texto externo editado en su sitio) no usan este formato ni
  viven en el dir de notas: el archivo es del usuario tal cual (el frontmatter de un `.md` se preserva y no
  es de NoteFlow) y sus metadatos van en `userData/linked-notes.json`. Ver
  `.agents/context/notes/linked.md`.

## Cuerpo de sección

El cuerpo es Markdown. Los espejos de `note.md` no lo interpretan: el CLI lo lee y escribe en crudo.

### Cuerpo de sección: escapes inline (`\*`)

El editor escribe con barra invertida el texto que, guardado tal cual, se releería como sintaxis
(`a*b c*d` → `a\*b c\*d`, `__init__` → `\_\_init\_\_`, `++x++` → `\++x++`), y solo eso. Al leer, `\`
ante `` ` * _ ~ [ ] ! + = `` es un escape; ante cualquier otro carácter es texto (rutas de Windows). El
CLI ve `\*` en lo que imprime y lo conserva al editar líneas. Reglas exactas en
`.agents/context/editor/markdown.md`.

### Tablas: ancho de columna (cuerpo de sección)

Las tablas son pipe-tables GFM y el **ancho de una columna va en su celda de la fila separadora**
(implementación en `.agents/context/editor/tables.md`).

- **Codificación:** nº de **guiones** de la celda (los `:` son la alineación y no cuentan:
  `:------------:` = centrada, 12 guiones). **1 guion = 0,5em** del tamaño de letra de la tabla (≈ un
  carácter). `---` = **automático** (se ajusta al contenido). Con ancho: **10…80 guiones** (5em…40em); el
  mínimo es el de una columna automática, así ninguna columna puesta a mano es más estrecha. 1–9 se leen
  como automático y se reescriben `---` (`|-|--|` es separador válido como en GFM); más de 80 se lee como
  80. El ancho es el de la caja de la celda (border-box). Ej.: `| Producto | Precio | Notas |` +
  `| ------------------------ | ----------: | --- |` = 12em, 5em a la derecha, automática.
- **Lo que se ve:** la columna mide máx(n guiones, palabra más larga de la cabecera): la cabecera nunca se
  parte dentro de una palabra. El arrastre no baja de esa palabra, así que lo guardado es lo que se ve;
  si después la cabecera crece o el ancho se escribió a mano, la columna se ve más ancha y el markdown no
  cambia hasta que se vuelva a redimensionar.
- **Puertas al leer** (por tabla; si falla una, **toda** la tabla es automática): (1) separador con el
  **espaciado canónico** `| c1 | c2 | … |` (barras exteriores, un espacio a cada lado; se toleran
  espacios finales): lo compacto de una IA (`|------|`), lo indentado o sin barras exteriores no pasa;
  (2) separador **no alineado con la cabecera**: si sus barras sin escapar (`\|` es texto) caen en las
  mismas posiciones que las de la cabecera, es una tabla de un formateador (Prettier, VS Code) o de una IA
  que alinea → automática.
- **Al escribir** (`tableElToMd`): sin ancho → `---` con sus `:` como siempre; con ancho n → n guiones
  con sus `:`. Si con anchos el separador quedara alineado con la cabecera (puerta 2), se **suma 1 guion
  a la última columna con ancho** (se resta si está en 80): estable desde el primer guardado. Una nota sin
  anchos se guarda byte a byte igual.
- **Contextos que ignoran siempre los anchos:** markdown pegado como texto (`tableClipboard.ts`,
  `htmlFromMarkdown(…, { columnWidths: false })`), el chat de IA (salida de un LLM) y el modo `plain`
  (notas vinculadas y sus vistas previas: el separador sale `---`). Las tools del agente y el CLI pasan por
  las mismas puertas, así que lo típico (alineado o compacto) queda automático. Los snippets sí leen
  anchos (salvo en una nota vinculada).
- **Consecuencia aceptada:** una tabla escrita a mano con separador espaciado, no alineada y con ≥ 10
  guiones en alguna columna toma anchos (es la forma de ponerlos a mano).

### Bloque de dibujo

Formato en el cuerpo de una sección (variantes Mermaid y Excalidraw): `.agents/context/editor/drawing.md`.

### Tareas para agentes

Marcador 🤖 en la línea de tarea y fichero reservado `agent.md` en la carpeta de la nota:
`.agents/context/agent-tasks/format.md`.

## Migración v1 → v2

- **Local** (`electron/migration.ts` → `migrateNotesDirToV2`): corre al arrancar, **antes** del pull
  inicial y del watcher. Convierte cada `<slug>-<id>.md` plano de la raíz en carpeta (parser v1: secciones
  inline, claves `section_*` o cuerpo plano), **conservando `updated`**, con write → verify → unlink.
  Idempotente: re-absorbe planos sueltos aunque exista el marcador. El CLI tiene `noteflow migrate` (local
  + remoto). Tras migrar, si la IA está activa se programa un `reindexAll` (los `file_path` del índice
  quedan obsoletos).
- **Remota** (`githubSync.migrateRemoteToV2IfNeeded`): guardada por
  `settings.githubSync.remoteFormatMigratedAt` + pull inicial OK; se dispara al arrancar, en el
  `sync:pull` manual y al conectar (ninguno periódico). Importa los planos remotos que falten o sean más
  nuevos que la carpeta local, hace `pushAllNotes`, borra los planos del remoto y sube el marcador
  `.noteflow-format` **al final**. Mientras el remoto siga en v1, el pull es **solo aditivo** (borrados
  deshabilitados) para no perder carpetas recién migradas. Un plano que no se pudo leer o convertir **no
  se borra** del remoto; entonces no se sube el marcador ni se guarda `remoteFormatMigratedAt`, y el
  siguiente disparo solo relee los planos que quedan.
- **Orden de despliegue:** actualizar todos los clientes (escritorio, CLI, móvil) antes de migrar; un
  cliente v1 que escriba después re-crearía archivos planos (la migración los re-absorbe en el siguiente
  arranque).
- Prueba rápida: `node scripts/format-migration-smoke.cjs` (migración + round-trip, sin Electron).

## Cifrado de notas

`src/lib/cryptoUtils.ts`: AES-256-GCM + PBKDF2 (310.000 iteraciones por defecto, SHA-256) vía WebCrypto.
La nota cifrada guarda solo el bloque `encryption` en `note.md`; sin contraseña no hay secciones
legibles. No hay master key ni puerta trasera: una contraseña olvidada no se recupera.
