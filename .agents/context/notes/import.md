# Importación desde otras apps

## Importación desde otras apps (`electron/importers/`, `src/lib/notionHtml.ts`)
Importa notas de **Markdown folder**, **Notion** (export HTML `.zip`), **Google Keep** (Takeout
`.zip`) y **OneNote** (`.mht`) reutilizando el pipeline de import existente (preview → conflictos →
`notes:write-imported`). Dep nueva: `adm-zip` (JS puro, sin binario nativo → no toca
`asarUnpack`/postinstall); OneNote no añade ninguna.
- **Reparto main/renderer (clave):** `htmlToMarkdown` (`src/lib/markdownHtml.ts`) usa `DOMParser` →
  **solo corre en el renderer**. Por eso el **main** (`electron/importers/{index,markdownFolder,notion,
  googleKeep,oneNote}.ts`, vía IPC `notes:parse-external-import(source, opts?)`) hace **solo IO**:
  unzip/recorrer carpetas y emitir un intermedio `ExternalNote[]` (`{title, format:'html'|'md', body,
  tags?, created?, archived?, favorited?, relPath[]}`). El **renderer** (`ExportImportModal.tsx`,
  `pickExternal`) convierte **una vez** `html→md` según la fuente (`notionHtml.notionBodyToMarkdown` u
  `oneNoteHtml.oneNoteBodyToMarkdown`, que normalizan el markup a la forma TipTap antes de
  `htmlToMarkdown`), resuelve `relPath → grupo/folder` (`makeStructureResolver`, fusiona por nombre con
  `groupsStore`), y serializa al v2 con `serializeNoteFolder`.
- **Notion HTML:** maneja **ZIP anidados** (`Export-…-Part-N.zip`), quita el sufijo hex-32 de
  nombres/carpetas, descarta wrappers `Export-*` y la **raíz workspace única** (sus hijos → grupos),
  extrae `.page-title`/`.page-body`, convierte to-do lists (estado del checkbox), preserva embeds
  (links de `<figure>`) y **descarta imágenes y `.csv`** (v1).
- **Google Keep:** Takeout trae **un `.json` por nota** pero la **carpeta de Keep está localizada**
  (ES = "Conservar", etc.), así que NO se filtra por ruta `/Keep/` sino por **forma de la nota**
  (`isKeepNote`: tiene `textContent`/`listContent`/`isTrashed`/`userEditedTimestampUsec`…). Mapea
  `textContent`+`listContent`(→checkboxes), `labels`→tags, `isArchived`/`isPinned`, timestamps µs;
  omite `isTrashed`. Sin `relPath` (Keep no tiene carpetas).
