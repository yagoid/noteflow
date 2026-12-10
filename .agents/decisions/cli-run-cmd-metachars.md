# La vía `cmd` de `noteflow run` en Windows rechaza `%`, `!` y `^` en vez de escaparlos

Fecha: 2026-11-20 · Ámbito: `cli/noteflow.js`

## Decisión

Cuando el agente es un `.cmd`/`.bat` que no es un shim de npm reconocible (vía `cmd`), un `%`, `!` o `^`
en un argumento de la plantilla, en la ruta del `.cmd` o en la del fichero temporal hace fallar el run
antes de reclamar (`cmdRouteProblem`: exit 1, `agent_invalid`), pidiendo apuntar al `.exe`. Los demás
metacaracteres se escapan con el algoritmo de `cross-spawn` (`winCmdArg`).

## Motivo

Medido con un batch real: `& | < > ( ) " \ , ; = * ?`, espacios y no ASCII llegan intactos, y también `%`
y `^` con un batch simple; pero `a!b!c` llega como `ac` en cuanto el batch hace `setlocal
enabledelayedexpansion`, y lo que haga con `%` y `^` un batch que reenvíe sus argumentos de otra forma (un
`call`) no se ha medido. Depende del contenido del batch, que no se puede conocer: no hay escape fiable.
Con un programa de verdad (vía `direct`) no hay shell y pasan sin más.

## Descartado

- Escapar también `%`, `!` y `^`: correcto solo para algunos batch; con otros el argumento llega cambiado
  sin error.
