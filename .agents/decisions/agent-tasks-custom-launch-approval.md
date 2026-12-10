# Un comando o enlace propio de Run solo se lanza tras aprobarlo en un diálogo nativo

Fecha: 2026-11-20 · Ámbito: `electron/agentRun.ts` (`authorizeAgentLaunch`), `electron/agentRunIo.ts`

## Decisión

Los presets de Run se lanzan sin preguntar. Un comando o enlace propio (texto de `settings.json`) solo se
lanza si el usuario aprobó ese texto exacto en un `dialog.showMessageBox` de main que lo enseña entero, con
*Cancelar* por defecto. La aprobación se guarda como `sha256(tipo + "\n" + texto)` en `agentTasks.approved`
(máx. 50): cambiar la plantilla la invalida. Lo que se lanza es el texto que se juzgó, fijado en el `grant`
y pasado como valor de `--agent`.

## Motivo

El renderer puede escribir ese texto (Ajustes es una página): sin una aprobación fuera de la página, un
renderer comprometido podría ejecutar cualquier cosa. La página no pinta ni pulsa un diálogo nativo.
Guardar el hash del texto evita volver a preguntar por una plantilla ya aprobada, y cualquier cambio de
la plantilla vuelve a pasar por el diálogo.

## Descartado

- Confirmación en un modal React: la página lo dibujaría y lo pulsaría.
- `--agent custom` (que el CLI relea `settings.json`): un cambio entre la aprobación y el arranque se
  colaría.
- Proteger también frente a otro proceso del usuario que escriba `settings.json`: ese ya puede ejecutar lo
  que quiera.