- **OneNote (`.mht`):** solo el **OneNote de escritorio para Windows** exporta a «Single File Web Page
  (*.mht)» (Archivo → Exportar → Página o Sección); OneNote para web y para Mac no. Sin Microsoft Graph
  (queda para más adelante). El origen admite **uno o varios `.mht`/`.mhtml`** (diálogo multiselección) o
  una **carpeta** recorrida recursivamente (`opts.folder`, segundo botón «Choose folder»: un diálogo
  nativo no elige ficheros y carpetas a la vez en Windows/Linux).
  - **Parser MHTML propio** (`oneNote.ts`, RFC 2557, sin deps): `multipart/related` con multiparts
    anidados aplanados, `Content-Transfer-Encoding` quoted-printable/base64/7bit/8bit, y el texto se
    decodifica con `TextDecoder` por BOM → `charset` de la cabecera → `<meta charset>`/`http-equiv` →
    UTF-8 (windows-1252 incluido). **Un `.mht` sin imágenes no es multipart:** es una entidad
    `text/html` QP suelta (también se lee).
  - **Escaneo lineal, obligatorio:** corre síncrono en el main sobre un fichero del usuario, así que ninguna
    regex puede volverse cuadrática con etiquetas sin cerrar (medido: 80k `<p>a` → 8 s con `[\s\S]*?`).
    En etiquetas, `[^<>]*` (no `[^>]*`); en contenidos, `(?:(?!<tag\b)[\s\S])*?` (no cruza la siguiente
    apertura); `<body>`/`<head>` por búsqueda de la apertura y del cierre. Hay tests de regresión de 100k
    etiquetas sin cerrar (<1 s). Un fichero de más de 100 MB (`MAX_FILE_BYTES`) se salta sin leerlo.
  - **Cómo es un `.mht` real** (OneNote 15 / Microsoft 365, comprobado con exports reales en
    `tests/fixtures/onenote/`): **sin `<title>`**; una **sección es UN solo HTML** con todas sus páginas,
    cada una un `<div style='direction:ltr;border-width:100%'>` hijo directo de `<body>`, separadas por
    `<p>&nbsp;</p>`, y al final una caja «Creado con OneNote.» (texto localizado). Dentro de cada página:
    primer div = título (`&nbsp;` si no tiene), segundo = fecha y hora localizadas en gris, luego los
    contenedores. El contenido de un contenedor va dentro de un `<ul>` sin `<li>` (sangría, no lista);
    las listas reales anidan con la sublista **hermana** del `<li>`. Las imágenes se referencian en relativo
    (`Seccion.files/image001.png`) contra el `Content-Location` de la parte HTML; hay una parte
    `filelist.xml` (se ignora).
  - **Páginas:** `pageSegments` corta el `<body>` por esos divs de nivel superior (lo demás —separadores,
    pie— fuera); sin ninguno, el body entero es una página. Por robustez con otros exportadores, si hay
    **varias partes HTML** se omiten las `<frameset>` y la de **índice** (enlaza a otras páginas y casi no
    tiene texto propio, <200 caracteres fuera de enlaces), en el orden del índice (sin verificar: OneNote
    15 no lo hace). Título: primer párrafo de la página → `<title>` → texto del enlace del índice →
    **primera línea del contenido** (≤80, para páginas sin título) → nombre del fichero.
  - **Estructura:** subcarpetas de la carpeta elegida → `relPath`; un fichero con **varias páginas** añade
    su nombre como último segmento (la sección → grupo, o folder dentro del grupo de su carpeta); un fichero
    de una página (un export de página, o una sección de una sola página: no se distinguen) no añade nada.
    Las subpáginas de OneNote entran como páginas normales. Una página vacía (solo título y fecha) se omite
    como cualquier nota sin contenido.
  - **Fecha:** `created` sale de la fecha/hora que OneNote escribe bajo el título, solo si se lee sin
    ambigüedad (formato largo en EN/ES/FR/DE/PT/IT o ISO; `dd/mm/aaaa` no), en hora local; si no, se omite.
  - **Imágenes: sí se importan**, como `data:` URI dentro del markdown (lo mismo que una imagen pegada en
    una sección; el formato v2 no tiene adjuntos aparte). El main resuelve `<img src>` por `cid:` o
    `Content-Location` (relativo a la parte HTML) y las incrusta solo si son raster (png/jpeg/gif/webp/bmp)
    y caben en los topes (2 MB por imagen, 5 MB por página, en bytes crudos): una nota con imágenes grandes
    viaja entera en cada sync. Las que no se resuelven o no caben se descartan en el renderer (se conservan
    las `http(s)`).
  - **Etiquetas «Tareas pendientes»:** OneNote las escribe como `<img width=16 height=16 alt="<nombre de la
    etiqueta>">` delante del texto; el `alt` está localizado, es editable por el usuario y es **el mismo
    marcada o sin marcar**: solo cambia el PNG. El main reconoce los dos iconos por **sha256** (16 primeros
    hex en `TODO_ICONS`) y reescribe el `<img>` a `<img data-onenote-todo="checked|unchecked">`; el renderer
    lo convierte en `- [ ]`/`- [x]`. Si el icono no se reconoce (otra versión de OneNote), cae a un respaldo
    por `alt` (To Do/tareas pendientes… → sin marcar, completed/hecho… → marcada) y a ☐/☑ y casillas de
    Wingdings. El resto de iconos de etiqueta (Importante, Pregunta…: ≤24 px) se quitan y queda el texto.
  - **Normalización (`src/lib/oneNoteHtml.ts`):** quita comentarios condicionales/VML; los saltos de línea
    del fuente (OneNote corta a ~80 columnas) se leen como espacios; quita el título repetido y la fecha/hora;
    desenvuelve los `<ul>`/`<ol>` sin `<li>`; estilos inline → `strong`/`em`/`s`/`u`/`mark`; párrafos enteros
    en fuente monoespaciada o en `<code>` → bloque de código (spans → `code`); sublista hermana del `<li>` →
    dentro del `<li>` anterior; h4–h6 → h3; tablas de una celda o que contienen otra tabla → su contenido; en
    las reales la primera fila pasa a cabecera (sin la negrita que le ponga el usuario) y las celdas vacías
    (`<p>&nbsp;</p>`) quedan vacías; el texto suelto en
    `div`s se envuelve en `<p>`; párrafos vacíos fuera.
- **Decisiones de UX:** contenido importado en **modo markdown** (`isRawMode:false`, renderizado); **notas sin
  contenido se omiten** (filtradas en preview por `externalContent()`); los **grupos/folders se crean
  solo al confirmar** (previsualizar y cancelar no deja rastro). Nesting >2 niveles se aplana a
  grupo + folder (`'A / B'`). Tutorial in-app por fuente en el selector de origen.
- **Sync:** `notes:write-imported` sube las notas con `pushPathsNow` (push durable awaited por lotes)
  en vez de `schedulePush` por archivo, para que un pull de auto-sync no las borre a mitad del import
  (ver "GitHub Sync" → Push).
- **Smokes:** `scripts/import-notion-smoke.cjs` (node, lado main: hex/wrappers/relPath) y
  `scripts/import-notion-verify.cjs` (e2e: corre la conversión REAL del renderer en una ventana
  oculta de Electron + esbuild, escribe a un dir temporal; valida 0 pérdida de contenido). OneNote no
  tiene smoke: lo cubren `tests/electron/oneNoteImport.test.ts` (parser: `.mht` sintéticos + los exports
  reales de `tests/fixtures/onenote/`) y `tests/lib/oneNoteHtml.test.ts` (normalización en happy-dom, y la
  tubería entera sobre el export real con el markdown esperado).
