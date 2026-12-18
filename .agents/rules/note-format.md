---
paths:
  - "src/lib/noteUtils.ts"
  - "electron/noteFormat.ts"
  - "src/lib/markdownHtml.ts"
  - "electron/agentTasks.ts"
  - "src/lib/agentTasks.ts"
  - "tests/lib/noteUtils.test.ts"
  - "tests/cli/frontmatterPreservation.test.ts"
  - "tests/cli/noteFormatMirror.test.ts"
---

# Formato de nota en disco

Se carga al leer o editar los ficheros que leen y escriben notas. `cli/noteflow.js` es el tercer espejo;
su regla por ruta (`.agents/rules/cli.md`) remite aquí.

## Tres espejos a la par

Cualquier cambio del formato (ficheros de la carpeta de la nota, claves del frontmatter, orden, escapes,
cifrado) va a la vez en `src/lib/noteUtils.ts`, `electron/noteFormat.ts` y `cli/noteflow.js`. Motivo: la
app, el proceso main y el CLI leen y escriben las mismas carpetas, a veces a la vez, y la app móvil
(`yagoid/noteflow-mobile`) también; un espejo que se queda atrás reescribe la nota con el formato viejo
y pierde datos. Al tocar el CLI, sube su versión (`.agents/rules/cli.md`).

## Claves nuevas

Ningún espejo conserva las claves que no conoce: la app (`serializeNoteFolder`) y el CLI
(`serializeNoteMd`) reescriben `note.md` entero a partir de una lista fija. Una clave nueva que falte en
un escritor se borra en silencio en la siguiente escritura de ese lado. Añádela a los tres y a
`tests/cli/frontmatterPreservation.test.ts`, que reescribe una nota con todas las claves opcionales con
cada comando del CLI y la compara con el parser de la app; `tests/cli/noteFormatMirror.test.ts`
compara el lector y el escritor del CLI con los de la app.

## El cuerpo de las secciones

La sintaxis del cuerpo (marcas, bloques, tablas, kanban) no está en los tres espejos: solo la app la
interpreta, en `src/lib/markdownHtml.ts` y `src/lib/markdownInline.ts`. La app móvil tiene una copia
literal de esos ficheros (y de `mathMarkdown.ts`, `kanban.ts` y `tableWidth.ts`): un cambio aquí se porta al móvil como
diff, porque una asimetría reescribe las notas en silencio al guardar desde el móvil. Detalle en
`.agents/context/editor/markdown.md`.

## Dónde está el resto

- El formato v2 es una carpeta por nota; la migración v1 → v2 y el cifrado están en
  `.agents/context/note-format.md`. Las tareas para agentes (marcador 🤖 y `agent.md`) tienen
  sus propios tres lectores (`cli/noteflow.js`, `electron/agentTasks.ts` y `src/lib/agentTasks.ts`, con
  la paridad en `tests/electron/agentTasks.test.ts`): `.agents/context/agent-tasks/format.md`; el bloque de dibujo en `.agents/context/editor/drawing.md`.
- Si el cambio tiene sentido en móvil, apúntalo como pendiente al cerrar (`.agents/context/closing.md`).
