# En Windows, Run en terminal ejecuta el CLI con el node.exe del equipo

Fecha: 2026-11-20 · Ámbito: `electron/agentRunIo.ts` (`cliRunnerFor`), `electron/systemNode.ts`

## Decisión

En Windows, el script lanzador de Run ejecuta el CLI empaquetado con el `node.exe` (18+) que encuentra en el
`PATH` de la app, no con el binario de NoteFlow. Sin Node, Run en terminal no se ofrece. En macOS y Linux
se sigue usando `process.execPath` con `ELECTRON_RUN_AS_NODE=1`.

## Motivo

`NoteFlow.exe` / `electron.exe` es un ejecutable de subsistema GUI: lanzado desde una consola no recibe la
consola como stdio, ni lo que él lance con `stdio: 'inherit'`. Medido en una ventana real abierta como la
abre la app (`cmd start` + `.cmd`), con un padre que lanza un hijo como hace `noteflow run`: con el `node`
del sistema, padre e hijo tienen stdin y stdout TTY; con `electron.exe` + `ELECTRON_RUN_AS_NODE=1`, ninguno.
Con el binario de la app la ventana se veía y el prompt llegaba, pero el agente arrancaba sin terminal
interactiva y `noteflow run`, al no ver TTY, marcaba las tareas `interrupted`. En macOS y Linux no existe
esa distinción: el proceso hereda el pty sea cual sea el binario.

## Descartado

- Binario de la app con `ELECTRON_RUN_AS_NODE=1` en Windows: sin TTY (lo medido).
- Preferir un `node` del sistema también en macOS/Linux: el `PATH` de una app gráfica es pobre (en macOS no
  incluye Homebrew ni nvm), rara vez lo encontraría y habría dos caminos según cómo se abrió NoteFlow, sin
  un fallo que arreglar.
- Aceptar shims `.cmd`/`.bat` o un `node.exe` dentro de una carpeta de proyecto: pedir la versión ya es
  ejecutarlo, y un repositorio podría traer el suyo.
