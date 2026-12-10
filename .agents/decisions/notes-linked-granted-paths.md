# Main solo vincula rutas que el usuario concedió con el selector nativo o un drop real

Fecha: 2026-11-15 · Ámbito: `electron/linkedNotesLogic.ts` (`createLinkGrants`), `electron/linkedNotes.ts`, `electron/preload.ts`

## Decisión

`linked:link` y `linked:relocate` rechazan (`notGranted`) cualquier ruta que main no haya concedido
antes. Solo conceden el selector nativo (`linked:pick-files`), un drop real desde el SO (el preload
escucha `drop` en captura, exige `isTrusted` y saca la ruta con `webUtils.getPathForFile`) y main a sí
mismo en "Abrir con NoteFlow". Cada concesión es de un solo uso y caduca a los 5 minutos.

## Motivo

Una nota vinculada puede reescribir cualquier archivo de texto. Si el renderer pudiera pedir rutas, un
XSS bastaría para vincular `.git/config`, `~/.ssh/authorized_keys`, un `.bashrc` o el perfil de
PowerShell y reescribirlo: ejecución de código. Los 5 minutos cubren el aviso del primer vínculo, que
puede quedar abierto entre el drop y el vínculo.

## Descartado

- Confiar en la ruta que manda el renderer y filtrar por extensión (`.md`): dejó de bastar al admitir
  cualquier archivo de texto, y un `.md` también se rechaza sin concesión.
- Un canal "vincula esta ruta" para "Abrir con": main vincula él mismo y el renderer solo recibe ids.
- Un hook de test en producción: los e2e parchean `dialog.showOpenDialog` y usan CDP para el drop.
