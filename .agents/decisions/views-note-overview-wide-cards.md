# En la vista de nota, las secciones largas son más anchas, nunca más altas

Fecha: 2026-11-10 · Ámbito: `src/lib/noteOverviewGrid.ts` (`planNoteGrid`, `sectionCardIsWide`)

## Decisión

Una sección con ≥ 12 líneas de preview (`WIDE_CARD_MIN_LINES`; las líneas en blanco no cuentan y una
línea larga cuenta lo que ocuparía partida a ~36 caracteres) ocupa 1,5 unidades de fila
(`NOTE_GRID_WIDE_SPAN`, solo con > 2 columnas). Ancha es una preferencia: si solo cabe como cuadrado
entra como cuadrado, y las anchas de una fila vuelven a cuadrado (desde el final) si así cabe la
abierta. Por eso una ancha siempre queda más estrecha que la abierta, que sigue en 2 unidades.

## Motivo

La regla es determinista y sale del contenido, con el umbral bien por encima de las ~8 líneas que
enseña un cuadrado para que rara vez cambie al teclear. Solo varía el ancho porque las juntas de drop
y el foco por flechas (`gridNeighbor`) dependen de las filas explícitas de alto fijo.

## Descartado

- Tarjetas más altas (mosaico de alto variable): obligaría a abandonar las filas explícitas.
- Histéresis en el umbral: no se puso; cruzar el umbral cambia la tarjeta en ese momento.
- Dejar huecos en la fila para respetar una ancha: la fila debe quedar justificada.
