# Importación desde otras apps

Importa notas de **Markdown folder**, **Notion** (export HTML `.zip`), **Google Keep** (Takeout `.zip`) y
**OneNote** (`.mht`) reutilizando el pipeline de import (preview → conflictos → `notes:write-imported`).
Código en `electron/importers/` (main) y `src/lib/notionHtml.ts` / `src/lib/oneNoteHtml.ts` (renderer). Para
leer ZIP se usa `adm-zip` porque es JS puro: un binario nativo obligaría a tocar `asarUnpack`/postinstall.

- [Reparto main/renderer](#reparto-mainrenderer)
- [Decisiones de UX](#decisiones-de-ux)
- [Sync tras importar](#sync-tras-importar)
- [Abrir un .noteflow desde el sistema](#abrir-un-noteflow-desde-el-sistema)
- [Notion HTML](#notion-html)
- [Google Keep](#google-keep)
- [OneNote (.mht)](#onenote-mht)
- [Pruebas](#pruebas)

## Reparto main/renderer

`htmlToMarkdown` (`src/lib/markdownHtml.ts`) usa `DOMParser`, así que **solo corre en el renderer**. Por eso el
main (`notes:parse-external-import(source, opts?)`) hace **solo IO**: descomprime o recorre carpetas y emite un
intermedio `ExternalNote[]` (`format: 'html' | 'md'`, `relPath[]`…). El renderer (`ExportImportModal.tsx`,
`pickExternal`) convierte **una vez** `html → md` con el normalizador de la fuente (`notionBodyToMarkdown` u
`oneNoteBodyToMarkdown`, que llevan el markup a la forma TipTap antes de `htmlToMarkdown`), resuelve
`relPath → grupo/carpeta` (`makeStructureResolver`, fusiona por nombre con `groupsStore`) y serializa al v2.

## Decisiones de UX

- El contenido importado entra en **Modo markdown** (`isRawMode: false`).
- Las **notas sin contenido se omiten** (filtradas en la preview por `externalContent()`).
- Los **grupos y carpetas se crean solo al confirmar**: previsualizar y cancelar no deja rastro.
- Un anidamiento de más de 2 niveles se aplana a grupo + carpeta (`'A / B'`).
- Hay un tutorial in-app por fuente en el selector de origen.

## Sync tras importar

`notes:write-imported` sube las notas con `pushPathsNow` (push durable por lotes, esperado) en vez de
`schedulePush` por archivo. Motivo: un pull de auto-sync a mitad del import podría borrarlas. Ver
`.agents/context/sync/github.md` § "Push".

## Abrir un .noteflow desde el sistema

Un `.noteflow` abierto con doble clic, "Abrir con" o `NoteFlow x.noteflow` se **importa**, no se vincula. Llega
por el mismo camino que un `.md` (`.agents/context/notes/linked.md` § "Abrir desde el sistema (notas
temporales)"): main lo lee con el parser de la importación manual (`electron/importFile.ts`) y la ventana lo
toma con `linked:take-open-requests`; no hay canal que acepte una ruta del renderer. Un `.json` abierto así se
vincula (puede ser cualquier cosa), aunque la importación manual acepte exportaciones `.json`. Soltarlo en la
ventana o "Vincular archivo…" también lo vinculan.

`planSystemImport` (`src/lib/noteImport.ts`, testeada) decide:

- **Una nota nueva:** se importa sin preguntar y se abre, sin esperar a la subida que hace
  `notes:write-imported`.
- **Todo está ya aquí tal como se exportó** (el mismo archivo abierto dos veces): abre la nota, sin duplicar.
- **Conflicto, varias notas o export vacío:** la vista previa de la importación manual. Motivo de preguntar con
  varias: un doble clic en una copia completa metería (y sincronizaría) cientos de notas. Al cerrarse se abre
  la primera importada o, si se cancela, la que ya estaba.

**Nunca se pisa una carpeta sin que el usuario lo elija.** El store no basta para saberlo (la nota puede estar
en disco y sin cargar), así que `notes:write-imported` solo escribe sobre una carpeta existente si la entrada
lleva `overwrite`, que sale de un conflicto mostrado; si no, la devuelve en `existing` y se pregunta o se da
error. El lector deja `dir` como se escribirá (`x/note-b` y `note-b.` son `note-b`), para que el conflicto se
compare con el nombre real. También repara en `note.md` lo que rompería la búsqueda o la paleta (etiquetas que
no son texto, fechas inválidas), porque aquí nadie lo mira antes de entrar.

Un archivo corrupto o de una versión posterior sale en "No se pudieron abrir algunos archivos". Una nota
cifrada entra cifrada. Las peticiones se atienden de una en una: en paralelo, dos dobles clics seguidos
verían ambos que la nota no está.

## Notion HTML

Maneja **ZIP anidados** (`Export-…-Part-N.zip`), quita el sufijo hex de 32 caracteres de nombres y carpetas,
descarta los wrappers `Export-*` y la **raíz de workspace única** (sus hijos pasan a grupos), extrae
`.page-title`/`.page-body`, convierte las to-do lists con su estado y preserva los embeds (links de
`<figure>`). **Descarta imágenes y `.csv`**.

## Google Keep

Takeout trae **un `.json` por nota**, pero la **carpeta de Keep está localizada** (ES = "Conservar", etc.), así
que no se filtra por ruta `/Keep/` sino por **forma de la nota** (`isKeepNote`: tiene `textContent` /
`listContent` / `isTrashed` / `userEditedTimestampUsec`…). `listContent` → casillas, `labels` → etiquetas,
timestamps en µs; se omiten las de `isTrashed`. Sin `relPath` (Keep no tiene carpetas).

## OneNote (.mht)

Solo el **OneNote de escritorio para Windows** exporta a «Single File Web Page (*.mht)»; OneNote para web y
para Mac no. Sin Microsoft Graph. El origen admite uno o varios `.mht`/`.mhtml` o una **carpeta** recorrida
recursivamente (`opts.folder`, botón aparte porque un diálogo nativo no elige ficheros y carpetas a la vez en
Windows/Linux).

### Parser MHTML

Propio, sin dependencias (`electron/importers/oneNote.ts`, RFC 2557): `multipart/related` con multiparts
anidados aplanados, quoted-printable/base64/7bit/8bit, y el texto se decodifica por BOM → `charset` de la
cabecera → `<meta charset>` → UTF-8 (windows-1252 incluido). Un `.mht` sin imágenes **no es multipart**: es
una entidad `text/html` QP suelta.

**Escaneo lineal, obligatorio.** Corre síncrono en el main sobre un fichero del usuario, así que ninguna regex
puede volverse cuadrática con etiquetas sin cerrar (medido: 80k `<p>a` → 8 s con `[\s\S]*?`). En etiquetas,
`[^<>]*` (no `[^>]*`); en contenidos, `(?:(?!<tag\b)[\s\S])*?`; `<body>`/`<head>` por búsqueda de apertura y
cierre. Hay tests de regresión de 100k etiquetas sin cerrar (<1 s). Un fichero de más de 100 MB
(`MAX_FILE_BYTES`) se salta sin leerlo.

### Cómo es un .mht real

Comprobado con exports reales de OneNote 15 / Microsoft 365 en `tests/fixtures/onenote/`: **sin `<title>`**;
una **sección es un solo HTML** con todas sus páginas, cada una un `<div style='direction:ltr;…'>` hijo
directo de `<body>`, separadas por `<p>&nbsp;</p>`, y al final una caja «Creado con OneNote.» (localizada).
Dentro de cada página: primer div = título (`&nbsp;` si no tiene), segundo = fecha y hora localizadas, luego
los contenedores. El contenido de un contenedor va dentro de un `<ul>` sin `<li>` (sangría, no lista); las
listas reales anidan con la sublista **hermana** del `<li>`. Las imágenes se referencian en relativo
(`Seccion.files/image001.png`) contra el `Content-Location` de la parte HTML.

### Páginas, estructura y fecha

- `pageSegments` corta el `<body>` por esos divs de nivel superior; sin ninguno, el body entero es una página.
  Con **varias partes HTML** (otros exportadores) se omiten las `<frameset>` y la de índice (enlaza a otras y
  tiene <200 caracteres propios).
- Título: primer párrafo → `<title>` → texto del enlace del índice → primera línea del contenido (≤80) →
  nombre del fichero.
- Subcarpetas de la carpeta elegida → `relPath`; un fichero con **varias páginas** añade su nombre como último
  segmento (la sección pasa a grupo, o a carpeta dentro del grupo de su carpeta); un fichero de una página no
  añade nada (un export de página y una sección de una página no se distinguen). Las subpáginas entran como
  páginas normales; una página con solo título y fecha se omite.
- `created` sale de la fecha bajo el título solo si se lee sin ambigüedad (formato largo en EN/ES/FR/DE/PT/IT
  o ISO; `dd/mm/aaaa` no), en hora local.

### Imágenes

Sí se importan, como `data:` URI dentro del markdown (el formato v2 no tiene adjuntos aparte). El main resuelve
`<img src>` por `cid:` o `Content-Location` y las incrusta solo si son raster (png/jpeg/gif/webp/bmp) y caben
en los topes (2 MB por imagen, 5 MB por página, en bytes crudos). Motivo de los topes: una nota con imágenes
grandes viaja entera en cada sync. Las que no se resuelven o no caben se descartan en el renderer (se
conservan las `http(s)`).

### Etiquetas «Tareas pendientes»

OneNote las escribe como `<img width=16 height=16 alt="<nombre>">` delante del texto; el `alt` está
localizado, es editable por el usuario y es **el mismo marcada o sin marcar**: solo cambia el PNG. El main
reconoce los dos iconos por **sha256** (`TODO_ICONS`) y reescribe el `<img>` a
`<img data-onenote-todo="checked|unchecked">`; el renderer lo convierte en `- [ ]`/`- [x]`. Si el icono no se
reconoce (otra versión de OneNote), cae a un respaldo por `alt` y a ☐/☑ y casillas de Wingdings. El resto de
iconos de etiqueta (≤24 px) se quitan y queda el texto.

### Normalización

`src/lib/oneNoteHtml.ts`: quita comentarios condicionales/VML; los saltos de línea del fuente (OneNote corta a
~80 columnas) se leen como espacios; quita el título repetido y la fecha; desenvuelve los `<ul>`/`<ol>` sin
`<li>`; estilos inline → `strong`/`em`/`s`/`u`/`mark`; párrafos enteros en monoespaciada o `<code>` → bloque de
código; sublista hermana → dentro del `<li>` anterior; h4–h6 → h3; tablas de una celda o anidadas → su
contenido; en las reales la primera fila pasa a cabecera (sin la negrita del usuario) y las celdas vacías
quedan vacías; el texto suelto en `div`s se envuelve en `<p>`.

## Pruebas

- Notion: `scripts/import-notion-smoke.cjs` (node, lado main: hex/wrappers/relPath) y
  `scripts/import-notion-verify.cjs` (e2e: corre la conversión real del renderer en una ventana oculta de
  Electron + esbuild, escribe a un dir temporal y valida cero pérdida de contenido).
- OneNote: `tests/electron/oneNoteImport.test.ts` (parser, `.mht` sintéticos y los exports reales) y
  `tests/lib/oneNoteHtml.test.ts` (normalización en happy-dom y la tubería entera sobre el export real).
