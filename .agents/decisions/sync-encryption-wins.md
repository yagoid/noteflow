# Al cruzarse cifrar una nota con un cambio en claro, gana el cifrado

Fecha: 2026-11 · Ámbito: `electron/cloudSyncLogic.ts` (`settleAnchorUpload`, `encryptedOverPlain`), `electron/githubSync.ts`, `electron/cloudSync.ts`

## Decisión

El `note.md` cifrado sube sobre el `note.md` en claro del remoto cambiara lo que cambiara allí. Lo que
cabe en los campos en claro de un `note.md` cifrado (título, etiquetas, grupo…) se lleva al cifrado; el
texto en claro que no puede entrar va a una nota aparte sin cifrar con aviso (`unencryptedCopies`), y los
cambios de estructura de secciones hechos allí (renombre, orden) ceden.

## Motivo

El motor de sync no tiene la contraseña (vive en el editor): no puede meter en el cifrado lo que cambió
allí. Dejar secciones en claro junto a un `note.md` cifrado expone texto que el usuario quiso cifrar y
crea restos que otro dispositivo borra. Se acepta perder un renombre o un reordenado hecho allí a cambio
de no perder texto y no dejar nada en claro dentro de una nota cifrada.

## Descartado

- Volver a subir en claro, sobre la lápida, las secciones editadas aquí («la edición gana al borrado»
  aplicada al cifrado): el móvil nuevo las borraba una y otra vez como restos del cifrado.
- Mandar el cifrado a una copia de conflicto: la nota quedaba en claro contra la voluntad de quien cifró.
- Aplicar la regla histórica de `updated:` en el `noteflow pull` del CLI: pisaba un cifrado de la app aún
  sin subir.
