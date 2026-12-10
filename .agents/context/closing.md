# Cierre de un desarrollo

Lo hace quien responde al usuario al terminar una tarea (normalmente el hilo principal, con lo que el
`implementer` dice en su resumen). Cada paso acaba en una línea de la respuesta final.

## Documentación

Sigue `.agents/rules/docs-authoring.md`: documenta solo invariantes, trampas y decisiones que no se ven en
el código y retira lo que el cambio deja obsoleto. Si el cambio es visible para el usuario, valora también
`docs/` (la web, ver `.agents/context/web.md`) y `README.md`.

## Paridad GitHub ↔ NoteFlow Cloud

Si el cambio toca la sincronización de uno de los dos backends, di en la respuesta si el otro necesitaba el
mismo cambio y qué se hizo (regla de `AGENTS.md`).

## Pendiente para móvil

Valora si el cambio también tiene sentido en la app móvil (`yagoid/noteflow-mobile`). Si lo tiene, déjalo
apuntado como ítem sin marcar en la nota `NoteFlow Mobile` con el CLI (skill `noteflow-cli`; en Git Bash,
`noteflow.cmd`):

1. Con sync activo, `noteflow pull` antes de escribir.
2. `noteflow sections "NoteFlow Mobile"` y elige la sección que encaje con el tipo de cambio.
3. `noteflow add "- [ ] <tarea en una línea>" --title "NoteFlow Mobile" --section "<nombre exacto>"`.
   Usa el título completo: `--title` coincide por subcadena sin distinguir mayúsculas, y `"NoteFlow"` a
   secas es ambiguo con `NoteFlow Desktop` (el backlog del escritorio).
4. Si falla porque la sección no existe, reintenta con el nombre que sugiere. No uses `--create`: la
   estructura de esa nota la decide el propietario.
5. Mira la línea de sync que imprime el `add`. Si no dice `Synced to …`, ejecuta `noteflow pull` y después
   `noteflow push` sin preguntar (con Cloud el pull fusiona y no pisa lo local).

Solo se añade: no se crean secciones, ni se reordena ni se tacha nada. Si la checklist no cierra la
sección, inserta el ítem en su sitio con `noteflow path` + editar el fichero + `noteflow touch`.

En la respuesta, di qué ítem añadiste, o que no había CLI a mano.
