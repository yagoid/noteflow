# Las confirmaciones de «Run en otro equipo» van en una ventana propia de main

Fecha: 2026-12-03 · Ámbito: `electron/confirmWindow.ts`, `electron/agentRemoteHost.ts`

## Decisión

Activar el anfitrión, elegir permisos `all` y crear un emparejamiento se confirman en `confirmInAppWindow`:
una `BrowserWindow` hija modal, sandbox, con una página `data:` sin ningún script, cuya respuesta solo vale
si llega de esa ventana y pasados 300 ms desde que se ve. Usa los colores del tema, comprobados por
contraste.

## Motivo

Son las acciones que dejan a otro dispositivo lanzar agentes aquí sin nadie delante. Si la página pudiera
confirmarlas, una página comprometida activaría el anfitrión con `all`, emparejaría, añadiría su propio
código como solicitante y lanzaría un agente. La ventana propia permite además un aviso con diseño (párrafo
de advertencia, tono) que un diálogo nativo no da.

## Descartado

- Un modal React: la página lo dibujaría y lo pulsaría.
- `dialog.showMessageBox`: era lo primero que hubo; seguro, pero sin diseño propio para el aviso de `all`.
  Sigue usándose para aprobar el comando o enlace propio de Run.
