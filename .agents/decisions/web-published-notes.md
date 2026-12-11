# Notas publicadas: la web como blog y escaparate de recursos

Fecha: 2026-12 · Ámbito: `docs/` (`/notes/<slug>`), `.agents/context/web.md` § "Notas publicadas"

## Decisión

Las notas del propietario se publican en la web como **blog personal y recursos para compartir con un
enlace** (el primero, «Contexto para agentes — Plan»), dentro de una réplica de solo lectura del editor de
escritorio. Cada post hace de escaparate de la app: botón «Descargar NoteFlow» fijo y una tarjeta final
con dos caminos, **con NoteFlow** (descargar la app, importar la nota, prompt) y **sin instalar nada**
(prompt que apunta al agente a `/notes/<slug>.md`). Las notas llegan por `publish-note` (copia de la
carpeta v2 + `publish.json`, commit manual); cada post va en su idioma y el marco sigue al de la web;
solo los temas NoteFlow oscuro y claro; las casillas se marcan solo en el navegador del lector.

## Motivo

Enseñar la app con contenido real vende más que una captura, y una nota útil (un plan, una guía) es un
recurso que se comparte por sí mismo. HTML estático generado con el renderer de la app: mismo aspecto,
indexable y sin JS obligatorio. El camino sin instalar existe para que el recurso valga aunque el lector
no quiera la app; la tarjeta deja la app a un clic. Publicar a mano con commit evita sacar algo privado
por accidente.

## Descartado

- Editor TipTap real en la web: atado al store, IPC y Electron; para leer no compensa su peso.
- Marcar la nota en la app para que el build la recoja del repo de sync: toca la app y el pipeline y
  publica sin un paso explícito.
- Espejo EN/ES de cada post: obliga a traducir cada uno.
- Selector con los 14 temas: más superficie sin aportar a la lectura.
- Descargar la nota como `.zip`: ningún importador de la app lo abre como una nota con secciones.
- Solo lectura estricta: el usuario quiso casillas marcables (locales) para probar el riel de progreso.
