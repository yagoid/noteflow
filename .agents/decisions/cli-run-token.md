# Un `noteflow run` se identifica con un token aleatorio en el bloque y en el entorno del agente

Fecha: 2026-11-20 · Ámbito: `cli/noteflow.js`

## Decisión

`cmdRun` genera un token aleatorio, lo graba en la clave `run` del bloque de cada tarea que empieza y lo
pasa al agente en `NOTEFLOW_RUN_ID`. Un `task start` dentro del run solo reimprime el encargo, sin escribir
nada, si la tarea está `running`/`waiting` y el token del entorno coincide con el del bloque. Las
variables de entorno solas no abren nada.

## Motivo

El prompt (el de la app o un `--prompt-file`) manda ejecutar `task start`, pero el envoltorio ya reclamó
la tarea: sin una identidad del run, ese `start` fallaría con «already running». Reimprimir sin escribir
conserva `startedAt` y `gitStartHead` (sin este, el informe perdería los commits).

## Descartado

- Reconocer el run comparando `machine` y volver a reclamar: permitía robar una tarea con las variables
  heredadas de otro run y reiniciaba `startedAt`/`gitStartHead`. No la recuperes.
