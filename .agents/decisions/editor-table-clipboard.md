# Copiar celdas de tabla pone TSV en el texto plano, y pegar prefiere HTML con formato

Fecha: 2026-11 · Ámbito: `src/components/Editor/tableClipboard.ts`, `src/lib/tablePaste.ts`

## Decisión

Al copiar una CellSelection, el `text/plain` es TSV y el HTML es el de ProseMirror. Al pegar, un
texto tabular va por TSV (texto literal en celdas) salvo que el HTML traiga una tabla con formato en
línea (enlaces, negrita, imágenes…), que va por el pegado nativo normalizado. En hojas de cálculo los
estilos de celda entera no cuentan como formato. No se fuerza TSV por el marcador de origen.

## Motivo

Excel y Sheets, en pegado normal, leen el `text/html`; el texto plano decide el «pegar solo valores» de
las hojas de cálculo, los editores, la terminal, el chat y el propio pegado TSV de NoteFlow. TSV cae en
celdas en todas las hojas. Chromium, Word y Google Docs también ponen TSV en `text/plain` al copiar una
tabla, y leerlo como texto literal perdía enlaces y negritas: conservar un enlace pesa más que el TSV, y
el HTML ya se normaliza. Las negritas de celda entera de una hoja se pierden a cambio de un texto
literal más fiable.

## Descartado

- Markdown en `text/plain`: un trozo de tabla en markdown convertiría su primera fila en cabecera al
  pegarlo en otro sitio.
- Forzar TSV si el HTML viene de una hoja de cálculo: perdería enlaces e imágenes de las celdas.
