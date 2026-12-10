# El instalador NSIS arranca la app él mismo al terminar, además del `StartApp` de electron-builder

Fecha: 2026-12-08 · Ámbito: `build/nsis-include.nsh` (`noteflowStartAfterInstall`, `noteflowAddCliToOwnPath`)

## Decisión

Lo último de `customInstall` arranca NoteFlow con `Exec` (un `CreateProcess` antes de que el instalador
pueda salir), con la misma condición y argumentos que `StartApp` y nunca si el instalador está elevado.
Antes del `Exec`, añade `resources\cli` al `PATH` del propio proceso instalador. `StartApp` sigue
corriendo: el arranque que llegue segundo pierde el single-instance lock y solo trae la ventana al frente.

## Motivo

`StartApp` no arranca la app: pasa el acceso directo del menú Inicio a Explorer
(`StdUtils::ExecShellAsUser`) y sale sin esperar. Ese traspaso se perdía de forma intermitente y según la
máquina («se cierra, se instala y no vuelve a abrirse»), también en instalaciones a mano y primeras
instalaciones; el E2E no lo veía y no se pudo reproducir con una instalación real, así que la causa exacta
dentro de Explorer no está confirmada. Elevado no se arranca porque la app correría como administrador; ahí
queda solo `StartApp`, que la arranca como usuario normal.

El `PATH` se toca porque el hijo de `Exec` hereda el entorno del instalador (en una actualización in-app,
el de la app vieja), sin la entrada del CLI recién escrita en el registro: los terminales de las tareas con
agentes no encontrarían `noteflow` hasta el siguiente reinicio de la app.

Como lo ejecuta el instalador nuevo, solo ayuda al instalar o actualizar a una versión que ya lo lleve
(la siguiente a la 2.3.0).

## Descartado

- Confiar solo en `StartApp`: es lo que fallaba.
- Instalar con `/S`: silencioso, sin la ventana de progreso de NSIS que da feedback al usuario.
