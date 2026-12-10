# Con sync configurado, `task start` y `noteflow run` solo arrancan si el claim se confirma en el remoto

Fecha: 2026-11-26 · Ámbito: `cli/noteflow.js`

## Decisión

Tras subir la reclamación, el CLI lee el remoto (`claimStateThere`) y solo pone a trabajar al agente si
allí la línea está viva con la identidad de su claim. Si allí la tiene otro (`taken`), no está
(`absent`) o no se puede leer (`unknown`, p. ej. sin red), el comando sale con error y deshace aquí el
claim. Aprobado por el usuario como cambio de comportamiento. `report`, `ask`, `finish` y `fail` siguen
funcionando sin red y quedan pendientes. Sin sync, o con una nota local, el claim local vale.

## Motivo

Un claim que solo existe en local puede chocar con el de otra máquina: dos agentes trabajando en la misma
tarea, y uno de ellos acaba con su trabajo rechazado. Mejor no arrancar que trabajar sobre una tarea que
quizá es de otro.

## Descartado

- Reclamar en local sin red y dejar la subida pendiente («Sync failed — run 'noteflow push'»): era el
  comportamiento anterior; la subida tardía se fusionaba con el claim de otra máquina.
- Contar lo que subió en vez de leer el remoto: otro comando de este equipo puede haber movido la base y
  la subida «limpia» no prueba que el claim siga allí.
