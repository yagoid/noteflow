# El contexto del prompt va entre marcadores con sufijo aleatorio

Fecha: 2026-11 · Ámbito: `src/lib/agentPrompt.ts` (`agentContextDelimiters`), `cli/noteflow.js`

## Decisión

El texto de la nota que va como contexto en el prompt de un agente se cita verbatim entre dos líneas
`<noteflow-context-XXXXXX>` … `</noteflow-context-XXXXXX>`, con 6 caracteres `[a-z0-9]` sorteados por
prompt. La línea anterior lo declara material de referencia, no instrucciones. Si el texto contiene el
sufijo sorteado (sin distinguir mayúsculas), se sortea otro. La aleatoriedad se inyecta para que la función
siga pura.

## Motivo

El texto de una nota puede haberlo escrito un tercero. Con un marcador fijo bastaba una línea con el cierre
(otras mayúsculas, un guion Unicode parecido) seguida de órdenes para que un LLM la leyera como el final del
contexto. Con el sufijo aleatorio, ningún texto escrito de antemano puede parecerse al cierre.

## Descartado

- Un marcador fijo (`</NoteFlow-Context>`): falsificable desde la nota.
- Un fence de markdown: el texto puede traer cualquier racha de backticks y cerrarlo.
