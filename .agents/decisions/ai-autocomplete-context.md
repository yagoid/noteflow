# El autocompletado manda 1500 caracteres antes del cursor más los nombres de la nota

Fecha: 2026-11-18 · Ámbito: `src/lib/aiAutocomplete.ts` (`autocompleteNoteContext`), `electron/ai/autocomplete.ts`

## Decisión

Cada petición lleva hasta 1500 caracteres antes del cursor y 200 después, más el título de la nota,
el nombre de la sección activa y los nombres de las demás secciones (nunca el de una sección
`aiHidden`). No se amplía la ventana de texto.

## Motivo

Con solo el texto, el modelo no sabía de qué iba la nota ni a qué se refería una mención a otra
sección. Medido contra la ruta real `/autocomplete` (13 casos × 3): 21/39 aciertos sin el bloque de
nombres y 31/39 con él (referencias a otras secciones 4/9 → 9/9), por ~60 tokens de entrada más
(+4 % de coste).

## Descartado

- 3000 caracteres más título y secciones: 30/39 (medido por la ruta del chat) con un 25 % más de
  coste; la mejora queda dentro del ruido.
