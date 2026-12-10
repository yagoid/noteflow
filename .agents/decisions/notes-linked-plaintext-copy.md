# Duplicar una vinculada de texto plano crea un bloque de código, no texto suelto

Fecha: 2026-11-15 · Ámbito: `src/lib/linkedNotes.ts` (`linkedSectionsForCopy`, `plainTextAsCodeBlock`, `codeLanguageOf`)

## Decisión

Duplicar o "Save as template" de una vinculada que no es Markdown crea una nota normal en Modo texto
cuyo contenido es un único bloque de código con el lenguaje de la extensión (`json`, `yml` → `yaml`,
`py` → `python`…; `.txt`/`.log` sin lenguaje). La valla es más larga que cualquier racha de backticks
al inicio de una línea del contenido (CommonMark). Límite conocido: el parser de NoteFlow solo
entiende vallas de exactamente tres backticks, así que un contenido con sus propias vallas se ve
imperfecto en Modo markdown.

## Motivo

La copia es una nota normal: si el usuario la pasa a Modo markdown, un `.json` o un `.py` sueltos se
renderizarían como párrafos destrozados. Dentro de una valla se ven igual en Modo texto, en Modo
markdown y en GitHub.

## Descartado

- Copiar el texto tal cual: correcto solo mientras la nota siga en Modo texto.
