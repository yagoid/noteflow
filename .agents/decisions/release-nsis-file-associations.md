# Las asociaciones de archivo de Windows se registran a mano en el script NSIS

Fecha: 2026-11 · Ámbito: `build/nsis-include.nsh`

## Decisión

En Windows, NoteFlow se registra para `.md`, `.markdown` y `.txt` con macros propias
(`noteflowRegisterFileTypes` / `noteflowUnregisterFileTypes`) que solo la añaden a "Abrir con" y a
Aplicaciones predeterminadas, sin tocar el valor por defecto de `Software\Classes\.<ext>`. La Store usa
su propio `build/appx-extensions.xml`; macOS y Linux sí usan la config de electron-builder.

Excepción: `.noteflow`, el formato propio de la app, que sí se registra como predeterminado (no es de
ninguna otra app, y sin valor por defecto el doble clic preguntaría con qué abrirlo).

## Motivo

La app nunca debe hacerse predeterminada por sí sola: el usuario elige. El macro de electron-builder
(`APP_ASSOCIATE`) escribe el valor por defecto de la extensión, así que NoteFlow pasaría a abrir los
`.txt`/`.md` en equipos donde el usuario nunca eligió una app, y su desinstalación (`APP_UNASSOCIATE`)
deja ese valor apuntando a un ProgID borrado.

## Descartado

- `build.fileAssociations` / `win.fileAssociations`: escriben el valor por defecto (el problema de § "Motivo") y
  además llegan a la vez a NSIS y a appx (mismo packager de Windows), así que no se pueden usar solo
  para uno de los dos.
