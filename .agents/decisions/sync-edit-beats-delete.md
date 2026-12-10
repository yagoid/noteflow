# La edición gana al borrado, igual en GitHub y en Cloud

Fecha: 2026-11 · Ámbito: `electron/cloudSyncLogic.ts`, `electron/githubSync.ts`, `electron/cloudSync.ts`, `cli/noteflow.js`

## Decisión

Cuando un lado borra (una sección o una nota) y el otro la editó sin que quien borra lo viera, se conserva
la edición en su sitio, listada en su `note.md`, en los dos backends, en la app y en el CLI. Si todo lo de
aquí es su base (quien borró lo vio), el borrado se aplica sin copia.

## Motivo

Una edición que quien borra no había visto es trabajo que nadie decidió tirar. Que GitHub y Cloud den el
mismo resultado permite un solo oráculo en el arnés (`tests/sync/`) y evita que el usuario vea comportamientos
distintos según el backend.

## Descartado

- Copia de conflicto (nota aparte) para una sección borrada en GitHub y editada aquí: dejaba dos notas y
  era asimétrico con Cloud.
- Aplicar el borrado sin mirar: pierde texto.
- Guardar como copia de conflicto la nota borrada en otro dispositivo cuya subida aquí rechazó el servidor
  contra la lápida (Cloud, op `'lost'`): la nota seguía borrada aunque la edición fuera posterior.
