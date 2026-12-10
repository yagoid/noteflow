# *Open in Claude* solo para agentes de Claude Desktop en este equipo; sin equivalente para la terminal

Fecha: 2026-11-21 · Ámbito: `src/components/Editor/AgentReportPopover.tsx`, `electron/agentTasksFile.ts` (`agentSessionLink`)

## Decisión

El informe ofrece abrir la conversación del agente en Claude Desktop cuando el bloque trae un
`desktopSession` válido y la tarea empezó en esta máquina. El renderer solo nombra la nota y la tarea; main
relee el bloque, valida id y máquina y construye `claude://code/continue?session=<id>`. En otro equipo el
botón no se enseña (ni deshabilitado). Para un agente en terminal (`noteflow run`) no hay acción.

## Motivo

La sesión vive en el Claude Desktop de la máquina que la empezó. `desktopSession` es contenido de disco y de
sync, escrito por terceros: el enlace se construye en main a partir de un id validado, nunca de un texto que
mande el renderer. Un botón muerto en otro equipo no lleva a ningún sitio y la cabecera ya dice dónde corrió.

## Descartado

- Traer al frente la terminal del agente: sin dependencias nativas no es fiable. Windows Terminal agrupa
  pestañas en un proceso `WindowsTerminal.exe` que no es el del CLI (del PID no se llega a la pestaña), y
  desde un proceso en segundo plano Windows limita `SetForegroundWindow`.
- «Reanudar con `claude --resume`»: no se ha hecho.
