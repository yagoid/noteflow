# El aspecto de un enlace a sección va en el título Markdown del enlace

Fecha: 2026-12 · Ámbito: `src/lib/sectionRelations.ts`, `src/lib/markdownInline.ts`, `src/lib/markdownHtml.ts`

## Decisión

Cada enlace a sección elige su aspecto (discreto o tarjeta) y lo guarda en el propio enlace, con el título
estándar de Markdown: `[Nombre](noteflow://<noteId>/<sectionId>)` es discreto y
`[Nombre](noteflow://<noteId>/<sectionId> "card")` es tarjeta. Otro título se conserva tal cual y se pinta
discreto mientras el usuario no lo cambie: elegir «Tarjeta» en el menú lo sustituye por `"card"` y
volver a «Discreto» deja el enlace sin título. Al guardar se normaliza la forma: un solo espacio antes del
título, y un título vacío (`""`) desaparece.

## Motivo

- Es Markdown válido: en un editor externo, en el CLI o en GitHub sigue siendo un enlace normal.
- Viaja con el texto: sincroniza por GitHub y Cloud sin tocar el frontmatter ni los tres espejos del
  formato de nota, y los enlaces que ya existían no cambian (sin título = discreto).
- Una versión anterior de la app (o el móvil sin portar) lee el título como parte del id de la sección:
  ve el enlace roto, pero lo reescribe igual al guardar, así que no se pierde.

## Descartado

- Un atributo propio tras el enlace (`{view=card}`, como el ancho de las imágenes): fuera de NoteFlow
  queda como texto suelto junto al enlace.
- Guardar el aspecto en `ui-settings.json` o en el frontmatter: no viaja con el enlace al copiarlo y
  obliga a tocar los tres espejos.
- Un ajuste global (todos los enlaces iguales): el usuario quiere elegirlo enlace a enlace.
