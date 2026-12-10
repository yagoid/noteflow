# Con sync conectado, las notas temporales solo caducan justo después de un pull completo

Fecha: 2026-10-04 · Ámbito: `electron/tempNoteExpiry.ts`, `electron/main.ts` (`maybeCheckExpiredNotes`)

## Decisión

Sin sync, la caducidad la comprueba el timer de 60 s. Con GitHub o Cloud conectados (Cloud cuenta como
conectado en cuanto está habilitado), el timer no la ejecuta: solo corre tras un pull del backend activo sin
errores ni resultado incompleto, cuando `pullNotes` ya escribió las carpetas.

## Motivo

El borrado de una temporal se propaga al remoto sin condiciones. Un dispositivo con la copia obsoleta (la
hicieron permanente en otro mientras este dormía, o hace minutos y aún no tocaba el pull) la borraría en
local y en remoto, y el resto la perdería. Tras un pull completo cada carpeta del remoto está reconciliada y
la copia local es al menos tan nueva como la remota: un `expiresAt` que siga en disco coincide con el
remoto. Cubre arranque, reanudación y equipos encendidos sin estado extra ni `powerMonitor`.

## Descartado

- Seguir caducando por timer con sync conectado: es el caso que perdía notas hechas permanentes en otro
  equipo.
- Comprobar el `note.md` remoto antes de `scheduleDeleteDir`: la interfaz `SyncProvider` no expone leerlo y,
  con esta puerta, solo cubriría una ventana de segundos.
- Un fallback que borre aunque los pulls fallen: preferimos que una temporal sobreviva de más a perder una
  nota.
