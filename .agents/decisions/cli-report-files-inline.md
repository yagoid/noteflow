# Las imágenes y dibujos del informe de `task finish` van incrustados en `agent.md`, con un tope de 1 MB

Fecha: 2026-12-03 · Ámbito: `cli/noteflow.js`

## Decisión

`task finish` incrusta los ficheros locales a los que apunta el informe: imágenes como `data:` en base64 y
dibujos Excalidraw/Mermaid como bloques de dibujo. Entre todos, como mucho `AGENT_REPORT_FILES_MAX`
(1 MB; ~1,4 MB en base64); si se pasa, exit 1 sin escribir. El prompt de la app no lo menciona: lo
propone el encargo de `task start`.

## Motivo

El formato v2 no guarda imágenes como ficheros, y `agent.md` viaja entero en cada sync de su nota (GitHub
y Cloud): con imágenes de varios MB, cada `task report` de otra tarea de esa nota resubiría todo. La base
de GitHub guardada en local tiene además un tope por texto (`GITHUB_KEPT_TEXT_MAX`, 2 MB). Todo agente
pasa por `task start`, así que basta con decirlo ahí.

## Descartado

- Guardar las imágenes como ficheros aparte en la carpeta de la nota: el formato no los contempla y se
  subirían como secciones.
- Repetir la regla en el prompt de la app: obliga a mover dos espejos (`agentPrompt.ts` y el CLI) y sus
  tests sin ganar nada.
