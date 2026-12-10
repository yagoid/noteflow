# La puerta de origen de cada backend es un estado derivado, no un flag guardado

Fecha: 2026-11-16 · Ámbito: `electron/syncOrigin.ts`, `electron/githubSync.ts`, `electron/cloudSync.ts`

## Decisión

Cada backend recuerda en `settings.syncOrigin` (local, en `userData`) con qué repo o cuenta reconcilió el
dir de notas. Si la identidad conectada es otra (o el registro está `stale`) y hay notas sincronizables en
disco, no se sincroniza nada hasta que el usuario elige: fusionar, usar solo las del remoto (archivando las
locales) o cancelar. La puerta (`clear | ask | unreadable`) se recalcula de la conexión, el registro, las
notas en disco, Cloud y el dir actual; no se guarda como flag.

## Motivo

Sin la puerta, cambiar de repo de GitHub o de cuenta de Cloud subía las notas del remoto anterior al nuevo
sin preguntar. Al derivarla hay una sola fuente de verdad, sobrevive a un reinicio sin estado extra y detecta
cambios hechos por el CLI, que en Windows comparte `settings.json` y puede cambiar la conexión sin pasar por
la app. Fail-closed: un ajuste ilegible o una adopción que no se pudo escribir dejan la puerta cerrada.

## Descartado

- Un flag «elección pendiente» guardado: no vería la conexión cambiada por el CLI y habría que
  mantenerlo coherente con el registro a través de reinicios.
- Un registro de origen global (sin `notesDir`): un override de dir vacío adoptaba el remoto nuevo y el dir
  real dejaba de estar protegido.
